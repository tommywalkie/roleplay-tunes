import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../config.js';
import { ensureSchema } from '../db/index.js';
import { writeSetting } from '../settings.js';
import { manifest, startServer, sendBytes, usePluginsDir, writePlugin, type TestServer } from '../test/plugins.js';
import {
  allPlugins,
  anyPlugin,
  loadedPlugin,
  loadPlugins,
  pluginEnv,
  setPluginEnv,
  stopPlugins,
  type Plugin,
} from './host.js';

/** What a fixture plugin can do: one function per behaviour under test. */
const MAIN = String.raw`
export default {
  answer: 42,
  label: 'not a function',
  ping() { return 'pong'; },
  echo(ctx, args) {
    return { args, env: ctx.env, ctxKeys: Object.keys(ctx).sort(), self: this === undefined ? 'none' : typeof this.echo };
  },
  boom() { throw new Error('kaboom'); },
  async rejects() { throw new Error('async kaboom'); },
  spin() { for (;;) {} },
  quit() { process.exit(1); },
  globalIsServerFetch(ctx) { return globalThis.fetch === ctx.fetch; },
  async viaCtxFetch(ctx, { url }) {
    const r = await ctx.fetch(url, { method: 'POST', headers: { 'x-test': 'ctx', 'user-agent': 'FixtureAgent/1' }, body: 'payload-ctx' });
    return { status: r.status, url: r.url, type: r.headers.get('content-type'), json: await r.json() };
  },
  async viaGlobalFetch(ctx, { url }) {
    const r = await fetch(url, { method: 'PUT', headers: { 'x-test': 'global' }, body: 'payload-global' });
    return { status: r.status, json: await r.json() };
  },
  async viaFetchText(ctx, { url }) { return ctx.fetchText(url); },
  async rawStatus(ctx, { url }) { const r = await ctx.fetch(url); return { status: r.status, ok: r.ok, text: await r.text() }; },
  async twoFetches(ctx, { url }) {
    const t0 = Date.now();
    await ctx.fetch(url);
    await fetch(url);
    return Date.now() - t0;
  },
  say(ctx, { text }) { ctx.log('said', text, { n: 1 }); return true; },
  bytes() { return { data: new Uint8Array([1, 2, 3]).buffer, mimeType: 'application/x-test', filename: 'x.bin' }; },
  typed() { return { data: new Uint8Array([0, 9, 8, 7, 0]).subarray(1, 4) }; },
  async response(ctx, { url }) { return ctx.fetch(url); },
  async wrapped(ctx, { url }) { return { response: await ctx.fetch(url), filename: 'w.bin' }; },
};
`;

let server: TestServer;
const BYTES = Buffer.from('abcdefghij');

beforeAll(async () => {
  await ensureSchema();
  server = await startServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/echo') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ method: req.method, headers: req.headers, body: req.body.toString() }));
    } else if (path === '/text') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('hello text');
    } else if (path === '/image') {
      sendBytes(req, res, BYTES, 'image/png');
    } else if (path.startsWith('/bytes') || path.startsWith('/files/')) {
      sendBytes(req, res, BYTES, 'application/octet-stream');
    } else {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('nope');
    }
  });
});
afterAll(async () => {
  await stopPlugins();
  await server.close();
});

const saved = {
  dir: config.pluginsDir,
  call: config.pluginCallTimeoutMs,
  request: config.pluginRequestTimeoutMs,
};
let dir: string;
beforeEach(() => {
  dir = usePluginsDir();
  config.pluginCallTimeoutMs = 1500;
  config.pluginRequestTimeoutMs = 1500;
});
afterEach(async () => {
  await stopPlugins();
  config.pluginsDir = saved.dir;
  config.pluginCallTimeoutMs = saved.call;
  config.pluginRequestTimeoutMs = saved.request;
});

/** Loads `dir` and returns the plugin of `id`, failing when it did not load. */
async function loadOne(id: string): Promise<Plugin> {
  await loadPlugins();
  const p = anyPlugin(id);
  expect(p, `plugin ${id} found`).toBeDefined();
  expect(p!.error).toBeNull();
  expect(p!.status).toBe('loaded');
  return p!;
}

