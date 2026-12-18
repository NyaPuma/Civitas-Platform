import { createClient } from "redis";

/**
 * Creates a Redis client with bounded connection behaviour. Callers decide
 * whether Redis is required (fail closed) or optional (cache only).
 */
export function createRedisClient(url: string) {
  const client = createClient({
    url,
    socket: { connectTimeout: 2_000, reconnectStrategy: false },
  });
  return client;
}

export type RedisClient = ReturnType<typeof createRedisClient>;

export async function connectRedis(
  url: string,
  onError?: (error: unknown) => void,
): Promise<RedisClient | null> {
  const client = createRedisClient(url);
  client.on("error", (error) => onError?.(error));
  try {
    await client.connect();
    return client;
  } catch {
    client.destroy();
    return null;
  }
}
