import type { RedisClient } from "./redis.ts";
/**
 * Per-tenant token bucket, held in process memory. Each replica enforces the
 * budget independently (effective platform limit = replicas x limit); a
 * distributed limiter in Redis is the follow-up when replicas share traffic.
 * Memory is bounded by the active tenant count plus a periodic sweep.
 */
export interface QuotaResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface TenantQuota {
  consume(tenantId: string): QuotaResult;
}

export interface AsyncTenantQuota {
  consume(tenantId: string): Promise<QuotaResult>;
}

export type QuotaBackend = TenantQuota | AsyncTenantQuota;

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

// Token bucket in Redis, atomic via Lua. KEYS[1] = bucket, ARGV =
// capacity, refill per ms, now (ms), ttl (ms).
const REDIS_TOKEN_BUCKET = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refill = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local ttl = tonumber(ARGV[4])
local bucket = redis.call('HMGET', key, 'tokens', 'ts')
local tokens = tonumber(bucket[1])
local ts = tonumber(bucket[2])
if tokens == nil or ts == nil then
  tokens = capacity
  ts = now
end
tokens = math.min(capacity, tokens + math.max(0, now - ts) * refill)
local allowed = 0
local retry = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
else
  retry = math.ceil((1 - tokens) / refill / 1000)
  if retry < 1 then retry = 1 end
end
redis.call('HSET', key, 'tokens', tokens, 'ts', now)
redis.call('PEXPIRE', key, ttl)
return { allowed, retry }
`;

export interface RedisTenantQuotaOptions {
  redis: RedisClient;
  limitPerMinute: number;
  now?: () => number;
  keyPrefix?: string;
}

/**
 * Global per-tenant quota shared by every replica through Redis. Falls back to
 * nothing on its own: callers choose `createQuotaBackend` to degrade to the
 * in-process limiter when Redis is unavailable.
 */
export function createRedisTenantQuota(
  options: RedisTenantQuotaOptions,
): AsyncTenantQuota {
  const limit = Math.max(1, options.limitPerMinute);
  const capacity = Math.max(5, Math.ceil(limit / 6));
  const refillPerMs = limit / 60_000;
  const ttlMs = Math.ceil(capacity / refillPerMs) + 60_000;
  const now = options.now ?? (() => Date.now());
  const prefix = options.keyPrefix ?? "rl";
  return {
    async consume(tenantId) {
      const result = (await options.redis.eval(REDIS_TOKEN_BUCKET, {
        keys: [`${prefix}:${tenantId}:http`],
        arguments: [
          String(capacity),
          String(refillPerMs),
          String(now()),
          String(ttlMs),
        ],
      })) as [number | string, number | string];
      return {
        allowed: Number(result[0]) === 1,
        retryAfterSeconds: Number(result[1]),
      };
    },
  };
}

/** Uses the shared Redis limiter when available, else the per-process one. */
export function createQuotaBackend(options: {
  redis: RedisClient | null;
  limitPerMinute: number;
  /** Service scope for the shared Redis bucket (e.g. "content"). */
  scope?: string;
}): QuotaBackend {
  if (options.redis) {
    return createRedisTenantQuota({
      redis: options.redis,
      limitPerMinute: options.limitPerMinute,
      ...(options.scope ? { keyPrefix: `rl:${options.scope}` } : {}),
    });
  }
  return createTenantQuota({ limitPerMinute: options.limitPerMinute });
}
