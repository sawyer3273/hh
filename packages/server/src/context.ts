import type { Logger } from 'pino';
import type { AppSettings } from '@hh/shared';
import type { AppConfig } from './config.js';
import type { AppDb } from './db/client.js';
import type { RunSummary } from './services/collector.js';
import type { FetcherHolder } from './services/fetcher-holder.js';
import type { AuthService, LoginRateLimiter } from './auth.js';

export const SESSION_COOKIE = 'hh_session';
export const CSRF_COOKIE = 'hh_csrf';

export interface CollectorLike {
  readonly isRunning: boolean;
  runAll(): Promise<RunSummary[]>;
  runParser(parserId: number): Promise<RunSummary>;
}

export interface SchedulerLike {
  reschedule(): void;
  nextCollectionAt(): Date | null;
}

export interface AppContext {
  config: AppConfig;
  db: AppDb;
  log: Logger;
  auth: AuthService;
  limiter: LoginRateLimiter;
  collector: CollectorLike;
  fetcherHolder: Pick<FetcherHolder, 'fetchPage' | 'nextDelayMs' | 'rebuild'>;
  scheduler: SchedulerLike | null;
}

/** Настройки по умолчанию из .env (применяются, пока пользователь не сохранил свои). */
export function envSettingsDefaults(config: AppConfig): Partial<AppSettings> {
  const intervalFromEnv = Number(process.env.COLLECT_INTERVAL_MINUTES ?? '');
  const defaults: Partial<AppSettings> = {
    userAgent: config.userAgent,
    proxyUrl: config.proxyUrl ?? '',
  };
  if (Number.isFinite(intervalFromEnv) && intervalFromEnv >= 1) {
    defaults.intervalMinutes = Math.min(720, Math.round(intervalFromEnv));
  }
  return defaults;
}
