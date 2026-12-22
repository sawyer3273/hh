import { buildSearchUrl, type ParserTestInput } from '@hh/shared';
import { BlockedError, type FetchedPage } from './fetcher.js';
import { parseSearchHtml } from './parser.js';

export interface TestParserResult {
  url: string;
  status: number | null;
  cardsFound: number;
  blocked: boolean;
  blockedReason: string | null;
  layoutWarning: boolean;
  isEmptySerp: boolean;
  items: { title: string; company: string; url: string }[];
  error: string | null;
}

/** Разовая проверка запроса без сохранения в БД и без записи статусов. */
export async function testParser(
  fetchPage: (url: string) => Promise<FetchedPage>,
  input: ParserTestInput,
): Promise<TestParserResult> {
  const url = buildSearchUrl(input, { page: 0, searchPeriodDays: input.initialDays });

  try {
    const page = await fetchPage(url);
    const parsed = parseSearchHtml(page.html);
    return {
      url,
      status: page.status,
      cardsFound: parsed.cards.length,
      blocked: parsed.blocked,
      blockedReason: parsed.blockedReason,
      layoutWarning: parsed.layoutWarning,
      isEmptySerp: parsed.isEmptySerp,
      items: parsed.cards.slice(0, 10).map((card) => ({
        title: card.title,
        company: card.company,
        url: card.url,
      })),
      error: null,
    };
  } catch (error) {
    if (error instanceof BlockedError) {
      return {
        url,
        status: error.status ?? null,
        cardsFound: 0,
        blocked: true,
        blockedReason: error.message,
        layoutWarning: false,
        isEmptySerp: false,
        items: [],
        error: null,
      };
    }
    return {
      url,
      status: null,
      cardsFound: 0,
      blocked: false,
      blockedReason: null,
      layoutWarning: false,
      isEmptySerp: false,
      items: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
