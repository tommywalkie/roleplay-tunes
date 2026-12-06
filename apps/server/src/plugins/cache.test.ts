import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { config } from '../config.js';
import { cacheGet, cacheKey, cacheSet, closeCache, type CachedResponse } from './cache.js';

afterAll(async () => {
  await closeCache();
});

const base = {
  plugin: 'archive',
  type: 'fetch',
  method: 'GET',
  url: 'https://site.example/a?b=1',
  headers: [
    ['accept', 'text/html'],
    ['user-agent', 'Fixture/1'],
  ] as [string, string][],
  body: null,
};

const response = (over: Partial<CachedResponse> = {}): CachedResponse => ({
  url: 'https://site.example/a',
  status: 200,
  statusText: 'OK',
  headers: [['content-type', 'text/plain']],
  body: Buffer.from('hello').toString('base64'),
  ...over,
});

describe('cacheKey', () => {
  it('runs in node-cache mode in the tests', () => {
    expect(config.cache.mode).toBe('node-cache');
  });

  it('is the same for the same request, whatever the header order', () => {
    const key = cacheKey(base);
    expect(cacheKey({ ...base })).toBe(key);
    expect(cacheKey({ ...base, headers: [...base.headers].reverse() })).toBe(key);
    expect(key).toMatch(/^[0-9a-f]{40}$/);
  });

  it('ignores the case of header names', () => {
    const upper = base.headers.map(([name, value]) => [name.toUpperCase(), value] as [string, string]);
    expect(cacheKey({ ...base, headers: upper })).toBe(cacheKey(base));
  });

  // [B, a] and [b, A] are the same headers: the sort must not depend on the names' case.
  it('ignores the case of header names even when it changes their order', () => {
    const one = cacheKey({ ...base, headers: [['B', '1'], ['a', '2']] });
    const two = cacheKey({ ...base, headers: [['b', '1'], ['A', '2']] });
    expect(one).toBe(two);
  });

  it('defaults the method to GET', () => {
    expect(cacheKey({ ...base, method: undefined })).toBe(cacheKey(base));
  });

  it.each([
    ['plugin', { plugin: 'other' }],
    ['type', { type: 'browse' }],
    ['method', { method: 'POST' }],
    ['url', { url: 'https://site.example/a?b=2' }],
    ['header value', { headers: [['accept', 'application/json'], base.headers[1]] as [string, string][] }],
    ['extra header', { headers: [...base.headers, ['referer', 'https://site.example/'] as [string, string]] }],
    ['no headers', { headers: undefined }],
    ['body', { body: Buffer.from('q=1') }],
  ])('differs by %s', (_name, change) => {
    expect(cacheKey({ ...base, ...change })).not.toBe(cacheKey(base));
  });

  it('differs between two bodies, and treats an empty body as none', () => {
    const one = cacheKey({ ...base, body: Buffer.from('q=1') });
    const two = cacheKey({ ...base, body: Buffer.from('q=2') });
    expect(one).not.toBe(two);
    expect(cacheKey({ ...base, body: Buffer.alloc(0) })).toBe(cacheKey(base));
  });
});

describe('cacheGet and cacheSet', () => {
  it('reads back what was stored', async () => {
    const key = cacheKey({ ...base, url: `https://site.example/${randomUUID()}` });
    const value = response();
    await cacheSet(key, value, 60);
    expect(await cacheGet(key)).toEqual(value);
  });

  it('keeps an empty body as null', async () => {
    const key = cacheKey({ ...base, url: `https://site.example/${randomUUID()}` });
    await cacheSet(key, response({ status: 204, body: null }), 60);
    expect(await cacheGet(key)).toEqual(response({ status: 204, body: null }));
  });

  it('stores nothing with a TTL of 0 or less', async () => {
    const key = cacheKey({ ...base, url: `https://site.example/${randomUUID()}` });
    await cacheSet(key, response(), 0);
    expect(await cacheGet(key)).toBeUndefined();
    await cacheSet(key, response(), -5);
    expect(await cacheGet(key)).toBeUndefined();
  });

  it('answers undefined on a miss', async () => {
    expect(await cacheGet(cacheKey({ ...base, url: `https://site.example/${randomUUID()}` }))).toBeUndefined();
  });

  it('replaces an entry stored again under the same key', async () => {
    const key = cacheKey({ ...base, url: `https://site.example/${randomUUID()}` });
    await cacheSet(key, response({ statusText: 'first' }), 60);
    await cacheSet(key, response({ statusText: 'second' }), 60);
    expect((await cacheGet(key))?.statusText).toBe('second');
  });
});

describe('closeCache', () => {
  it('can be called with no store open, and twice', async () => {
    await closeCache();
    await expect(closeCache()).resolves.toBeUndefined();
  });

  it('rebuilds the store on the next use', async () => {
    const key = cacheKey({ ...base, url: `https://site.example/${randomUUID()}` });
    await cacheSet(key, response(), 60);
    await closeCache();
    // A fresh in-process store: the old entries went with the old one.
    expect(await cacheGet(key)).toBeUndefined();
    await cacheSet(key, response(), 60);
    expect(await cacheGet(key)).toEqual(response());
  });
});
