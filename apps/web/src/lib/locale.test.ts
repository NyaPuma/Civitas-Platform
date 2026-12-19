import { describe, expect, it } from "vitest";
import { matchSupportedLocale, negotiateLocale } from "./locale.ts";

describe("negotiateLocale", () => {
  it("prefers the saved user locale, then cookie, then tenant, then header", () => {
    expect(negotiateLocale({ userLocale: "fr-FR", cookieLocale: "de-DE", tenantLocale: "pt-PT", acceptLanguage: "it" })).toBe("fr-FR");
    expect(negotiateLocale({ cookieLocale: "de-DE", tenantLocale: "pt-PT", acceptLanguage: "it" })).toBe("de-DE");
    expect(negotiateLocale({ tenantLocale: "pt-PT", acceptLanguage: "it" })).toBe("pt-PT");
    expect(negotiateLocale({ acceptLanguage: "it-IT,it;q=0.9" })).toBe("it-IT");
  });

  it("ignores unsupported and hostile values", () => {
    expect(negotiateLocale({ cookieLocale: "../../etc/passwd", tenantLocale: "xx-YY" })).toBe("en-GB");
    expect(matchSupportedLocale("pt")).toBe("pt-PT");
    expect(matchSupportedLocale("en")).toBe("en-GB");
    expect(matchSupportedLocale("zh")).toBe("zh-CN");
    expect(matchSupportedLocale("es-MX")).toBe("es-ES");
  });

  it("falls back to en-GB with nothing set", () => {
    expect(negotiateLocale({})).toBe("en-GB");
  });
});
