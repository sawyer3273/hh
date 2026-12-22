import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { runQuerySchema, settingsSchema } from '@hh/shared';
import { envSettingsDefaults, type AppContext } from '../context.js';
import { parsers, runs } from '../db/schema.js';
import { getSettings, saveSettings } from '../services/settings.js';

export async function miscRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.get('/api/settings', async () => {
    return { item: getSettings(ctx.db, envSettingsDefaults(ctx.config)) };
  });

  app.put('/api/settings', async (request) => {
    const parsed = settingsSchema.parse(request.body ?? {});
    const saved = saveSettings(ctx.db, parsed);
    ctx.fetcherHolder.rebuild();
    ctx.scheduler?.reschedule();
    ctx.log.info(
      {
        intervalMinutes: saved.intervalMinutes,
        collectionEnabled: saved.collectionEnabled,
        telegramEnabled: saved.telegramEnabled,
      },
      'Настройки сохранены',
    );
    return { item: saved };
  });

  app.get('/api/runs', async (request) => {
    const query = runQuerySchema.parse(request.query ?? {});
    const rows = ctx.db
      .select({
        id: runs.id,
        parserId: runs.parserId,
        parserName: parsers.name,
        parserSlug: parsers.slug,
        startedAt: runs.startedAt,
        durationMs: runs.durationMs,
        found: runs.found,
        newCount: runs.newCount,
        errorCount: runs.errorCount,
        status: runs.status,
        errorText: runs.errorText,
      })
      .from(runs)
      .innerJoin(parsers, eq(runs.parserId, parsers.id))
      .where(query.parserId ? eq(runs.parserId, query.parserId) : undefined)
      .orderBy(desc(runs.startedAt), desc(runs.id))
      .limit(query.limit)
      .all();

    return { items: rows };
  });
}
