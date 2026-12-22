<script setup lang="ts">
import { onMounted, ref } from 'vue';
import Button from 'primevue/button';
import Select from 'primevue/select';
import { api, errorMessage } from '../api';
import { formatDateTime } from '../datetime';
import { useParsersStore } from '../stores/parsers';
import type { RunItem } from '../types';

const parsersStore = useParsersStore();
const items = ref<RunItem[]>([]);
const loading = ref(false);
const error = ref('');
const parserFilter = ref<number | null>(null);
const limit = ref(100);

const limitOptions = [50, 100, 200, 500].map((value) => ({ label: `Последние ${value}`, value }));

async function load(): Promise<void> {
  error.value = '';
  loading.value = true;
  try {
    const params = new URLSearchParams();
    params.set('limit', String(limit.value));
    if (parserFilter.value !== null) params.set('parserId', String(parserFilter.value));
    const response = await api.get<{ items: RunItem[] }>(`/api/runs?${params.toString()}`);
    items.value = response.items;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  try {
    await parsersStore.load();
  } catch {
    // фильтр по парсеру просто останется пустым
  }
  await load();
});

function parserOptions(): { label: string; value: number | null }[] {
  return [
    { label: 'Все парсеры', value: null },
    ...parsersStore.items.map((parser) => ({ label: parser.name, value: parser.id as number | null })),
  ];
}

function statusLabel(status: string): string {
  if (status === 'ok') return 'ok';
  if (status === 'blocked') return 'блокировка';
  if (status === 'error') return 'ошибка';
  return status;
}
</script>

<template>
  <div class="page">
    <h1 class="page-title">История запусков</h1>

    <div class="panel filters">
      <div class="toolbar" style="margin-bottom: 0">
        <div class="field">
          <label for="runs-parser">Парсер</label>
          <Select
            v-model="parserFilter"
            input-id="runs-parser"
            :options="parserOptions()"
            option-label="label"
            option-value="value"
            @update:model-value="load"
          />
        </div>
        <div class="field">
          <label for="runs-limit">Сколько показать</label>
          <Select
            v-model="limit"
            input-id="runs-limit"
            :options="limitOptions"
            option-label="label"
            option-value="value"
            @update:model-value="load"
          />
        </div>
        <Button label="Обновить" severity="secondary" :loading="loading" @click="load" />
      </div>
    </div>

    <p v-if="error" class="error-text">{{ error }}</p>

    <div class="panel table-panel">
      <table class="runs-table">
        <thead>
          <tr>
            <th>Начало (МСК)</th>
            <th>Парсер</th>
            <th>Статус</th>
            <th>Найдено</th>
            <th>Новых</th>
            <th>Ошибок</th>
            <th>Длительность</th>
            <th>Ошибка</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="run in items" :key="run.id">
            <td class="nowrap">{{ formatDateTime(run.startedAt) }}</td>
            <td>
              <RouterLink :to="`/p/${run.parserSlug}`">{{ run.parserName }}</RouterLink>
            </td>
            <td>
              <span
                :class="{
                  'run-ok': run.status === 'ok',
                  'run-error': run.status === 'error',
                  'run-blocked': run.status === 'blocked',
                }"
              >
                {{ statusLabel(run.status) }}
              </span>
            </td>
            <td>{{ run.found }}</td>
            <td>{{ run.newCount }}</td>
            <td>{{ run.errorCount }}</td>
            <td class="nowrap">{{ run.durationMs !== null ? `${run.durationMs} мс` : '—' }}</td>
            <td class="error-text">{{ run.errorText ?? '' }}</td>
          </tr>
          <tr v-if="!items.length && !loading">
            <td colspan="8" class="muted empty-cell">Запусков пока не было</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.filters {
  margin-bottom: 12px;
  padding: 12px 16px;
}

.table-panel {
  padding: 0;
  overflow-x: auto;
}

.runs-table {
  width: 100%;
  border-collapse: collapse;
}

.runs-table th,
.runs-table td {
  padding: 8px 12px;
  border-bottom: 1px solid var(--hh-border);
  text-align: left;
  vertical-align: top;
  font-size: 13px;
}

.runs-table th {
  font-size: 12px;
  font-weight: 600;
  color: var(--hh-muted);
  white-space: nowrap;
}

.runs-table tr:last-child td {
  border-bottom: none;
}

.nowrap {
  white-space: nowrap;
}

.empty-cell {
  text-align: center !important;
  padding: 20px !important;
}
</style>
