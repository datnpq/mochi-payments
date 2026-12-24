import { listDoc, singleDoc, type LsListType, type LsResource } from './ls-types.ts';

export const LS_API_BASE = 'https://api.lemonsqueezy.com/v1';

export class LsApiError extends Error {
  constructor(readonly status: number, readonly detail: string, readonly path: string) {
    super(`Lemon Squeezy API ${status} on ${path}: ${detail}`);
    this.name = 'LsApiError';
  }
}
/** The request may or may not have reached LS (timeout, reset, 5xx after all retries). */
export class LsUnavailableError extends Error {
  constructor(readonly path: string, cause: unknown) {
    super(`Lemon Squeezy API unavailable on ${path}`, { cause });
    this.name = 'LsUnavailableError';
  }
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}
export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

/**
 * Sliding-window limiter. LS allows 300 calls/minute; the default budget of 240 leaves room for the
 * seller's own integration. LS documents X-Ratelimit-Remaining but no reset time, so when the
 * reported remainder drops below the floor, calls are held until the window has turned over.
 */
export class RateLimiter {
  private stamps: number[] = [];
  private holdUntil = 0;
  private chain: Promise<void> = Promise.resolve();
  constructor(private readonly clock: Clock, private readonly perMinute = 240, private readonly floor = 15) {}

  acquire(): Promise<void> {
    const turn = this.chain.then(() => this.wait());
    this.chain = turn.catch(() => undefined);
    return turn;
  }
  private async wait(): Promise<void> {
    for (;;) {
      const now = this.clock.now();
      this.stamps = this.stamps.filter((t) => now - t < 60_000);
      const windowWait = this.stamps.length >= this.perMinute ? this.stamps[0]! + 60_000 - now : 0;
      const wait = Math.max(windowWait, this.holdUntil - now);
      if (wait <= 0) {
        this.stamps.push(now);
        return;
      }
      await this.clock.sleep(wait);
    }
  }
  observe(headers: Headers): void {
    const raw = headers.get('x-ratelimit-remaining');
    if (raw === null) return;
    const remaining = Number(raw);
    if (Number.isFinite(remaining) && remaining <= this.floor) this.hold(60_000);
  }
  hold(ms: number): void {
    this.holdUntil = Math.max(this.holdUntil, this.clock.now() + ms);
  }
}

export interface LsClientOptions {
  apiKey: string;
  baseUrl?: string;
  clock?: Clock;
  limiter?: RateLimiter;
  timeoutMs?: number;
  maxAttempts?: number;
  random?: () => number;
}

export interface LsPage {
  data: LsResource[];
  page: number;
  lastPage: number;
  total: number;
}

export type LsFilter = Record<string, string>;

export class LsClient {
  readonly #apiKey: string;
  private readonly base: string;
  private readonly clock: Clock;
  private readonly limiter: RateLimiter;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly random: () => number;

  constructor(opts: LsClientOptions) {
    this.#apiKey = opts.apiKey;
    this.base = (opts.baseUrl ?? LS_API_BASE).replace(/\/$/, '');
    const host = new URL(this.base);
    // The key must never leave over plain HTTP. Loopback is allowed for the test server.
    if (host.protocol !== 'https:' && host.hostname !== '127.0.0.1') throw new Error('LS base URL must use HTTPS');
    this.clock = opts.clock ?? systemClock;
    this.limiter = opts.limiter ?? new RateLimiter(this.clock);
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.maxAttempts = opts.maxAttempts ?? 6;
    this.random = opts.random ?? Math.random;
  }

