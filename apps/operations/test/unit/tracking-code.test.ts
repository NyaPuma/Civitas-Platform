import { describe, expect, it } from "vitest";
import { generateTrackingCode, normalizeTrackingCode } from "../../src/incidents.ts";

// Pinned format: 4 groups of 4 Crockford base32 characters (the alphabet
// excludes I, L, O, U), hyphen-separated - 16 symbols from 5 bits each.
const CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}$/;

describe("tracking code", () => {
  it("generates grouped codes in the pinned format", () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      expect(generateTrackingCode()).toMatch(CODE_PATTERN);
    }
  });

  it("generates distinct codes", () => {
    const codes = new Set(
      Array.from({ length: 20 }, () => generateTrackingCode()),
    );
    expect(codes.size).toBe(20);
  });

  it("normalizes case and separator variants to the same code", () => {
    const normalized = normalizeTrackingCode("  ab12-cd34 ef56_gh78 ");
    expect(normalized).toBe("AB12CD34EF56GH78");
    expect(normalizeTrackingCode("AB12-CD34-EF56-GH78")).toBe(normalized);
    expect(normalizeTrackingCode(normalized)).toBe(normalized);
  });

  it("normalizes a generated code to its 16 symbols", () => {
    expect(normalizeTrackingCode(generateTrackingCode())).toMatch(
      /^[0-9A-HJKMNP-TV-Z]{16}$/,
    );
  });
});
