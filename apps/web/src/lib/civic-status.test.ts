import { describe, expect, it } from "vitest";
import { statusTone } from "./civic-status.ts";

describe("statusTone", () => {
  it("maps incident states to operational tones", () => {
    expect(statusTone("reported")).toBe("warning");
    expect(statusTone("active")).toBe("critical");
    expect(statusTone("resolved")).toBe("success");
  });
  it("maps resource, analysis and review states", () => {
    expect(statusTone("available")).toBe("success");
    expect(statusTone("assigned")).toBe("warning");
    expect(statusTone("out_of_service")).toBe("critical");
    expect(statusTone("queued")).toBe("info");
    expect(statusTone("processing")).toBe("info");
    expect(statusTone("completed")).toBe("success");
    expect(statusTone("failed")).toBe("critical");
    expect(statusTone("reviewed")).toBe("success");
    expect(statusTone("archived")).toBe("neutral");
  });
  it("is neutral for unknown and empty values", () => {
    expect(statusTone("something-new")).toBe("neutral");
    expect(statusTone("")).toBe("neutral");
  });
});
