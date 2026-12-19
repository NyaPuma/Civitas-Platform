import { SUPPORTED_LOCALES, type LocaleCode } from "@civitas/contracts";

export const LOCALE_COOKIE = "civitas_locale";

const DEFAULT_LOCALE: LocaleCode = "en-GB";

/** Bare-language defaults for languages with more than one supported variant. */
const PREFERRED_BY_LANGUAGE: Record<string, LocaleCode> = {
  en: "en-GB",
  pt: "pt-PT",
  zh: "zh-CN",
};

const BY_CODE = new Map<string, LocaleCode>(
  SUPPORTED_LOCALES.map((locale) => [locale.code.toLowerCase(), locale.code]),
);

const BY_LANGUAGE = new Map<string, LocaleCode[]>();
for (const locale of SUPPORTED_LOCALES) {
  const language = locale.code.split("-")[0]!.toLowerCase();
  const list = BY_LANGUAGE.get(language) ?? [];
  list.push(locale.code);
  BY_LANGUAGE.set(language, list);
}

const TAG_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

/**
 * Maps an arbitrary language tag to a supported locale, or null. Exact
 * (case-insensitive) matches win; otherwise the language must match, using
 * the preferred variant for multi-variant languages. Anything that is not a
 * well-formed tag (including path-like hostile input) returns null.
 */
export function matchSupportedLocale(tag: string): LocaleCode | null {
  const cleaned = tag.trim().replace(/_/g, "-");
  if (cleaned.length > 64 || !TAG_PATTERN.test(cleaned)) return null;

  const exact = BY_CODE.get(cleaned.toLowerCase());
  if (exact) return exact;

  const language = cleaned.split("-")[0]!.toLowerCase();
  const candidates = BY_LANGUAGE.get(language);
  if (!candidates || candidates.length === 0) return null;
  return PREFERRED_BY_LANGUAGE[language] ?? candidates[0]!;
}

function parseAcceptLanguage(header: string): string[] {
  return header
    .split(",")
    .map((part) => {
      const [rawTag = "", ...params] = part.split(";");
      let quality = 1;
      for (const param of params) {
        const [key, value] = param.split("=");
        if (key?.trim().toLowerCase() === "q") {
          const parsed = Number.parseFloat(value ?? "");
          if (!Number.isNaN(parsed)) quality = parsed;
        }
      }
      return { tag: rawTag.trim(), quality };
    })
    .filter((entry) => entry.tag.length > 0 && entry.quality > 0)
    .sort((a, b) => b.quality - a.quality)
    .map((entry) => entry.tag);
}

export interface NegotiateLocaleInput {
  userLocale?: string | null;
  cookieLocale?: string | null;
  tenantLocale?: string | null;
  acceptLanguage?: string | null;
}

/**
 * Resolution order: saved user preference, cookie, tenant default,
 * Accept-Language, then `en-GB`. Unsupported or malformed values at any
 * step are ignored rather than failing.
 */
export function negotiateLocale(input: NegotiateLocaleInput): LocaleCode {
  for (const candidate of [input.userLocale, input.cookieLocale, input.tenantLocale]) {
    if (candidate) {
      const matched = matchSupportedLocale(candidate);
      if (matched) return matched;
    }
  }
  if (input.acceptLanguage) {
    for (const tag of parseAcceptLanguage(input.acceptLanguage)) {
      const matched = matchSupportedLocale(tag);
      if (matched) return matched;
    }
  }
  return DEFAULT_LOCALE;
}