describe('loading', () => {
  it('loads a valid plugin and lists only the functions it exports', async () => {
    writePlugin(dir, 'main', { code: MAIN });
    const p = await loadOne('main');
    expect(p.functions).toContain('echo');
    expect(p.functions).toContain('spin');
    expect(p.functions).not.toContain('answer');
    expect(p.functions).not.toContain('label');
    expect(loadedPlugin('main')).toBe(p);
    expect(allPlugins()).toEqual([p]);
  });

  it('lists an import that throws as failed, with its message', async () => {
    writePlugin(dir, 'throws', { code: 'throw new Error("cannot start here");\nexport default { a() {} };' });
    await loadPlugins();
    const p = anyPlugin('throws')!;
    expect(p.status).toBe('failed');
    expect(p.error).toBe('cannot start here');
    expect(loadedPlugin('throws')).toBeUndefined();
  });

  it('gives up on an import that never settles, within the call time limit', async () => {
    writePlugin(dir, 'hangs', { code: 'await new Promise(() => {});\nexport default { a() {} };' });
    const t0 = Date.now();
    await loadPlugins();
    expect(Date.now() - t0).toBeLessThan(config.pluginCallTimeoutMs + 1000);
    const p = anyPlugin('hangs')!;
    expect(p.status).toBe('failed');
    expect(p.error).toMatch(/took too long/);
  });

  it.each([
    ['export default 42;', 'the default export is not an object'],
    ['export const named = () => 1;', 'the default export is not an object'],
    ['export default { a: 1, b: "two" };', 'the default export has no functions'],
  ])('refuses a module whose default export is not an object of functions (%s)', async (code, reason) => {
    writePlugin(dir, 'shape', { code });
    await loadPlugins();
    expect(anyPlugin('shape')).toMatchObject({ status: 'failed', error: reason });
  });

  it('lists a syntax error as failed', async () => {
    writePlugin(dir, 'syntax', { code: 'export default { a( };' });
    await loadPlugins();
    expect(anyPlugin('syntax')!.status).toBe('failed');
    expect(anyPlugin('syntax')!.error).toBeTruthy();
  });

  it('refuses a second folder with an id already taken, keeping the first', async () => {
    writePlugin(dir, 'a-first', { manifest: manifest({ id: 'same' }) });
    writePlugin(dir, 'b-second', { manifest: manifest({ id: 'same' }) });
    await loadPlugins();
    const [first, second] = allPlugins();
    expect(first).toMatchObject({ id: 'same', folder: 'a-first', status: 'loaded' });
    expect(second).toMatchObject({ id: 'same', folder: 'b-second', status: 'failed' });
    expect(second.error).toMatch(/already uses the id "same"/);
    expect(loadedPlugin('same')).toBe(first);
  });

  it('lists folders that are not plugins as failed, with the manifest reason', async () => {
    writePlugin(dir, 'no-manifest', { manifest: null });
    writePlugin(dir, 'old-api', { manifest: manifest({ pluginApi: 2 }) });
    await loadPlugins();
    expect(anyPlugin('no-manifest')).toMatchObject({ status: 'failed', error: 'manifest.json is missing' });
    expect(anyPlugin('old-api')!.error).toMatch(/plugin system version 2 is not supported/);
  });

  it('ignores files and hidden folders in the plugins folder', async () => {
    writeFileSync(join(dir, 'README.txt'), 'not a plugin');
    writeFileSync(join(dir, 'loose.mjs'), 'export default { a() {} };');
    writePlugin(dir, '.hidden');
    writePlugin(dir, 'real');
    await loadPlugins();
    expect(allPlugins().map((p) => p.folder)).toEqual(['real']);
  });

  it('answers an empty list, without throwing, when the plugins folder does not exist', async () => {
    config.pluginsDir = join(dir, 'does-not-exist');
    await expect(loadPlugins()).resolves.toEqual([]);
    expect(allPlugins()).toEqual([]);
  });

  it('picks up an added folder and drops a removed one on reload', async () => {
    writePlugin(dir, 'stays');
    const goes = writePlugin(dir, 'goes');
    await loadPlugins();
    expect(allPlugins().map((p) => p.id)).toEqual(['goes', 'stays']);
    const old = loadedPlugin('stays')!;

    rmSync(goes, { recursive: true, force: true });
    writePlugin(dir, 'added');
    await loadPlugins();
    expect(allPlugins().map((p) => p.id)).toEqual(['added', 'stays']);
    expect(loadedPlugin('goes')).toBeUndefined();
    expect(await loadedPlugin('added')!.call('ping', {})).toBe('pong');
    // The previous instance was stopped; the new one works.
    expect(loadedPlugin('stays')).not.toBe(old);
    expect(await loadedPlugin('stays')!.call('ping', {})).toBe('pong');
  });

  it('logs what loaded and what did not', async () => {
    writePlugin(dir, 'good');
    writePlugin(dir, 'bad', { manifest: null });
    const lines: string[] = [];
    await loadPlugins({ info: (m) => lines.push(`info ${m}`), warn: (m) => lines.push(`warn ${m}`) });
    expect(lines).toContain('info Plugin good loaded: ping');
    expect(lines).toContain('warn Plugin bad not loaded: manifest.json is missing');
  });
});

