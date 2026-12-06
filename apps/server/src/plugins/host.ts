/**
 * The plugin host: reads the plugins folder at start (and on an admin reload), runs each plugin
 * in its own worker thread, and calls its functions. It is a proxy and nothing else: it knows no
 * provider, and does only what a plugin asks through `ctx` (fetch, browse), within the plugin's
 * rate limits.
 *
 * Nothing a plugin does can stop the server: a folder that does not load is listed as failed
 * with its reason, a call that throws or times out fails that request only, and a worker that is
 * stuck or crashed is stopped and started again on the next call.
 */
import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { DATA_FUNCTIONS } from '@dnd/plugin-sdk';
import { config } from '../config.js';
import { readSetting, writeSetting } from '../settings.js';
import { browse, browseText, browserAvailable, closeBrowser, type BrowseOptions } from './browser.js';
import { cacheGet, cacheKey, cacheSet, closeCache } from './cache.js';
import { readPluginFolder, type Manifest } from './manifest.js';
import { RateLimits } from './rate-limit.js';
import { WORKER_SOURCE } from './worker-source.js';

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
}

/** Memory a plugin worker may use before it is stopped. */
const WORKER_MEMORY_MB = 256;

/** Where a plugin says audio or an image is: a URL the server fetches, or the bytes. */
export type Source =
  | { url: string; init?: { method?: string; headers?: Record<string, string> }; filename?: string }
  | { data: ArrayBuffer; mimeType?: string; filename?: string };

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

export class Plugin {
  status: 'loaded' | 'failed' = 'failed';
  error: string | null = null;
  functions: string[] = [];
  private worker: Worker | null = null;
  private starting: Promise<void> | null = null;
  private readonly calls = new Map<number, Pending>();
  private seq = 0;
  /** Requests the worker is waiting on the server for: it is not stuck while this is above 0. */
  private hostBusy = 0;
  readonly limits: RateLimits;

  constructor(
    readonly id: string,
    readonly folder: string,
    readonly manifest: Manifest | undefined,
    private readonly entryPath: string | undefined,
    private readonly log: Logger | undefined,
  ) {
    this.limits = new RateLimits(manifest?.rateLimits);
  }

  /** Starts the worker and waits for the plugin to load. Never throws. */
  async start(): Promise<void> {
    if (!this.entryPath) return;
    try {
      await this.ensureWorker();
      this.status = 'loaded';
      this.error = null;
    } catch (error) {
      this.status = 'failed';
      this.error = (error as Error).message;
    }
  }

