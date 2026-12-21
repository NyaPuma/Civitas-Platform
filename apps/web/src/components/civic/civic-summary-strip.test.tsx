import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CivicSummaryStrip } from "./civic-summary-strip.tsx";

it("renders labelled figures", () => {
  const html = renderToStaticMarkup(<CivicSummaryStrip items={[{ label: "Active incidents", value: 3 }]} />);
  expect(html).toContain("Active incidents");
  expect(html).toContain("3");
});

it("carries the tone on its cell", () => {
  const html = renderToStaticMarkup(
    <CivicSummaryStrip items={[{ label: "Pending", value: 2, tone: "warning" }]} />,
  );
  expect(html).toContain("civic-summary-warning");
});
