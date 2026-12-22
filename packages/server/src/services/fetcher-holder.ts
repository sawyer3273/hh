import type { Logger } from 'pino';
import type { AppDb } from '../db/client.js';
import type { AppConfig } from '../config.js';
import { getSettings } from './settings.js';
import { CookieJar, HhFetcher, type FetchedPage } from './fetcher.js';

export interface FetcherHolderOptions {
  db: AppDb;
  config: AppConfig;
  log: Logger;
}

/**
 * Держит один HhFetcher (и общий cookie-jar) на процесс.
 * При смене User-Agent или прокси в настройках клиент пересоздаётся.
 */
export class FetcherHolder {
  private readonly cookieJar = new CookieJar();
  private readonly options: FetcherHolderOptions;
  private fetcher: HhFetcher;
  private key: string;

  constructor(options: FetcherHolderOptions) {
    this.options = options;
    this.key = this.currentKey();
    this.fetcher = this.build();
  }

  private settings() {
    return getSettings(this.options.db, {
      userAgent: this.options.config.userAgent,
      proxyUrl: this.options.config.proxyUrl ?? '',
    });
  }

  private currentKey(): string {
    const settings = this.settings();
    return `${settings.userAgent}|${settings.proxyUrl}`;
  }

  private build(): HhFetcher {
    const settings = this.settings();
    return new HhFetcher({
      userAgent: settings.userAgent,
      proxyUrl: settings.proxyUrl || null,
      cookieJar: this.cookieJar,
      log: this.options.log,
    });
  }

  rebuild(): void {
    const key = this.currentKey();
    if (key === this.key) return;
    this.key = key;
    this.fetcher = this.build();
    this.options.log.info('HTTP-клиент hh.ru пересоздан из-за смены настроек');
  }

  fetchPage = (url: string): Promise<FetchedPage> => {
    this.rebuild();
    return this.fetcher.fetchPage(url);
  };

  nextDelayMs = (): number => {
    const settings = this.settings();
    const min = Math.min(settings.delayMinSec, settings.delayMaxSec) * 1000;
    const max = Math.max(settings.delayMinSec, settings.delayMaxSec) * 1000;
    return Math.round(min + Math.random() * (max - min));
  };
}
