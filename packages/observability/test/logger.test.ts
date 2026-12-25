import { describe, expect, it } from "vitest";
import {
  loggerOptions,
  redactSensitiveQueryParams,
} from "../src/logger.ts";

describe("redactSensitiveQueryParams", () => {
  it("redacts OAuth callback secrets but keeps the route and other params", () => {
    expect(
      redactSensitiveQueryParams(
        "/voter/callback?code=abc123&state=xyz789&next=/cycles/1",
      ),
    ).toBe("/voter/callback?code=%5Bredacted%5D&state=%5Bredacted%5D&next=%2Fcycles%2F1");
  });

  it("leaves URLs without sensitive params untouched", () => {
    expect(redactSensitiveQueryParams("/health")).toBe("/health");
    expect(redactSensitiveQueryParams("/items?page=2")).toBe("/items?page=2");
  });

  it("request serializer in loggerOptions applies the redaction", () => {
    const options = loggerOptions({
      level: "info",
      service: "test",
      environment: "test",
    });
    const serialize = options.serializers.req as (req: {
      url: string;
      method: string;
      httpVersion: string;
      hostname: string;
      headers: Record<string, string>;
    }) => { url: string };
    const serialized = serialize({
      url: "/voter/callback?code=abc123&state=xyz789",
      method: "GET",
      httpVersion: "1.1",
      hostname: "app.test",
      headers: {},
    });
    expect(serialized.url).not.toContain("abc123");
    expect(serialized.url).not.toContain("xyz789");
    expect(serialized.url).toContain("/voter/callback?");
  });
});
