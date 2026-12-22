import { Cron } from 'croner';
import type BetterSqlite3 from 'better-sqlite3';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import type { AppDb } from '../db/client.js';
import { runBackup } from './backup.js';
import type { Collector } from './collector.js';
import { sendTelegramMessage } from './telegram.js';
import { getSettings } from './settings.js';

export interface SchedulerOptions {
  db: AppDb;
  sqlite: BetterSqlite3.Database;
  config: AppConfig;
  collector: Collector;
  log: Logger;
  now?: () => Date;
  random?: () => number;
}

export const COLLECTION_JITTER = 0.2;
const BACKUP_CRON = '30 3 * * *';
const MOSCOW_TZ = 'Europe/Moscow';

/** Плановый сбор по интервалу из настроек (±20% джиттера) и ежедневный бэкап SQLite. */
export class Scheduler {
  private readonly options: SchedulerOptions;
  private readonly now: () => Date;
  private readonly random: () => number;
  private collectionJob: Cron | null = null;
  private backupJob: Cron | null = null;
  private stopped = false;
  private ticking = false;
  private backingUp = false;

  constructor(options: SchedulerOptions) {
    this.options = options;
    this.now = options.now ?? (() => new Date());
    this.random = options.random ?? Math.random;
  }

  start(): void {
    this.stopped = false;
    this.scheduleNextCollection();

    this.backupJob = new Cron(BACKUP_CRON, { timezone: MOSCOW_TZ }, () => {
      void this.runBackupSafely();
    });

    this.options.log.info(
      { nextCollectionAt: this.nextCollectionAt()?.toISOString() ?? null },
      'Планировщик запущен',
    );
  }

  stop(): void {
    this.stopped = true;
    this.collectionJob?.stop();
    this.collectionJob = null;
    this.backupJob?.stop();
    this.backupJob = null;
  }

  /** Пересчитать расписание после изменения настроек (интервал, включение сбора). */
  reschedule(): void {
    if (this.stopped) return;
    this.collectionJob?.stop();
    this.collectionJob = null;
    this.scheduleNextCollection();
    this.options.log.info(
      { nextCollectionAt: this.nextCollectionAt()?.toISOString() ?? null },
      'Расписание сбора обновлено',
    );
  }

  nextCollectionAt(): Date | null {
    return this.collectionJob?.nextRun() ?? null;
  }

  private envDefaults() {
    return {
      intervalMinutes: Number(process.env.COLLECT_INTERVAL_MINUTES ?? 5) || 5,
      userAgent: this.options.config.userAgent,
      proxyUrl: this.options.config.proxyUrl ?? '',
    };
  }

  private scheduleNextCollection(): void {
    if (this.stopped) return;
    const settings = getSettings(this.options.db, this.envDefaults());
    const factor = 1 + (this.random() * 2 - 1) * COLLECTION_JITTER;
    const delayMs = Math.max(1000, Math.round(settings.intervalMinutes * 60_000 * factor));
    const nextAt = new Date(this.now().getTime() + delayMs);

    this.collectionJob = new Cron(nextAt, () => {
      void this.tick();
    });
  }

  private async tick(): Promise<void> {
    if (this.ticking) {
      this.options.log.warn('Плановый прогон ещё идёт, новый пропущен');
      return;
    }
    this.ticking = true;
    try {
      const settings = getSettings(this.options.db, this.envDefaults());
      if (!settings.collectionEnabled) {
        this.options.log.info('Сбор отключён в настройках, прогон пропущен');
        return;
      }
      const summaries = await this.options.collector.runAll();
      const newTotal = summaries.reduce((sum, item) => sum + item.newCount, 0);
      if (newTotal > 0 && settings.telegramEnabled) {
        const lines = summaries
          .filter((item) => item.newCount > 0)
          .map((item) => `${item.parserName}: +${item.newCount}`);
        await sendTelegramMessage(
          {
            token: this.options.config.telegramBotToken,
            chatId: this.options.config.telegramChatId,
            log: this.options.log,
          },
          `Новые вакансии (${newTotal})\n${lines.join('\n')}`,
        );
      }
    } catch (error) {
      this.options.log.error(
        { err: error instanceof Error ? error.message : String(error) },
        'Ошибка планового сбора',
      );
    } finally {
      this.ticking = false;
      this.scheduleNextCollection();
    }
  }

  private async runBackupSafely(): Promise<void> {
    if (this.backingUp) return;
    this.backingUp = true;
    try {
      await runBackup({
        sqlite: this.options.sqlite,
        backupDir: this.options.config.backupDir,
        keep: this.options.config.backupKeep,
        log: this.options.log,
      });
    } catch (error) {
      this.options.log.error(
        { err: error instanceof Error ? error.message : String(error) },
        'Ошибка бэкапа SQLite',
      );
    } finally {
      this.backingUp = false;
    }
  }
}
