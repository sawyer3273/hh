export const SEARCH_PATH = '/search/vacancy';
export const ITEMS_ON_PAGE = 20;
export const MAX_SEARCH_PERIOD_DAYS = 60;

/**
 * Параметры-следы поисковой подсказки и параметры, которыми управляет сборщик.
 * Их нельзя передавать через extra_params.
 */
export const FORBIDDEN_EXTRA_PARAMS = new Set([
  'from',
  'suggestid',
  'ored_clusters',
  'enable_snippets',
  'salary',
  'text',
  'page',
  'order_by',
  'items_on_page',
  'search_period',
]);

export interface SearchUrlParams {
  host: string;
  text: string;
  extraParams?: Record<string, string> | null;
}

export interface SearchUrlOptions {
  /** Номер страницы, начиная с 0 (так работает hh.ru). */
  page: number;
  searchPeriodDays: number;
  itemsOnPage?: number;
}

/** Собирает итоговый URL выдачи hh.ru. */
export function buildSearchUrl(parser: SearchUrlParams, options: SearchUrlOptions): string {
  const host = parser.host.trim().toLowerCase().replace(/\/+$/, '');
  const url = new URL(`https://${host}${SEARCH_PATH}`);
  const params = url.searchParams;

  params.set('text', parser.text.trim());

  for (const [rawKey, rawValue] of Object.entries(parser.extraParams ?? {})) {
    const key = rawKey.trim();
    const value = String(rawValue ?? '').trim();
    if (!key || !value) continue;
    if (FORBIDDEN_EXTRA_PARAMS.has(key.toLowerCase())) continue;
    params.set(key, value);
  }

  params.set('order_by', 'publication_time');
  params.set('items_on_page', String(options.itemsOnPage ?? ITEMS_ON_PAGE));
  params.set(
    'search_period',
    String(Math.min(MAX_SEARCH_PERIOD_DAYS, Math.max(1, Math.round(options.searchPeriodDays)))),
  );
  params.set('page', String(Math.max(0, Math.round(options.page))));

  return url.toString();
}

export interface SearchPeriodInput {
  lastSuccessAt: string | null;
  initialDays: number;
  now?: Date;
}

/**
 * Сколько дней охватывать поиском: при первом запуске initial_days,
 * дальше — от последнего успешного прогона (минимум 1 день).
 */
export function computeSearchPeriodDays(input: SearchPeriodInput): number {
  const clamp = (days: number) =>
    Math.min(MAX_SEARCH_PERIOD_DAYS, Math.max(1, Math.round(days)));

  if (!input.lastSuccessAt) {
    return clamp(input.initialDays);
  }

  const last = new Date(input.lastSuccessAt).getTime();
  if (!Number.isFinite(last)) {
    return clamp(input.initialDays);
  }

  const now = (input.now ?? new Date()).getTime();
  const diffMs = Math.max(0, now - last);
  const days = Math.ceil(diffMs / 86_400_000);
  return clamp(Math.max(1, days));
}
