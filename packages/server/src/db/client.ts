import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.js';

export type AppDb = BetterSQLite3Database<typeof schema>;

export interface DbHandle {
  db: AppDb;
  sqlite: Database.Database;
  close: () => void;
}

export function openDb(databasePath: string): DbHandle {
  if (databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  }
  const sqlite = new Database(databasePath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');

  // SQLite LIKE/lower() не умеют регистр для кириллицы — регистрируем свою функцию.
  sqlite.function(
    'contains_ci',
    { deterministic: true },
    (value: unknown, needle: unknown) =>
      String(value ?? '')
        .toLowerCase()
        .includes(String(needle ?? '').toLowerCase())
        ? 1
        : 0,
  );


  const db = drizzle(sqlite, { schema });
  return { db, sqlite, close: () => sqlite.close() };
}

export function runMigrations(handle: DbHandle, migrationsDir: string): void {
  migrate(handle.db, { migrationsFolder: migrationsDir });
}

export function nowIso(now: Date = new Date()): string {
  return now.toISOString();
}
