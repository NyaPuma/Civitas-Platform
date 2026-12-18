import type { MetricsRegistry } from "@civitas/observability";
import type { RedisClient } from "@civitas/service-kit";

const TTL_SECONDS = 300;

/**
 * Tenant-aware tile cache. Keys must already be tenant-scoped by the caller
 * (see layers.ts). Concurrent misses for the same key are coalesced inside
 * this process; cross-instance stampede protection is bounded by the TTL and
 * is a documented follow-up.
 */
export class TileCache {
  private readonly hits;
  private readonly misses;
  private readonly inflight = new Map<string, Promise<Buffer>>();

  constructor(
    private readonly redis: RedisClient | null,
    metrics: MetricsRegistry,
  ) {
    this.hits = metrics.counter(
      "geospatial_tile_cache_hits_total",
      "Vector tile cache hits",
    );
    this.misses = metrics.counter(
      "geospatial_tile_cache_misses_total",
      "Vector tile cache misses",
    );
  }

  stats(): { hits: number; misses: number } {
    return {
      hits: this.hits.value(),
      misses: this.misses.value(),
    };
  }

  async get(key: string, compute: () => Promise<Buffer>): Promise<Buffer> {
    if (this.redis) {
      try {
        const cached = await this.redis.get(key);
        if (cached !== null) {
          this.hits.inc();
          return Buffer.from(cached, "base64");
        }
      } catch {
        // Cache failures degrade to the database path.
      }
    }
    const pending = this.inflight.get(key);
    if (pending) return pending;
    this.misses.inc();
    const promise = (async () => {
      const value = await compute();
      if (this.redis && value.length > 0) {
        try {
          await this.redis.set(key, value.toString("base64"), {
            EX: TTL_SECONDS,
          });
        } catch {
          // Ignore cache write failures.
        }
      }
      return value;
    })();
    this.inflight.set(key, promise);
    try {
      return await promise;
    } finally {
      this.inflight.delete(key);
    }
  }
}
