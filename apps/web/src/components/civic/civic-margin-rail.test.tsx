import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CivicMarginRail } from "./civic-margin-rail.tsx";

it("renders labelled entries as a complementary landmark", () => {
  const html = renderToStaticMarkup(
    <CivicMarginRail label="Record details" entries={[{ label: "Reference", value: "TA-1" }]} />,
  );
  expect(html).toContain('role="complementary"');
  expect(html).toContain("Record details");
  expect(html).toContain("Reference");
  expect(html).toContain("TA-1");
});

it("renders nothing without entries", () => {
  expect(renderToStaticMarkup(<CivicMarginRail label="Record details" entries={[]} />)).toBe("");
});
