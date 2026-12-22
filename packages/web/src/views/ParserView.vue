<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Button from 'primevue/button';
import Checkbox from 'primevue/checkbox';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import { STATUS_LABELS, VACANCY_STATUSES, type VacancySort, type VacancyStatus } from '@hh/shared';
import { api, errorMessage } from '../api';
import { dateEndIso, dateStartIso, formatDateTime, formatDateTimeShort } from '../datetime';
import { useParsersStore } from '../stores/parsers';
import type { ParserWithStats, VacancyItem, VacancyListResult } from '../types';
import ParserFormDialog from '../components/ParserFormDialog.vue';

const route = useRoute();
const router = useRouter();
const parsersStore = useParsersStore();

const slug = computed(() => String(route.params.slug ?? ''));
const parser = ref<ParserWithStats | null>(null);
const loading = ref(false);
const notFound = ref(false);
const error = ref('');
const notice = ref('');
const dialogVisible = ref(false);
const running = ref(false);

const list = ref<VacancyListResult | null>(null);
const page = ref(1);
const pageSize = 50;

const q = ref('');
const statuses = ref<VacancyStatus[]>([]);
const sort = ref<VacancySort>('date_desc');
const hideIgnored = ref<boolean>(false);
const dateFrom = ref('');
const dateTo = ref('');

const statusOptions = VACANCY_STATUSES.map((status) => ({
  label: STATUS_LABELS[status],
  value: status,
}));

// Select из PrimeVue ждёт изменяемый массив, а VACANCY_STATUSES — readonly кортеж.
const vacancyStatuses: VacancyStatus[] = [...VACANCY_STATUSES];

const sortOptions: { label: string; value: VacancySort }[] = [
  { label: 'Сначала новые', value: 'date_desc' },
  { label: 'Сначала старые', value: 'date_asc' },
  { label: 'По названию А→Я', value: 'title_asc' },
  { label: 'По названию Я→А', value: 'title_desc' },
];

const totalPages = computed(() => {
  const total = list.value?.total ?? 0;
  return Math.max(1, Math.ceil(total / pageSize));
});

const counts = computed(() => list.value?.counts.counts ?? null);

function buildQuery(): string {
  const params = new URLSearchParams();
  params.set('page', String(page.value));
  params.set('pageSize', String(pageSize));
  params.set('sort', sort.value);
  if (statuses.value.length) params.set('status', statuses.value.join(','));
  if (q.value.trim()) params.set('q', q.value.trim());
  if (hideIgnored.value) params.set('hideIgnored', '1');
  const from = dateStartIso(dateFrom.value);
  const to = dateEndIso(dateTo.value);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return params.toString();
}

