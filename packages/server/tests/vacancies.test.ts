import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { DbHandle } from '../src/db/client.js';
import { parserVacancies, vacancies } from '../src/db/schema.js';
import { createParser, deleteParser } from '../src/services/parsers.js';
import {
  getParserVacancy,
  listParserVacancies,
  markParserVacanciesSeen,
  updateParserVacancy,
} from '../src/services/vacancies.js';
import { createTestDb, makeParserInput } from './helpers.js';

interface SeedVacancy {
  id: string;
  title: string;
  company: string;
  status: 'new' | 'applied' | 'rejected' | 'not_interested';
  createdAt: string;
}

const SEED: SeedVacancy[] = [
  {
    id: 'v1',
    title: 'Vue.js разработчик',
    company: 'ООО Альфа',
    status: 'new',
    createdAt: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 'v2',
    title: 'Node.js backend',
    company: 'Ромашка',
    status: 'applied',
    createdAt: '2026-01-02T10:00:00.000Z',
  },
  {
    id: 'v3',
    title: 'Python разработчик',
    company: 'ООО Альфа',
    status: 'rejected',
    createdAt: '2026-01-03T10:00:00.000Z',
  },
  {
    id: 'v4',
    title: 'Vue.js разработчик',
    company: 'ООО Бета',
    status: 'not_interested',
    createdAt: '2026-01-04T10:00:00.000Z',
  },
];