  private ensureWorker(): Promise<void> {
    if (this.worker) return Promise.resolve();
    this.starting ??= this.spawn().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private spawn(): Promise<void> {
    return new Promise<void>((resolveReady, rejectReady) => {
      let ready = false;
      const worker = new Worker(WORKER_SOURCE, {
        eval: true,
        workerData: { entryUrl: pathToFileURL(this.entryPath!).href },
        resourceLimits: { maxOldGenerationSizeMb: WORKER_MEMORY_MB },
        stdout: false,
        stderr: false,
      });
      const timer = setTimeout(() => {
        if (ready) return;
        void worker.terminate();
        rejectReady(new Error('the plugin took too long to load'));
      }, config.pluginCallTimeoutMs);

      worker.on('message', (message: WorkerMessage) => {
        if (message.type === 'ready') {
          ready = true;
          clearTimeout(timer);
          this.worker = worker;
          this.functions = message.functions;
          resolveReady();
        } else if (message.type === 'load-error') {
          clearTimeout(timer);
          void worker.terminate();
          rejectReady(new Error(message.message));
        } else {
          this.onMessage(worker, message);
        }
      });
      worker.on('error', (error: Error) => {
        clearTimeout(timer);
        this.log?.warn(`Plugin ${this.id} worker error: ${error.message}`);
        this.drop(worker, `the plugin crashed (${error.message})`);
        if (!ready) rejectReady(error);
      });
      worker.on('exit', () => {
        clearTimeout(timer);
        this.drop(worker, 'the plugin stopped');
        if (!ready) rejectReady(new Error('the plugin stopped while loading'));
      });
    });
  }

  /** Forgets a worker that ended, failing whatever it still owed. */
  private drop(worker: Worker, reason: string): void {
    if (this.worker !== worker) return;
    this.worker = null;
    this.hostBusy = 0;
    for (const [id, call] of this.calls) {
      clearTimeout(call.timer);
      call.reject(new Error(reason));
      this.calls.delete(id);
    }
  }

  /**
   * Calls one plugin function with `(ctx, args)`. Rejects on error, crash or timeout. What a data
   * function returns (entries, albums, tracks) is cached: a cached answer runs no plugin code and
   * makes no request to the source.
   */
  async call(fn: string, args: Record<string, unknown>): Promise<unknown> {
    if (this.status !== 'loaded') throw new Error(`Plugin ${this.id} is not loaded`);
    const ttl = CACHED_FUNCTIONS.has(fn) ? this.resultTtl() : 0;
    if (ttl <= 0) return this.invoke(fn, args);
    const key = cacheKey({
      plugin: this.id,
      type: `call:${fn}`,
      url: stableJson(args),
      // Variables can change what a plugin answers (an API key, a region): part of the key.
      headers: Object.entries(pluginEnv(this.id)),
    });
    const cached = await cacheGet<{ value: unknown }>(key);
    if (cached) return cached.value;
    const value = await this.invoke(fn, args);
    // An empty page is as likely a failed read (a bot-check page parses to no rows) as a true
    // "nothing here": never cached, so the next call asks the source again.
    if (!isEmptyPage(value)) await cacheSet(key, { value }, ttl);
    return value;
  }

  private async invoke(fn: string, args: Record<string, unknown>): Promise<unknown> {
    await this.ensureWorker();
    const worker = this.worker!;
    const id = ++this.seq;
    return new Promise((resolveCall, rejectCall) => {
      const timer = setTimeout(() => {
        this.calls.delete(id);
        rejectCall(new Error('The plugin took too long to answer'));
        // Only a worker busy with its own code is stuck; one waiting on the server is not.
        if (this.hostBusy === 0) {
          this.log?.warn(`Plugin ${this.id} is stuck in ${fn}; restarting it`);
          // Forgotten before it ends, so the next call starts a fresh worker at once.
          this.drop(worker, 'the plugin was stuck and restarted');
          void worker.terminate();
        }
      }, config.pluginCallTimeoutMs);
      this.calls.set(id, { resolve: resolveCall, reject: rejectCall, timer });
      worker.postMessage({ type: 'call', id, fn, args, env: pluginEnv(this.id) });
    });
  }

  private onMessage(worker: Worker, message: WorkerMessage): void {
    if (message.type === 'result' || message.type === 'error') {
      const call = this.calls.get(message.id);
      if (!call) return;
      clearTimeout(call.timer);
      this.calls.delete(message.id);
      if (message.type === 'result') call.resolve(message.value);
      else call.reject(new Error(message.message));
      return;
    }
    if (message.type === 'host') void this.serve(worker, message);
  }

  /** Does what the plugin asked of the server, and sends the answer back. */
  private async serve(worker: Worker, message: HostMessage): Promise<void> {
    if (message.op === 'log') {
      this.log?.info(`[plugin ${this.id}] ${String(message.payload.text ?? '')}`);
      return;
    }
    this.hostBusy++;
    try {
      let value: unknown;
      const transfer: ArrayBuffer[] = [];
      // Raw answers are never cached (no page or body is ever stored): what the plugin makes of
      // them is, in call().
      if (message.op === 'fetch') {
        const p = message.payload as unknown as FetchPayload;
        await this.limits.acquire('fetch');
        const response = await fetch(p.url, {
          method: p.method,
          headers: p.headers,
          body: p.body,
          signal: AbortSignal.timeout(config.pluginRequestTimeoutMs),
        });
        const body = await response.arrayBuffer();
        transfer.push(body);
        value = {
          url: response.url,
          status: response.status,
          statusText: response.statusText,
          headers: [...response.headers],
          body,
        };
      } else if (message.op === 'browse') {
        const p = message.payload as { url: string; options: BrowseOptions };
        await this.limits.acquire('browse');
        const fresh = await browse(p.url, p.options);
        if (fresh.body) transfer.push(fresh.body);
        value = fresh;
      } else if (message.op === 'browseText') {
        const p = message.payload as { url: string; options: BrowseOptions };
        await this.limits.acquire('browse');
        value = await browseText(p.url, p.options);
      } else {
        throw new Error(`Unknown request ${message.op}`);
      }
      if (this.worker === worker) worker.postMessage({ type: 'host-result', id: message.id, value }, transfer);
    } catch (error) {
      if (this.worker === worker) {
        worker.postMessage({ type: 'host-error', id: message.id, message: (error as Error).message });
      }
    } finally {
      this.hostBusy = Math.max(0, this.hostBusy - 1);
    }
  }

  /** How long a cover may be cached, in seconds (0: not at all). */
  private ttlFor(type: 'cover'): number {
    return this.manifest?.cachePolicy?.[type] ?? config.cache.ttlSec;
  }

  /**
   * How long a data function's result may be cached: the shortest of the manifest's `fetch` and
   * `browse` policies (the result is only as fresh as the requests it was built from), or the
   * default TTL when it sets neither.
   */
  private resultTtl(): number {
    const policy = this.manifest?.cachePolicy;
    const set = [policy?.fetch, policy?.browse].filter((v): v is number => v !== undefined);
    return set.length > 0 ? Math.min(...set) : config.cache.ttlSec;
  }

  /**
   * A cover from its URL, through the cache: a cached one takes no rate-limit slot. Covers are
   * small, so a fetched one is read whole before it is kept and sent.
   */
  private async openCover(
    s: { url: string; init?: { method?: string; headers?: Record<string, string> }; filename?: string },
  ): Promise<{ stream: Readable; status: number; headers: Headers; filename?: string }> {
    const method = s.init?.method ?? 'GET';
    const key = cacheKey({
      plugin: this.id,
      type: 'cover',
      url: s.url,
      method,
      headers: Object.entries(s.init?.headers ?? {}),
    });
    const ttl = this.ttlFor('cover');
    let answer = ttl > 0 ? await cacheGet(key) : undefined;
    if (!answer) {
      await this.limits.acquire('cover');
      const response = await fetch(s.url, {
        method,
        headers: s.init?.headers,
        signal: AbortSignal.timeout(config.pluginRequestTimeoutMs),
      });
      if (!response.ok) throw new Error(`Provider answered ${response.status}`);
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength === 0) throw new Error('Provider sent nothing');
      const type = response.headers.get('content-type');
      answer = {
        url: response.url,
        status: response.status,
        statusText: response.statusText,
        headers: type ? [['content-type', type]] : [],
        body: Buffer.from(bytes).toString('base64'),
      };
      // Only an image is kept: an error page served as a cover is never cached.
      if (ttl > 0 && type?.toLowerCase().startsWith('image/')) await cacheSet(key, answer, ttl);
    }
    const body = Buffer.from(answer.body ?? '', 'base64');
    const headers = new Headers(answer.headers);
    headers.set('content-length', String(body.byteLength));
    return {
      stream: Readable.from(body),
      status: answer.status,
      headers,
      filename: s.filename ?? fileNameOf(s.url),
    };
  }

