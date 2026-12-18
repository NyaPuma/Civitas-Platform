import { RateLimitError } from "./errors.ts";

/**
 * Per-tenant FIFO concurrency limiter for CPU-heavy work. A freed slot is
 * handed directly to the next waiter (no over-admission race). State is
 * removed when a tenant has no active or queued work.
 */
export interface TenantBulkhead {
  run<T>(tenantId: string, fn: () => Promise<T>): Promise<T>;
}

interface TenantState {
  active: number;
  queue: Array<() => void>;
}

export interface TenantBulkheadOptions {
  maxPerTenant: number;
  maxQueuedPerTenant: number;
}

export function createTenantBulkhead(
  options: TenantBulkheadOptions,
): TenantBulkhead {
  const max = Math.max(1, options.maxPerTenant);
  const maxQueued = Math.max(0, options.maxQueuedPerTenant);
  const tenants = new Map<string, TenantState>();

  function stateFor(tenantId: string): TenantState {
    let state = tenants.get(tenantId);
    if (!state) {
      state = { active: 0, queue: [] };
      tenants.set(tenantId, state);
    }
    return state;
  }

  async function acquire(tenantId: string): Promise<void> {
    const state = stateFor(tenantId);
    if (state.active < max) {
      state.active += 1;
      return;
    }
    if (state.queue.length >= maxQueued) {
      throw new RateLimitError(1);
    }
    await new Promise<void>((resolve) => state.queue.push(resolve));
    // The released slot was transferred to this waiter: active is unchanged.
  }

  function release(tenantId: string): void {
    const state = tenants.get(tenantId);
    if (!state) return;
    const next = state.queue.shift();
    if (next) {
      next();
      return;
    }
    state.active -= 1;
    if (state.active === 0) tenants.delete(tenantId);
  }

  return {
    async run<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
      await acquire(tenantId);
      try {
        return await fn();
      } finally {
        release(tenantId);
      }
    },
  };
}
