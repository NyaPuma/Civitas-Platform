import type { PoolClient, QueryResultRow } from "pg";

export interface Pagination {
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface ListParams {
  limit: number;
  offset: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: Pagination;
}

/**
 * Executes a paginated query with a separate COUNT query.
 * Both queries run in parallel within the same transaction.
 *
 * @param client - The transaction client
 * @param options - Query configuration
 * @param options.countSql - SQL for counting total rows (must return `count` column as text)
 * @param options.countParams - Parameters for the count query
 * @param options.dataSql - SQL for fetching the page data (WITHOUT LIMIT/OFFSET — they are appended)
 * @param options.dataParams - Parameters for the data query (WITHOUT limit/offset)
 * @param options.params - Pagination parameters (limit, offset)
 * @param options.mapRow - Optional row mapper
 */
export async function paginatedQuery<T extends QueryResultRow, R = T>(
  client: PoolClient,
  options: {
    countSql: string;
    countParams: unknown[];
    dataSql: string;
    dataParams: unknown[];
    params: ListParams;
    mapRow?: (row: T) => R;
  },
): Promise<PaginatedResult<R>> {
  const { countSql, countParams, dataSql, dataParams, params, mapRow } = options;
  const limitParam = dataParams.length + 1;
  const offsetParam = dataParams.length + 2;

  const [dataResult, countResult] = await Promise.all([
    client.query<T>(`${dataSql} LIMIT $${limitParam} OFFSET $${offsetParam}`, [
      ...dataParams,
      params.limit,
      params.offset,
    ]),
    client.query<{ count: string }>(countSql, countParams),
  ]);

  const total = Number(countResult.rows[0]?.count ?? 0);
  const items = mapRow
    ? dataResult.rows.map(mapRow)
    : (dataResult.rows as unknown as R[]);

  return {
    items,
    pagination: {
      total,
      limit: params.limit,
      offset: params.offset,
      hasMore: params.offset + params.limit < total,
    },
  };
}
