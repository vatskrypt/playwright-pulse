export class SlidingWindowRateLimiter {
  private timestamps: number[] = [];
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(
    maxRequests: number,
    windowMs = 60_000,
    now: () => number = () => Date.now()
  ) {
    this.maxRequests = Math.max(1, maxRequests);
    this.windowMs = windowMs;
    this.now = now;
  }

  checkAndConsume(): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
    const current = this.now();
    this.timestamps = this.timestamps.filter((t) => current - t < this.windowMs);

    if (this.timestamps.length >= this.maxRequests) {
      const oldest = this.timestamps[0];
      const retryMs = Math.max(1000, this.windowMs - (current - oldest));
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil(retryMs / 1000),
      };
    }

    this.timestamps.push(current);
    return { allowed: true };
  }

  reset(): void {
    this.timestamps = [];
  }
}
