import { eq, sql } from 'drizzle-orm';
import type { VacancyStatus } from '@hh/shared';
import type { AppDb } from './client.js';
import { nowIso } from './client.js';
import { parserVacancies, parsers, vacancies } from './schema.js';

interface SeedParser {
  name: string;
  slug: string;
  text: string;
  extraParams: Record<string, string>;
  excludeWords: string[];
}

export const SEED_PARSERS: SeedParser[] = [
  {
    name: 'Fullstack Node.js',
    slug: 'fullstack-node',
    text: 'Fullstack Node.js',
    extraParams: { search_field: 'name', schedule: 'remote' },
    excludeWords: ['1С'],
  },
  {
    name: 'Vue.js',
    slug: 'vue',
    text: 'Vue.js',
    extraParams: { search_field: 'name', schedule: 'remote' },
    excludeWords: [],
  },
  {
    name: 'Nuxt',
    slug: 'nuxt',
    text: 'Nuxt',
    extraParams: { search_field: 'name', schedule: 'remote' },
    excludeWords: [],
  },
];

/** Создаёт три стартовых парсера, только если таблица парсеров пуста. */
export function seedDefaultParsers(db: AppDb, now: Date = new Date()): number {
  const row = db.select({ count: sql<number>`count(*)` }).from(parsers).get();
  if (Number(row?.count ?? 0) > 0) return 0;

  const ts = nowIso(now);
  let inserted = 0;
  for (const seed of SEED_PARSERS) {
    db.insert(parsers)
      .values({
        name: seed.name,
        slug: seed.slug,
        enabled: true,
        host: 'krasnodar.hh.ru',
        text: seed.text,
        extraParams: seed.extraParams,
        excludeWords: seed.excludeWords,
        employerBlacklist: [],
        maxPages: 3,
        initialDays: 7,
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
    inserted += 1;
  }
  return inserted;
}

interface DemoVacancy {
  id: string;
  title: string;
  company: string;
  city: string;
  experience: string;
  remote: boolean;
  salaryText: string | null;
  status: VacancyStatus;
  note: string;
  daysAgo: number;
}

const DEMO_VACANCIES: DemoVacancy[] = [
  {
    id: 'demo-100001',
    title: 'Fullstack-разработчик (Node.js / Vue)',
    company: 'Demo Tech',
    city: 'Краснодар',
    experience: '1–3 года',
    remote: true,
    salaryText: 'от 180 000 ₽',
    status: 'new',
    note: '',
    daysAgo: 0,
  },
  {
    id: 'demo-100002',
    title: 'Frontend-разработчик Vue 3',
    company: 'Demo Studio',
    city: 'Краснодар',
    experience: '1–3 года',
    remote: true,
    salaryText: '120 000 – 180 000 ₽',
    status: 'read',
    note: '',
    daysAgo: 1,
  },
  {
    id: 'demo-100003',
    title: 'Nuxt-разработчик',
    company: 'Demo Labs',
    city: 'Москва',
    experience: '3–6 лет',
    remote: true,
    salaryText: null,
    status: 'applied',
    note: 'Отправил резюме с сопроводительным',
    daysAgo: 2,
  },
  {
    id: 'demo-100004',
    title: 'Node.js backend-разработчик',
    company: 'Demo Soft',
    city: 'Санкт-Петербург',
    experience: '3–6 лет',
    remote: false,
    salaryText: 'до 250 000 ₽',
    status: 'invited',
    note: 'Назначено собеседование',
    daysAgo: 3,
  },
  {
    id: 'demo-100005',
    title: 'Vue.js разработчик (офис)',
    company: 'Demo Office',
    city: 'Краснодар',
    experience: 'без опыта',
    remote: false,
    salaryText: 'от 60 000 ₽',
    status: 'rejected',
    note: 'Отказ после тестового',
    daysAgo: 4,
  },
  {
    id: 'demo-100006',
    title: 'Верстальщик Vue',
    company: 'Demo Agency',
    city: 'Краснодар',
    experience: 'без опыта',
    remote: true,
    salaryText: null,
    status: 'not_interested',
    note: '',
    daysAgo: 5,
  },
];

/** Демо-парсер с фейковыми вакансиями для проверки интерфейса без обращения к hh.ru. */
export function seedDemoData(db: AppDb, now: Date = new Date()): number {
  const existing = db
    .select({ id: parsers.id })
    .from(parsers)
    .where(eq(parsers.slug, 'demo'))
    .get();
  if (existing) return 0;

  const ts = nowIso(now);
  const parser = db
    .insert(parsers)
    .values({
      name: 'Demo (фейковые данные)',
      slug: 'demo',
      enabled: false,
      host: 'krasnodar.hh.ru',
      text: 'demo',
      extraParams: {},
      excludeWords: [],
      employerBlacklist: [],
      maxPages: 1,
      initialDays: 7,
      createdAt: ts,
      updatedAt: ts,
    })
    .returning()
    .get();

  db.transaction((tx) => {
    for (const item of DEMO_VACANCIES) {
      const createdAt = nowIso(new Date(now.getTime() - item.daysAgo * 86_400_000));
      tx.insert(vacancies)
        .values({
          id: item.id,
          title: item.title,
          company: item.company,
          url: `https://hh.ru/vacancy/${item.id}`,
          city: item.city,
          experience: item.experience,
          remote: item.remote,
          salaryText: item.salaryText,
          firstSeenAt: createdAt,
          updatedAt: createdAt,
        })
        .onConflictDoNothing()
        .run();

      tx.insert(parserVacancies)
        .values({
          parserId: parser.id,
          vacancyId: item.id,
          status: item.status,
          note: item.note,
          isSeen: item.status !== 'new',
          statusChangedAt: item.status !== 'new' ? createdAt : null,
          createdAt,
        })
        .onConflictDoNothing()
        .run();
    }
  });

  return DEMO_VACANCIES.length;
}
