import * as cheerio from 'cheerio';
import type { Cheerio, CheerioAPI } from 'cheerio';
import type { AnyNode } from 'domhandler';
import {
  CURRENCY_RE,
  EXPERIENCE_LABELS,
  LAYOUT_WARNING_MIN_CARDS,
  LAYOUT_WARNING_RATIO,
  MAX_PARSED_SALARY_LENGTH,
  MIN_HTML_SIZE,
  SELECTORS,
} from './selectors.js';

export interface ParsedVacancy {
  id: string;
  title: string;
  company: string;
  url: string;
  city: string | null;
  experience: string | null;
  remote: boolean;
  salaryText: string | null;
}

export interface ParseResult {
  containerFound: boolean;
  isEmptySerp: boolean;
  blocked: boolean;
  blockedReason: string | null;
  layoutWarning: boolean;
  cards: ParsedVacancy[];
  skipped: number;
  totalRawCards: number;
  missingCompany: number;
  maxPagerPage: number | null;
}

export function normalizeText(value: string): string {
  return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

export function extractVacancyId(href: string): string | null {
  const match = /\/vacancy\/(\d+)/.exec(href);
  return match?.[1] ?? null;
}

export function vacancyUrl(id: string): string {
  return `https://hh.ru/vacancy/${id}`;
}

/** Достаёт текст зарплаты рядом с тегом compensation-frequency. */
export function extractSalary($: CheerioAPI, card: Cheerio<AnyNode>): string | null {
  const freqNode = card.find(SELECTORS.compensationFrequencyPrefix).first().get(0);
  if (!freqNode) return null;

  let current: AnyNode | undefined = freqNode;
  for (let depth = 0; depth < 6 && current; depth++) {
    const parent: Cheerio<AnyNode> = $(current).parent();
    const parentNode: AnyNode | undefined = parent.get(0);
    if (!parentNode) break;

    const parts: string[] = [];
    parent.children().each((_index: number, child: AnyNode) => {
      if (child === current) return;
      const text = normalizeText($(child).text());
      if (text) parts.push(text);
    });

    const candidate = normalizeText(parts.join(' '));
    if (
      candidate.length > 0 &&
      candidate.length <= MAX_PARSED_SALARY_LENGTH &&
      CURRENCY_RE.test(candidate)
    ) {
      return candidate.replace(/[\s,;]+$/g, '');
    }
    current = parentNode;
  }

  return null;
}

function extractExperience($: CheerioAPI, card: Cheerio<AnyNode>): string | null {
  const element = card.find(SELECTORS.experiencePrefix).first();
  const attribute = element.attr('data-qa');
  if (!attribute) return null;

  const suffix = attribute.slice(SELECTORS.experienceAttribute.length);
  if (!suffix) return null;
  return EXPERIENCE_LABELS[suffix] ?? suffix;
}

function extractMaxPagerPage($: CheerioAPI): number | null {
  let maxPage: number | null = null;
  $(SELECTORS.pagerPage).each((_, element) => {
    const href = $(element).attr('href') ?? '';
    const match = /[?&]page=(\d+)/.exec(href);
    if (!match) return;
    const page = Number(match[1]);
    if (Number.isFinite(page) && (maxPage === null || page > maxPage)) {
      maxPage = page;
    }
  });
  return maxPage;
}

export function parseSearchHtml(html: string): ParseResult {
  const $ = cheerio.load(html);

  const container = $(SELECTORS.container).first();
  const containerFound = container.length > 0;
  const isEmptySerp = $(SELECTORS.emptyBlock).length > 0;
  const maxPagerPage = extractMaxPagerPage($);

  const cards: ParsedVacancy[] = [];
  let skipped = 0;
  let missingCompany = 0;

  if (containerFound) {
    container.find(SELECTORS.card).each((_, cardNode) => {
      const card = $(cardNode);

      const title = normalizeText(card.find(SELECTORS.title).first().text());
      const href = card.find(SELECTORS.titleLink).first().attr('href') ?? '';
      const id = extractVacancyId(href);

      if (!title || !id) {
        skipped += 1;
        return;
      }

      const companyElement = card.find(SELECTORS.employerText).first();
      const companySource = companyElement.length
        ? companyElement
        : card.find(SELECTORS.employerFallback).first();
      const company = normalizeText(companySource.text());
      if (!company) missingCompany += 1;

      const city = normalizeText(card.find(SELECTORS.address).first().text()) || null;

      cards.push({
        id,
        title,
        company,
        url: vacancyUrl(id),
        city,
        experience: extractExperience($, card),
        remote: card.find(SELECTORS.remoteLabel).length > 0,
        salaryText: extractSalary($, card),
      });
    });
  }

  const totalRawCards = cards.length + skipped;

  let blocked = false;
  let blockedReason: string | null = null;
  if (!containerFound && !isEmptySerp) {
    blocked = true;
    blockedReason = 'На странице нет контейнера выдачи (возможна блокировка или смена вёрстки)';
  } else if (html.length < MIN_HTML_SIZE && cards.length === 0 && !isEmptySerp) {
    blocked = true;
    blockedReason = 'Слишком маленький ответ от hh.ru (возможна блокировка)';
  }

  const layoutWarning =
    !blocked &&
    containerFound &&
    cards.length === 0 &&
    !isEmptySerp &&
    totalRawCards === 0;

  const affected = skipped + missingCompany;
  const layoutWarningByRatio =
    !blocked &&
    totalRawCards >= LAYOUT_WARNING_MIN_CARDS &&
    affected / totalRawCards > LAYOUT_WARNING_RATIO;

  return {
    containerFound,
    isEmptySerp,
    blocked,
    blockedReason,
    layoutWarning: layoutWarning || layoutWarningByRatio,
    cards,
    skipped,
    totalRawCards,
    missingCompany,
    maxPagerPage,
  };
}
