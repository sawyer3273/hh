/**
 * Все селекторы hh.ru в одном месте. Используем только data-qa:
 * стилевые классы magritte-* генерируются и часто меняются.
 */
export const SELECTORS = {
  container: '[data-qa="vacancy-serp__results"]',
  card: '[data-qa="vacancy-serp__vacancy"]',
  title: '[data-qa="serp-item__title-text"]',
  titleLink: 'a[data-qa="serp-item__title"]',
  employerText: '[data-qa="vacancy-serp__vacancy-employer-text"]',
  employerFallback: '[data-qa="vacancy-serp__vacancy-employer"]',
  address: '[data-qa="vacancy-serp__vacancy-address"]',
  experienceAttribute: 'vacancy-serp__vacancy-work-experience-',
  experiencePrefix: '[data-qa^="vacancy-serp__vacancy-work-experience-"]',
  remoteLabel: '[data-qa="vacancy-label-work-schedule-remote"]',
  compensationFrequencyAttribute: 'vacancy-serp__vacancy-compensation-frequency-',
  compensationFrequencyPrefix: '[data-qa^="vacancy-serp__vacancy-compensation-frequency-"]',
  pagerPage: '[data-qa="pager-page"]',
  emptyBlock: '[data-qa="empty-vacancy-search-block"]',
} as const;

export const EXPERIENCE_LABELS: Record<string, string> = {
  noExperience: 'Без опыта',
  between1And3: '1–3 года',
  between3And6: '3–6 лет',
  moreThan6: 'Более 6 лет',
};

/** Символы валюты, по которым находим текст зарплаты рядом с compensation-frequency. */
export const CURRENCY_RE = /[₽$€]|руб\.?|USD|EUR/i;

/** Страница выдачи весит от ~150 КБ; меньше 20 КБ — точно не выдача. */
export const MIN_HTML_SIZE = 20_000;

export const MAX_PARSED_SALARY_LENGTH = 120;

/** Редирект на капчу или логин = блокировка. */
export const BLOCK_REDIRECT_RE = /captcha|\/login|account\/login|\/signup|\/auth|\/account/i;

/** Порог доли карточек без названия/компании, после которого предупреждаем о вёрстке. */
export const LAYOUT_WARNING_RATIO = 0.5;
export const LAYOUT_WARNING_MIN_CARDS = 5;
