import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CivicRecordList, CivicRecordRow } from "./civic-record-list.tsx";

it("renders a record row with title, stamp, metadata and actions", () => {
  const html = renderToStaticMarkup(
    <CivicRecordList label="Records">
      <CivicRecordRow
        title="Riverside shelter"
        stamp="Open"
        metadata="12 places · Riverside avenue"
        actions={<a href="/records/1">Open</a>}
      />
    </CivicRecordList>,
  );
  expect(html).toContain("<ul");
  expect(html).toContain("<li");
  expect(html).toContain('aria-label="Records"');
  expect(html).toContain("Riverside shelter");
  expect(html).toContain("Open");
  expect(html).toContain("12 places · Riverside avenue");
  expect(html).toContain('href="/records/1"');
});
