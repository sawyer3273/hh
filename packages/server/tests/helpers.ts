import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pino from 'pino';
import type { ParserInput, ParserTestInput } from '@hh/shared';
import { openDb, runMigrations, type AppDb, type DbHandle } from '../src/db/client.js';
import { vacancies } from '../src/db/schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function createTestDb(): DbHandle {
  const handle = openDb(':memory:');
  runMigrations(handle, path.resolve(here, '../drizzle'));
  return handle;
}

export const silentLog = pino({ level: 'silent' });

export function readFixture(name: 'search.html' | 'empty.html'): string {
  return fs.readFileSync(path.resolve(here, 'fixtures', name), 'utf8');
}

export function makeParserInput(overrides: Partial<ParserInput> = {}): ParserInput {
  return {
    name: 'Тестовый парсер',
    enabled: true,
    host: 'krasnodar.hh.ru',
    text: 'Node.js',
    extraParams: {},
    excludeWords: [],
    employerBlacklist: [],
    maxPages: 3,
    initialDays: 7,
    ...overrides,
  };
}

export function makeTestInput(overrides: Partial<ParserTestInput> = {}): ParserTestInput {
  return {
    host: 'krasnodar.hh.ru',
    text: 'Node.js',
    extraParams: {},
    initialDays: 7,
    ...overrides,
  };
}

export interface CardOptions {
  id: string;
  title?: string;
  company?: string | null;
  city?: string;
  experience?: string | null;
  remote?: boolean;
  salary?: string | null;
}

/** Карточка вакансии в разметке hh.ru (только data-qa, как в реальной выдаче). */
export function cardHtml(options: CardOptions): string {
  const title = options.title ?? `Вакансия ${options.id}`;
  const company =
    options.company === undefined ? 'Тестовая компания' : options.company;
  const city = options.city ?? 'Краснодар';

  const experience = options.experience
    ? `<span data-qa="vacancy-serp__vacancy-work-experience-${options.experience}">Опыт</span>`
    : '';
  const remote = options.remote
    ? '<span data-qa="vacancy-label-work-schedule-remote">Можно удалённо</span>'
    : '';
  const salary = options.salary
    ? `<div><span data-qa="vacancy-serp__vacancy-compensation-frequency-TWICE_PER_MONTH"></span><span>${options.salary}</span></div>`
    : '';
  const companyHtml = company
    ? `<a data-qa="vacancy-serp__vacancy-employer"><span data-qa="vacancy-serp__vacancy-employer-text">${company}</span></a>`
    : '';

  return [
    '<div data-qa="vacancy-serp__vacancy">',
    `<a data-qa="serp-item__title" href="https://hh.ru/vacancy/${options.id}?query=test">`,
    `<span data-qa="serp-item__title-text">${title}</span></a>`,
    companyHtml,
    `<span data-qa="vacancy-serp__vacancy-address">${city}</span>`,
    experience,
    remote,
    salary,
    '</div>',
  ]
    .filter(Boolean)
    .join('');
}

export function serpHtml(cards: string[], options: { emptyBlock?: boolean } = {}): string {
  // Как и на реальной пустой выдаче hh.ru: контейнер есть, карточек нет, показан блок «ничего не найдено».
  const isEmpty = options.emptyBlock ?? cards.length === 0;
  const emptyBlock = isEmpty
    ? '<div data-qa="empty-vacancy-search-block">Ничего не найдено</div>'
    : '';
  return `<!doctype html><html><body><div data-qa="vacancy-serp__results">${cards.join('')}</div>${emptyBlock}</body></html>`;
}

export function countRows(db: AppDb, table: typeof vacancies): number {
  return db.select({ id: vacancies.id }).from(table).all().length;
}
