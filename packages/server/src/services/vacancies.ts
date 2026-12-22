import { and, asc, desc, eq, gte, inArray, lte, notInArray, sql, type SQL } from 'drizzle-orm';
import {
  VACANCY_STATUSES,
  type VacancyQuery,
  type VacancySort,
  type VacancyStatus,
  type VacancyUpdate,
} from '@hh/shared';
import type { AppDb } from '../db/client.js';
import { nowIso } from '../db/client.js';
import { parserVacancies, vacancies } from '../db/schema.js';
import { getStatusCountsForParser, type StatusCounts } from './parsers.js';

export interface VacancyItem {
  vacancyId: string;
  title: string;
  company: string;
  url: string;
  city: string | null;
  experience: string | null;
  remote: boolean;
  salaryText: string | null;
  status: VacancyStatus;
  note: string;
  isSeen: boolean;
  statusChangedAt: string | null;
  createdAt: string;
}

export interface VacancyListResult {
  items: VacancyItem[];
  total: number;
  page: number;
  pageSize: number;
  sort: VacancySort;
  counts: StatusCounts;
}

function parseStatuses(raw: string | undefined): VacancyStatus[] {
  if (!raw) return [];
  const parts = raw.split(',').map((part) => part.trim());
  return parts.filter((part): part is VacancyStatus =>
    (VACANCY_STATUSES as readonly string[]).includes(part),
  );
}

function buildWhere(parserId: number, query: VacancyQuery): SQL {
  const conditions: SQL[] = [eq(parserVacancies.parserId, parserId)];

  const statuses = parseStatuses(query.status);
  if (statuses.length > 0) {
    conditions.push(inArray(parserVacancies.status, statuses));
  }

  const hideIgnored = query.hideIgnored === '1' || query.hideIgnored === 'true';
  if (hideIgnored) {
    conditions.push(notInArray(parserVacancies.status, ['not_interested', 'rejected']));
  }

  if (query.q) {
    const needle = query.q;
    conditions.push(
      sql`(${sql.raw('contains_ci')}(${vacancies.title}, ${needle}) = 1 or ${sql.raw(
        'contains_ci',
      )}(${vacancies.company}, ${needle}) = 1)`,
    );
  }

  if (query.from) conditions.push(gte(parserVacancies.createdAt, query.from));
  if (query.to) conditions.push(lte(parserVacancies.createdAt, query.to));

  return and(...conditions) as SQL;
}

function orderByFor(sort: VacancySort) {
  switch (sort) {
    case 'date_asc':
      return [asc(parserVacancies.createdAt), asc(vacancies.id)];
    case 'title_asc':
      return [asc(vacancies.title), desc(parserVacancies.createdAt)];
    case 'title_desc':
      return [desc(vacancies.title), desc(parserVacancies.createdAt)];
    case 'date_desc':
    default:
      return [desc(parserVacancies.createdAt), asc(vacancies.id)];
  }
}

const itemColumns = {
  vacancyId: parserVacancies.vacancyId,
  title: vacancies.title,
  company: vacancies.company,
  url: vacancies.url,
  city: vacancies.city,
  experience: vacancies.experience,
  remote: vacancies.remote,
  salaryText: vacancies.salaryText,
  status: parserVacancies.status,
  note: parserVacancies.note,
  isSeen: parserVacancies.isSeen,
  statusChangedAt: parserVacancies.statusChangedAt,
  createdAt: parserVacancies.createdAt,
};

export function listParserVacancies(
  db: AppDb,
  parserId: number,
  query: VacancyQuery,
): VacancyListResult {
  const where = buildWhere(parserId, query);
  const sort: VacancySort = query.sort ?? 'date_desc';

  const items = db
    .select(itemColumns)
    .from(parserVacancies)
    .innerJoin(vacancies, eq(parserVacancies.vacancyId, vacancies.id))
    .where(where)
    .orderBy(...orderByFor(sort))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize)
    .all();

  const totalRow = db
    .select({ count: sql<number>`count(*)` })
    .from(parserVacancies)
    .innerJoin(vacancies, eq(parserVacancies.vacancyId, vacancies.id))
    .where(where)
    .get();

  return {
    items,
    total: Number(totalRow?.count ?? 0),
    page: query.page,
    pageSize: query.pageSize,
    sort,
    counts: getStatusCountsForParser(db, parserId),
  };
}

export function getParserVacancy(
  db: AppDb,
  parserId: number,
  vacancyId: string,
): VacancyItem | null {
  const row = db
    .select(itemColumns)
    .from(parserVacancies)
    .innerJoin(vacancies, eq(parserVacancies.vacancyId, vacancies.id))
    .where(and(eq(parserVacancies.parserId, parserId), eq(parserVacancies.vacancyId, vacancyId)))
    .get();
  return row ?? null;
}

export function updateParserVacancy(
  db: AppDb,
  parserId: number,
  vacancyId: string,
  update: VacancyUpdate,
): VacancyItem | null {
  const existing = db
    .select({ vacancyId: parserVacancies.vacancyId })
    .from(parserVacancies)
    .where(and(eq(parserVacancies.parserId, parserId), eq(parserVacancies.vacancyId, vacancyId)))
    .get();
  if (!existing) return null;

  const set: Partial<typeof parserVacancies.$inferInsert> = {};
  const ts = nowIso();
  if (update.status !== undefined) {
    set.status = update.status;
    set.statusChangedAt = ts;
    set.isSeen = true;
  }
  if (update.note !== undefined) {
    set.note = update.note;
  }

  if (Object.keys(set).length > 0) {
    db.update(parserVacancies)
      .set(set)
      .where(and(eq(parserVacancies.parserId, parserId), eq(parserVacancies.vacancyId, vacancyId)))
      .run();
  }

  return getParserVacancy(db, parserId, vacancyId);
}

export function markParserVacanciesSeen(db: AppDb, parserId: number, ids: string[]): number {
  if (ids.length === 0) return 0;
  const result = db
    .update(parserVacancies)
    .set({ isSeen: true })
    .where(and(eq(parserVacancies.parserId, parserId), inArray(parserVacancies.vacancyId, ids)))
    .run();
  return result.changes;
}
