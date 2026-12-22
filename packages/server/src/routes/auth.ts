import type { FastifyInstance } from 'fastify';
import { loginSchema } from '@hh/shared';
import { SESSION_COOKIE, type AppContext } from '../context.js';

export async function authRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.post('/api/auth/login', async (request, reply) => {
    const ip = request.ip;
    const limit = ctx.limiter.check(ip);
    if (!limit.allowed) {
      reply.header('retry-after', String(limit.retryAfterSec));
      return reply.code(429).send({
        error: `Слишком много попыток входа. Повторите через ${limit.retryAfterSec} с`,
      });
    }

    const body = loginSchema.parse(request.body ?? {});
    if (!ctx.auth.verifyPassword(body.password)) {
      ctx.limiter.registerFailure(ip);
      ctx.log.warn({ ip }, 'Неудачная попытка входа');
      return reply.code(401).send({ error: 'Неверный пароль' });
    }

    ctx.limiter.reset(ip);
    const session = ctx.auth.createSession();
    ctx.auth.setCookies(reply, session);
    ctx.log.info({ ip }, 'Вход выполнен');
    return { ok: true };
  });

  app.post('/api/auth/logout', async (_request, reply) => {
    ctx.auth.clearCookies(reply);
    return { ok: true };
  });

  app.get('/api/auth/me', async (request) => {
    const payload = ctx.auth.verifySession(request.cookies[SESSION_COOKIE]);
    return { authenticated: Boolean(payload) };
  });
}
