import crypto from 'node:crypto';
import type { FastifyReply } from 'fastify';
import { CSRF_COOKIE, SESSION_COOKIE } from './context.js';

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface SessionPayload {
  sub: 'user';
  iat: number;
  exp: number;
  csrf: string;
}

export interface AuthOptions {
  password: string;
  secret: string;
  cookieSecure: boolean;
}

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

/** Пароль из .env + подписанная HMAC cookie-сессия + CSRF-токен внутри сессии. */
export class AuthService {
  private readonly options: AuthOptions;

  constructor(options: AuthOptions) {
    this.options = options;
  }

  verifyPassword(candidate: string): boolean {
    return crypto.timingSafeEqual(sha256(candidate), sha256(this.options.password));
  }

  private sign(body: string): string {
    return crypto.createHmac('sha256', this.options.secret).update(body).digest('base64url');
  }

  createSession(now: Date = new Date()): { token: string; csrf: string } {
    const csrf = crypto.randomBytes(18).toString('base64url');
    const iat = Math.floor(now.getTime() / 1000);
    const payload: SessionPayload = {
      sub: 'user',
      iat,
      exp: iat + SESSION_TTL_SECONDS,
      csrf,
    };
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    return { token: `${body}.${this.sign(body)}`, csrf };
  }

  verifySession(token: string | undefined, now: Date = new Date()): SessionPayload | null {
    if (!token) return null;
    const dot = token.lastIndexOf('.');
    if (dot <= 0) return null;

    const body = token.slice(0, dot);
    const signature = Buffer.from(token.slice(dot + 1), 'utf8');
    const expected = Buffer.from(this.sign(body), 'utf8');
    if (signature.length !== expected.length || !crypto.timingSafeEqual(signature, expected)) {
      return null;
    }

    try {
      const payload = JSON.parse(
        Buffer.from(body, 'base64url').toString('utf8'),
      ) as SessionPayload;
      if (payload.sub !== 'user' || typeof payload.exp !== 'number') return null;
      if (typeof payload.csrf !== 'string' || payload.csrf.length < 10) return null;
      if (payload.exp * 1000 <= now.getTime()) return null;
      return payload;
    } catch {
      return null;
    }
  }

  setCookies(reply: FastifyReply, session: { token: string; csrf: string }): void {
    const common = {
      secure: this.options.cookieSecure,
      sameSite: 'lax' as const,
      path: '/',
      maxAge: SESSION_TTL_SECONDS,
    };
    reply.setCookie(SESSION_COOKIE, session.token, { ...common, httpOnly: true });
    reply.setCookie(CSRF_COOKIE, session.csrf, { ...common, httpOnly: false });
  }

  clearCookies(reply: FastifyReply): void {
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    reply.clearCookie(CSRF_COOKIE, { path: '/' });
  }
}

export interface LoginRateLimiterOptions {
  maxAttempts?: number;
  windowMs?: number;
}

/** Простое ограничение попыток входа по IP. */
export class LoginRateLimiter {
  private readonly attempts = new Map<string, { count: number; resetAt: number }>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;

  constructor(options: LoginRateLimiterOptions = {}) {
    this.maxAttempts = options.maxAttempts ?? 5;
    this.windowMs = options.windowMs ?? 15 * 60 * 1000;
  }

  check(ip: string, now: number = Date.now()): { allowed: boolean; retryAfterSec: number } {
    this.cleanup(now);
    const entry = this.attempts.get(ip);
    if (!entry || entry.resetAt <= now) return { allowed: true, retryAfterSec: 0 };
    if (entry.count < this.maxAttempts) return { allowed: true, retryAfterSec: 0 };
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }

  registerFailure(ip: string, now: number = Date.now()): void {
    const entry = this.attempts.get(ip);
    if (!entry || entry.resetAt <= now) {
      this.attempts.set(ip, { count: 1, resetAt: now + this.windowMs });
      return;
    }
    entry.count += 1;
  }

  reset(ip: string): void {
    this.attempts.delete(ip);
  }

  private cleanup(now: number): void {
    for (const [ip, entry] of this.attempts) {
      if (entry.resetAt <= now) this.attempts.delete(ip);
    }
  }
}
