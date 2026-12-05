/**
 * The server's cache. It holds what a downloader plugin's functions return (entries, albums,
 * tracks) and covers. Never a raw page or response body: no HTML is ever stored.
 *
 * Backed in-process by default (node-cache: shared by every plugin, gone with the process), or
 * by an external store reached over the Redis protocol (Redis, Valkey, KVRocks) when
 * `CACHE_MODE=redis`. An entry is keyed by everything that changes it. Its TTL comes from the
 * manifest's `cachePolicy`, or the default TTL.
 *
 * The cache is a convenience, never a dependency: a miss, and a store that is down or slow,
 * both read as "no entry"; a write that fails is dropped. Nothing here can fail a plugin call.
 */
import { createHash } from 'node:crypto';
import { config } from '../config.js';

/** What a cached response holds: enough to answer the plugin again without the source. */
export interface CachedResponse {
  url: string;
  status: number;
  statusText: string;
  headers: [string, string][];
  /** The body as base64, or null for an empty one (204/205/304). */
  body: string | null;
}

/** A string key/value store with a per-entry expiry, in seconds. */
interface CacheStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  close(): Promise<void>;
}

/** The bits of node-cache this uses (its types ship as a CJS default export). */
interface NodeCacheLike {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T, ttlSec: number): boolean;
  close(): void;
}
type NodeCacheCtor = new (options: {
  stdTTL?: number;
  checkperiod?: number;
  useClones?: boolean;
  maxKeys?: number;
}) => NodeCacheLike;

/** The bits of ioredis this uses. */
interface RedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: 'EX', ttlSec: number): Promise<unknown>;
  quit(): Promise<unknown>;
  on(event: 'error', listener: (error: unknown) => void): unknown;
}
type RedisCtor = new (url: string, options?: Record<string, unknown>) => RedisLike;

/** Loaded with a variable specifier so the bundler leaves it alone (see browser.ts). */
async function loadNodeCache(): Promise<NodeCacheCtor> {
  const name = 'node-cache';
  const mod = (await import(name)) as { default: NodeCacheCtor };
  return mod.default;
}

/** ioredis ships a CJS default export; the namespace fallback keeps both shapes working. */
async function loadRedis(): Promise<RedisCtor> {
  const name = 'ioredis';
  const mod = (await import(name)) as { default?: RedisCtor; Redis?: RedisCtor };
  return mod.default ?? mod.Redis!;
}

function nodeStore(Ctor: NodeCacheCtor): CacheStore {
  const { keyPrefix, ttlSec, maxKeys } = config.cache;
  const cache = new Ctor({ stdTTL: ttlSec, checkperiod: 60, useClones: false, maxKeys });
  return {
    async get(key) {
      return cache.get<string>(keyPrefix + key);
    },
    async set(key, value, ttl) {
      cache.set(keyPrefix + key, value, Math.max(1, Math.floor(ttl)));
    },
    async close() {
      cache.close();
    },
  };
}

function redisStore(Ctor: RedisCtor): CacheStore {
  const { keyPrefix, storeUrl } = config.cache;
  const redis = new Ctor(storeUrl!, {
    // A cache must never hold a plugin call open: fail fast, and a miss is fine.
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
  });
  // Errors surface per call; the server never crashes over the cache.
  redis.on('error', () => undefined);
  return {
    async get(key) {
      return (await redis.get(keyPrefix + key)) ?? undefined;
    },
    async set(key, value, ttl) {
      await redis.set(keyPrefix + key, value, 'EX', Math.max(1, Math.floor(ttl)));
    },
    async close() {
      await redis.quit().catch(() => undefined);
    },
  };
}

let store: Promise<CacheStore> | undefined;

/** The store, built once on first use. A store that cannot start is simply off. */
function current(): Promise<CacheStore> {
  if (!store) {
    store = createStore().catch((error: unknown) => {
      store = undefined;
      throw error;
    });
  }
  return store;
}

async function createStore(): Promise<CacheStore> {
  if (config.cache.mode === 'redis') return redisStore(await loadRedis());
  return nodeStore(await loadNodeCache());
}

/** A stable key for one request: the same request always reads the same entry, in any order. */
export function cacheKey(input: {
  plugin: string;
  type: string;
  url: string;
  method?: string;
  headers?: [string, string][];
  /** A request body, if any: two different bodies never share an entry. */
  body?: Buffer | null;
}): string {
  const hash = createHash('sha1');
  const put = (part: string) => hash.update(part).update('\u0000');
  put(input.plugin);
  put(input.type);
  put(input.method ?? 'GET');
  put(input.url);
  if (input.headers) {
    const lowered = input.headers.map(([name, value]) => [name.toLowerCase(), value] as const);
    for (const [name, value] of lowered.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      put(`${name}: ${value}`);
    }
  }
  if (input.body && input.body.length > 0) hash.update(input.body);
  return hash.digest('hex');
}

/** One cached value, or undefined on a miss or any store error. */
export async function cacheGet<T = CachedResponse>(key: string): Promise<T | undefined> {
  try {
    const raw = await (await current()).get(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

/** Stores one value; `ttlSec <= 0` stores nothing, nor does a value that is not JSON. Any store error is dropped. */
export async function cacheSet<T = CachedResponse>(key: string, value: T, ttlSec: number): Promise<void> {
  if (ttlSec <= 0) return;
  try {
    const raw = JSON.stringify(value);
    if (raw === undefined) return;
    await (await current()).set(key, raw, ttlSec);
  } catch {
    // A cache that cannot write is still a working server.
  }
}

/** Closes the store (server shutdown). */
export async function closeCache(): Promise<void> {
  const pending = store;
  store = undefined;
  if (!pending) return;
  try {
    await (await pending).close();
  } catch {
    // Nothing to close, or it is already gone.
  }
}
