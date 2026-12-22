import { eq, sql } from 'drizzle-orm';
import {
  slugify,
  uniqueSlug,
  VACANCY_STATUSES,
  type ParserInput,
  type VacancyStatus,
} from '@hh/shared';
import type { AppDb } from '../db/client.js';
import { nowIso } from '../db/client.js';
import { parserVacancies, parsers, slugRedirects } from '../db/schema.js';

export type ParserRow = typeof parsers.$inferSelect;

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export interface StatusCounts {
  counts: Record<VacancyStatus, number>;
  newCount: number;
  total: number;
}

export interface ParserDto {
  id: number;
  name: string;
  slug: string;
  enabled: boolean;
  host: string;
  text: string;
  extraParams: Record<string, string>;
  excludeWords: string[];
  employerBlacklist: string[];
  maxPages: number;
  initialDays: number;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  blockedUntil: string | null;
  lastStatus: ParserRow['lastStatus'];
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ParserWithStats extends ParserDto {
  stats: StatusCounts;
}

export function emptyCounts(): Record<VacancyStatus, number> {
  const counts = {} as Record<VacancyStatus, number>;
  for (const status of VACANCY_STATUSES) counts[status] = 0;
  return counts;
}

export function serializeParser(row: ParserRow): ParserDto {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    enabled: row.enabled,
    host: row.host,
    text: row.text,
    extraParams: row.extraParams ?? {},
    excludeWords: row.excludeWords ?? [],
    employerBlacklist: row.employerBlacklist ?? [],
    maxPages: row.maxPages,
    initialDays: row.initialDays,
    lastRunAt: row.lastRunAt,
    lastSuccessAt: row.lastSuccessAt,
    blockedUntil: row.blockedUntil,
    lastStatus: row.lastStatus,
    lastError: row.lastError,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function getStatusCountsForParser(db: AppDb, parserId: number): StatusCounts {
  const rows = db
    .select({ status: parserVacancies.status, count: sql<number>`count(*)` })
    .from(parserVacancies)
    .where(eq(parserVacancies.parserId, parserId))
    .groupBy(parserVacancies.status)
    .all();

  const counts = emptyCounts();
  let total = 0;
  for (const row of rows) {
    const count = Number(row.count);
    counts[row.status] = count;
    total += count;
  }
  return { counts, newCount: counts.new, total };
}

export function listParsers(db: AppDb): ParserWithStats[] {
  const rows = db.select().from(parsers).orderBy(parsers.id).all();
  const grouped = db
    .select({
      parserId: parserVacancies.parserId,
      status: parserVacancies.status,
      count: sql<number>`count(*)`,
    })
    .from(parserVacancies)
    .groupBy(parserVacancies.parserId, parserVacancies.status)
    .all();

  const statsByParser = new Map<number, StatusCounts>();
  for (const row of grouped) {
    let stats = statsByParser.get(row.parserId);
    if (!stats) {
      stats = { counts: emptyCounts(), newCount: 0, total: 0 };
      statsByParser.set(row.parserId, stats);
    }
    const count = Number(row.count);
    stats.counts[row.status] = count;
    stats.total += count;
    if (row.status === 'new') stats.newCount = count;
  }

  return rows.map((row) => ({
    ...serializeParser(row),
    stats: statsByParser.get(row.id) ?? { counts: emptyCounts(), newCount: 0, total: 0 },
  }));
}

export function getParserById(db: AppDb, id: number): ParserRow | null {
  return db.select().from(parsers).where(eq(parsers.id, id)).get() ?? null;
}

export function getParserWithStats(db: AppDb, row: ParserRow): ParserWithStats {
  return { ...serializeParser(row), stats: getStatusCountsForParser(db, row.id) };
}

export function getParserBySlug(db: AppDb, slug: string): ParserRow | null {
  return db.select().from(parsers).where(eq(parsers.slug, slug)).get() ?? null;
}

export type SlugResolution =
  | { kind: 'parser'; parser: ParserRow }
  | { kind: 'redirect'; slug: string }
  | { kind: 'not_found' };

export function resolveSlug(db: AppDb, slug: string): SlugResolution {
  const parser = getParserBySlug(db, slug);
  if (parser) return { kind: 'parser', parser };

  const redirect = db
    .select()
    .from(slugRedirects)
    .where(eq(slugRedirects.slug, slug))
    .get();
  if (!redirect) return { kind: 'not_found' };

  const target = getParserById(db, redirect.parserId);
  if (!target) return { kind: 'not_found' };
  return { kind: 'redirect', slug: target.slug };
}
function slugTakenByParser(db: AppDb, slug: string, exceptParserId?: number): boolean {
  const parser = db.select({ id: parsers.id }).from(parsers).where(eq(parsers.slug, slug)).get();
  return Boolean(parser) && parser?.id !== exceptParserId;
}

function slugTaken(db: AppDb, slug: string): boolean {
  if (slugTakenByParser(db, slug)) return true;
  const redirect = db
    .select({ slug: slugRedirects.slug })
    .from(slugRedirects)
    .where(eq(slugRedirects.slug, slug))
    .get();
  return Boolean(redirect);
}

function generateUniqueSlug(db: AppDb, name: string): string {
  return uniqueSlug(slugify(name), (slug) => slugTaken(db, slug));
}

export function createParser(db: AppDb, input: ParserInput): ParserRow {
  const ts = nowIso();
  let slug: string;

  if (input.slug) {
    if (slugTakenByParser(db, input.slug)) {
      throw new HttpError(409, 'Слаг уже занят');
    }
    db.delete(slugRedirects).where(eq(slugRedirects.slug, input.slug)).run();
    slug = input.slug;
  } else {
    slug = generateUniqueSlug(db, input.name);
  }

  return db
    .insert(parsers)
    .values({
      name: input.name,
      slug,
      enabled: input.enabled,
      host: input.host,
      text: input.text,
      extraParams: input.extraParams,
      excludeWords: input.excludeWords,
      employerBlacklist: input.employerBlacklist,
      maxPages: input.maxPages,
      initialDays: input.initialDays,
      createdAt: ts,
      updatedAt: ts,
    })
    .returning()
    .get();
}

export function updateParser(db: AppDb, id: number, input: ParserInput): ParserRow {
  const existing = getParserById(db, id);
  if (!existing) throw new HttpError(404, 'Парсер не найден');

  const ts = nowIso();
  let newSlug = existing.slug;

  if (input.slug && input.slug !== existing.slug) {
    if (slugTakenByParser(db, input.slug, id)) {
      throw new HttpError(409, 'Слаг уже занят');
    }
    db.insert(slugRedirects)
      .values({ slug: existing.slug, parserId: id, createdAt: ts })
      .onConflictDoUpdate({
        target: slugRedirects.slug,
        set: { parserId: id, createdAt: ts },
      })
      .run();
    db.delete(slugRedirects).where(eq(slugRedirects.slug, input.slug)).run();
    newSlug = input.slug;
  }

  return db
    .update(parsers)
    .set({
      name: input.name,
      slug: newSlug,
      enabled: input.enabled,
      host: input.host,
      text: input.text,
      extraParams: input.extraParams,
      excludeWords: input.excludeWords,
      employerBlacklist: input.employerBlacklist,
      maxPages: input.maxPages,
      initialDays: input.initialDays,
      updatedAt: ts,
    })
    .where(eq(parsers.id, id))
    .returning()
    .get();
}

export function duplicateParser(db: AppDb, id: number): ParserRow {
  const source = getParserById(db, id);
  if (!source) throw new HttpError(404, 'Парсер не найден');

  const ts = nowIso();
  const name = `${source.name} (копия)`;
  const slug = generateUniqueSlug(db, name);

  return db
    .insert(parsers)
    .values({
      name,
      slug,
      enabled: source.enabled,
      host: source.host,
      text: source.text,
      extraParams: source.extraParams,
      excludeWords: source.excludeWords,
      employerBlacklist: source.employerBlacklist,
      maxPages: source.maxPages,
      initialDays: source.initialDays,
      createdAt: ts,
      updatedAt: ts,
    })
    .returning()
    .get();
}

export function deleteParser(db: AppDb, id: number): void {
  const result = db.delete(parsers).where(eq(parsers.id, id)).run();
  if (result.changes === 0) throw new HttpError(404, 'Парсер не найден');
}

export function setParserEnabled(db: AppDb, id: number, enabled: boolean): ParserRow {
  const existing = getParserById(db, id);
  if (!existing) throw new HttpError(404, 'Парсер не найден');
  return db
    .update(parsers)
    .set({ enabled, updatedAt: nowIso() })
    .where(eq(parsers.id, id))
    .returning()
    .get();
}
