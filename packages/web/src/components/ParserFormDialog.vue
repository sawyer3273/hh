<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from 'primevue/button';
import Checkbox from 'primevue/checkbox';
import Dialog from 'primevue/dialog';
import InputNumber from 'primevue/inputnumber';
import InputText from 'primevue/inputtext';
import Textarea from 'primevue/textarea';
import type { ParserInput } from '@hh/shared';
import { errorMessage } from '../api';
import { useParsersStore } from '../stores/parsers';
import type { ParserWithStats, TestParserResult } from '../types';

const props = defineProps<{
  visible: boolean;
  parser: ParserWithStats | null;
}>();

const emit = defineEmits<{
  'update:visible': [value: boolean];
  saved: [parser: ParserWithStats];
}>();

const store = useParsersStore();

const name = ref('');
const slug = ref('');
const text = ref('');
const host = ref('krasnodar.hh.ru');
const extraParamsText = ref('');
const excludeWordsText = ref('');
const blacklistText = ref('');
const maxPages = ref(3);
const initialDays = ref(7);
const enabled = ref(true);
const error = ref('');
const saving = ref(false);
const testing = ref(false);
const testResult = ref<TestParserResult | null>(null);

const isEdit = computed(() => props.parser !== null);
const title = computed(() => (isEdit.value ? 'Изменить парсер' : 'Новый парсер'));

function paramsToText(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
}

function textToParams(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (key && value) result[key] = value;
  }
  return result;
}

function textToList(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function resetForm(): void {
  const parser = props.parser;
  name.value = parser?.name ?? '';
  slug.value = parser?.slug ?? '';
  text.value = parser?.text ?? '';
  host.value = parser?.host ?? 'krasnodar.hh.ru';
  extraParamsText.value = paramsToText(parser?.extraParams ?? { search_field: 'name' });
  excludeWordsText.value = (parser?.excludeWords ?? []).join('\n');
  blacklistText.value = (parser?.employerBlacklist ?? []).join('\n');
  maxPages.value = parser?.maxPages ?? 3;
  initialDays.value = parser?.initialDays ?? 7;
  enabled.value = parser?.enabled ?? true;
  error.value = '';
  testResult.value = null;
}

watch(
  () => props.visible,
  (visible) => {
    if (visible) resetForm();
  },
);

function collectInput(): ParserInput {
  const input: ParserInput = {
    name: name.value.trim(),
    enabled: enabled.value,
    text: text.value.trim(),
    host: host.value.trim().toLowerCase(),
    extraParams: textToParams(extraParamsText.value),
    excludeWords: textToList(excludeWordsText.value),
    employerBlacklist: textToList(blacklistText.value),
    maxPages: maxPages.value,
    initialDays: initialDays.value,
  };
  const slugValue = slug.value.trim();
  if (slugValue) input.slug = slugValue;
  return input;
}

async function runTest(): Promise<void> {
  error.value = '';
  testing.value = true;
  try {
    testResult.value = await store.test(collectInput());
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    testing.value = false;
  }
}

async function save(): Promise<void> {
  error.value = '';
  saving.value = true;
  try {
    const input = collectInput();
    const saved = props.parser
      ? await store.update(props.parser.id, input)
      : await store.create(input);
    emit('saved', saved);
    emit('update:visible', false);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog
    :visible="visible"
    :header="title"
    modal
    :style="{ width: '640px', maxWidth: '96vw' }"
    @update:visible="emit('update:visible', $event)"
  >
    <div class="form-grid">
      <div class="form-row">
        <div class="form-field">
          <label for="parser-name">Название</label>
          <InputText id="parser-name" v-model="name" placeholder="Vue.js" />
        </div>
        <div class="form-field">
          <label for="parser-slug">Слаг (латиница, цифры, дефис)</label>
          <InputText id="parser-slug" v-model="slug" placeholder="vue-js" />
        </div>
      </div>

      <div class="form-field">
        <label for="parser-text">Поисковый запрос</label>
        <InputText id="parser-text" v-model="text" placeholder="Vue.js" />
      </div>

      <div class="form-row">
        <div class="form-field">
          <label for="parser-host">Хост hh.ru</label>
          <InputText id="parser-host" v-model="host" placeholder="krasnodar.hh.ru" />
        </div>
        <div class="form-field">
          <label for="parser-days">Начальный период, дней (первый сбор)</label>
          <InputNumber id="parser-days" v-model="initialDays" :min="1" :max="60" />
        </div>
      </div>

      <div class="form-field">
        <label for="parser-params">Доп. параметры запроса (key=value, по одному на строку)</label>
        <Textarea id="parser-params" v-model="extraParamsText" rows="3" auto-resize />
      </div>

      <div class="form-row">
        <div class="form-field">
          <label for="parser-exclude">Стоп-слова (по одному на строку или через запятую)</label>
          <Textarea id="parser-exclude" v-model="excludeWordsText" rows="3" />
        </div>
        <div class="form-field">
          <label for="parser-blacklist">Чёрный список работодателей</label>
          <Textarea id="parser-blacklist" v-model="blacklistText" rows="3" />
        </div>
      </div>

      <div class="form-row">
        <div class="form-field">
          <label for="parser-pages">Страниц за прогон (1–50)</label>
          <InputNumber id="parser-pages" v-model="maxPages" :min="1" :max="50" />
        </div>
        <div class="form-field">
          <label>Включён</label>
          <div class="row-actions" style="min-height: 36px">
            <Checkbox v-model="enabled" input-id="parser-enabled" binary />
            <label for="parser-enabled">собирать по расписанию</label>
          </div>
        </div>
      </div>

      <p v-if="error" class="error-text">{{ error }}</p>

      <div v-if="testResult" class="panel test-result">
        <p>
          <strong>Проверка запроса</strong>
          <span class="muted"> · HTTP {{ testResult.status ?? '—' }}</span>
        </p>
        <p>
          Карточек найдено: <strong>{{ testResult.cardsFound }}</strong>
          <span v-if="testResult.blocked" class="run-blocked">
            · Заблокировано: {{ testResult.blockedReason }}
          </span>
          <span v-else-if="testResult.layoutWarning" class="run-blocked">
            · Похоже, hh.ru изменил разметку — карточки не распознаны
          </span>
          <span v-else-if="testResult.isEmptySerp" class="muted">
            · hh.ru вернул пустую выдачу
          </span>
          <span v-else-if="testResult.error" class="error-text"> · {{ testResult.error }}</span>
        </p>
        <ul v-if="testResult.items.length" class="test-items">
          <li v-for="item in testResult.items" :key="item.url">
            <a :href="item.url" target="_blank" rel="noopener noreferrer">{{ item.title }}</a>
            <span class="muted"> — {{ item.company }}</span>
          </li>
        </ul>
        <p class="hint">Запрос: {{ testResult.url }}</p>
      </div>
    </div>

    <template #footer>
      <div class="dialog-footer">
        <Button label="Проверить запрос" severity="secondary" :loading="testing" @click="runTest" />
        <div class="dialog-footer-right">
          <Button label="Отмена" severity="secondary" text @click="emit('update:visible', false)" />
          <Button label="Сохранить" :loading="saving" @click="save" />
        </div>
      </div>
    </template>
  </Dialog>
</template>

<style scoped>
.dialog-footer {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.dialog-footer-right {
  display: flex;
  gap: 8px;
}

.test-result {
  background: #f8fafc;
  font-size: 13px;
}

.test-result p {
  margin: 0 0 6px;
}

.test-items {
  margin: 0 0 8px;
  padding-left: 18px;
}
</style>