async function loadVacancies(): Promise<void> {
  if (!parser.value) return;
  error.value = '';
  loading.value = true;
  try {
    list.value = await api.get<VacancyListResult>(
      `/api/parsers/${parser.value.id}/vacancies?${buildQuery()}`,
    );
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

async function resolveParser(): Promise<void> {
  notFound.value = false;
  error.value = '';
  parser.value = null;
  list.value = null;
  loading.value = true;
  try {
    const response = await api.get<
      { kind: 'parser'; item: ParserWithStats } | { kind: 'redirect'; slug: string }
    >(`/api/slugs/${encodeURIComponent(slug.value)}`);
    if (response.kind === 'redirect') {
      await router.replace({ name: 'parser', params: { slug: response.slug }, query: route.query });
      return;
    }
    parser.value = response.item;
    await loadVacancies();
  } catch (err) {
    notFound.value = true;
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

watch(slug, () => void resolveParser());

watch([statuses, sort, hideIgnored, dateFrom, dateTo], () => {
  page.value = 1;
  void loadVacancies();
});

let searchTimer: ReturnType<typeof setTimeout> | null = null;
watch(q, () => {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    page.value = 1;
    void loadVacancies();
  }, 300);
});

onMounted(() => void resolveParser());

const noteDrafts = ref<Record<string, string>>({});

function noteOf(item: VacancyItem): string {
  return noteDrafts.value[item.vacancyId] ?? item.note;
}

function setNoteDraft(vacancyId: string, value: string): void {
  noteDrafts.value = { ...noteDrafts.value, [vacancyId]: value };
}

async function patchVacancy(
  item: VacancyItem,
  update: { status?: VacancyStatus; note?: string },
): Promise<void> {
  if (!parser.value) return;
  error.value = '';
  try {
    await api.patch<{ item: VacancyItem }>(
      `/api/parsers/${parser.value.id}/vacancies/${encodeURIComponent(item.vacancyId)}`,
      update,
    );
    if (update.note !== undefined) {
      const drafts = { ...noteDrafts.value };
      delete drafts[item.vacancyId];
      noteDrafts.value = drafts;
    }
    await loadVacancies();
  } catch (err) {
    error.value = errorMessage(err);
  }
}

function changeStatus(item: VacancyItem, status: VacancyStatus): void {
  if (status === item.status) return;
  void patchVacancy(item, { status });
}

function saveNote(item: VacancyItem): void {
  const draft = noteDrafts.value[item.vacancyId];
  if (draft === undefined) return;
  if (draft === item.note) {
    const drafts = { ...noteDrafts.value };
    delete drafts[item.vacancyId];
    noteDrafts.value = drafts;
    return;
  }
  void patchVacancy(item, { note: draft });
}

function toggleCountFilter(status: VacancyStatus): void {
  statuses.value = statuses.value.includes(status)
    ? statuses.value.filter((item) => item !== status)
    : [...statuses.value, status];
}

function resetFilters(): void {
  q.value = '';
  statuses.value = [];
  sort.value = 'date_desc';
  hideIgnored.value = false;
  dateFrom.value = '';
  dateTo.value = '';
  page.value = 1;
  void loadVacancies();
}

function goPage(next: number): void {
  page.value = Math.min(Math.max(1, next), totalPages.value);
  void loadVacancies();
}

async function runNow(): Promise<void> {
  if (!parser.value) return;
  error.value = '';
  notice.value = '';
  running.value = true;
  try {
    const response = await api.post<{
      result: { status: string; found: number; newCount: number; errorText: string | null };
    }>(`/api/parsers/${parser.value.id}/run`);
    const result = response.result;
    notice.value =
      result.status === 'ok'
        ? `Сбор завершён: найдено ${result.found}, новых ${result.newCount}`
        : `Сбор: ${result.status}. ${result.errorText ?? ''}`.trim();
    await resolveParser();
    await parsersStore.load();
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    running.value = false;
  }
}

async function onParserSaved(): Promise<void> {
  await resolveParser();
  try {
    await parsersStore.load();
  } catch {
    // список парсеров обновится при следующем заходе на главную
  }
}

function statusLabel(value: VacancyStatus): string {
  return STATUS_LABELS[value];
}
</script>

<template>
  <div class="page">
    <p class="back-link"><RouterLink to="/">← Все парсеры</RouterLink></p>

    <div v-if="notFound" class="panel">
      <p class="error-text">{{ error || 'Парсер не найден' }}</p>
    </div>

    <template v-else-if="parser">
      <div class="head-row">
        <div>
          <h1 class="page-title">{{ parser.name }}</h1>
          <div class="hint">
            {{ parser.host }} · запрос «{{ parser.text }}» · последний сбор
            {{ formatDateTime(parser.lastRunAt) }}
            <span v-if="!parser.enabled" class="run-blocked"> · выключен</span>
          </div>
        </div>
        <div class="row-actions">
          <Button label="Запустить сбор" :loading="running" @click="runNow" />
          <Button label="Изменить" severity="secondary" @click="dialogVisible = true" />
        </div>
      </div>

      <p v-if="error" class="error-text">{{ error }}</p>
      <p v-if="notice" class="notice">{{ notice }}</p>

      <div v-if="counts" class="counts-row">
        <button
          v-for="status in VACANCY_STATUSES"
          :key="status"
          type="button"
          class="count-chip"
          :class="[`status-${status}`, { active: statuses.includes(status) }]"
          @click="toggleCountFilter(status)"
        >
          {{ STATUS_LABELS[status] }}: {{ counts[status] }}
        </button>
      </div>

      <div class="panel filters-panel">
        <div class="toolbar">
          <div class="field">
            <label for="vac-q">Поиск по названию/компании</label>
            <InputText id="vac-q" v-model="q" placeholder="например, Vue" />
          </div>
          <div class="field">
            <label for="vac-status">Статусы</label>
            <Select
              v-model="statuses"
              input-id="vac-status"
              :options="statusOptions"
              option-label="label"
              option-value="value"
              multiple
              display="chip"
              placeholder="Все"
            />
          </div>
          <div class="field">
            <label for="vac-sort">Сортировка</label>
            <Select
              v-model="sort"
              input-id="vac-sort"
              :options="sortOptions"
              option-label="label"
              option-value="value"
            />
          </div>
          <div class="field">
            <label for="vac-from">Добавлены с</label>
            <input id="vac-from" v-model="dateFrom" type="date" class="date-input" />
          </div>
          <div class="field">
            <label for="vac-to">по</label>
            <input id="vac-to" v-model="dateTo" type="date" class="date-input" />
          </div>
          <div class="field">
            <div class="row-actions">
              <Checkbox v-model="hideIgnored" input-id="vac-hide" binary />
              <label for="vac-hide">Скрыть «Неинтересно» и «Отказ»</label>
            </div>
          </div>
          <Button label="Сбросить" severity="secondary" text @click="resetFilters" />
        </div>
      </div>

      <div class="panel table-panel">
        <table class="vacancies-table">
          <thead>
            <tr>
              <th>Вакансия</th>
              <th>Зарплата</th>
              <th>Добавлена</th>
              <th>Статус</th>
              <th>Заметка</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="item in list?.items ?? []"
              :key="item.vacancyId"
              :class="{ unseen: !item.isSeen }"
            >
              <td>
                <a :href="item.url" target="_blank" rel="noopener noreferrer" class="vac-title">
                  {{ item.title }}
                </a>
                <div class="hint">
                  {{ item.company }}
                  <span v-if="item.city"> · {{ item.city }}</span>
                  <span v-if="item.remote"> · удалённо</span>
                  <span v-if="item.experience"> · {{ item.experience }}</span>
                </div>
              </td>
              <td class="nowrap">{{ item.salaryText ?? '—' }}</td>
              <td class="nowrap" :title="formatDateTime(item.createdAt)">
                {{ formatDateTimeShort(item.createdAt) }}
              </td>
              <td>
                <Select
                  :model-value="item.status"
                  :options="vacancyStatuses"
                  :option-label="statusLabel"
                  size="small"
                  class="status-select"
                  @update:model-value="(value: VacancyStatus) => changeStatus(item, value)"
                />
              </td>
              <td>
                <InputText
                  :model-value="noteOf(item)"
                  placeholder="заметка"
                  size="small"
                  class="note-input"
                  @update:model-value="(value: string | undefined) => setNoteDraft(item.vacancyId, value ?? '')"
                  @blur="saveNote(item)"
                />
              </td>
            </tr>
            <tr v-if="!loading && list && list.items.length === 0">
              <td colspan="5" class="muted empty-cell">Вакансий не найдено</td>
            </tr>
            <tr v-if="loading && !list">
              <td colspan="5" class="muted empty-cell">Загрузка…</td>
            </tr>
          </tbody>
        </table>

        <div v-if="list" class="pager">
          <span class="muted">
            Всего: {{ list.total }} · страница {{ list.page }} из {{ totalPages }}
          </span>
          <div class="row-actions">
            <Button
              label="← Назад"
              size="small"
              severity="secondary"
              :disabled="page <= 1"
              @click="goPage(page - 1)"
            />
            <Button
              label="Вперёд →"
              size="small"
              severity="secondary"
              :disabled="page >= totalPages"
              @click="goPage(page + 1)"
            />
          </div>
        </div>
      </div>

      <ParserFormDialog v-model:visible="dialogVisible" :parser="parser" @saved="onParserSaved" />
    </template>

    <p v-else-if="loading" class="muted">Загрузка…</p>
  </div>
</template>

<style scoped>
.back-link {
  margin: 0 0 10px;
  font-size: 13px;
}

.head-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 12px;
}

.head-row .page-title {
  margin-bottom: 2px;
}

.notice {
  background: #eef6ff;
  border: 1px solid #bfdbfe;
  color: #1e40af;
  border-radius: 8px;
  padding: 8px 12px;
}

.counts-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.count-chip {
  border: 1px solid transparent;
  border-radius: 999px;
  padding: 4px 12px;
  font-size: 12px;
  cursor: pointer;
  font-family: inherit;
}

.count-chip.active {
  border-color: #2563eb;
}

.filters-panel {
  margin-bottom: 12px;
  padding: 12px 16px;
}

.filters-panel .toolbar {
  margin-bottom: 0;
  align-items: flex-end;
}

.date-input {
  height: 36px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 0 8px;
  font-family: inherit;
  font-size: 13px;
  color: var(--hh-text);
  background: #fff;
}

.table-panel {
  padding: 0;
  overflow-x: auto;
}

.vacancies-table {
  width: 100%;
  border-collapse: collapse;
}

.vacancies-table th,
.vacancies-table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--hh-border);
  text-align: left;
  vertical-align: top;
}

.vacancies-table th {
  font-size: 12px;
  font-weight: 600;
  color: var(--hh-muted);
  white-space: nowrap;
}

.vacancies-table tr:last-child td {
  border-bottom: none;
}

.vacancies-table tr.unseen td:first-child {
  border-left: 3px solid #2563eb;
}

.vac-title {
  font-weight: 600;
}

.nowrap {
  white-space: nowrap;
}

.status-select {
  min-width: 170px;
}

.note-input {
  width: 100%;
  min-width: 160px;
}

.empty-cell {
  text-align: center !important;
  padding: 20px !important;
}

.pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-top: 1px solid var(--hh-border);
}
</style>



