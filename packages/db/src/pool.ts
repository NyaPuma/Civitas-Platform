import pg from "pg";

export interface DatabaseOptions {
  connectionString: string;
  applicationName: string;
  max?: number;
  statementTimeoutMillis?: number;
  onPoolError?: (error: Error) => void;
}

export function createPool(options: DatabaseOptions): pg.Pool {
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    application_name: options.applicationName,
    max: options.max ?? 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: options.statementTimeoutMillis ?? 15_000,
    query_timeout: options.statementTimeoutMillis ?? 15_000,
  });
  pool.on("error", (error) => {
    options.onPoolError?.(error);
  });
  return pool;
}

export type { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";
export { pg };
