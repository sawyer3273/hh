import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { ParserStatus, VacancyStatus } from '@hh/shared';
import { DEFAULT_VACANCY_STATUS } from '@hh/shared';

export const parsers = sqliteTable('parsers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  host: text('host').notNull().default('krasnodar.hh.ru'),
  text: text('text').notNull(),
  extraParams: text('extra_params', { mode: 'json' })
    .$type<Record<string, string>>()
    .notNull(),
  excludeWords: text('exclude_words', { mode: 'json' }).$type<string[]>().notNull(),
  employerBlacklist: text('employer_blacklist', { mode: 'json' }).$type<string[]>().notNull(),
  maxPages: integer('max_pages').notNull().default(3),
  initialDays: integer('initial_days').notNull().default(7),
  lastRunAt: text('last_run_at'),
  lastSuccessAt: text('last_success_at'),
  blockedUntil: text('blocked_until'),
  blockCount: integer('block_count').notNull().default(0),
  lastStatus: text('last_status').$type<ParserStatus | null>(),
  lastError: text('last_error'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const vacancies = sqliteTable('vacancies', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  company: text('company').notNull(),
  url: text('url').notNull(),
  city: text('city'),
  experience: text('experience'),
  remote: integer('remote', { mode: 'boolean' }).notNull().default(false),
  salaryText: text('salary_text'),
  firstSeenAt: text('first_seen_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const parserVacancies = sqliteTable(
  'parser_vacancies',
  {
    parserId: integer('parser_id')
      .notNull()
      .references(() => parsers.id, { onDelete: 'cascade' }),
    vacancyId: text('vacancy_id')
      .notNull()
      .references(() => vacancies.id, { onDelete: 'cascade' }),
    status: text('status').$type<VacancyStatus>().notNull().default(DEFAULT_VACANCY_STATUS),
    note: text('note').notNull().default(''),
    statusChangedAt: text('status_changed_at'),
    isSeen: integer('is_seen', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.parserId, table.vacancyId] }),
    index('idx_parser_vacancies_parser_created').on(table.parserId, table.createdAt),
    index('idx_parser_vacancies_parser_status').on(table.parserId, table.status),
  ],
);

export const runs = sqliteTable(
  'runs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    parserId: integer('parser_id')
      .notNull()
      .references(() => parsers.id, { onDelete: 'cascade' }),
    startedAt: text('started_at').notNull(),
    durationMs: integer('duration_ms').notNull().default(0),
    found: integer('found').notNull().default(0),
    newCount: integer('new_count').notNull().default(0),
    errorCount: integer('error_count').notNull().default(0),
    status: text('status').$type<'ok' | 'error' | 'blocked'>().notNull(),
    errorText: text('error_text'),
  },
  (table) => [index('idx_runs_parser_started').on(table.parserId, table.startedAt)],
);

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const slugRedirects = sqliteTable('slug_redirects', {
  slug: text('slug').primaryKey(),
  parserId: integer('parser_id')
    .notNull()
    .references(() => parsers.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
});
