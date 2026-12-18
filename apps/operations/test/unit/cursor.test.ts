import { describe, expect, it } from "vitest";
import { BadRequestError } from "@civitas/service-kit";
import { decodeCursor, encodeCursor } from "../../src/pagination.ts";

describe("pagination cursor", () => {
  it("round-trips", () => {
    const value = {
      createdAt: new Date().toISOString(),
      id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
    };
    expect(decodeCursor(encodeCursor(value))).toEqual(value);
  });

  it("rejects malformed cursors", () => {
    expect(() => decodeCursor("not-a-cursor")).toThrow(BadRequestError);
  });
});
