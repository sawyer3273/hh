import { and, eq, inArray } from 'drizzle-orm';
import type { Logger } from 'pino';
import { buildSearchUrl, computeSearchPeriodDays, type RunStatus } from '@hh/shared';
import type { AppDb } from '../db/client.js';
import { nowIso } from '../db/client.js';
import { parserVacancies, parsers, runs, vacancies } from '../db/schema.js';
import { BlockedError, type FetchedPage } from './fetcher.js';
import { parseSearchHtml, type ParsedVacancy } from './parser.js';

export type ParserRow = typeof parsers.$inferSelect;

export const BLOCK_BACKOFF_MINUTES = [5, 10, 30, 60] as const;

export interface CollectorOptions {
  db: AppDb;
  fetchPage: (url: string) => Promise<FetchedPage>;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  nextDelayMs?: () => number;
  onNewVacancies?: (info: {
    parser: ParserRow;
    newCount: number;
    found: number;
  }) => void | Promise<void>;
  log: Logger;
}

export interface RunSummary {
  parserId: number;
  parserName: string;
  status: RunStatus | 'skipped';
  found: number;
  newCount: number;
  pagesFetched: number;
  durationMs: number;
  errorText: string | null;
  skippedReason?: string;
}

interface RunContext {
  cache: Map<string, { html: string } | { blocked: BlockedError }>;
  lastRequestAt: number | null;
}

/** Локальные фильтры парсера: стоп-слова по названию/компании и чёрный список работодателей. */
export function isExcluded(
  parser: { excludeWords: string[]; employerBlacklist: string[] },
  card: { title: string; company: string },
): boolean {
  const title = card.title.toLowerCase();
  const company = card.company.toLowerCase();

  for (const word of parser.excludeWords ?? []) {
    const needle = word.trim().toLowerCase();
    if (needle && (title.includes(needle) || company.includes(needle))) return true;
  }
  for (const employer of parser.employerBlacklist ?? []) {
    const needle = employer.trim().toLowerCase();
    if (needle && company.includes(needle)) return true;
  }
  return false;
}

function dedupeCards(cards: ParsedVacancy[]): ParsedVacancy[] {
  const seen = new Set<string>();
  const result: ParsedVacancy[] = [];
  for (const card of cards) {
    if (seen.has(card.id)) continue;
    seen.add(card.id);
    result.push(card);
  }
  return result;
}

export class Collector {
  private readonly db: AppDb;
  private readonly fetchPage: (url: string) => Promise<FetchedPage>;
  private readonly now: () => Date;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly nextDelayMs: () => number;
  private readonly onNewVacancies?: CollectorOptions['onNewVacancies'];
  private readonly log: Logger;
  private running = false;