describe('calls', () => {
  let p: Plugin;
  let logs: string[];
  beforeEach(async () => {
    writePlugin(dir, 'main', { code: MAIN });
    logs = [];
    await loadPlugins({ info: (m) => logs.push(m), warn: (m) => logs.push(m) });
    p = loadedPlugin('main')!;
    expect(p).toBeDefined();
  });

  it('answers what the function returns, called as (ctx, args) on the plugin object', async () => {
    const answer = (await p.call('echo', { query: 'rain', cursor: 'c2', nested: { a: [1, 2] } })) as {
      args: unknown;
      ctxKeys: string[];
      self: string;
    };
    expect(answer.args).toEqual({ query: 'rain', cursor: 'c2', nested: { a: [1, 2] } });
    expect(answer.ctxKeys).toEqual(['browse', 'browseText', 'env', 'fetch', 'fetchText', 'log']);
    expect(answer.self).toBe('function');
  });

  it('rejects with the message of a function that throws, and keeps working after', async () => {
    await expect(p.call('boom', {})).rejects.toThrow('kaboom');
    await expect(p.call('rejects', {})).rejects.toThrow('async kaboom');
    expect(await p.call('ping', {})).toBe('pong');
  });

  it('rejects a function the plugin does not export', async () => {
    await expect(p.call('nothing', {})).rejects.toThrow('The plugin has no function nothing');
    await expect(p.call('answer', {})).rejects.toThrow('The plugin has no function answer');
  });

  it('refuses to call a plugin that did not load', async () => {
    writePlugin(dir, 'zz-failed', { manifest: null });
    await loadPlugins();
    await expect(anyPlugin('zz-failed')!.call('ping', {})).rejects.toThrow('Plugin zz-failed is not loaded');
  });

  it('stops a function stuck in its own code on the time limit, and starts it again after', async () => {
    const t0 = Date.now();
    await expect(p.call('spin', {})).rejects.toThrow('The plugin took too long to answer');
    expect(Date.now() - t0).toBeLessThan(config.pluginCallTimeoutMs + 1000);
    expect(logs.some((line) => /stuck in spin; restarting it/.test(line))).toBe(true);
    // Leaves the stopped worker the time to end (see the skipped test below).
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await p.call('ping', {})).toBe('pong');
    expect(p.status).toBe('loaded');
  });

  // A stuck worker is forgotten before it ends: the very next call starts a fresh one.
  it('answers the very next call after a stuck one, without waiting', async () => {
    await expect(p.call('spin', {})).rejects.toThrow('The plugin took too long to answer');
    expect(await p.call('ping', {})).toBe('pong');
  });

  it('survives a function that exits the worker; the next call starts it again', async () => {
    await expect(p.call('quit', {})).rejects.toThrow('the plugin stopped');
    expect(await p.call('ping', {})).toBe('pong');
  });

  it('hands ctx.env what was saved, read again at every call', async () => {
    setPluginEnv('main', { TOKEN: 'abc', REGION: 'eu' });
    expect(((await p.call('echo', {})) as { env: unknown }).env).toEqual({ TOKEN: 'abc', REGION: 'eu' });
    setPluginEnv('main', { TOKEN: 'changed' });
    expect(((await p.call('echo', {})) as { env: unknown }).env).toEqual({ TOKEN: 'changed' });
    setPluginEnv('main', {});
    expect(((await p.call('echo', {})) as { env: unknown }).env).toEqual({});
  });

  it('writes ctx.log lines to the server log under the plugin id', async () => {
    expect(await p.call('say', { text: 'hello' })).toBe(true);
    await expect.poll(() => logs).toContain('[plugin main] said hello {"n":1}');
  });

  it('makes the request of ctx.fetch from the server, with method, headers and body', async () => {
    const answer = (await p.call('viaCtxFetch', { url: `${server.url}/echo` })) as {
      status: number;
      url: string;
      type: string;
      json: { method: string; headers: Record<string, string>; body: string };
    };
    expect(answer.status).toBe(200);
    expect(answer.url).toBe(`${server.url}/echo`);
    expect(answer.type).toBe('application/json');
    expect(answer.json.method).toBe('POST');
    expect(answer.json.headers['x-test']).toBe('ctx');
    expect(answer.json.headers['user-agent']).toBe('FixtureAgent/1');
    expect(answer.json.body).toBe('payload-ctx');
  });

  it('replaces the global fetch of the plugin by the server one', async () => {
    expect(await p.call('globalIsServerFetch', {})).toBe(true);
    const before = server.requests.length;
    const answer = (await p.call('viaGlobalFetch', { url: `${server.url}/echo` })) as {
      status: number;
      json: { method: string; headers: Record<string, string>; body: string };
    };
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({ method: 'PUT', body: 'payload-global' });
    expect(answer.json.headers['x-test']).toBe('global');
    expect(server.requests.length).toBe(before + 1);
  });

  it('reads ctx.fetchText as text, and throws on an answer that is not 2xx', async () => {
    expect(await p.call('viaFetchText', { url: `${server.url}/text` })).toBe('hello text');
    await expect(p.call('viaFetchText', { url: `${server.url}/missing` })).rejects.toThrow(
      `Provider answered 404 for ${server.url}/missing`,
    );
  });

  it('hands a non-2xx answer of ctx.fetch to the plugin as it is', async () => {
    expect(await p.call('rawStatus', { url: `${server.url}/missing` })).toEqual({
      status: 404,
      ok: false,
      text: 'nope',
    });
  });

  it('rejects ctx.fetch to a closed port in the plugin, not in the server', async () => {
    const closed = await startServer((_req, res) => res.end());
    await closed.close();
    await expect(p.call('viaFetchText', { url: `${closed.url}/text` })).rejects.toThrow();
    expect(await p.call('ping', {})).toBe('pong');
  });

  it('leaves the main thread global fetch alone, even under concurrent calls', async () => {
    const before = globalThis.fetch;
    const url = `${server.url}/echo`;
    await Promise.all([
      p.call('viaCtxFetch', { url }),
      p.call('viaGlobalFetch', { url }),
      p.call('viaFetchText', { url: `${server.url}/text` }),
      p.call('viaCtxFetch', { url }),
      p.call('viaGlobalFetch', { url }),
    ]);
    expect(globalThis.fetch).toBe(before);
    const res = await fetch(`${server.url}/text`);
    expect(await res.text()).toBe('hello text');
  });

  it('converts a Response answer to bytes with its content type', async () => {
    const answer = (await p.call('response', { url: `${server.url}/bytes` })) as {
      data: ArrayBuffer;
      mimeType?: string;
    };
    expect(answer.data).toBeInstanceOf(ArrayBuffer);
    expect(Buffer.from(answer.data).toString()).toBe('abcdefghij');
    expect(answer.mimeType).toBe('application/octet-stream');
  });

  it('converts a { response } answer to bytes, keeping its filename', async () => {
    const answer = (await p.call('wrapped', { url: `${server.url}/bytes` })) as {
      data: ArrayBuffer;
      filename?: string;
    };
    expect(Buffer.from(answer.data).toString()).toBe('abcdefghij');
    expect(answer.filename).toBe('w.bin');
  });

  it('passes { data } answers through, a typed array as its own bytes', async () => {
    const bytes = (await p.call('bytes', {})) as { data: ArrayBuffer; mimeType: string; filename: string };
    expect([...new Uint8Array(bytes.data)]).toEqual([1, 2, 3]);
    expect(bytes).toMatchObject({ mimeType: 'application/x-test', filename: 'x.bin' });
    const typed = (await p.call('typed', {})) as { data: ArrayBuffer };
    expect(typed.data).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(typed.data)]).toEqual([9, 8, 7]);
  });
});

