import type { VacancySort, VacancyStatus } from '@hh/shared';

export interface StatusCounts {
  counts: Record<VacancyStatus, number>;
  newCount: number;
  total: number;
}

export type ParserLastStatus = 'ok' | 'error' | 'blocked';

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
  lastStatus: ParserLastStatus | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ParserWithStats extends ParserDto {
  stats: StatusCounts;
}

export interface ParsersResponse {
  items: ParserWithStats[];
  collectionRunning: boolean;
  nextCollectionAt: string | null;
}

export interface VacancyItem {
  vacancyId: string;
  title: string;
  company: string;
  url: string;
  city: string | null;
  experience: string | null;
  remote: boolean;
  salaryText: string | null;
  status: VacancyStatus;
  note: string;
  isSeen: boolean;
  statusChangedAt: string | null;
  createdAt: string;
}

export interface VacancyListResult {
  items: VacancyItem[];
  total: number;
  page: number;
  pageSize: number;
  sort: VacancySort;
  counts: StatusCounts;
}

export interface RunItem {
  id: number;
  parserId: number;
  parserName: string;
  parserSlug: string;
  startedAt: string;
  durationMs: number | null;
  found: number;
  newCount: number;
  errorCount: number;
  status: string;
  errorText: string | null;
}

export interface RunSummary {
  parserId: number;
  parserName: string;
  status: 'ok' | 'error' | 'blocked' | 'skipped';
  found: number;
  newCount: number;
  pagesFetched: number;
  durationMs: number;
  errorText: string | null;
  skippedReason?: string;
}

export interface TestParserResult {
  url: string;
  status: number | null;
  cardsFound: number;
  blocked: boolean;
  blockedReason: string | null;
  layoutWarning: boolean;
  isEmptySerp: boolean;
  items: { title: string; company: string; url: string }[];
  error: string | null;
}
