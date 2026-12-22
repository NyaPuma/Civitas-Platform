import { describe, expect, it } from "vitest";
import { coordinateFields, pointEdit } from "./coordinates.ts";

describe("pointEdit", () => {
  it("keeps the sibling field while the edited coordinate is partial", () => {
    expect(pointEdit("-8.5", "")).toEqual({ action: "ignore" });
    expect(pointEdit("", "39.5")).toEqual({ action: "ignore" });
    expect(pointEdit("-", "39.5")).toEqual({ action: "ignore" });
    expect(pointEdit("999", "39.5")).toEqual({ action: "ignore" });
  });

  it("preserves the sign once both fields parse", () => {
    expect(pointEdit("-8.5", "39.5")).toEqual({
      action: "set",
      lon: -8.5,
      lat: 39.5,
    });
    // Typing the minus sign alone is ignored, so the next digit keeps it.
    expect(pointEdit("-", "39.5")).toEqual({ action: "ignore" });
    expect(pointEdit("-9", "39.5")).toEqual({
      action: "set",
      lon: -9,
      lat: 39.5,
    });
  });

  it("clears only when both fields are empty", () => {
    expect(pointEdit("", "")).toEqual({ action: "clear" });
    expect(pointEdit("  ", " ")).toEqual({ action: "clear" });
  });

  it("empties both fields on an explicit clear", () => {
    expect(coordinateFields(null)).toEqual({ lon: "", lat: "" });
    expect(coordinateFields({ lon: -8.5, lat: 39.5 })).toEqual({
      lon: "-8.5",
      lat: "39.5",
    });
  });
});