describe('request cache', () => {
  const savedTtl = config.cache.ttlSec;
  afterEach(() => {
    config.cache.ttlSec = savedTtl;
  });

  /** A path no other test asked for, so the shared in-process cache holds nothing for it. */
  const fresh = (path = '/text') => `${path}?r=${randomUUID()}`;
  const hits = (path: string) => server.requests.filter((r) => r.url === path).length;

  /** Data functions (whose results are cached) next to one that is not, all asking the server. */
  const SEARCHER = String.raw`
export default {
  async searchPage(ctx, { url, query, cursor }) {
    const text = await ctx.fetchText(url);
    if (query === 'boom') throw new Error('search failed');
    return { items: [{ id: query, title: text + ' / ' + query + ' / ' + (cursor ?? '-') + ' / ' + (ctx.env.K ?? '-') }] };
  },
  async getTrack(ctx, { url, trackId }) {
    return { id: trackId, title: await ctx.fetchText(url) };
  },
  async plain(ctx, { url }) {
    return ctx.fetchText(url);
  },
};
`;

  /** Loads the searcher under `id` with these manifest settings. */
  async function searcher(id: string, settings: Record<string, unknown> = {}) {
    writePlugin(dir, id, { code: SEARCHER, manifest: manifest(settings) });
    return loadOne(id);
  }

  it('never caches what ctx.fetch answers: a function not in the cached list hits the source each time', async () => {
    const p = await searcher('raw', { cachePolicy: { fetch: 60 } });
    const path = fresh();
    expect(await p.call('plain', { url: `${server.url}${path}` })).toBe('hello text');
    expect(await p.call('plain', { url: `${server.url}${path}` })).toBe('hello text');
    expect(hits(path)).toBe(2);
    // The MAIN fixture's helpers are not data functions either.
    writePlugin(dir, 'main', { code: MAIN, manifest: manifest({ cachePolicy: { fetch: 60 } }) });
    const main = await loadOne('main');
    const other = fresh();
    await main.call('viaFetchText', { url: `${server.url}${other}` });
    await main.call('viaFetchText', { url: `${server.url}${other}` });
    expect(hits(other)).toBe(2);
  });

  it('answers a second identical search from the cache, without running the plugin or taking a rate-limit slot', async () => {
    const p = await searcher('cached', {
      cachePolicy: { fetch: 60 },
      // One request a minute: a second one that reached the source would outlast the call limit.
      rateLimits: { fetch: { max: 1, windowSeconds: 60 } },
    });
    const path = fresh();
    const t0 = Date.now();
    const first = await p.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    const second = await p.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(second).toEqual(first);
    expect(first).toEqual({ items: [{ id: 'rain', title: 'hello text / rain / - / -' }] });
    expect(hits(path)).toBe(1);
  });

  it('keeps one entry per set of arguments, whatever their key order', async () => {
    const p = await searcher('cached', { cachePolicy: { fetch: 60 } });
    const path = fresh();
    const url = `${server.url}${path}`;
    await p.call('searchPage', { url, query: 'rain', cursor: 'c2' });
    await p.call('searchPage', { cursor: 'c2', query: 'rain', url });
    expect(hits(path)).toBe(1);
    const other = (await p.call('searchPage', { url, query: 'wind', cursor: 'c2' })) as { items: { title: string }[] };
    expect(other.items[0].title).toBe('hello text / wind / c2 / -');
    await p.call('searchPage', { url, query: 'rain', cursor: 'c3' });
    expect(hits(path)).toBe(3);
  });

  it('caches getTrack too', async () => {
    const p = await searcher('cached', { cachePolicy: { fetch: 60 } });
    const path = fresh();
    await p.call('getTrack', { url: `${server.url}${path}`, trackId: 't1' });
    expect(await p.call('getTrack', { url: `${server.url}${path}`, trackId: 't1' })).toEqual({
      id: 't1',
      title: 'hello text',
    });
    expect(hits(path)).toBe(1);
  });

  it('caches nothing with cachePolicy fetch 0, even with a default TTL', async () => {
    config.cache.ttlSec = 60;
    const p = await searcher('uncached', { cachePolicy: { fetch: 0 } });
    const path = fresh();
    await p.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    await p.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    expect(hits(path)).toBe(2);
  });

  it('takes the shortest of the fetch and browse policies: browse 0 means no caching', async () => {
    const p = await searcher('shortest', { cachePolicy: { fetch: 60, browse: 0 } });
    const path = fresh();
    await p.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    await p.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    expect(hits(path)).toBe(2);
  });

  it('takes the default TTL when the manifest sets no cachePolicy', async () => {
    config.cache.ttlSec = 60;
    const p = await searcher('default-ttl');
    const path = fresh();
    await p.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    await p.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    expect(hits(path)).toBe(1);
  });

  it('caches nothing with no cachePolicy and the default TTL at 0', async () => {
    const p = await searcher('off');
    const path = fresh();
    await p.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    await p.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    expect(hits(path)).toBe(2);
  });

  it('does not keep an empty page: a bot-check page parses to no rows, and must not be served until the TTL ends', async () => {
    writePlugin(dir, 'emptyer', {
      code: String.raw`let n = 0; export default { searchPage(ctx) { n++; return n === 1 ? { items: [] } : { items: [{ id: 'x', title: 'n=' + n }] }; } };`,
      manifest: manifest({ cachePolicy: { fetch: 60 } }),
    });
    const p = await loadOne('emptyer');
    const path = fresh();
    const first = await p.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    expect(first).toEqual({ items: [] });
    const second = (await p.call('searchPage', { url: `${server.url}${path}`, query: 'rain' })) as {
      items: { title: string }[];
    };
    expect(second.items[0].title).toBe('n=2'); // the empty page was not cached: the plugin ran again
  });

  it('does not keep a search that throws: the next call runs again', async () => {
    const p = await searcher('cached', { cachePolicy: { fetch: 60 } });
    const path = fresh();
    await expect(p.call('searchPage', { url: `${server.url}${path}`, query: 'boom' })).rejects.toThrow('search failed');
    await expect(p.call('searchPage', { url: `${server.url}${path}`, query: 'boom' })).rejects.toThrow('search failed');
    expect(hits(path)).toBe(2);
  });

  it('makes a new entry when the plugin variables change', async () => {
    const p = await searcher('env-keyed', { cachePolicy: { fetch: 60 } });
    const path = fresh();
    const args = { url: `${server.url}${path}`, query: 'rain' };
    setPluginEnv('env-keyed', { K: 'one' });
    expect(((await p.call('searchPage', args)) as { items: { title: string }[] }).items[0].title).toMatch(/ one$/);
    setPluginEnv('env-keyed', { K: 'two' });
    expect(((await p.call('searchPage', args)) as { items: { title: string }[] }).items[0].title).toMatch(/ two$/);
    expect(hits(path)).toBe(2);
    // Back to the first variables: their entry is still there.
    setPluginEnv('env-keyed', { K: 'one' });
    expect(((await p.call('searchPage', args)) as { items: { title: string }[] }).items[0].title).toMatch(/ one$/);
    expect(hits(path)).toBe(2);
    setPluginEnv('env-keyed', {});
  });

  it('does not share entries between two plugins', async () => {
    writePlugin(dir, 'one', { code: SEARCHER, manifest: manifest({ cachePolicy: { fetch: 60 } }) });
    writePlugin(dir, 'two', { code: SEARCHER, manifest: manifest({ cachePolicy: { fetch: 60 } }) });
    await loadPlugins();
    const path = fresh();
    await loadedPlugin('one')!.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    await loadedPlugin('two')!.call('searchPage', { url: `${server.url}${path}`, query: 'rain' });
    expect(hits(path)).toBe(2);
  });

  /** Opens a source and reads it whole. */
  async function openAll(p: Plugin, source: unknown, type: 'cover' | 'preview' | 'download') {
    const opened = await p.open(source, type);
    const chunks: Buffer[] = [];
    for await (const chunk of opened.stream) chunks.push(Buffer.from(chunk as Uint8Array));
    return { ...opened, bytes: Buffer.concat(chunks) };
  }

  it('serves a second identical cover from the cache, without the network or a rate-limit slot', async () => {
    writePlugin(dir, 'covers', {
      code: MAIN,
      manifest: manifest({
        cachePolicy: { cover: 60 },
        // One cover a minute: a second one that took a slot would hang the test.
        rateLimits: { cover: { max: 1, windowSeconds: 60 } },
      }),
    });
    const p = await loadOne('covers');
    const path = fresh('/image');
    const t0 = Date.now();
    const first = await openAll(p, { url: `${server.url}${path}` }, 'cover');
    const second = await openAll(p, { url: `${server.url}${path}` }, 'cover');
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(hits(path)).toBe(1);
    expect(first.bytes.toString()).toBe('abcdefghij');
    expect(second.bytes.equals(first.bytes)).toBe(true);
    for (const opened of [first, second]) {
      expect(opened.status).toBe(200);
      expect(opened.headers.get('content-type')).toBe('image/png');
      expect(opened.headers.get('content-length')).toBe(String(opened.bytes.length));
    }
  });

  it.each(['/bytes', '/text'])('never caches a cover answered with a type that is not an image (%s)', async (route) => {
    writePlugin(dir, 'covers', { code: MAIN, manifest: manifest({ cachePolicy: { cover: 60 } }) });
    const p = await loadOne('covers');
    const path = fresh(route);
    const first = await openAll(p, { url: `${server.url}${path}` }, 'cover');
    const second = await openAll(p, { url: `${server.url}${path}` }, 'cover');
    expect(hits(path)).toBe(2);
    expect(second.bytes.equals(first.bytes)).toBe(true);
  });

  it('caches no cover with cachePolicy cover 0, even with a default TTL', async () => {
    config.cache.ttlSec = 60;
    writePlugin(dir, 'covers', { code: MAIN, manifest: manifest({ cachePolicy: { cover: 0 } }) });
    const p = await loadOne('covers');
    const path = fresh('/image');
    await openAll(p, { url: `${server.url}${path}` }, 'cover');
    await openAll(p, { url: `${server.url}${path}` }, 'cover');
    expect(hits(path)).toBe(2);
  });

  it('caches covers for the default TTL when the manifest sets no cachePolicy', async () => {
    config.cache.ttlSec = 60;
    writePlugin(dir, 'covers', { code: MAIN });
    const p = await loadOne('covers');
    const path = fresh('/image');
    await openAll(p, { url: `${server.url}${path}` }, 'cover');
    await openAll(p, { url: `${server.url}${path}` }, 'cover');
    expect(hits(path)).toBe(1);
  });

  it('throws on a cover that is not 2xx, and does not keep it', async () => {
    writePlugin(dir, 'covers', { code: MAIN, manifest: manifest({ cachePolicy: { cover: 60 } }) });
    const p = await loadOne('covers');
    const path = fresh('/missing');
    await expect(p.open({ url: `${server.url}${path}` }, 'cover')).rejects.toThrow('Provider answered 404');
    await expect(p.open({ url: `${server.url}${path}` }, 'cover')).rejects.toThrow('Provider answered 404');
    expect(hits(path)).toBe(2);
  });

  it.each(['preview', 'download'] as const)(
    'never caches a %s, whatever the cachePolicy or the default TTL',
    async (type) => {
      config.cache.ttlSec = 60;
      writePlugin(dir, 'media', {
        code: MAIN,
        manifest: manifest({ cachePolicy: { preview: 60, download: 60 } }),
      });
      const p = await loadOne('media');
      const path = fresh('/bytes');
      const first = await openAll(p, { url: `${server.url}${path}` }, type);
      const second = await openAll(p, { url: `${server.url}${path}` }, type);
      expect(hits(path)).toBe(2);
      expect(second.bytes.equals(first.bytes)).toBe(true);
    },
  );

  it('keeps one cover entry per set of init headers', async () => {
    writePlugin(dir, 'covers', { code: MAIN, manifest: manifest({ cachePolicy: { cover: 60 } }) });
    const p = await loadOne('covers');
    const path = fresh('/image');
    const url = `${server.url}${path}`;
    await openAll(p, { url, init: { headers: { referer: 'https://one.example/' } } }, 'cover');
    await openAll(p, { url, init: { headers: { referer: 'https://two.example/' } } }, 'cover');
    expect(hits(path)).toBe(2);
    // Each set again: both answered from the cache.
    await openAll(p, { url, init: { headers: { referer: 'https://one.example/' } } }, 'cover');
    await openAll(p, { url, init: { headers: { referer: 'https://two.example/' } } }, 'cover');
    expect(hits(path)).toBe(2);
    const seen = server.requests.filter((r) => r.url === path).map((r) => r.headers.referer);
    expect(seen).toEqual(['https://one.example/', 'https://two.example/']);
  });
});

