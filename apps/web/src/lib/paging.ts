/** Largest page the list APIs accept. */
export const PAGE_LIMIT = 100;

/**
 * Ceiling for summary paging: 10 pages of 100 records. Counts are exact up to
 * this many records and a lower bound beyond it; the walk never runs forever.
 */
export const MAX_PAGES = 10;

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/**
 * Collects every cursor page up to the documented ceiling. A failed page
 * (null) stops the walk and keeps the pages already read.
 */
export async function collectPages<T>(
  fetchPage: (cursor: string | null) => Promise<Page<T> | null>,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const body = await fetchPage(cursor);
    if (!body) break;
    items.push(...body.items);
    if (!body.nextCursor) break;
    cursor = body.nextCursor;
  }
  return items;
}
