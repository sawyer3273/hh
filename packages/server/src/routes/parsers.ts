import type { FastifyInstance } from 'fastify';
import {
  parserEnabledSchema,
  parserInputSchema,
  parserTestSchema,
} from '@hh/shared';
import type { AppContext } from '../context.js';
import { HttpError } from '../services/parsers.js';
import {
  createParser,
  deleteParser,
  duplicateParser,
  getParserById,
  getParserWithStats,
  listParsers,
  resolveSlug,
  setParserEnabled,
  updateParser,
} from '../services/parsers.js';
import { testParser } from '../services/parser-test.js';

function parseId(raw: unknown): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, 'Парсер не найден');
  return id;
}

export async function parserRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.get('/api/parsers', async () => {
    return {
      items: listParsers(ctx.db),
      collectionRunning: ctx.collector.isRunning,
      nextCollectionAt: ctx.scheduler?.nextCollectionAt()?.toISOString() ?? null,
    };
  });

  app.post('/api/parsers', async (request, reply) => {
    const input = parserInputSchema.parse(request.body ?? {});
    const row = createParser(ctx.db, input);
    return reply.code(201).send({ item: getParserWithStats(ctx.db, row) });
  });

  app.post('/api/parsers/test', async (request) => {
    const input = parserTestSchema.parse(request.body ?? {});
    const result = await testParser(ctx.fetcherHolder.fetchPage, input);
    return { result };
  });

  app.get('/api/parsers/:id', async (request) => {
    const row = getParserById(ctx.db, parseId((request.params as { id: string }).id));
    if (!row) throw new HttpError(404, 'Парсер не найден');
    return { item: getParserWithStats(ctx.db, row) };
  });

  app.put('/api/parsers/:id', async (request) => {
    const input = parserInputSchema.parse(request.body ?? {});
    const row = updateParser(ctx.db, parseId((request.params as { id: string }).id), input);
    ctx.scheduler?.reschedule();
    return { item: getParserWithStats(ctx.db, row) };
  });

  app.delete('/api/parsers/:id', async (request) => {
    deleteParser(ctx.db, parseId((request.params as { id: string }).id));
    return { ok: true };
  });

  app.post('/api/parsers/:id/duplicate', async (request, reply) => {
    const row = duplicateParser(ctx.db, parseId((request.params as { id: string }).id));
    return reply.code(201).send({ item: getParserWithStats(ctx.db, row) });
  });

  app.patch('/api/parsers/:id/enabled', async (request) => {
    const body = parserEnabledSchema.parse(request.body ?? {});
    const row = setParserEnabled(ctx.db, parseId((request.params as { id: string }).id), body.enabled);
    ctx.scheduler?.reschedule();
    return { item: getParserWithStats(ctx.db, row) };
  });

  app.post('/api/parsers/:id/run', async (request, reply) => {
    const id = parseId((request.params as { id: string }).id);
    if (!getParserById(ctx.db, id)) throw new HttpError(404, 'Парсер не найден');
    const result = await ctx.collector.runParser(id);
    if (result.status === 'skipped' && result.skippedReason === 'busy') {
      return reply.code(409).send({ error: 'Сбор уже выполняется, попробуйте позже' });
    }
    return { result };
  });

  app.get('/api/slugs/:slug', async (request) => {
    const slug = (request.params as { slug: string }).slug;
    const resolved = resolveSlug(ctx.db, slug);
    if (resolved.kind === 'parser') {
      return { kind: 'parser', item: getParserWithStats(ctx.db, resolved.parser) };
    }
    if (resolved.kind === 'redirect') {
      return { kind: 'redirect', slug: resolved.slug };
    }
    throw new HttpError(404, 'Парсер не найден');
  });
}
