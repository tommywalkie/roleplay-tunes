import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RateLimiter, RateLimits } from './rate-limit.js';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('RateLimiter', () => {
  it('lets `max` requests start at once and holds the next until the oldest leaves the window', async () => {
    const limiter = new RateLimiter({ max: 2, windowSeconds: 1 });
    const started: number[] = [];
    for (const n of [1, 2, 3]) void limiter.acquire().then(() => started.push(n));

    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual([1, 2]);

    await vi.advanceTimersByTimeAsync(999);
    expect(started, 'still inside the window of the first one').toEqual([1, 2]);

    await vi.advanceTimersByTimeAsync(1);
    expect(started).toEqual([1, 2, 3]);
  });

  it('waits instead of failing, and keeps the arrival order', async () => {
    const limiter = new RateLimiter({ max: 1, windowSeconds: 1 });
    const started: string[] = [];
    const all = ['a', 'b', 'c', 'd'].map((name) => limiter.acquire().then(() => started.push(name)));

    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(['a']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(started).toEqual(['a', 'b']);
    // A newcomer queues behind the ones already waiting.
    all.push(limiter.acquire().then(() => started.push('e')));
    await vi.advanceTimersByTimeAsync(1000);
    expect(started).toEqual(['a', 'b', 'c']);
    await vi.advanceTimersByTimeAsync(2000);
    expect(started).toEqual(['a', 'b', 'c', 'd', 'e']);
    await expect(Promise.all(all)).resolves.toHaveLength(5);
  });

  it('frees slots as the window slides, not all at once', async () => {
    const limiter = new RateLimiter({ max: 2, windowSeconds: 10 });
    const started: number[] = [];
    void limiter.acquire().then(() => started.push(1));
    await vi.advanceTimersByTimeAsync(4000);
    void limiter.acquire().then(() => started.push(2));
    void limiter.acquire().then(() => started.push(3));
    void limiter.acquire().then(() => started.push(4));
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual([1, 2]);
    // The first started at 0 s: a slot opens at 10 s, the next one at 14 s.
    await vi.advanceTimersByTimeAsync(6000);
    expect(started).toEqual([1, 2, 3]);
    await vi.advanceTimersByTimeAsync(3999);
    expect(started).toEqual([1, 2, 3]);
    await vi.advanceTimersByTimeAsync(1);
    expect(started).toEqual([1, 2, 3, 4]);
  });
});

describe('RateLimits', () => {
  it('never holds a type that has no limit, even while a limited one is saturated', async () => {
    const limits = new RateLimits({ fetch: { max: 1, windowSeconds: 60 } });
    const started: string[] = [];
    void limits.acquire('fetch').then(() => started.push('fetch 1'));
    void limits.acquire('fetch').then(() => started.push('fetch 2'));
    for (let i = 0; i < 20; i++) void limits.acquire('download').then(() => started.push('download'));

    await vi.advanceTimersByTimeAsync(0);
    expect(started.filter((s) => s === 'download')).toHaveLength(20);
    expect(started).toContain('fetch 1');
    expect(started).not.toContain('fetch 2');

    await vi.advanceTimersByTimeAsync(60_000);
    expect(started).toContain('fetch 2');
  });

  it('holds nothing when no limits are given', async () => {
    const limits = new RateLimits();
    let done = 0;
    await Promise.all(Array.from({ length: 50 }, () => limits.acquire('fetch').then(() => done++)));
    expect(done).toBe(50);
  });

  it('keeps one limiter per type', async () => {
    const limits = new RateLimits({
      fetch: { max: 1, windowSeconds: 1 },
      preview: { max: 1, windowSeconds: 1 },
    });
    const started: string[] = [];
    for (const type of ['fetch', 'preview', 'fetch', 'preview']) {
      void limits.acquire(type).then(() => started.push(type));
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(['fetch', 'preview']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(started.sort()).toEqual(['fetch', 'fetch', 'preview', 'preview']);
  });
});
