import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  isValidSlug,
  parserInputSchema,
  slugify,
  uniqueSlug,
} from '@hh/shared';
import type { DbHandle } from '../src/db/client.js';
import {
  HttpError,
  createParser,
  deleteParser,
  getParserById,
  resolveSlug,
  updateParser,
} from '../src/services/parsers.js';
import { createTestDb, makeParserInput } from './helpers.js';

describe('слаги (общие функции)', () => {
  it('slugify транслитерирует кириллицу и чистит разделители', () => {
    expect(slugify('Fullstack Node.js')).toBe('fullstack-node-js');
    expect(slugify('Веб-разработчик')).toBe('veb-razrabotchik');
    expect(slugify('  --Vue 3!! --')).toBe('vue-3');
  });

  it('isValidSlug пропускает только латиницу, цифры и одиночные дефисы', () => {
    expect(isValidSlug('vue-3')).toBe(true);
    expect(isValidSlug('a')).toBe(true);
    expect(isValidSlug('Vue')).toBe(false);
    expect(isValidSlug('vue--3')).toBe(false);
    expect(isValidSlug('-vue')).toBe(false);
    expect(isValidSlug('вью')).toBe(false);
    expect(isValidSlug('')).toBe(false);
  });

  it('uniqueSlug добавляет числовой суффикс', () => {
    const taken = new Set(['vue', 'vue-2']);
    expect(uniqueSlug('vue', (s) => taken.has(s))).toBe('vue-3');
    expect(uniqueSlug('', () => false)).toBe('parser');
  });
});

describe('валидация входа парсера', () => {
  it('разрешает только хосты hh.ru', () => {
    expect(parserInputSchema.safeParse(makeParserInput({ host: 'krasnodar.hh.ru' })).success).toBe(
      true,
    );
    expect(parserInputSchema.safeParse(makeParserInput({ host: 'hh.ru' })).success).toBe(true);
    expect(parserInputSchema.safeParse(makeParserInput({ host: 'evil.com' })).success).toBe(false);
    expect(parserInputSchema.safeParse(makeParserInput({ host: 'hh.ru.evil.com' })).success).toBe(
      false,
    );
  });

  it('нормализует хост и проверяет слаг', () => {
    const ok = parserInputSchema.parse(makeParserInput({ host: ' KRASNODAR.HH.RU ' }));
    expect(ok.host).toBe('krasnodar.hh.ru');

    expect(parserInputSchema.safeParse(makeParserInput({ slug: 'Vue 3' })).success).toBe(false);
    expect(parserInputSchema.safeParse(makeParserInput({ slug: 'vue-3' })).success).toBe(true);
  });
});

describe('сервис парсеров: уникальность слага и редиректы', () => {
  let handle: DbHandle;

  beforeEach(() => {
    handle = createTestDb();
  });

  afterEach(() => {
    handle.close();
  });

  it('генерирует уникальный слаг при совпадении названий', () => {
    const first = createParser(handle.db, makeParserInput({ name: 'Vue.js' }));
    const second = createParser(handle.db, makeParserInput({ name: 'Vue.js' }));

    expect(first.slug).toBe('vue-js');
    expect(second.slug).toBe('vue-js-2');
  });

  it('запрещает создать парсер с занятым слагом', () => {
    createParser(handle.db, makeParserInput({ name: 'Vue', slug: 'vue' }));

    expect(() =>
      createParser(handle.db, makeParserInput({ name: 'Другой', slug: 'vue' })),
    ).toThrowError(HttpError);
    try {
      createParser(handle.db, makeParserInput({ name: 'Другой', slug: 'vue' }));
    } catch (error) {
      expect((error as HttpError).statusCode).toBe(409);
    }
  });

  it('старый слаг после переименования редиректит на новый', () => {
    const parser = createParser(handle.db, makeParserInput({ name: 'Vue', slug: 'vue' }));

    const updated = updateParser(
      handle.db,
      parser.id,
      makeParserInput({ name: 'Vue', slug: 'vue-frontend' }),
    );
    expect(updated.slug).toBe('vue-frontend');

    const resolution = resolveSlug(handle.db, 'vue');
    expect(resolution).toEqual({ kind: 'redirect', slug: 'vue-frontend' });

    const current = resolveSlug(handle.db, 'vue-frontend');
    expect(current.kind).toBe('parser');
  });

  it('занятый слаг при переименовании даёт 409', () => {
    createParser(handle.db, makeParserInput({ name: 'Vue', slug: 'vue' }));
    const second = createParser(handle.db, makeParserInput({ name: 'Node', slug: 'node' }));

    try {
      updateParser(handle.db, second.id, makeParserInput({ name: 'Node', slug: 'vue' }));
      expect.unreachable('должна быть ошибка 409');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).statusCode).toBe(409);
    }
  });

  it('удаление парсера убирает его редиректы, а не чужие вакансии', () => {
    const parser = createParser(handle.db, makeParserInput({ name: 'Vue', slug: 'vue' }));
    updateParser(handle.db, parser.id, makeParserInput({ name: 'Vue', slug: 'vue-new' }));

    deleteParser(handle.db, parser.id);

    expect(getParserById(handle.db, parser.id)).toBeNull();
    expect(resolveSlug(handle.db, 'vue')).toEqual({ kind: 'not_found' });
    expect(resolveSlug(handle.db, 'vue-new')).toEqual({ kind: 'not_found' });
  });

  it('неизвестный слаг возвращает not_found', () => {
    expect(resolveSlug(handle.db, 'nope')).toEqual({ kind: 'not_found' });
  });
});
