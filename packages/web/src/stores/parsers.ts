import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { ParserInput } from '@hh/shared';
import { api } from '../api';
import type { ParserWithStats, ParsersResponse, RunSummary, TestParserResult } from '../types';

export const useParsersStore = defineStore('parsers', () => {
  const items = ref<ParserWithStats[]>([]);
  const collectionRunning = ref(false);
  const nextCollectionAt = ref<string | null>(null);
  const loading = ref(false);
  const loaded = ref(false);

  const enabledCount = computed(() => items.value.filter((item) => item.enabled).length);

  async function load(): Promise<void> {
    loading.value = true;
    try {
      const response = await api.get<ParsersResponse>('/api/parsers');
      items.value = response.items;
      collectionRunning.value = response.collectionRunning;
      nextCollectionAt.value = response.nextCollectionAt;
      loaded.value = true;
    } finally {
      loading.value = false;
    }
  }

  function replaceItem(item: ParserWithStats): void {
    const index = items.value.findIndex((existing) => existing.id === item.id);
    if (index === -1) items.value.push(item);
    else items.value.splice(index, 1, item);
  }

  async function create(input: ParserInput): Promise<ParserWithStats> {
    const response = await api.post<{ item: ParserWithStats }>('/api/parsers', input);
    items.value.push(response.item);
    return response.item;
  }

  async function update(id: number, input: ParserInput): Promise<ParserWithStats> {
    const response = await api.put<{ item: ParserWithStats }>(`/api/parsers/${id}`, input);
    replaceItem(response.item);
    return response.item;
  }

  async function duplicate(id: number): Promise<ParserWithStats> {
    const response = await api.post<{ item: ParserWithStats }>(`/api/parsers/${id}/duplicate`);
    items.value.push(response.item);
    return response.item;
  }

  async function remove(id: number): Promise<void> {
    await api.del<{ ok: true }>(`/api/parsers/${id}`);
    items.value = items.value.filter((item) => item.id !== id);
  }

  async function toggleEnabled(parser: ParserWithStats): Promise<void> {
    const response = await api.patch<{ item: ParserWithStats }>(
      `/api/parsers/${parser.id}/enabled`,
      { enabled: !parser.enabled },
    );
    replaceItem(response.item);
  }

  async function runNow(id: number): Promise<RunSummary> {
    const response = await api.post<{ result: RunSummary }>(`/api/parsers/${id}/run`);
    return response.result;
  }

  async function test(input: ParserTestSource): Promise<TestParserResult> {
    const response = await api.post<{ result: TestParserResult }>('/api/parsers/test', {
      host: input.host,
      text: input.text,
      extraParams: input.extraParams,
      initialDays: input.initialDays,
    });
    return response.result;
  }

  return {
    items,
    collectionRunning,
    nextCollectionAt,
    loading,
    loaded,
    enabledCount,
    load,
    create,
    update,
    duplicate,
    remove,
    toggleEnabled,
    runNow,
    test,
  };
});

export interface ParserTestSource {
  host: string;
  text: string;
  extraParams: Record<string, string>;
  initialDays: number;
}
