import { describe, expect, it } from "vitest";
import { isLatestResponse } from "./latest-response.ts";

describe("isLatestResponse", () => {
  it("accepts the most recently started request", () => {
    expect(isLatestResponse(3, 3)).toBe(true);
  });

  it("drops an older response that landed after a newer request started", () => {
    expect(isLatestResponse(2, 3)).toBe(false);
  });

  it("drops a response for a request that was never the latest", () => {
    expect(isLatestResponse(4, 3)).toBe(false);
  });
});