  constructor(options: CollectorOptions) {
    this.db = options.db;
    this.fetchPage = options.fetchPage;
    this.now = options.now ?? (() => new Date());
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.nextDelayMs = options.nextDelayMs ?? (() => 0);
    this.onNewVacancies = options.onNewVacancies;
    this.log = options.log;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Прогон по всем активным парсерам последовательно. Защита от наложения. */
  async runAll(): Promise<RunSummary[]> {
    if (this.running) {
      this.log.warn('Прогон уже выполняется, новый пропущен');
      return [];
    }
    this.running = true;
    try {
      const list = this.db
        .select()
        .from(parsers)
        .where(eq(parsers.enabled, true))
        .orderBy(parsers.id)
        .all();
      const ctx: RunContext = { cache: new Map(), lastRequestAt: null };
      const summaries: RunSummary[] = [];
      for (const parser of list) {
        summaries.push(await this.runParserWithContext(parser, ctx));
      }
      return summaries;
    } finally {
      this.running = false;
    }
  }

  /** Ручной запуск одного парсера. */
  async runParser(parserId: number): Promise<RunSummary> {
    if (this.running) {
      return {
        parserId,
        parserName: '',
        status: 'skipped',
        found: 0,
        newCount: 0,
        pagesFetched: 0,
        durationMs: 0,
        errorText: null,
        skippedReason: 'busy',
      };
    }
    this.running = true;
    try {
      const parser = this.db.select().from(parsers).where(eq(parsers.id, parserId)).get();
      if (!parser) throw new Error('Парсер не найден');
      return await this.runParserWithContext(parser, { cache: new Map(), lastRequestAt: null });
    } finally {
      this.running = false;
    }
  }
  private async runParserWithContext(
    parser: ParserRow,
    ctx: RunContext,
  ): Promise<RunSummary> {
    const startDate = this.now();
    const blockedUntilMs = parser.blockedUntil ? new Date(parser.blockedUntil).getTime() : 0;
    if (blockedUntilMs > startDate.getTime()) {
      return {
        parserId: parser.id,
        parserName: parser.name,
        status: 'skipped',
        found: 0,
        newCount: 0,
        pagesFetched: 0,
        durationMs: 0,
        errorText: parser.lastError,
        skippedReason: `Заблокировано до ${parser.blockedUntil}`,
      };
    }

    let found = 0;
    let newCount = 0;
    let errorCount = 0;
    let pagesFetched = 0;
    let status: RunStatus = 'ok';
    let errorText: string | null = null;

    const searchPeriodDays = computeSearchPeriodDays({
      lastSuccessAt: parser.lastSuccessAt,
      initialDays: parser.initialDays,
      now: startDate,
    });

    try {
      for (let page = 0; page < parser.maxPages; page++) {
        const url = buildSearchUrl(parser, { page, searchPeriodDays });
        const html = await this.requestHtml(url, ctx);
        pagesFetched += 1;

        const parsed = parseSearchHtml(html);
        if (parsed.blocked) {
          throw new BlockedError(parsed.blockedReason ?? 'Блокировка hh.ru');
        }
        if (parsed.layoutWarning) {
          // За последней страницей hh.ru отдаёт контейнер выдачи с пустым <ol> и без блока
          // «ничего не найдено»: если вакансии уже собраны, это конец выдачи, а не смена вёрстки.
          if (page > 0 && found > 0 && parsed.totalRawCards === 0) break;
          errorCount += 1;
          status = 'error';
          errorText = 'Вёрстка могла измениться: карточки не найдены или без названий/компаний';
          this.log.warn(
            {
              parser: parser.slug,
              url,
              skipped: parsed.skipped,
              missingCompany: parsed.missingCompany,
            },
            'Предупреждение о вёрстке',
          );
          break;
        }

        found += parsed.cards.length;
        if (parsed.cards.length === 0) break;

        const cards = dedupeCards(parsed.cards);
        const knownIds = this.loadKnownIds(
          parser.id,
          cards.map((card) => card.id),
        );
        const allKnown = cards.every((card) => knownIds.has(card.id));
        const fresh = cards.filter(
          (card) => !knownIds.has(card.id) && !isExcluded(parser, card),
        );
        newCount += this.insertVacancies(parser.id, fresh, this.now());

        if (allKnown) break;
        if (parsed.maxPagerPage !== null && parsed.maxPagerPage <= page) break;
      }
    } catch (error) {
      if (error instanceof BlockedError) {
        status = 'blocked';
        errorText = error.message;
      } else {
        status = 'error';
        errorCount += 1;
        errorText = error instanceof Error ? error.message : String(error);
      }
    }

    const endDate = this.now();
    const durationMs = endDate.getTime() - startDate.getTime();
    const startedAt = nowIso(startDate);
    this.finishRun(parser, {
      status,
      errorText,
      found,
      newCount,
      errorCount,
      startedAt,
      durationMs,
      endDate,
    });

    this.log.info(
      { parser: parser.slug, status, found, newCount, pagesFetched, errorText },
      'Прогон парсера завершён',
    );

    if (newCount > 0 && this.onNewVacancies) {
      try {
        await this.onNewVacancies({ parser, newCount, found });
      } catch (error) {
        this.log.warn(
          { err: error instanceof Error ? error.message : String(error) },
          'Ошибка обработчика новых вакансий',
        );
      }
    }

    return {
      parserId: parser.id,
      parserName: parser.name,
      status,
      found,
      newCount,
      pagesFetched,
      durationMs,
      errorText,
    };
  }

  private async requestHtml(url: string, ctx: RunContext): Promise<string> {
    const cached = ctx.cache.get(url);
    if (cached) {
      if ('blocked' in cached) throw cached.blocked;
      return cached.html;
    }

    if (ctx.lastRequestAt !== null) {
      const delay = this.nextDelayMs();
      if (delay > 0) await this.sleep(delay);
    }
    ctx.lastRequestAt = this.now().getTime();

    try {
      const page = await this.fetchPage(url);
      ctx.cache.set(url, { html: page.html });
      return page.html;
    } catch (error) {
      if (error instanceof BlockedError) {
        ctx.cache.set(url, { blocked: error });
      }
      throw error;
    }
  }
  private loadKnownIds(parserId: number, ids: string[]): Set<string> {
    if (ids.length === 0) return new Set();
    const rows = this.db
      .select({ vacancyId: parserVacancies.vacancyId })
      .from(parserVacancies)
      .where(
        and(
          eq(parserVacancies.parserId, parserId),
          inArray(parserVacancies.vacancyId, ids),
        ),
      )
      .all();
    return new Set(rows.map((row) => row.vacancyId));
  }

  private insertVacancies(parserId: number, cards: ParsedVacancy[], date: Date): number {
    if (cards.length === 0) return 0;
    const ts = nowIso(date);
    let inserted = 0;

    this.db.transaction((tx) => {
      for (const card of cards) {
        tx.insert(vacancies)
          .values({
            id: card.id,
            title: card.title,
            company: card.company,
            url: card.url,
            city: card.city,
            experience: card.experience,
            remote: card.remote,
            salaryText: card.salaryText,
            firstSeenAt: ts,
            updatedAt: ts,
          })
          .onConflictDoUpdate({
            target: vacancies.id,
            set: {
              title: card.title,
              company: card.company,
              url: card.url,
              city: card.city,
              experience: card.experience,
              remote: card.remote,
              salaryText: card.salaryText,
              updatedAt: ts,
            },
          })
          .run();

        // Статус и заметку сборщик не трогает: при конфликте ничего не меняем.
        const result = tx
          .insert(parserVacancies)
          .values({
            parserId,
            vacancyId: card.id,
            status: 'new',
            note: '',
            isSeen: false,
            createdAt: ts,
          })
          .onConflictDoNothing()
          .run();
        if (result.changes > 0) inserted += 1;
      }
    });

    return inserted;
  }

  private finishRun(
    parser: ParserRow,
    info: {
      status: RunStatus;
      errorText: string | null;
      found: number;
      newCount: number;
      errorCount: number;
      startedAt: string;
      durationMs: number;
      endDate: Date;
    },
  ): void {
    const ts = nowIso(info.endDate);

    if (info.status === 'blocked') {
      const blockCount = parser.blockCount + 1;
      const delayMinutes =
        BLOCK_BACKOFF_MINUTES[Math.min(blockCount - 1, BLOCK_BACKOFF_MINUTES.length - 1)] ?? 60;
      const blockedUntil = nowIso(new Date(info.endDate.getTime() + delayMinutes * 60_000));
      this.db
        .update(parsers)
        .set({
          lastRunAt: ts,
          blockedUntil,
          blockCount,
          lastStatus: 'blocked',
          lastError: info.errorText,
          updatedAt: ts,
        })
        .where(eq(parsers.id, parser.id))
        .run();
      this.log.warn(
        { parser: parser.slug, delayMinutes, reason: info.errorText },
        'Парсер заблокирован, включена пауза',
      );
    } else if (info.status === 'ok') {
      this.db
        .update(parsers)
        .set({
          lastRunAt: ts,
          lastSuccessAt: ts,
          blockedUntil: null,
          blockCount: 0,
          lastStatus: 'ok',
          lastError: null,
          updatedAt: ts,
        })
        .where(eq(parsers.id, parser.id))
        .run();
    } else {
      this.db
        .update(parsers)
        .set({
          lastRunAt: ts,
          lastStatus: 'error',
          lastError: info.errorText,
          updatedAt: ts,
        })
        .where(eq(parsers.id, parser.id))
        .run();
    }

    this.db
      .insert(runs)
      .values({
        parserId: parser.id,
        startedAt: info.startedAt,
        durationMs: info.durationMs,
        found: info.found,
        newCount: info.newCount,
        errorCount: info.errorCount,
        status: info.status,
        errorText: info.errorText,
      })
      .run();
  }
}
