import path from 'node:path';
import pino from 'pino';
import { loadDotEnvIfExists } from '../config.js';
import { openDb, runMigrations } from './client.js';
import { seedDefaultParsers, seedDemoData } from './seed.js';

/** Ручной запуск сидов: `npm run seed -w @hh/server` (DEMO_SEED=true добавит демо-парсер). */
loadDotEnvIfExists();

const log = pino({ level: 'info' });
const databasePath = path.resolve(process.env.DATABASE_PATH?.trim() || './data/hh.db');
const migrationsDir = path.resolve(process.env.MIGRATIONS_DIR?.trim() || './drizzle');

const handle = openDb(databasePath);
try {
  runMigrations(handle, migrationsDir);
  const seeded = seedDefaultParsers(handle.db);
  log.info({ databasePath, seeded }, seeded > 0 ? 'Стартовые парсеры созданы' : 'Парсеры уже есть, сид пропущен');

  if (process.env.DEMO_SEED === 'true') {
    const demoCount = seedDemoData(handle.db);
    log.info(
      { demoCount },
      demoCount > 0 ? 'Демо-парсер добавлен' : 'Демо-парсер уже существует',
    );
  }
} finally {
  handle.close();
}
