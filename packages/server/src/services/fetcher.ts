import { ProxyAgent, request, type Dispatcher } from 'undici';
import { BLOCK_REDIRECT_RE } from './selectors.js';

export class BlockedError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'BlockedError';
  }
}

export class FetchError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'FetchError';
  }
}

export class RetryableError extends FetchError {
  constructor(
    message: string,
    status: number,
    public readonly retryAfterMs: number | null,
  ) {
    super(message, status);
  }
}

export class CookieJar {
  private readonly cookies = new Map<string, string>();

  setFromHeaders(setCookie: string[] | string | undefined): void {
    const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
    for (const raw of list) {
      const pair = raw.split(';')[0] ?? '';
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (name) this.cookies.set(name, value);
    }
  }

  header(): string {
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  clear(): void {
    this.cookies.clear();
  }

  get size(): number {
    return this.cookies.size;
  }
}

export interface RawResponse {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: { text: () => Promise<string> };
}

export type RequestImpl = (
  url: string,
  options: {
    method: string;
    headers: Record<string, string>;
    maxRedirections: number;
    signal: AbortSignal;
    dispatcher?: Dispatcher;
  },
) => Promise<RawResponse>;

export interface FetcherOptions {
  userAgent: string;
  proxyUrl?: string | null;
  timeoutMs?: number;
  maxRetries?: number;
  cookieJar?: CookieJar;
  sleep?: (ms: number) => Promise<void>;
  requestImpl?: RequestImpl;
  log?: { warn: (obj: Record<string, unknown>, msg?: string) => void };
}

export interface FetchedPage {
  url: string;
  finalUrl: string;
  status: number;
  html: string;
}

const MAX_REDIRECTS = 3;
const RETRY_BASE_MS = 800;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function headerValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0];
  return value;
}

function parseRetryAfter(value: string | undefined): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds, 120) * 1000;
  const date = new Date(value).getTime();
  if (Number.isFinite(date)) return Math.min(Math.max(0, date - Date.now()), 120_000);
  return null;
}
/** HTTP-клиент hh.ru: один cookie-jar на процесс, ретраи, таймауты, прокси. */
export class HhFetcher {
  private readonly jar: CookieJar;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly requestImpl: RequestImpl;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly userAgent: string;
  private readonly log?: FetcherOptions['log'];
  private readonly dispatcher?: Dispatcher;
  private readonly proxyUrl: string | null;

  constructor(options: FetcherOptions) {
    this.userAgent = options.userAgent;
    this.proxyUrl = options.proxyUrl ?? null;
    this.jar = options.cookieJar ?? new CookieJar();
    this.sleep = options.sleep ?? defaultSleep;
    this.requestImpl =
      options.requestImpl ??
      // В undici v8 request() не следует редиректам сам — нам это и нужно (обрабатываем вручную).
      ((url, opts) =>
        request(url, {
          method: opts.method,
          headers: opts.headers,
          signal: opts.signal,
          dispatcher: opts.dispatcher,
        }));
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxRetries = options.maxRetries ?? 3;
    this.log = options.log;
    this.dispatcher = this.proxyUrl ? new ProxyAgent(this.proxyUrl) : undefined;
  }

  get cookies(): CookieJar {
    return this.jar;
  }

  async close(): Promise<void> {
    if (this.dispatcher) await this.dispatcher.close();
  }

  async fetchPage(url: string): Promise<FetchedPage> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        return await this.fetchOnce(url);
      } catch (error) {
        if (error instanceof BlockedError) throw error;

        lastError = error instanceof Error ? error : new Error(String(error));
        if (attempt >= this.maxRetries) break;

        let delay = RETRY_BASE_MS * 2 ** attempt;
        if (error instanceof RetryableError && error.retryAfterMs !== null) {
          delay = error.retryAfterMs;
        }
        this.log?.warn({ url, attempt, delay, err: lastError.message }, 'Повтор запроса к hh.ru');
        await this.sleep(delay);
      }
    }

    throw lastError instanceof FetchError
      ? lastError
      : new FetchError(lastError?.message ?? 'Не удалось загрузить страницу');
  }

  private async fetchOnce(url: string): Promise<FetchedPage> {
    let currentUrl = url;

    for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
      const headers: Record<string, string> = {
        'user-agent': this.userAgent,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'ru-RU,ru;q=0.9',
        'upgrade-insecure-requests': '1',
      };
      const cookie = this.jar.header();
      if (cookie) headers.cookie = cookie;

      let response: RawResponse;
      try {
        response = await this.requestImpl(currentUrl, {
          method: 'GET',
          headers,
          maxRedirections: 0,
          signal: AbortSignal.timeout(this.timeoutMs),
          dispatcher: this.dispatcher,
        });
      } catch (error) {
        throw new FetchError(
          `Сетевая ошибка: ${error instanceof Error ? error.message : String(error)}`,
        );
      }

      this.jar.setFromHeaders(response.headers['set-cookie']);
      const status = response.statusCode;

      if (status === 403 || status === 429) {
        throw new BlockedError(
          status === 429 ? 'hh.ru ограничил частоту запросов (429)' : 'hh.ru вернул 403',
          status,
        );
      }

      if (status >= 500) {
        const retryAfterMs = parseRetryAfter(headerValue(response.headers, 'retry-after'));
        await response.body.text().catch(() => '');
        throw new RetryableError(`hh.ru вернул ${status}`, status, retryAfterMs);
      }

      if (status >= 300 && status < 400) {
        const location = headerValue(response.headers, 'location');
        await response.body.text().catch(() => '');
        if (!location) throw new FetchError(`Редирект ${status} без Location`);
        if (BLOCK_REDIRECT_RE.test(location)) {
          throw new BlockedError(`Редирект на капчу/логин: ${location}`);
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      if (status !== 200) {
        throw new FetchError(`Неожиданный статус ${status}`, status);
      }

      const html = await response.body.text();
      return { url, finalUrl: currentUrl, status, html };
    }

    throw new FetchError('Слишком много редиректов');
  }
}
