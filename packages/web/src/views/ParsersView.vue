<script setup lang="ts">
import { onMounted, ref } from 'vue';
import Button from 'primevue/button';
import { errorMessage } from '../api';
import { formatDateTime } from '../datetime';
import { useParsersStore } from '../stores/parsers';
import type { ParserWithStats } from '../types';
import ParserFormDialog from '../components/ParserFormDialog.vue';

const store = useParsersStore();

const dialogVisible = ref(false);
const editing = ref<ParserWithStats | null>(null);
const error = ref('');
const notice = ref('');
const busyId = ref<number | null>(null);

onMounted(async () => {
  try {
    await store.load();
  } catch (err) {
    error.value = errorMessage(err);
  }
});

function openCreate(): void {
  editing.value = null;
  dialogVisible.value = true;
}

function openEdit(parser: ParserWithStats): void {
  editing.value = parser;
  dialogVisible.value = true;
}

async function toggle(parser: ParserWithStats): Promise<void> {
  error.value = '';
  busyId.value = parser.id;
  try {
    await store.toggleEnabled(parser);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busyId.value = null;
  }
}

async function runNow(parser: ParserWithStats): Promise<void> {
  error.value = '';
  notice.value = '';
  busyId.value = parser.id;
  try {
    const result = await store.runNow(parser.id);
    notice.value = describeRun(parser.name, result);
    await store.load();
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busyId.value = null;
  }
}

function describeRun(name: string, result: {
  status: string;
  found: number;
  newCount: number;
  errorText: string | null;
}): string {
  if (result.status === 'blocked') {
    return `${name}: hh.ru ограничил доступ. ${result.errorText ?? ''}`.trim();
  }
  if (result.status === 'error') {
    return `${name}: ошибка сбора. ${result.errorText ?? ''}`.trim();
  }
  return `${name}: найдено ${result.found}, новых ${result.newCount}`;
}

async function duplicate(parser: ParserWithStats): Promise<void> {
  error.value = '';
  busyId.value = parser.id;
  try {
    await store.duplicate(parser.id);
    await store.load();
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busyId.value = null;
  }
}

async function remove(parser: ParserWithStats): Promise<void> {
  const confirmed = window.confirm(
    `Удалить парсер «${parser.name}»? Его статусы и заметки будут потеряны. Сами вакансии останутся.`,
  );
  if (!confirmed) return;
  error.value = '';
  busyId.value = parser.id;
  try {
    await store.remove(parser.id);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busyId.value = null;
  }
}

async function onSaved(): Promise<void> {
  try {
    await store.load();
  } catch (err) {
    error.value = errorMessage(err);
  }
}
</script>

<template>
  <div class="page">
    <div class="head-row">
      <h1 class="page-title">Парсеры</h1>
      <Button label="Новый парсер" icon="pi pi-plus" @click="openCreate" />
    </div>

    <p class="muted status-line">
      <span v-if="store.collectionRunning">Идёт сбор вакансий…</span>
      <span v-else>
        Следующий сбор: {{ store.nextCollectionAt ? formatDateTime(store.nextCollectionAt) : '—' }}
      </span>
    </p>

    <p v-if="error" class="error-text">{{ error }}</p>
    <p v-if="notice" class="notice">{{ notice }}</p>

    <div class="panel table-panel">
      <table class="parsers-table">
        <thead>
          <tr>
            <th>Парсер</th>
            <th>Запрос</th>
            <th>Статусы</th>
            <th>Последний прогон</th>
            <th>Вкл.</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="parser in store.items" :key="parser.id">
            <td>
              <RouterLink class="parser-name" :to="`/p/${parser.slug}`">{{ parser.name }}</RouterLink>
              <div class="hint">/p/{{ parser.slug }} · {{ parser.host }}</div>
            </td>
            <td>
              <div>{{ parser.text }}</div>
              <div class="hint">
                <span v-if="Object.keys(parser.extraParams).length">
                  {{ Object.entries(parser.extraParams).map(([k, v]) => `${k}=${v}`).join(', ') }}
                </span>
              </div>
            </td>
            <td>
              <RouterLink :to="`/p/${parser.slug}?status=new`" class="new-count">
                {{ parser.stats.newCount }}
              </RouterLink>
              <span class="muted"> новых / {{ parser.stats.total }} всего</span>
            </td>
            <td>
              <div>{{ formatDateTime(parser.lastSuccessAt ?? parser.lastRunAt) }}</div>
              <div class="hint">
                <span v-if="parser.lastStatus === 'ok'" class="run-ok">ok</span>
                <span v-else-if="parser.lastStatus === 'blocked'" class="run-blocked">заблокирован</span>
                <span v-else-if="parser.lastStatus === 'error'" class="run-error">ошибка</span>
                <span v-else>ещё не запускался</span>
                <span v-if="parser.lastError" class="run-error"> · {{ parser.lastError }}</span>
              </div>
            </td>
            <td>
              <Button
                :label="parser.enabled ? 'Да' : 'Нет'"
                :severity="parser.enabled ? 'success' : 'secondary'"
                size="small"
                :loading="busyId === parser.id"
                @click="toggle(parser)"
              />
            </td>
            <td>
              <div class="row-actions">
                <Button label="Запустить" size="small" @click="runNow(parser)" />
                <Button label="Изменить" size="small" severity="secondary" @click="openEdit(parser)" />
                <Button label="Копия" size="small" severity="secondary" text @click="duplicate(parser)" />
                <Button label="Удалить" size="small" severity="danger" text @click="remove(parser)" />
              </div>
            </td>
          </tr>
          <tr v-if="!store.items.length && store.loaded">
            <td colspan="6" class="muted empty-row">Парсеров пока нет — создайте первый.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <ParserFormDialog v-model:visible="dialogVisible" :parser="editing" @saved="onSaved" />
  </div>
</template>

<style scoped>
.head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.head-row .page-title {
  margin-bottom: 0;
}

.status-line {
  margin: 8px 0 16px;
}

.notice {
  background: #eef6ff;
  border: 1px solid #bfdbfe;
  color: #1e40af;
  border-radius: 8px;
  padding: 8px 12px;
}

.table-panel {
  padding: 0;
  overflow-x: auto;
}

.parsers-table {
  width: 100%;
  border-collapse: collapse;
}

.parsers-table th,
.parsers-table td {
  padding: 12px 14px;
  border-bottom: 1px solid var(--hh-border);
  text-align: left;
  vertical-align: top;
}

.parsers-table th {
  font-size: 12px;
  font-weight: 600;
  color: var(--hh-muted);
  white-space: nowrap;
}

.parsers-table tr:last-child td {
  border-bottom: none;
}

.parser-name {
  font-weight: 600;
}

.new-count {
  font-weight: 700;
}

.empty-row {
  text-align: center;
}
</style>

