import { eq } from 'drizzle-orm';
import { settingsSchema, type AppSettings } from '@hh/shared';
import type { AppDb } from '../db/client.js';
import { appSettings } from '../db/schema.js';

const SETTINGS_KEY = 'app';

export function getSettings(db: AppDb, envDefaults?: Partial<AppSettings>): AppSettings {
  const row = db.select().from(appSettings).where(eq(appSettings.key, SETTINGS_KEY)).get();
  let stored: Record<string, unknown> = {};
  if (row) {
    try {
      stored = JSON.parse(row.value) as Record<string, unknown>;
    } catch {
      stored = {};
    }
  }
  return settingsSchema.parse({ ...envDefaults, ...stored });
}

export function saveSettings(db: AppDb, input: unknown): AppSettings {
  const parsed = settingsSchema.parse(input);
  const value = JSON.stringify(parsed);
  db.insert(appSettings)
    .values({ key: SETTINGS_KEY, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } })
    .run();
  return parsed;
}
