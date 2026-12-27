export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number
  ) {}

  check(key: string, now = Date.now()): RateLimitResult {
    const cutoff = now - this.windowMs;
    const list = this.hits.get(key) ?? [];
    while (list.length > 0 && list[0] <= cutoff) {
      list.shift();
    }

    if (list.length >= this.maxRequests) {
      const retryAfterMs = Math.max(100, list[0] + this.windowMs - now);
      this.hits.set(key, list);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    list.push(now);
    this.hits.set(key, list);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - list.length),
      retryAfterSeconds: 0,
    };
  }

  /**
   * Used for failed-login-only throttling: successful logins are NOT counted,
   * so load tests and normal users are never blocked.
   */
  isBlocked(key: string, now = Date.now()): RateLimitResult {
    const cutoff = now - this.windowMs;
    const list = this.hits.get(key) ?? [];
    while (list.length > 0 && list[0] <= cutoff) list.shift();
    this.hits.set(key, list);
    if (list.length >= this.maxRequests) {
      const retryAfterMs = Math.max(100, list[0] + this.windowMs - now);
      return { allowed: false, remaining: 0, retryAfterSeconds: Math.ceil(retryAfterMs / 1000) };
    }
    return { allowed: true, remaining: this.maxRequests - list.length, retryAfterSeconds: 0 };
  }

  recordFailure(key: string, now = Date.now()): void {
    this.check(key, now);
  }

  clear(key: string): void {
    this.hits.delete(key);
  }
}
