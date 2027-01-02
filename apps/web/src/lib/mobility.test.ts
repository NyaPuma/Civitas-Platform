import { describe, expect, it } from "vitest";
import {
  daysUntil,
  gtfsFileProblem,
  GTFS_MAX_BYTES,
  isValidDateRange,
  mobilityTone,
  parseApiDate,
} from "./mobility.ts";

describe("mobilityTone", () => {
  it("maps permits, licences, works, lighting and barriers", () => {
    expect(mobilityTone("active")).toBe("success");
    expect(mobilityTone("expired")).toBe("neutral");
    expect(mobilityTone("revoked")).toBe("critical");
    expect(mobilityTone("planned")).toBe("info");
    expect(mobilityTone("completed")).toBe("success");
    expect(mobilityTone("cancelled")).toBe("neutral");
    expect(mobilityTone("working")).toBe("success");
    expect(mobilityTone("faulty")).toBe("warning");
    expect(mobilityTone("out")).toBe("critical");
    expect(mobilityTone("maintenance")).toBe("info");
    expect(mobilityTone("reported")).toBe("warning");
    expect(mobilityTone("in_progress")).toBe("info");
    expect(mobilityTone("removed")).toBe("success");
  });

  it("is neutral for unknown values", () => {
    expect(mobilityTone("something-new")).toBe("neutral");
  });
});

describe("date helpers", () => {
  it("accepts same-day and forward ranges only", () => {
    expect(isValidDateRange("2027-01-02", "2027-01-02")).toBe(true);
    expect(isValidDateRange("2027-01-02", "2027-01-03")).toBe(true);
    expect(isValidDateRange("2027-01-03", "2027-01-02")).toBe(false);
    expect(isValidDateRange("02/01/2027", "2027-01-02")).toBe(false);
  });

  it("counts whole days until a date", () => {
    expect(daysUntil("2027-01-12T00:00:00.000Z", "2027-01-02")).toBe(10);
    expect(daysUntil("2027-01-12", "2027-01-02")).toBe(10);
    expect(daysUntil("2027-01-02", "2027-01-02")).toBe(0);
    expect(daysUntil("2027-01-01", "2027-01-02")).toBe(-1);
  });
});

describe("parseApiDate", () => {
  it("parses plain dates and ISO datetimes", () => {
    expect(parseApiDate("2027-01-02").toISOString()).toBe(
      "2027-01-02T00:00:00.000Z",
    );
    expect(parseApiDate("2027-01-02T00:00:00.000Z").toISOString()).toBe(
      "2027-01-02T00:00:00.000Z",
    );
  });
});

describe("gtfsFileProblem", () => {
  it("rejects empty, non-ZIP and oversized files", () => {
    expect(gtfsFileProblem({ name: "feed.zip", size: 0 })).toBe("empty");
    expect(gtfsFileProblem({ name: "feed.txt", size: 10 })).toBe("notZip");
    expect(gtfsFileProblem({ name: "feed.zip", size: GTFS_MAX_BYTES + 1 })).toBe(
      "tooLarge",
    );
  });

  it("accepts a plausible ZIP within the backend limit", () => {
    expect(gtfsFileProblem({ name: "feed.ZIP", size: 1024 })).toBeNull();
    expect(gtfsFileProblem({ name: "feed.zip", size: GTFS_MAX_BYTES })).toBeNull();
  });
});
