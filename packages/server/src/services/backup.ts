import fs from 'node:fs';
import path from 'node:path';
import type BetterSqlite3 from 'better-sqlite3';
import type { Logger } from 'pino';

export interface BackupOptions {
  sqlite: BetterSqlite3.Database;
  backupDir: string;
  keep: number;
  log: Logger;
  now?: Date;
}

function timestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    '-',
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
  ].join('');
}

/** Ежедневный онлайн-бэкап SQLite (аналог sqlite3 .backup), храним последние N копий. */
export async function runBackup(options: BackupOptions): Promise<string> {
  const { sqlite, backupDir, keep, log } = options;
  fs.mkdirSync(backupDir, { recursive: true });

  const file = path.join(backupDir, `hh-${timestamp(options.now ?? new Date())}.db`);
  await sqlite.backup(file);
  log.info({ file }, 'Бэкап SQLite создан');

  const backups = fs
    .readdirSync(backupDir)
    .filter((name) => /^hh-\d{8}-\d{6}\.db$/.test(name))
    .sort();

  while (backups.length > keep) {
    const oldest = backups.shift();
    if (!oldest) break;
    fs.rmSync(path.join(backupDir, oldest), { force: true });
    log.info({ file: oldest }, 'Старый бэкап удалён');
  }

  return file;
}
