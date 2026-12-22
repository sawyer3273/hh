import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_USER_AGENT } from '@hh/shared';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

/**
 * Куда смотреть в поисках .env: сначала в cwd, потом в корне репозитория.
 * `npm run dev -w @hh/server` запускает процесс с cwd=packages/server, а .env лежит в корне.
 */
export function dotEnvCandidates(cwd: string = process.cwd()): string[] {
  return [path.resolve(cwd, '.env'), path.resolve(MODULE_DIR, '../../../.env')];
}

/** Подхватывает .env для локального запуска без Docker (в Docker переменные приходят из окружения). */
export function loadDotEnvIfExists(file?: string): void {
  const candidates = file ? [file] : dotEnvCandidates();
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        process.loadEnvFile(candidate);
        return;
      }
    } catch {
      // .env необязателен
    }
  }
}

export interface AppConfig {
  port: number;
  host: string;
  databasePath: string;
  appPassword: string;
  sessionSecret: string;
  cookieSecure: boolean;
  migrationsDir: string;
  webDistDir: string | null;
  demoSeed: boolean;
  telegramBotToken: string | null;
  telegramChatId: string | null;
  backupDir: string;
  backupKeep: number;
  proxyUrl: string | null;
  userAgent: string;
  logLevel: string;
}

function optional(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const appPassword = env.APP_PASSWORD ?? '';
  const sessionSecret = env.SESSION_SECRET ?? '';

  if (!appPassword) {
    throw new Error('APP_PASSWORD не задан. Укажите пароль входа в .env');
  }
  if (!sessionSecret || sessionSecret.length < 16) {
    throw new Error('SESSION_SECRET не задан или короче 16 символов. Укажите его в .env');
  }

  const databasePath = path.resolve(env.DATABASE_PATH?.trim() || './data/hh.db');
  const backupDir = path.resolve(
    env.BACKUP_DIR?.trim() || path.join(path.dirname(databasePath), 'backups'),
  );
  const webDistDirRaw = optional(env.WEB_DIST_DIR);
  const webDistDir = webDistDirRaw ? path.resolve(webDistDirRaw) : null;

  return {
    port: Number(env.PORT ?? 8000),
    host: env.HOST ?? '0.0.0.0',
    databasePath,
    appPassword,
    sessionSecret,
    cookieSecure: env.COOKIE_SECURE !== 'false',
    migrationsDir: path.resolve(env.MIGRATIONS_DIR?.trim() || './drizzle'),
    webDistDir,
    demoSeed: env.DEMO_SEED === 'true',
    telegramBotToken: optional(env.TELEGRAM_BOT_TOKEN),
    telegramChatId: optional(env.TELEGRAM_CHAT_ID),
    backupDir,
    backupKeep: Number(env.BACKUP_KEEP ?? 14),
    proxyUrl: optional(env.PROXY_URL),
    userAgent: optional(env.USER_AGENT) ?? DEFAULT_USER_AGENT,
    logLevel: env.LOG_LEVEL ?? 'info',
  };
}
