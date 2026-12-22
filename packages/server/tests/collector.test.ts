import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { DbHandle } from '../src/db/client.js';
import { parserVacancies, parsers, runs } from '../src/db/schema.js';
import { Collector, isExcluded } from '../src/services/collector.js';
import { BlockedError, type FetchedPage } from '../src/services/fetcher.js';
import { createParser } from '../src/services/parsers.js';
import {
  getParserVacancy,
  listParserVacancies,
  updateParserVacancy,
} from '../src/services/vacancies.js';
import {
  cardHtml,
  createTestDb,
  makeParserInput,
  readFixture,
  serpHtml,
  silentLog,
} from './helpers.js';

function page(html: string): FetchedPage {
  return {
    url: 'https://krasnodar.hh.ru/search/vacancy',
    finalUrl: 'https://krasnodar.hh.ru/search/vacancy',
    status: 200,
    html,
  };
}

function makeFetch(htmlByPage?: Record<string, string>) {
  const calls: string[] = [];
  const fetchPage = async (url: string): Promise<FetchedPage> => {
    calls.push(url);
    if (!htmlByPage) return page(serpHtml([]));
    const pageNumber = new URL(url).searchParams.get('page') ?? '0';
    return page(htmlByPage[pageNumber] ?? serpHtml([]));
  };
  return { fetchPage, calls };
}

describe('isExcluded', () => {
  const parser = { excludeWords: ['1С', 'стажёр'], employerBlacklist: ['Рога'] };

  it('отсекает по стоп-словам в названии и компании', () => {
    expect(isExcluded(parser, { title: 'Разработчик 1С', company: 'ООО Вектор' })).toBe(true);
    expect(isExcluded(parser, { title: 'Разработчик', company: 'Стажёр-центр' })).toBe(true);
  });

  it('отсекает по чёрному списку работодателей', () => {
    expect(isExcluded(parser, { title: 'Разработчик', company: 'Рога и копыта' })).toBe(true);
  });

  it('пропускает подходящие вакансии', () => {
    expect(isExcluded(parser, { title: 'Vue-разработчик', company: 'ООО Вектор' })).toBe(false);
  });

  it('пустые фильтры ничего не отсекают', () => {
    expect(
      isExcluded({ excludeWords: [], employerBlacklist: [] }, { title: '1С', company: 'Рога' }),
    ).toBe(false);
  });
});

