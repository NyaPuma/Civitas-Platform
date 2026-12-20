import { expect, it } from "vitest";
import { collectPages, MAX_PAGES } from "./paging.ts";

it("collects every page until the cursor is exhausted", async () => {
  const pages = [
    { items: [1, 2], nextCursor: "two" },
    { items: [3], nextCursor: null },
  ];
  const seen: Array<string | null> = [];
  const items = await collectPages(async (cursor) => {
    seen.push(cursor);
    return pages[seen.length - 1] ?? { items: [], nextCursor: null };
  });
  expect(items).toEqual([1, 2, 3]);
  expect(seen).toEqual([null, "two"]);
});

it("stops at the documented page ceiling", async () => {
  let calls = 0;
  const items = await collectPages(async () => {
    calls += 1;
    return { items: [calls], nextCursor: `page-${calls}` };
  });
  expect(calls).toBe(MAX_PAGES);
  expect(items).toHaveLength(MAX_PAGES);
});

it("keeps the pages read before a failed request", async () => {
  let calls = 0;
  const items = await collectPages(async () => {
    calls += 1;
    return calls === 1 ? { items: ["a"], nextCursor: "next" } : null;
  });
  expect(items).toEqual(["a"]);
});