  /**
   * Opens what a plugin pointed to (audio or an image) as a stream, through the rate limit of
   * `type`. `range` is the client's, for a URL source. A non-2xx answer throws.
   */
  async open(
    source: unknown,
    type: 'download' | 'preview' | 'cover',
    range?: string,
  ): Promise<{ stream: Readable; status: number; headers: Headers; filename?: string }> {
    const s = source as Partial<Source> | null;
    if (s && typeof s === 'object' && 'data' in s && s.data instanceof ArrayBuffer) {
      const headers = new Headers();
      if (s.mimeType) headers.set('content-type', s.mimeType);
      headers.set('content-length', String(s.data.byteLength));
      return { stream: Readable.from(Buffer.from(s.data)), status: 200, headers, filename: s.filename };
    }
    if (!s || typeof s !== 'object' || !('url' in s) || typeof s.url !== 'string') {
      throw new Error('The plugin did not answer with a url or data');
    }
    // Covers are cached; audio is not (a preview is streamed, a download becomes an upload).
    if (type === 'cover') return this.openCover(s as { url: string });
    await this.limits.acquire(type);
    const response = await fetch(s.url, {
      method: s.init?.method ?? 'GET',
      headers: { ...(range ? { range } : {}), ...s.init?.headers },
      signal: AbortSignal.timeout(config.pluginRequestTimeoutMs),
    });
    if (!response.ok) throw new Error(`Provider answered ${response.status}`);
    if (!response.body) throw new Error('Provider sent nothing');
    return {
      stream: Readable.fromWeb(response.body as never),
      status: response.status,
      headers: response.headers,
      filename: s.filename ?? fileNameOf(s.url),
    };
  }

  async stop(): Promise<void> {
    const worker = this.worker;
    if (worker) {
      this.drop(worker, 'the plugin was unloaded');
      await worker.terminate();
    }
  }
}

type WorkerMessage =
  | { type: 'ready'; functions: string[] }
  | { type: 'load-error'; message: string }
  | { type: 'result'; id: number; value: unknown }
  | { type: 'error'; id: number; message: string }
  | HostMessage;

interface HostMessage {
  type: 'host';
  id: number;
  op: 'fetch' | 'browse' | 'browseText' | 'log';
  payload: Record<string, unknown>;
}

interface FetchPayload {
  url: string;
  method: string;
  headers: [string, string][];
  body?: ArrayBuffer;
}

