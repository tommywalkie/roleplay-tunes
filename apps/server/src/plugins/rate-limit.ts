/**
 * The rate limit of one plugin for one request type: at most `max` requests started in any
 * window of `windowSeconds`. A request over the limit waits for a free slot, in arrival order;
 * it never fails because of the limit.
 */
export interface RateLimit {
  max: number;
  windowSeconds: number;
}

export class RateLimiter {
  private readonly starts: number[] = [];
  private tail: Promise<void> = Promise.resolve();
  private readonly windowMs: number;

  constructor(private readonly limit: RateLimit) {
    this.windowMs = limit.windowSeconds * 1000;
  }

  /** Resolves once this request may start, and counts it. */
  acquire(): Promise<void> {
    const turn = this.tail.then(async () => {
      for (;;) {
        const now = Date.now();
        while (this.starts.length > 0 && this.starts[0] <= now - this.windowMs) this.starts.shift();
        if (this.starts.length < this.limit.max) {
          this.starts.push(now);
          return;
        }
        const wait = this.starts[0] + this.windowMs - now;
        await new Promise((resolve) => setTimeout(resolve, Math.max(1, wait)));
      }
    });
    this.tail = turn;
    return turn;
  }
}

/** The limiters of one plugin, by request type. A type with no limit set is never held. */
export class RateLimits {
  private readonly limiters = new Map<string, RateLimiter>();

  constructor(limits: Record<string, RateLimit> = {}) {
    for (const [type, limit] of Object.entries(limits)) {
      this.limiters.set(type, new RateLimiter(limit));
    }
  }

  async acquire(type: string): Promise<void> {
    await this.limiters.get(type)?.acquire();
  }
}
