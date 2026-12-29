import { describe, expect, it } from "vitest";
import {
  filterSearchHits,
  groupSearchHits,
  matchesSearchQuery,
  normalizeSearchText,
  type SearchHit,
} from "./search.ts";

describe("public search matching", () => {
  it("is accent- and case-insensitive", () => {
    expect(normalizeSearchText("Proteção Civil")).toBe("protecao civil");
    expect(matchesSearchQuery(["Proteção Civil avisa"], "PROTECAO")).toBe(true);
    expect(matchesSearchQuery(["Festa da aldeia"], "protecao")).toBe(false);
  });

  it("returns no hits for an empty query and groups by source", () => {
    const hits: SearchHit[] = [
      { group: "notices", title: "Aviso de chuva", text: "Proteção civil", href: "/" },
      { group: "events", title: "Festa", text: "chuvada de música", href: "/events" },
      { group: "notices", title: "Outra chuva", text: "texto", href: "/" },
    ];
    expect(filterSearchHits(hits, "  ")).toEqual([]);
    const filtered = filterSearchHits(hits, "chuva");
    expect(filtered).toHaveLength(3);
    expect(groupSearchHits(filtered).map(([group]) => group)).toEqual([
      "notices",
      "events",
    ]);
  });
});
