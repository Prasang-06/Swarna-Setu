// =============================================================================
// AURIVON — MODULE 13: IN-MEMORY SLIDING-WINDOW RATE LIMITER
// =============================================================================

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
}

interface RateLimitBucket {
  timestamps: number[];
}

// In-memory sliding-window store
const store = new Map<string, RateLimitBucket>();

// Automatically prune empty or stale buckets periodically
let lastCleanup = Date.now();
const CLEANUP_INTERVAL_MS = 60_000; // 1 minute

function pruneStaleEntries(now: number, windowMs: number) {
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) return;
  lastCleanup = now;

  for (const [key, bucket] of store.entries()) {
    bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < windowMs);
    if (bucket.timestamps.length === 0) {
      store.delete(key);
    }
  }
}

/**
 * Checks whether a request key (e.g. IP + endpoint) exceeds the specified rate limit
 * within a sliding time window.
 *
 * @param key Unique identifier for the client and operation (e.g. "analytics:192.168.1.1")
 * @param limit Maximum number of requests allowed within window
 * @param windowMs Time window in milliseconds (default: 60,000ms = 1 minute)
 */
export function checkRateLimit(
  key: string,
  limit: number = 60,
  windowMs: number = 60_000
): RateLimitResult {
  const now = Date.now();
  pruneStaleEntries(now, windowMs);

  let bucket = store.get(key);
  if (!bucket) {
    bucket = { timestamps: [] };
    store.set(key, bucket);
  }

  // Filter timestamps outside current sliding window
  const windowStart = now - windowMs;
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > windowStart);

  if (bucket.timestamps.length >= limit) {
    const oldestTimestamp = bucket.timestamps[0];
    const resetAt = oldestTimestamp + windowMs;
    return {
      success: false,
      limit,
      remaining: 0,
      resetAt,
    };
  }

  // Record this request
  bucket.timestamps.push(now);
  const remaining = Math.max(0, limit - bucket.timestamps.length);
  const resetAt = bucket.timestamps[0] + windowMs;

  return {
    success: true,
    limit,
    remaining,
    resetAt,
  };
}

/**
 * Helper to extract client IP address from standard headers in Next.js requests.
 */
export function resolveClientIp(headers: Headers): string {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    return forwardedFor.split(",")[0].trim();
  }
  const realIp = headers.get("x-real-ip");
  if (realIp) {
    return realIp.trim();
  }
  return "127.0.0.1";
}

/**
 * Resets the in-memory rate limiter store (primarily for unit/integration testing).
 */
export function resetRateLimiterStore(): void {
  store.clear();
}