  async list(type: LsListType, page: number, filter: LsFilter = {}, include?: string, size = 100): Promise<LsPage> {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filter)) q.set(`filter[${k}]`, v);
    if (include) q.set('include', include);
    q.set('page[number]', String(page));
    q.set('page[size]', String(size));
    // Pages are requested by number rather than by following links.next, so a response can never
    // redirect an authenticated request to another host.
    const doc = listDoc.parse(await this.request('GET', `/${type}?${q}`));
    return { data: doc.data, page: doc.meta.page.currentPage, lastPage: doc.meta.page.lastPage, total: doc.meta.page.total };
  }

  async *listAll(type: LsListType, filter: LsFilter = {}, include?: string): AsyncGenerator<LsResource> {
    for (let page = 1; ; page += 1) {
      const res = await this.list(type, page, filter, include);
      yield* res.data;
      if (page >= res.lastPage) return;
    }
  }

  async count(type: LsListType, filter: LsFilter = {}): Promise<number> {
    return (await this.list(type, 1, filter, undefined, 1)).total;
  }

  async get(type: LsListType, id: string): Promise<LsResource> {
    return singleDoc.parse(await this.request('GET', `/${type}/${encodeURIComponent(id)}`)).data;
  }

  /** Variants a product-limited discount applies to. */
  async discountVariantIds(discountId: string): Promise<string[]> {
    const ids: string[] = [];
    for (let page = 1; ; page += 1) {
      const doc = listDoc.parse(
        await this.request('GET', `/discounts/${encodeURIComponent(discountId)}/variants?page%5Bnumber%5D=${page}&page%5Bsize%5D=100`),
      );
      ids.push(...doc.data.map((r) => r.id));
      if (page >= doc.meta.page.lastPage) return ids;
    }
  }

  /** Cancels at period end: LS keeps the subscription valid until ends_at. Safe to repeat. */
  async cancelSubscription(id: string): Promise<LsResource> {
    return singleDoc.parse(await this.request('DELETE', `/subscriptions/${encodeURIComponent(id)}`)).data;
  }

  /** Undoes a cancel. LS accepts this only before ends_at, and not for PayPal. */
  async resumeSubscription(id: string): Promise<LsResource> {
    const body = { data: { type: 'subscriptions', id, attributes: { cancelled: false } } };
    return singleDoc.parse(await this.request('PATCH', `/subscriptions/${encodeURIComponent(id)}`, body)).data;
  }

  async createWebhook(storeId: string, url: string, secret: string, events: readonly string[]): Promise<string> {
    const body = {
      data: {
        type: 'webhooks',
        attributes: { url, events, secret },
        relationships: { store: { data: { type: 'stores', id: storeId } } },
      },
    };
    return singleDoc.parse(await this.request('POST', '/webhooks', body)).data.id;
  }

  private async request(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<unknown> {
    // Creating a webhook is the only call that is not safe to repeat blindly.
    const attempts = method === 'POST' ? 1 : this.maxAttempts;
    const label = `${method} ${path.split('?')[0]}`;
    let last: unknown;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      await this.limiter.acquire();
      let res: Response;
      let text: string;
      try {
        res = await fetch(this.base + path, {
          method,
          redirect: 'error',
          signal: AbortSignal.timeout(this.timeoutMs),
          headers: {
            Accept: 'application/vnd.api+json',
            'Content-Type': 'application/vnd.api+json',
            Authorization: `Bearer ${this.#apiKey}`,
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        text = await res.text();
      } catch (err) {
        last = err;
        if (attempt < attempts) await this.clock.sleep(this.backoff(attempt));
        continue;
      }
      this.limiter.observe(res.headers);
      if (res.ok) {
        try {
          return text === '' ? null : JSON.parse(text);
        } catch (err) {
          last = err; // truncated body: retry
          if (attempt < attempts) await this.clock.sleep(this.backoff(attempt));
          continue;
        }
      }
      const error = new LsApiError(res.status, errorDetail(text), label);
      if (res.status !== 429 && res.status < 500) throw error;
      last = error;
      if (attempt < attempts) {
        const retryAfter = Number(res.headers.get('retry-after'));
        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : this.backoff(attempt);
        if (res.status === 429) this.limiter.hold(wait);
        else await this.clock.sleep(wait);
      }
    }
    throw new LsUnavailableError(label, last);
  }

  /** Exponential backoff with full jitter, 1 s base, 60 s ceiling. */
  private backoff(attempt: number): number {
    return Math.round(this.random() * Math.min(60_000, 1000 * 2 ** (attempt - 1))) + 100;
  }
}

function errorDetail(text: string): string {
  try {
    const parsed = JSON.parse(text) as { errors?: { detail?: unknown; title?: unknown }[] };
    const first = parsed.errors?.[0];
    return String(first?.detail ?? first?.title ?? 'unknown error').slice(0, 300);
  } catch {
    return 'non-JSON error response';
  }
}
