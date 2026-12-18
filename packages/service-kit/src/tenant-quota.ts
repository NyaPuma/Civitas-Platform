/**
 * Per-tenant token bucket, held in process memory. Each replica enforces the
 * budget independently (effective platform limit = replicas x limit); a
 * distributed limiter in Redis is the follow-up when replicas share traffic.
 * Memory is bounded by the active tenant count plus a periodic sweep.
 */
export interface TenantQuota {
  consume(tenantId: string): { allowed: boolean; retryAfterSeconds: number };
}

interface Bucket {
  tokens: number;
  updatedAt: number;
}

export interface TenantQuotaOptions {
  limitPerMinute: number;
  now?: () => number;
}

const IDLE_SWEEP_MS = 120_000;

export function createTenantQuota(options: TenantQuotaOptions): TenantQuota {
  // Burst capacity is ~10 seconds of budget (minimum 5) so sustained abuse is
  // throttled quickly instead of being allowed a full minute's burst.
  const capacity = Math.max(5, Math.ceil(options.limitPerMinute / 6));
  const refillPerMs = options.limitPerMinute / 60_000;
  const now = options.now ?? (() => Date.now());
  const buckets = new Map<string, Bucket>();
  let lastSweep = now();

  return {
    consume(tenantId) {
      const at = now();
      if (at - lastSweep > 60_000) {
        for (const [key, bucket] of buckets) {
          if (at - bucket.updatedAt > IDLE_SWEEP_MS) buckets.delete(key);
        }
        lastSweep = at;
      }
      const bucket = buckets.get(tenantId) ?? { tokens: capacity, updatedAt: at };
      bucket.tokens = Math.min(
        capacity,
        bucket.tokens + (at - bucket.updatedAt) * refillPerMs,
      );
      bucket.updatedAt = at;
      if (bucket.tokens < 1) {
        buckets.set(tenantId, bucket);
        return {
          allowed: false,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((1 - bucket.tokens) / refillPerMs / 1000),
          ),
        };
      }
      bucket.tokens -= 1;
      buckets.set(tenantId, bucket);
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}