describe('сервис вакансий парсера', () => {
  let handle: DbHandle;
  let parserId: number;
  let otherParserId: number;

  beforeEach(() => {
    handle = createTestDb();
    const parser = createParser(handle.db, makeParserInput({ name: 'Основной', slug: 'main' }));
    const other = createParser(handle.db, makeParserInput({ name: 'Второй', slug: 'other' }));
    parserId = parser.id;
    otherParserId = other.id;

    for (const item of SEED) {
      handle.db
        .insert(vacancies)
        .values({
          id: item.id,
          title: item.title,
          company: item.company,
          url: `https://hh.ru/vacancy/${item.id}`,
          city: 'Краснодар',
          experience: '1–3 года',
          remote: false,
          salaryText: null,
          firstSeenAt: item.createdAt,
          updatedAt: item.createdAt,
        })
        .run();
      handle.db
        .insert(parserVacancies)
        .values({
          parserId,
          vacancyId: item.id,
          status: item.status,
          note: '',
          isSeen: false,
          createdAt: item.createdAt,
        })
        .run();
    }

    // Та же вакансия в другом парсере — своя строка со статусом new.
    handle.db
      .insert(parserVacancies)
      .values({
        parserId: otherParserId,
        vacancyId: 'v1',
        status: 'new',
        note: '',
        isSeen: false,
        createdAt: '2026-01-05T10:00:00.000Z',
      })
      .run();
  });

  afterEach(() => {
    handle.close();
  });

  it('возвращает список по умолчанию от новых к старым с counts', () => {
    const result = listParserVacancies(handle.db, parserId, { page: 1, pageSize: 50 });

    expect(result.total).toBe(4);
    expect(result.items.map((item) => item.vacancyId)).toEqual(['v4', 'v3', 'v2', 'v1']);
    expect(result.counts).toMatchObject({ total: 4, newCount: 1 });
    expect(result.counts.counts).toEqual({
      new: 1,
      read: 0,
      applied: 1,
      invited: 0,
      rejected: 1,
      not_interested: 1,
    });
  });

  it('поддерживает сортировку и пагинацию', () => {
    const asc = listParserVacancies(handle.db, parserId, {
      page: 1,
      pageSize: 50,
      sort: 'date_asc',
    });
    expect(asc.items.map((item) => item.vacancyId)).toEqual(['v1', 'v2', 'v3', 'v4']);

    const byTitle = listParserVacancies(handle.db, parserId, {
      page: 1,
      pageSize: 50,
      sort: 'title_asc',
    });
    expect(byTitle.items[0]?.title).toBe('Node.js backend');
    expect(byTitle.items[3]?.title).toBe('Vue.js разработчик');

    const page2 = listParserVacancies(handle.db, parserId, { page: 2, pageSize: 2 });
    expect(page2.items.map((item) => item.vacancyId)).toEqual(['v2', 'v1']);
    expect(page2.total).toBe(4);
  });

  it('фильтрует по статусам и скрывает неинтересные', () => {
    const one = listParserVacancies(handle.db, parserId, {
      page: 1,
      pageSize: 50,
      status: 'new',
    });
    expect(one.items.map((item) => item.vacancyId)).toEqual(['v1']);

    const several = listParserVacancies(handle.db, parserId, {
      page: 1,
      pageSize: 50,
      status: 'new,applied',
    });
    expect(several.items.map((item) => item.vacancyId)).toEqual(['v2', 'v1']);

    const hidden = listParserVacancies(handle.db, parserId, {
      page: 1,
      pageSize: 50,
      hideIgnored: '1',
    });
    expect(hidden.items.map((item) => item.vacancyId)).toEqual(['v2', 'v1']);
  });

  it('ищет по названию и компании без учёта регистра кириллицы', () => {
    const byCompany = listParserVacancies(handle.db, parserId, {
      page: 1,
      pageSize: 50,
      q: 'АЛЬФА',
    });
    expect(byCompany.items.map((item) => item.vacancyId)).toEqual(['v3', 'v1']);

    const byTitle = listParserVacancies(handle.db, parserId, {
      page: 1,
      pageSize: 50,
      q: 'РАЗРАБОТЧИК',
    });
    expect(byTitle.items.map((item) => item.vacancyId)).toEqual(['v4', 'v3', 'v1']);

    const latin = listParserVacancies(handle.db, parserId, {
      page: 1,
      pageSize: 50,
      q: 'vue',
    });
    expect(latin.items.map((item) => item.vacancyId)).toEqual(['v4', 'v1']);
  });

  it('фильтрует по дате добавления', () => {
    const ranged = listParserVacancies(handle.db, parserId, {
      page: 1,
      pageSize: 50,
      from: '2026-01-02T00:00:00.000Z',
      to: '2026-01-03T23:59:59.000Z',
    });
    expect(ranged.items.map((item) => item.vacancyId)).toEqual(['v3', 'v2']);
  });

  it('обновляет статус и заметку, помечает вакансию просмотренной', () => {
    const updated = updateParserVacancy(handle.db, parserId, 'v1', {
      status: 'applied',
      note: 'отправил резюме',
    });

    expect(updated).toMatchObject({ status: 'applied', note: 'отправил резюме', isSeen: true });
    expect(updated?.statusChangedAt).not.toBeNull();

    const noteOnly = updateParserVacancy(handle.db, parserId, 'v2', { note: 'позвонить' });
    expect(noteOnly).toMatchObject({ status: 'applied', note: 'позвонить' });
  });

  it('статус и заметка не влияют на другой парсер', () => {
    updateParserVacancy(handle.db, parserId, 'v1', { status: 'invited', note: 'созвон' });

    const mine = getParserVacancy(handle.db, parserId, 'v1');
    const foreign = getParserVacancy(handle.db, otherParserId, 'v1');

    expect(mine?.status).toBe('invited');
    expect(foreign?.status).toBe('new');
    expect(foreign?.note).toBe('');
  });

  it('массово помечает вакансии просмотренными и игнорирует чужие id', () => {
    const changed = markParserVacanciesSeen(handle.db, parserId, ['v1', 'v2', 'unknown']);
    expect(changed).toBe(2);

    expect(getParserVacancy(handle.db, parserId, 'v1')?.isSeen).toBe(true);
    expect(getParserVacancy(handle.db, otherParserId, 'v1')?.isSeen).toBe(false);
  });

  it('возвращает null для несуществующей связки', () => {
    expect(getParserVacancy(handle.db, parserId, 'nope')).toBeNull();
    expect(updateParserVacancy(handle.db, parserId, 'nope', { status: 'read' })).toBeNull();
  });

  it('удаление парсера удаляет его связи, но не сами вакансии', () => {
    deleteParser(handle.db, parserId);

    const links = handle.db
      .select()
      .from(parserVacancies)
      .where(eq(parserVacancies.parserId, parserId))
      .all();
    expect(links).toHaveLength(0);
    expect(handle.db.select().from(vacancies).all()).toHaveLength(4);
    expect(getParserVacancy(handle.db, otherParserId, 'v1')).not.toBeNull();
  });
});
