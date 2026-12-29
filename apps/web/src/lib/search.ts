/** Pure helpers for the unified public portal search. */

export interface SearchHit {
  group: string;
  title: string;
  text: string;
  href: string;
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function matchesSearchQuery(texts: string[], query: string): boolean {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return false;
  return texts.some((text) => normalizeSearchText(text).includes(normalizedQuery));
}

export function filterSearchHits(hits: SearchHit[], query: string): SearchHit[] {
  if (!normalizeSearchText(query)) return [];
  return hits.filter((hit) => matchesSearchQuery([hit.title, hit.text], query));
}

export function groupSearchHits(hits: SearchHit[]): Array<[string, SearchHit[]]> {
  const groups = new Map<string, SearchHit[]>();
  for (const hit of hits) {
    const group = groups.get(hit.group);
    if (group) group.push(hit);
    else groups.set(hit.group, [hit]);
  }
  return [...groups.entries()];
}
