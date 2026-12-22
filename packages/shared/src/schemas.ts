import { z } from 'zod';
import { VACANCY_STATUSES } from './statuses.js';

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export const slugSchema = z
  .string()
  .trim()
  .min(1, 'Слаг обязателен')
  .max(80, 'Слаг слишком длинный')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Слаг: только латиница, цифры и дефис');

/** Хост только hh.ru или его поддомен — защита от SSRF. */
export const hostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(4)
  .max(253)
  .regex(
    /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)*hh\.ru$/,
    'Разрешены только хосты, заканчивающиеся на hh.ru (например krasnodar.hh.ru или hh.ru)',
  );

const extraParamsSchema = z
  .record(z.string(), z.string())
  .default({})
  .transform((params) => {
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
      const trimmedKey = key.trim();
      const trimmedValue = value.trim();
      if (trimmedKey && trimmedValue) result[trimmedKey] = trimmedValue;
    }
    return result;
  });

const stringListSchema = z
  .array(z.string().trim().min(1))
  .default([])
  .transform((items) => items.filter(Boolean));

export const parserInputSchema = z.object({
  name: z.string().trim().min(1, 'Название обязательно').max(120),
  slug: slugSchema.optional(),
  enabled: z.boolean().default(true),
  text: z.string().trim().min(1, 'Поисковый запрос обязателен').max(300),
  host: hostSchema.default('krasnodar.hh.ru'),
  extraParams: extraParamsSchema,
  excludeWords: stringListSchema,
  employerBlacklist: stringListSchema,
  maxPages: z.number().int().min(1).max(50).default(3),
  initialDays: z.number().int().min(1).max(60).default(7),
});

export const parserTestSchema = parserInputSchema.pick({
  host: true,
  text: true,
  extraParams: true,
  initialDays: true,
});

export const parserEnabledSchema = z.object({ enabled: z.boolean() });

export const settingsSchema = z
  .object({
    intervalMinutes: z.number().int().min(1).max(720).default(5),
    collectionEnabled: z.boolean().default(true),
    delayMinSec: z.number().min(0).max(120).default(2),
    delayMaxSec: z.number().min(0).max(120).default(5),
    userAgent: z.string().trim().min(10).max(400).default(DEFAULT_USER_AGENT),
    proxyUrl: z
      .string()
      .trim()
      .max(500)
      .default('')
      .refine((value) => value === '' || /^https?:\/\/\S+$/i.test(value), {
        message: 'Прокси должен быть URL вида http://host:port',
      }),
    telegramEnabled: z.boolean().default(false),
  })
  .refine((s) => s.delayMinSec <= s.delayMaxSec, {
    message: 'Минимальная пауза не может быть больше максимальной',
    path: ['delayMaxSec'],
  });

export const vacancySortSchema = z.enum(['date_desc', 'date_asc', 'title_asc', 'title_desc']);
export type VacancySort = z.infer<typeof vacancySortSchema>;

export const vacancyQuerySchema = z.object({
  status: z.string().optional(),
  q: z.string().trim().max(200).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  hideIgnored: z.string().optional(),
  sort: vacancySortSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export const vacancyUpdateSchema = z
  .object({
    status: z.enum(VACANCY_STATUSES).optional(),
    note: z.string().max(2000).optional(),
  })
  .refine((data) => data.status !== undefined || data.note !== undefined, {
    message: 'Нужно передать status или note',
  });

export const loginSchema = z.object({ password: z.string().min(1).max(500) });

export const runQuerySchema = z.object({
  parserId: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export type ParserInput = z.infer<typeof parserInputSchema>;
export type ParserTestInput = z.infer<typeof parserTestSchema>;
export type AppSettings = z.infer<typeof settingsSchema>;
export type VacancyQuery = z.infer<typeof vacancyQuerySchema>;
export type VacancyUpdate = z.infer<typeof vacancyUpdateSchema>;
