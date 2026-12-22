import { describe, expect, it } from 'vitest';
import {
  BlockedError,
  CookieJar,
  FetchError,
  HhFetcher,
  type RawResponse,
} from '../src/services/fetcher.js';

interface Call {
  url: string;
  headers: Record<string, string>;
}

function makeResponse(
  statusCode: number,
  body = '<html>ok</html>',
  headers: Record<string, string | string[] | undefined> = {},
): RawResponse {
  return { statusCode, headers, body: { text: async () => body } };
}

function createFetcher(
  responses: Array<RawResponse | Error>,
  options: { maxRetries?: number; cookieJar?: CookieJar } = {},
) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  let index = 0;

  const fetcher = new HhFetcher({
    userAgent: 'TestAgent/1.0',
    maxRetries: options.maxRetries ?? 3,
    cookieJar: options.cookieJar,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    requestImpl: async (url, opts) => {
      calls.push({ url, headers: { ...opts.headers } });
      const next = responses[Math.min(index, responses.length - 1)];
      index += 1;
      if (next instanceof Error) throw next;
      return next as RawResponse;
    },
  });

  return { fetcher, calls, sleeps };
}

describe('HhFetcher', () => {
  it('отправляет User-Agent из настроек и возвращает html', async () => {
    const { fetcher, calls } = createFetcher([makeResponse(200, '<html>выдача</html>')]);

    const page = await fetcher.fetchPage('https://krasnodar.hh.ru/search/vacancy?text=vue');

    expect(page.status).toBe(200);
    expect(page.html).toBe('<html>выдача</html>');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers['user-agent']).toBe('TestAgent/1.0');
  });

  it('ретраит 5xx с учётом Retry-After', async () => {
    const { fetcher, calls, sleeps } = createFetcher([
      makeResponse(503, 'bad', { 'retry-after': '2' }),
      makeResponse(500, 'bad'),
      makeResponse(200, '<html>ok</html>'),
    ]);

    const page = await fetcher.fetchPage('https://hh.ru/search/vacancy?text=vue');

    expect(page.status).toBe(200);
    expect(calls).toHaveLength(3);
    expect(sleeps[0]).toBe(2000);
    // второй ретрай — экспоненциальная задержка 1600 мс
    expect(sleeps[1]).toBe(1600);
  });

  it('после исчерпания ретраев отдаёт FetchError', async () => {
    const { fetcher, calls } = createFetcher([makeResponse(502, 'bad')], { maxRetries: 2 });

    await expect(fetcher.fetchPage('https://hh.ru/search/vacancy')).rejects.toBeInstanceOf(
      FetchError,
    );
    expect(calls).toHaveLength(3);
  });

  it('403 и 429 сразу считаются блокировкой и не ретраятся', async () => {
    const forbidden = createFetcher([makeResponse(403)]);
    await expect(forbidden.fetcher.fetchPage('https://hh.ru/search/vacancy')).rejects.toBeInstanceOf(
      BlockedError,
    );
    expect(forbidden.calls).toHaveLength(1);

    const limited = createFetcher([makeResponse(429)]);
    await expect(limited.fetcher.fetchPage('https://hh.ru/search/vacancy')).rejects.toBeInstanceOf(
      BlockedError,
    );
    expect(limited.calls).toHaveLength(1);
  });

  it('редирект на капчу или логин = блокировка', async () => {
    const { fetcher } = createFetcher([
      makeResponse(302, '', { location: 'https://hh.ru/account/login?backurl=%2F' }),
    ]);

    await expect(fetcher.fetchPage('https://hh.ru/search/vacancy')).rejects.toBeInstanceOf(
      BlockedError,
    );
  });

  it('обычный редирект обрабатывается вручную и сохраняет cookies', async () => {
    const jar = new CookieJar();
    const { fetcher, calls } = createFetcher(
      [
        makeResponse(302, '', {
          location: '/search/vacancy?text=vue&page=0',
          'set-cookie': ['hhrole=anonymous; Path=/', '_xsrf=abc; Path=/'],
        }),
        makeResponse(200, '<html>ok</html>'),
      ],
      { cookieJar: jar },
    );

    const page = await fetcher.fetchPage('https://krasnodar.hh.ru/search/vacancy?text=vue');

    expect(page.finalUrl).toBe('https://krasnodar.hh.ru/search/vacancy?text=vue&page=0');
    expect(calls).toHaveLength(2);
    expect(calls[1]?.url).toBe('https://krasnodar.hh.ru/search/vacancy?text=vue&page=0');
    expect(calls[1]?.headers.cookie).toContain('hhrole=anonymous');
    expect(calls[1]?.headers.cookie).toContain('_xsrf=abc');
    expect(jar.size).toBe(2);
  });

  it('ограничивает число редиректов', async () => {
    const { fetcher, calls } = createFetcher([makeResponse(302, '', { location: '/step' })], {
      maxRetries: 0,
    });

    await expect(fetcher.fetchPage('https://hh.ru/search/vacancy')).rejects.toThrowError(
      /редиректов/i,
    );
    expect(calls).toHaveLength(4);
  });

  it('неожиданный статус даёт FetchError', async () => {
    const { fetcher } = createFetcher([makeResponse(404)], { maxRetries: 1 });

    await expect(fetcher.fetchPage('https://hh.ru/search/vacancy')).rejects.toThrowError(
      /Неожиданный статус 404/,
    );
  });

  it('сетевая ошибка превращается в FetchError', async () => {
    const { fetcher } = createFetcher([new Error('socket hang up')], { maxRetries: 0 });

    await expect(fetcher.fetchPage('https://hh.ru/search/vacancy')).rejects.toThrowError(
      /Сетевая ошибка/,
    );
  });
});