/** The data functions whose results are cached (the others answer audio or image sources). */
const CACHED_FUNCTIONS = new Set<string>(DATA_FUNCTIONS);

/** Whether a data-function answer is a page with no items at all (a bare array or `{ items }`). */
function isEmptyPage(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  return (
    !!value &&
    typeof value === 'object' &&
    Array.isArray((value as { items?: unknown }).items) &&
    (value as { items: unknown[] }).items.length === 0
  );
}

/** JSON with object keys sorted, so the same arguments always give the same cache key. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

function fileNameOf(url: string): string | undefined {
  try {
    const last = new URL(url).pathname.split('/').pop() ?? '';
    return decodeURIComponent(last) || undefined;
  } catch {
    return undefined;
  }
}

// Plugin variables, set by an administrator.

const envKey = (id: string) => `plugin.${id}.env`;

/** The variables an administrator set for a plugin, handed to it as `ctx.env`. */
export function pluginEnv(id: string): Record<string, string> {
  const raw = readSetting(envKey(id));
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
  } catch {
    return {};
  }
}

export function setPluginEnv(id: string, env: Record<string, string>): void {
  writeSetting(envKey(id), JSON.stringify(env));
}

// Whether an administrator enabled a plugin. A server setting: the plugin folder is untouched.

const enabledKey = (id: string) => `plugin.${id}.enabled`;

/** Whether the plugin is enabled; enabled unless an administrator disabled it. */
export function pluginEnabled(id: string): boolean {
  return readSetting(enabledKey(id)) !== 'false';
}

export function setPluginEnabled(id: string, enabled: boolean): void {
  writeSetting(enabledKey(id), String(enabled));
}

// The registry.

let registry: Plugin[] = [];

/** Every plugin folder found, loaded or failed, in folder order. */
export function allPlugins(): Plugin[] {
  return registry;
}

/** One plugin that loaded, by id. */
export function loadedPlugin(id: string): Plugin | undefined {
  return registry.find((p) => p.id === id && p.status === 'loaded');
}

/** One plugin folder, loaded or failed, by id. */
export function anyPlugin(id: string): Plugin | undefined {
  return registry.find((p) => p.id === id);
}

/**
 * Reads the plugins folder and (re)starts every plugin in it. Never throws: whatever fails is
 * logged and listed as failed, and the server carries on.
 */
export async function loadPlugins(log?: Logger): Promise<Plugin[]> {
  const previous = registry;
  registry = [];
  await Promise.all(previous.map((p) => p.stop().catch(() => undefined)));
  await closeBrowser();

  const dir = resolve(config.pluginsDir);
  let folders: string[] = [];
  try {
    folders = readdirSync(dir)
      .filter((name) => !name.startsWith('.'))
      .filter((name) => {
        try {
          return statSync(join(dir, name)).isDirectory();
        } catch {
          return false;
        }
      })
      .sort();
  } catch {
    folders = [];
  }

  const next: Plugin[] = [];
  const seen = new Set<string>();
  let browser: Awaited<ReturnType<typeof browserAvailable>> | undefined;
  for (const folder of folders) {
    const read = readPluginFolder(dir, folder);
    if (seen.has(read.id)) {
      const duplicate = new Plugin(read.id, folder, read.manifest, undefined, log);
      duplicate.error = `another plugin already uses the id "${read.id}"`;
      next.push(duplicate);
      continue;
    }
    seen.add(read.id);
    if (!read.ok) {
      const failed = new Plugin(read.id, folder, read.manifest, undefined, log);
      failed.error = read.error;
      next.push(failed);
      continue;
    }
    const needsBrowser = read.manifest.needs.includes('browse');
    if (needsBrowser) {
      browser ??= await browserAvailable();
      if (!browser.ok) {
        const failed = new Plugin(read.id, folder, read.manifest, undefined, log);
        failed.error = browser.reason;
        next.push(failed);
        continue;
      }
    }
    next.push(new Plugin(read.id, folder, read.manifest, read.entryPath, log));
  }

  await Promise.all(next.map((p) => p.start()));
  registry = next;

  for (const p of next) {
    if (p.status === 'loaded') log?.info(`Plugin ${p.id} loaded: ${p.functions.join(', ')}`);
    else log?.warn(`Plugin ${p.folder} not loaded: ${p.error}`);
  }
  return next;
}

/** Stops every plugin worker and the browser (server shutdown). */
export async function stopPlugins(): Promise<void> {
  const current = registry;
  registry = [];
  await Promise.all(current.map((p) => p.stop().catch(() => undefined)));
  await closeBrowser();
  await closeCache();
}
