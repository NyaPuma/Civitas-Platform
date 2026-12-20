import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CivicStatusStamp } from "./civic-status-stamp.tsx";
import { CivicMetadata } from "./civic-metadata.tsx";
import { CivicEmptyState } from "./civic-empty-state.tsx";

it("renders a stamp with its tone and text", () => {
  const html = renderToStaticMarkup(<CivicStatusStamp tone="critical">Active</CivicStatusStamp>);
  expect(html).toContain("civic-stamp");
  expect(html).toContain("civic-stamp-critical");
  expect(html).toContain("Active");
});

it("renders metadata as a description list", () => {
  const html = renderToStaticMarkup(<CivicMetadata items={[{ label: "Reference", value: "TA-1" }]} />);
  expect(html).toContain("<dt>Reference</dt>");
  expect(html).toContain("<dd>TA-1</dd>");
});

it("renders an empty state with its title", () => {
  expect(renderToStaticMarkup(<CivicEmptyState title="Nothing yet">Add one.</CivicEmptyState>)).toContain("Nothing yet");
});
