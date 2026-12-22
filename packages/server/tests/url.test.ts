import { describe, expect, it } from 'vitest';
import { buildSearchUrl, computeSearchPeriodDays } from '@hh/shared';

describe('buildSearchUrl', () => {
  it('подставляет обязательные параметры выдачи', () => {
    const url = new URL(
      buildSearchUrl(
        { host: 'krasnodar.hh.ru', text: 'Fullstack Node.js', extraParams: null },
        { page: 0, searchPeriodDays: 7 },
      ),
    );

    expect(url.origin).toBe('https://krasnodar.hh.ru');
    expect(url.pathname).toBe('/search/vacancy');
    expect(url.searchParams.get('text')).toBe('Fullstack Node.js');
    expect(url.searchParams.get('order_by')).toBe('publication_time');
    expect(url.searchParams.get('items_on_page')).toBe('20');
    expect(url.searchParams.get('search_period')).toBe('7');
    expect(url.searchParams.get('page')).toBe('0');
  });

  it('передаёт extraParams, но выкидывает служебные и пустые', () => {
    const url = new URL(
      buildSearchUrl(
        {
          host: 'krasnodar.hh.ru',
          text: 'vue',
          extraParams: {
            search_field: 'name',
            schedule: 'remote',
            text: 'чужой текст',
            page: '9',
            order_by: 'salary_desc',
            salary: '100000',
            search_period: '30',
            empty: '   ',
          },
        },
        { page: 2, searchPeriodDays: 3 },
      ),
    );

    expect(url.searchParams.get('search_field')).toBe('name');
    expect(url.searchParams.get('schedule')).toBe('remote');
    expect(url.searchParams.get('text')).toBe('vue');
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.get('order_by')).toBe('publication_time');
    expect(url.searchParams.get('search_period')).toBe('3');
    expect(url.searchParams.get('salary')).toBeNull();
    expect(url.searchParams.get('empty')).toBeNull();
  });

  it('нормализует хост и ограничивает параметры', () => {
    const url = new URL(
      buildSearchUrl(
        { host: '  KRASNODAR.HH.RU/ ', text: '  vue  ' },
        { page: -5, searchPeriodDays: 999 },
      ),
    );

    expect(url.hostname).toBe('krasnodar.hh.ru');
    expect(url.searchParams.get('page')).toBe('0');
    expect(url.searchParams.get('search_period')).toBe('60');
    // текст не должен иметь лишних пробелов по краям
    expect(url.searchParams.get('text')).toBe('vue');
  });
});

describe('computeSearchPeriodDays', () => {
  const now = new Date('2026-03-10T12:00:00.000Z');

  it('первый запуск использует initialDays', () => {
    expect(computeSearchPeriodDays({ lastSuccessAt: null, initialDays: 7, now })).toBe(7);
  });

  it('initialDays больше 60 обрезается', () => {
    expect(computeSearchPeriodDays({ lastSuccessAt: null, initialDays: 90, now })).toBe(60);
  });

  it('считает дни от последнего успеха с округлением вверх', () => {
    expect(
      computeSearchPeriodDays({ lastSuccessAt: '2026-03-10T09:00:00.000Z', initialDays: 7, now }),
    ).toBe(1);
    expect(
      computeSearchPeriodDays({ lastSuccessAt: '2026-03-09T10:00:00.000Z', initialDays: 7, now }),
    ).toBe(2);
    expect(
      computeSearchPeriodDays({ lastSuccessAt: '2026-01-01T00:00:00.000Z', initialDays: 7, now }),
    ).toBe(60);
  });

  it('дата из будущего или битая дата не ломают расчёт', () => {
    expect(
      computeSearchPeriodDays({ lastSuccessAt: '2026-03-11T00:00:00.000Z', initialDays: 7, now }),
    ).toBe(1);
    expect(computeSearchPeriodDays({ lastSuccessAt: 'not-a-date', initialDays: 5, now })).toBe(5);
  });
});
