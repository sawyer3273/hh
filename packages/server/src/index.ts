import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import { buildApp } from './app.js';
import { AuthService, LoginRateLimiter } from './auth.js';
import { loadConfig, loadDotEnvIfExists } from './config.js';
import { openDb, runMigrations } from './db/client.js';
import { seedDefaultParsers, seedDemoData } from './db/seed.js';
import { Collector } from './services/collector.js';
import { FetcherHolder } from './services/fetcher-holder.js';
import { Scheduler } from './services/scheduler.js';

/** В Docker web-сборка лежит рядом: ./web или ../web/dist. */
function findWebDist(): string | null {
  const candidates = ['web', 'public', '../web/dist', '../../web/dist'];
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(path.join(resolved, 'index.html'))) return resolved;
  }
  return null;
}

async function main(): Promise<void> {
  loadDotEnvIfExists();
  const config = loadConfig();
  if (!config.webDistDir) {
    config.webDistDir = findWebDist();
  }
  const log = pino({
    level: config.logLevel,
    ...(process.env.NODE_ENV === 'development'
      ? {
          transport: {
            target: 'pino-pretty',
            options: { translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' },
          },
        }
      : {}),
  });

  const handle = openDb(config.databasePath);
  runMigrations(handle, config.migrationsDir);
  log.info({ databasePath: config.databasePath }, 'База данных готова');

  const seeded = seedDefaultParsers(handle.db);
  if (seeded > 0) log.info({ seeded }, 'Созданы стартовые парсеры');
  if (config.demoSeed) {
    const demoCount = seedDemoData(handle.db);
    if (demoCount > 0) log.info({ demoCount }, 'Добавлен демо-парсер с фейковыми вакансиями');
  }

  const fetcherHolder = new FetcherHolder({ db: handle.db, config, log });
  const collector = new Collector({
    db: handle.db,
    fetchPage: fetcherHolder.fetchPage,
    nextDelayMs: fetcherHolder.nextDelayMs,
    log,
  });
  const scheduler = new Scheduler({
    db: handle.db,
    sqlite: handle.sqlite,
    config,
    collector,
    log,
  });

  const app = await buildApp({
    config,
    db: handle.db,
    log,
    auth: new AuthService({
      password: config.appPassword,
      secret: config.sessionSecret,
      cookieSecure: config.cookieSecure,
    }),
    limiter: new LoginRateLimiter(),
    collector,
    fetcherHolder,
    scheduler,
  });

  scheduler.start();
  await app.listen({ port: config.port, host: config.host });
  log.info({ port: config.port, host: config.host }, 'Сервер запущен');

  const shutdown = async (signal: string): Promise<void> => {
    log.info({ signal }, 'Останавливаюсь');
    scheduler.stop();
    await app.close();
    handle.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  process.stderr.write(`Не удалось запустить сервер: ${String(error)}\n`);
  process.exit(1);
});
