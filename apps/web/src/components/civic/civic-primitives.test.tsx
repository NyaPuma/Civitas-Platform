import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CivicStatusStamp } from "./civic-status-stamp.tsx";
import { CivicMetadata } from "./civic-metadata.tsx";
import { CivicEmptyState } from "./civic-empty-state.tsx";
import { CivicDataTable } from "./civic-data-table.tsx";
import { CivicRecordDetail } from "./civic-record-detail.tsx";
import { CivicTimeline } from "./civic-timeline.tsx";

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

it("renders a record detail with a labelled heading and its stamp", () => {
  const html = renderToStaticMarkup(
    <CivicRecordDetail id="record" eyebrow="TA-1" title="Riverside" stamp="Reviewed">
      Body
    </CivicRecordDetail>,
  );
  expect(html).toContain('aria-labelledby="record-heading"');
  expect(html).toContain('id="record-heading"');
  expect(html).toContain("TA-1");
  expect(html).toContain("Reviewed");
  expect(html).toContain("Body");
});

it("renders a data table inside its own scrollable region", () => {
  const html = renderToStaticMarkup(
    <CivicDataTable
      label="Overlaps"
      caption="Overlapping features"
      columns={[
        { key: "name", header: "Name" },
        { key: "share", header: "Share" },
      ]}
      rows={[{ key: "a", cells: ["Urban core", "50%"] }]}
    />,
  );
  expect(html).toContain('role="region"');
  expect(html).toContain('aria-label="Overlaps"');
  expect(html).toContain("Overlapping features");
  expect(html).toContain("Urban core");
  expect(html).toContain("50%");
});

it("omits an empty data table and an empty timeline", () => {
  expect(
    renderToStaticMarkup(
      <CivicDataTable label="Overlaps" caption="None" columns={[]} rows={[]} />,
    ),
  ).toBe("");
  expect(renderToStaticMarkup(<CivicTimeline entries={[]} />)).toBe("");
});

it("renders timeline entries with stamp, title and metadata", () => {
  const html = renderToStaticMarkup(
    <CivicTimeline
      label="History"
      entries={[
        {
          key: "1",
          stamp: "created",
          title: "reported",
          meta: "2026-12-20 UTC",
        },
      ]}
    />,
  );
  expect(html).toContain('aria-label="History"');
  expect(html).toContain("created");
  expect(html).toContain("reported");
  expect(html).toContain("2026-12-20 UTC");
});