describe('Collector', () => {
  let handle: DbHandle;

  beforeEach(() => {
    handle = createTestDb();
  });

  afterEach(() => {
    handle.close();
  });

  function createCollector(
    fetchPage: (url: string) => Promise<FetchedPage>,
    now?: () => Date,
    extra: Partial<ConstructorParameters<typeof Collector>[0]> = {},
  ): Collector {
    return new Collector({
      db: handle.db,
      fetchPage,
      now,
      sleep: async () => {},
      nextDelayMs: () => 0,
      log: silentLog,
      ...extra,
    });
  }

  it('первый прогон сохраняет вакансии со статусом new и пишет run', async () => {
    const parser = createParser(handle.db, makeParserInput());
    const { fetchPage, calls } = makeFetch({
      '0': serpHtml([cardHtml({ id: '1001' }), cardHtml({ id: '1002' })]),
    });

    const summaries = await createCollector(fetchPage).runAll();

    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ status: 'ok', found: 2, newCount: 2, pagesFetched: 2 });
    // вторая страница пустая — на ней цикл и останавливается
    expect(calls).toHaveLength(2);

    const list = listParserVacancies(handle.db, parser.id, { page: 1, pageSize: 50 });
    expect(list.total).toBe(2);
    expect(list.counts.counts.new).toBe(2);
    expect(list.items.every((item) => item.status === 'new' && item.note === '')).toBe(true);

    const parserRow = handle.db.select().from(parsers).where(eq(parsers.id, parser.id)).get();
    expect(parserRow?.lastStatus).toBe('ok');
    expect(parserRow?.lastSuccessAt).not.toBeNull();

    const runRows = handle.db.select().from(runs).all();
    expect(runRows).toHaveLength(1);
    expect(runRows[0]).toMatchObject({ status: 'ok', found: 2, newCount: 2 });
  });

  it('пустой контейнер за последней страницей не считается сменой вёрстки', async () => {
    createParser(handle.db, makeParserInput());
    const { fetchPage, calls } = makeFetch({
      '0': serpHtml([cardHtml({ id: '1001' })]),
      // hh.ru за последней страницей отдаёт пустой список без блока «ничего не найдено»;
      // ответ большой (как реальная страница), поэтому паддинг сверх MIN_HTML_SIZE
      '1': `${serpHtml([], { emptyBlock: false })}<!--${'x'.repeat(20_000)}-->`,
    });

    const summaries = await createCollector(fetchPage).runAll();

    expect(summaries[0]).toMatchObject({
      status: 'ok',
      found: 1,
      newCount: 1,
      pagesFetched: 2,
      errorText: null,
    });
    expect(calls).toHaveLength(2);
  });

  it('повторный сбор не дублирует вакансии и останавливается на известных', async () => {
    const parser = createParser(handle.db, makeParserInput());
    const html = serpHtml([cardHtml({ id: '1001' }), cardHtml({ id: '1002' })]);
    await createCollector(makeFetch({ '0': html }).fetchPage).runAll();

    const second = makeFetch({ '0': html });
    const summaries = await createCollector(second.fetchPage).runAll();

    expect(summaries[0]).toMatchObject({ status: 'ok', found: 2, newCount: 0, pagesFetched: 1 });
    expect(second.calls).toHaveLength(1);

    const list = listParserVacancies(handle.db, parser.id, { page: 1, pageSize: 50 });
    expect(list.total).toBe(2);
  });

  it('сборщик не перезаписывает статус и заметку', async () => {
    const parser = createParser(handle.db, makeParserInput());
    const html = serpHtml([cardHtml({ id: '1001' })]);
    await createCollector(makeFetch({ '0': html }).fetchPage).runAll();

    updateParserVacancy(handle.db, parser.id, '1001', {
      status: 'applied',
      note: 'отправил резюме',
    });

    await createCollector(makeFetch({ '0': html }).fetchPage).runAll();

    const item = getParserVacancy(handle.db, parser.id, '1001');
    expect(item?.status).toBe('applied');
    expect(item?.note).toBe('отправил резюме');
  });

  it('дедупликация карточек в пределах страницы', async () => {
    createParser(handle.db, makeParserInput());
    const html = serpHtml([
      cardHtml({ id: '1001' }),
      cardHtml({ id: '1001' }),
      cardHtml({ id: '1002' }),
    ]);

    const summaries = await createCollector(makeFetch({ '0': html }).fetchPage).runAll();

    expect(summaries[0]).toMatchObject({ found: 3, newCount: 2 });
  });

  it('применяет стоп-слова и чёрный список работодателей', async () => {
    const parser = createParser(
      handle.db,
      makeParserInput({ excludeWords: ['1С'], employerBlacklist: ['Рога'] }),
    );
    const html = serpHtml([
      cardHtml({ id: '1001', title: 'Разработчик 1С', company: 'ООО Вектор' }),
      cardHtml({ id: '1002', title: 'Vue-разработчик', company: 'Рога и копыта' }),
      cardHtml({ id: '1003', title: 'Vue-разработчик', company: 'ООО Норма' }),
    ]);

    const summaries = await createCollector(makeFetch({ '0': html }).fetchPage).runAll();

    expect(summaries[0]).toMatchObject({ found: 3, newCount: 1 });
    const list = listParserVacancies(handle.db, parser.id, { page: 1, pageSize: 50 });
    expect(list.items.map((item) => item.vacancyId)).toEqual(['1003']);
  });

  it('статусы и заметки независимы у разных парсеров', async () => {
    const first = createParser(handle.db, makeParserInput({ name: 'Первый', slug: 'first' }));
    const second = createParser(handle.db, makeParserInput({ name: 'Второй', slug: 'second' }));
    const html = serpHtml([cardHtml({ id: '1001' })]);

    await createCollector(makeFetch({ '0': html }).fetchPage).runAll();

    updateParserVacancy(handle.db, first.id, '1001', {
      status: 'rejected',
      note: 'не подошло',
    });

    const firstItem = getParserVacancy(handle.db, first.id, '1001');
    const secondItem = getParserVacancy(handle.db, second.id, '1001');
    expect(firstItem?.status).toBe('rejected');
    expect(firstItem?.note).toBe('не подошло');
    expect(secondItem?.status).toBe('new');
    expect(secondItem?.note).toBe('');
  });

  it('блокировка включает паузу, повторный прогон пропускается, затем успех её сбрасывает', async () => {
    const parser = createParser(handle.db, makeParserInput());
    const blockedFetch = async (): Promise<FetchedPage> => {
      throw new BlockedError('hh.ru вернул 403', 403);
    };
    let current = new Date('2026-03-10T10:00:00.000Z');

    const blockedSummary = await createCollector(blockedFetch, () => current).runAll();

    expect(blockedSummary[0]).toMatchObject({ status: 'blocked', newCount: 0 });
    const afterBlock = handle.db.select().from(parsers).where(eq(parsers.id, parser.id)).get();
    expect(afterBlock?.lastStatus).toBe('blocked');
    expect(afterBlock?.blockCount).toBe(1);
    // первая пауза — 5 минут
    expect(afterBlock?.blockedUntil).toBe('2026-03-10T10:05:00.000Z');

    const whileBlocked = await createCollector(blockedFetch, () => current).runAll();
    expect(whileBlocked[0]?.status).toBe('skipped');
    expect(whileBlocked[0]?.skippedReason).toContain('Заблокировано');

    current = new Date('2026-03-10T10:06:00.000Z');
    const okFetch = makeFetch({ '0': serpHtml([cardHtml({ id: '1001' })]) });
    const okSummary = await createCollector(okFetch.fetchPage, () => current).runAll();

    expect(okSummary[0]).toMatchObject({ status: 'ok', newCount: 1 });
    const afterOk = handle.db.select().from(parsers).where(eq(parsers.id, parser.id)).get();
    expect(afterOk?.lastStatus).toBe('ok');
    expect(afterOk?.blockCount).toBe(0);
    expect(afterOk?.blockedUntil).toBeNull();
  });

  it('страница без контейнера выдачи считается блокировкой', async () => {
    createParser(handle.db, makeParserInput());
    const htmlFetch = makeFetch({ '0': '<html><body>Доступ ограничен</body></html>' });

    const summaries = await createCollector(htmlFetch.fetchPage).runAll();

    expect(summaries[0]?.status).toBe('blocked');
  });

  it('пустая выдача — успешный прогон без новых вакансий', async () => {
    createParser(handle.db, makeParserInput());
    const fetch = makeFetch({ '0': readFixture('empty.html') });

    const summaries = await createCollector(fetch.fetchPage).runAll();

    expect(summaries[0]).toMatchObject({ status: 'ok', found: 0, newCount: 0, pagesFetched: 1 });
  });

  it('обходит страницы, пока есть новые, и останавливается на известных', async () => {
    createParser(handle.db, makeParserInput({ maxPages: 3 }));
    const pages = {
      '0': serpHtml([cardHtml({ id: '1001' })]),
      '1': serpHtml([cardHtml({ id: '1002' })]),
    };

    const first = makeFetch(pages);
    const firstSummary = await createCollector(first.fetchPage).runAll();
    expect(firstSummary[0]).toMatchObject({ found: 2, newCount: 2, pagesFetched: 3 });
    expect(first.calls).toHaveLength(3);
    expect(first.calls[0]).toContain('page=0');
    expect(first.calls[2]).toContain('page=2');

    const second = makeFetch(pages);
    const secondSummary = await createCollector(second.fetchPage).runAll();
    expect(secondSummary[0]).toMatchObject({ found: 1, newCount: 0, pagesFetched: 1 });
    expect(second.calls).toHaveLength(1);
  });

  it('делает паузу между запросами к hh.ru', async () => {
    createParser(handle.db, makeParserInput({ maxPages: 2 }));
    const fetch = makeFetch({
      '0': serpHtml([cardHtml({ id: '1001' })]),
      '1': serpHtml([cardHtml({ id: '1002' })]),
    });
    const sleeps: number[] = [];

    await createCollector(fetch.fetchPage, undefined, {
      nextDelayMs: () => 777,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    }).runAll();

    expect(sleeps).toEqual([777]);
  });

  it('не запускает второй прогон, пока идёт первый', async () => {
    const parser = createParser(handle.db, makeParserInput({ maxPages: 1 }));
    let release: (() => void) | null = null;
    const fetchPage = (): Promise<FetchedPage> =>
      new Promise((resolve) => {
        release = () => resolve(page(serpHtml([cardHtml({ id: '1001' })])));
      });
    const collector = createCollector(fetchPage);

    const firstRun = collector.runAll();
    expect(collector.isRunning).toBe(true);

    const secondRun = await collector.runParser(parser.id);
    expect(secondRun.status).toBe('skipped');
    expect(secondRun.skippedReason).toBe('busy');

    release!();
    const summaries = await firstRun;
    expect(summaries[0]).toMatchObject({ status: 'ok', newCount: 1 });
    expect(collector.isRunning).toBe(false);
  });

  it('предупреждение о вёрстке помечает прогон как error', async () => {
    createParser(handle.db, makeParserInput());
    const broken = ['1', '2', '3', '4', '5'].map((id) =>
      cardHtml({ id: `80${id}`, company: null }),
    );
    const fetch = makeFetch({ '0': serpHtml(broken) });

    const summaries = await createCollector(fetch.fetchPage).runAll();

    expect(summaries[0]?.status).toBe('error');
    expect(summaries[0]?.errorText).toContain('Вёрстка');
    expect(handle.db.select().from(parserVacancies).all()).toHaveLength(0);
  });
});
