import { describe, expect, it } from 'vitest';
import {
  extractVacancyId,
  normalizeText,
  parseSearchHtml,
  vacancyUrl,
} from '../src/services/parser.js';
import { cardHtml, readFixture, serpHtml } from './helpers.js';

describe('parseSearchHtml на реальной выдаче hh.ru', () => {
  const html = readFixture('search.html');

  it('находит 20 карточек и не считает страницу заблокированной', () => {
    const result = parseSearchHtml(html);
    expect(result.containerFound).toBe(true);
    expect(result.isEmptySerp).toBe(false);
    expect(result.blocked).toBe(false);
    expect(result.layoutWarning).toBe(false);
    expect(result.cards).toHaveLength(20);
  });

  it('извлекает обязательные поля каждой карточки', () => {
    const { cards } = parseSearchHtml(html);
    for (const card of cards) {
      expect(card.id).toMatch(/^\d+$/);
      expect(card.title.length).toBeGreaterThan(0);
      expect(card.company.length).toBeGreaterThan(0);
      expect(card.url).toBe(`https://hh.ru/vacancy/${card.id}`);
    }
  });

  it('находит ЗП, метку удалёнки и опыт хотя бы у части карточек', () => {
    const { cards } = parseSearchHtml(html);
    expect(cards.some((card) => card.salaryText?.includes('₽'))).toBe(true);
    expect(cards.some((card) => card.remote)).toBe(true);
    expect(cards.some((card) => card.experience !== null)).toBe(true);
    expect(cards.some((card) => card.city !== null)).toBe(true);
  });

  it('слово captcha в i18n-строках страницы не считается блокировкой', () => {
    expect(html.toLowerCase()).toContain('captcha');
    expect(parseSearchHtml(html).blocked).toBe(false);
  });

  it('пустая выдача распознаётся как empty SERP, а не блокировка', () => {
    const result = parseSearchHtml(readFixture('empty.html'));
    expect(result.containerFound).toBe(true);
    expect(result.isEmptySerp).toBe(true);
    expect(result.blocked).toBe(false);
    expect(result.cards).toHaveLength(0);
  });
});

describe('parseSearchHtml на синтетической разметке', () => {
  it('извлекает все поля карточки', () => {
    const html = serpHtml([
      cardHtml({
        id: '1001',
        title: 'Fullstack\u00a0разработчик',
        company: 'ООО Ромашка',
        city: 'Краснодар',
        experience: 'between1And3',
        remote: true,
        salary: 'от 180 000 ₽ за месяц, на руки',
      }),
    ]);

    const result = parseSearchHtml(html);
    expect(result.cards).toHaveLength(1);
    expect(result.cards[0]).toEqual({
      id: '1001',
      title: 'Fullstack разработчик',
      company: 'ООО Ромашка',
      url: 'https://hh.ru/vacancy/1001',
      city: 'Краснодар',
      experience: '1–3 года',
      remote: true,
      salaryText: 'от 180 000 ₽ за месяц, на руки',
    });
  });

  it('карточки вне контейнера выдачи игнорируются', () => {
    const outside = cardHtml({ id: '2002' });
    // Добиваем размер страницы, чтобы не сработала эвристика «слишком маленький ответ».
    const filler = `<!--${'x'.repeat(25_000)}-->`;
    const html = `<html><body><div data-qa="vacancy-serp__results"></div>${outside}${filler}</body></html>`;
    const result = parseSearchHtml(html);
    expect(result.containerFound).toBe(true);
    expect(result.blocked).toBe(false);
    expect(result.cards).toHaveLength(0);
    expect(result.skipped).toBe(0);
  });

  it('нет контейнера — блокировка', () => {
    const result = parseSearchHtml('<html><body>Доступ ограничен</body></html>');
    expect(result.containerFound).toBe(false);
    expect(result.blocked).toBe(true);
    expect(result.blockedReason).toContain('контейнера');
  });

  it('слишком маленький ответ без контейнера — блокировка', () => {
    const result = parseSearchHtml('<html><body>Проверка</body></html>');
    expect(result.blocked).toBe(true);
  });

  it('карточка без названия пропускается', () => {
    const broken = '<div data-qa="vacancy-serp__vacancy"><a data-qa="serp-item__title" href="https://hh.ru/vacancy/3003"><span data-qa="serp-item__title-text"></span></a></div>';
    const result = parseSearchHtml(serpHtml([broken, cardHtml({ id: '3004' })]));
    expect(result.cards).toHaveLength(1);
    expect(result.skipped).toBe(1);
    expect(result.cards[0]?.id).toBe('3004');
  });

  it('массовые карточки без компании дают предупреждение о вёрстке', () => {
    const cards = ['1', '2', '3', '4', '5'].map((id) =>
      cardHtml({ id: `90${id}`, company: null }),
    );
    const result = parseSearchHtml(serpHtml(cards));
    expect(result.blocked).toBe(false);
    expect(result.layoutWarning).toBe(true);
    expect(result.missingCompany).toBe(5);
  });
});

describe('вспомогательные функции', () => {
  it('extractVacancyId понимает относительные и абсолютные ссылки', () => {
    expect(extractVacancyId('/vacancy/140559730?query=foo')).toBe('140559730');
    expect(extractVacancyId('https://hh.ru/vacancy/42#apply')).toBe('42');
    expect(extractVacancyId('https://hh.ru/employer/42')).toBeNull();
    expect(extractVacancyId('')).toBeNull();
  });

  it('vacancyUrl собирает каноническую ссылку', () => {
    expect(vacancyUrl('42')).toBe('https://hh.ru/vacancy/42');
  });

  it('normalizeText схлопывает nbsp и пробелы', () => {
    expect(normalizeText('  от\u00a0180 000\u00a0₽ \n на руки ')).toBe('от 180 000 ₽ на руки');
  });
});
