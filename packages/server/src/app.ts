import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { sql } from 'drizzle-orm';
import { ZodError } from 'zod';
import type { SessionPayload } from './auth.js';
import { SESSION_COOKIE, type AppContext } from './context.js';
import { parsers } from './db/schema.js';
import { authRoutes } from './routes/auth.js';
import { miscRoutes } from './routes/misc.js';
import { parserRoutes } from './routes/parsers.js';
import { vacancyRoutes } from './routes/vacancies.js';
import { HttpError } from './services/parsers.js';

declare module 'fastify' {
  interface FastifyRequest {
    session: SessionPayload | null;
  }
}

const PUBLIC_API = new Set(['/api/auth/login', '/api/auth/me', '/api/auth/logout']);

export interface BuildAppOptions {
  logger?: boolean;
}

export async function buildApp(
  ctx: AppContext,
  options: BuildAppOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: true,
    bodyLimit: 512 * 1024,
  });

  app.decorateRequest('session', null);
  await app.register(cookie);

  app.addHook('onRequest', async (request, reply) => {
    request.session = null;
    const pathname = request.url.split('?')[0] ?? '';
    const isApi = pathname === '/api' || pathname.startsWith('/api/');
    if (!isApi || PUBLIC_API.has(pathname)) return;

    const payload = ctx.auth.verifySession(request.cookies[SESSION_COOKIE]);
    if (!payload) {
      return reply.code(401).send({ error: 'Требуется вход' });
    }
    request.session = payload;

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const header = request.headers['x-csrf-token'];
      if (typeof header !== 'string' || header !== payload.csrf) {
        return reply.code(403).send({ error: 'Неверный CSRF-токен' });
      }
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      const prefix = issue?.path.length ? `${issue.path.join('.')}: ` : '';
      return reply
        .code(400)
        .send({ error: `${prefix}${issue?.message ?? 'Некорректные данные'}` });
    }
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({ error: error.message });
    }
    const fastifyError = error as FastifyError;
    const statusCode = typeof fastifyError.statusCode === 'number' ? fastifyError.statusCode : 500;
    if (statusCode >= 500) {
      ctx.log.error({ err: fastifyError.message, url: request.url }, 'Ошибка запроса');
      return reply.code(statusCode).send({ error: 'Внутренняя ошибка сервера' });
    }
    return reply.code(statusCode).send({ error: fastifyError.message });
  });

  app.get('/health', async (_request, reply) => {
    try {
      ctx.db.select({ one: sql<number>`1` }).from(parsers).limit(1).get();
      return { ok: true };
    } catch (error) {
      ctx.log.error(
        { err: error instanceof Error ? error.message : String(error) },
        'Проверка БД не удалась',
      );
      return reply.code(503).send({ ok: false });
    }
  });

  await authRoutes(app, ctx);
  await parserRoutes(app, ctx);
  await vacancyRoutes(app, ctx);
  await miscRoutes(app, ctx);

  const webDir =
    ctx.config.webDistDir && fs.existsSync(path.join(ctx.config.webDistDir, 'index.html'))
      ? ctx.config.webDistDir
      : null;

  if (webDir) {
    await app.register(fastifyStatic, { root: webDir });
  }

  app.setNotFoundHandler((request, reply) => {
    const pathname = request.url.split('?')[0] ?? '';
    const isApi = pathname === '/api' || pathname.startsWith('/api/');
    if (webDir && request.method === 'GET' && !isApi) {
      return reply.type('text/html; charset=utf-8').sendFile('index.html');
    }
    return reply.code(404).send({ error: 'Не найдено' });
  });

  return app;
}