describe('rate limits', () => {
  it('holds the second fetch of a limited plugin, and does not slow another plugin', async () => {
    config.pluginCallTimeoutMs = 5000;
    writePlugin(dir, 'limited', {
      code: MAIN,
      manifest: manifest({ rateLimits: { fetch: { max: 1, windowSeconds: 1 } } }),
    });
    writePlugin(dir, 'free', { code: MAIN });
    await loadPlugins();
    const url = `${server.url}/text`;
    const limited = loadedPlugin('limited')!.call('twoFetches', { url }) as Promise<number>;
    const free = loadedPlugin('free')!.call('twoFetches', { url }) as Promise<number>;
    const [slow, fast] = await Promise.all([limited, free]);
    expect(slow).toBeGreaterThanOrEqual(900);
    expect(fast).toBeLessThan(500);
  });
});

describe('open', () => {
  let p: Plugin;
  beforeEach(async () => {
    writePlugin(dir, 'main', {
      code: MAIN,
      manifest: manifest({ rateLimits: { cover: { max: 100, windowSeconds: 1 } } }),
    });
    p = await loadOne('main');
  });

  it('streams { data } bytes with their length and type', async () => {
    const opened = await p.open(
      { data: new Uint8Array([104, 105]).buffer, mimeType: 'text/plain', filename: 'hi.txt' },
      'download',
    );
    expect(opened.status).toBe(200);
    expect(opened.headers.get('content-length')).toBe('2');
    expect(opened.headers.get('content-type')).toBe('text/plain');
    expect(opened.filename).toBe('hi.txt');
    expect(await text(opened.stream)).toBe('hi');
  });

  it('streams the bytes a plugin answered', async () => {
    const opened = await p.open(await p.call('bytes', {}), 'preview');
    expect(opened.headers.get('content-length')).toBe('3');
    const chunks: Buffer[] = [];
    for await (const chunk of opened.stream) chunks.push(Buffer.from(chunk as Uint8Array));
    expect([...Buffer.concat(chunks)]).toEqual([1, 2, 3]);
  });

  it('fetches a { url, init } source with its headers and passes the range on', async () => {
    const before = server.requests.length;
    const opened = await p.open(
      { url: `${server.url}/bytes`, init: { headers: { 'x-token': 'secret', referer: 'https://site.example/' } } },
      'preview',
      'bytes=2-5',
    );
    expect(opened.status).toBe(206);
    expect(opened.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(await text(opened.stream)).toBe('cdef');
    const seen = server.requests[before];
    expect(seen.method).toBe('GET');
    expect(seen.headers['x-token']).toBe('secret');
    expect(seen.headers.referer).toBe('https://site.example/');
    expect(seen.headers.range).toBe('bytes=2-5');
  });

  it('uses the method of init, and names the file after the URL', async () => {
    const before = server.requests.length;
    const opened = await p.open({ url: `${server.url}/files/my%20song.wav`, init: { method: 'POST' } }, 'download');
    expect(opened.status).toBe(200);
    expect(opened.filename).toBe('my song.wav');
    expect(await text(opened.stream)).toBe('abcdefghij');
    expect(server.requests[before].method).toBe('POST');
  });

  it('prefers the filename the source gives', async () => {
    const opened = await p.open({ url: `${server.url}/files/x.bin`, filename: 'given.ogg' }, 'download');
    expect(opened.filename).toBe('given.ogg');
    await text(opened.stream);
  });

  it('throws on a URL answering anything but 2xx', async () => {
    await expect(p.open({ url: `${server.url}/missing` }, 'cover')).rejects.toThrow('Provider answered 404');
  });

  it.each([[null], [undefined], [42], ['https://example.com/a.mp3'], [{}], [{ url: 5 }], [{ data: 'text' }]])(
    'throws on an answer that is neither a url nor data (%j)',
    async (source) => {
      await expect(p.open(source, 'download')).rejects.toThrow('The plugin did not answer with a url or data');
    },
  );
});

describe('plugin variables', () => {
  it('reads what was saved, and nothing for a plugin without any', () => {
    expect(pluginEnv('never-set')).toEqual({});
    setPluginEnv('vars', { A: '1', B: '' });
    expect(pluginEnv('vars')).toEqual({ A: '1', B: '' });
  });

  it('ignores a stored value that is not an object of strings', () => {
    writeSetting('plugin.garbage.env', 'not json');
    expect(pluginEnv('garbage')).toEqual({});
    writeSetting('plugin.list.env', '["a"]');
    expect(pluginEnv('list')).toEqual({});
    writeSetting('plugin.mixed.env', JSON.stringify({ keep: 'yes', drop: 3, nope: null }));
    expect(pluginEnv('mixed')).toEqual({ keep: 'yes' });
  });
});
