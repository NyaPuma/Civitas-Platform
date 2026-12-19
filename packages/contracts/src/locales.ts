import { z } from "zod";

/** The agreed 53-locale set, in canonical order. `en-GB` is the source catalog. */
export const SUPPORTED_LOCALES = [
  { code: "ar-AE", name: "Arabic (UAE)", nativeName: "العربية", dir: "rtl", intlTag: "ar-AE" },
  { code: "az-AZ", name: "Azerbaijani", nativeName: "Azərbaycan dili", dir: "ltr", intlTag: "az-AZ" },
  { code: "be-BY", name: "Belarusian", nativeName: "Беларуская", dir: "ltr", intlTag: "be-BY" },
  { code: "bg-BG", name: "Bulgarian", nativeName: "Български", dir: "ltr", intlTag: "bg-BG" },
  { code: "bs-BA", name: "Bosnian", nativeName: "Bosanski", dir: "ltr", intlTag: "bs-BA" },
  { code: "ca-AD", name: "Catalan", nativeName: "Català", dir: "ltr", intlTag: "ca-AD" },
  { code: "cnr-ME", name: "Montenegrin", nativeName: "Crnogorski", dir: "ltr", intlTag: "cnr-ME" },
  { code: "cs-CZ", name: "Czech", nativeName: "Čeština", dir: "ltr", intlTag: "cs-CZ" },
  { code: "da-DK", name: "Danish", nativeName: "Dansk", dir: "ltr", intlTag: "da-DK" },
  { code: "de-DE", name: "German", nativeName: "Deutsch", dir: "ltr", intlTag: "de-DE" },
  { code: "el-GR", name: "Greek", nativeName: "Ελληνικά", dir: "ltr", intlTag: "el-GR" },
  { code: "en-GB", name: "English (UK)", nativeName: "English (UK)", dir: "ltr", intlTag: "en-GB" },
  { code: "en-US", name: "English (US)", nativeName: "English (US)", dir: "ltr", intlTag: "en-US" },
  { code: "es-ES", name: "Spanish", nativeName: "Español", dir: "ltr", intlTag: "es-ES" },
  { code: "et-EE", name: "Estonian", nativeName: "Eesti", dir: "ltr", intlTag: "et-EE" },
  { code: "fa-IR", name: "Persian", nativeName: "فارسی", dir: "rtl", intlTag: "fa-IR" },
  { code: "fi-FI", name: "Finnish", nativeName: "Suomi", dir: "ltr", intlTag: "fi-FI" },
  { code: "fr-FR", name: "French", nativeName: "Français", dir: "ltr", intlTag: "fr-FR" },
  { code: "he-IL", name: "Hebrew", nativeName: "עברית", dir: "rtl", intlTag: "he-IL" },
  { code: "hi-IN", name: "Hindi", nativeName: "हिन्दी", dir: "ltr", intlTag: "hi-IN" },
  { code: "hr-HR", name: "Croatian", nativeName: "Hrvatski", dir: "ltr", intlTag: "hr-HR" },
  { code: "hu-HU", name: "Hungarian", nativeName: "Magyar", dir: "ltr", intlTag: "hu-HU" },
  { code: "hy-AM", name: "Armenian", nativeName: "Հայերեն", dir: "ltr", intlTag: "hy-AM" },
  { code: "id-ID", name: "Indonesian", nativeName: "Bahasa Indonesia", dir: "ltr", intlTag: "id-ID" },
  { code: "is-IS", name: "Icelandic", nativeName: "Íslenska", dir: "ltr", intlTag: "is-IS" },
  { code: "it-IT", name: "Italian", nativeName: "Italiano", dir: "ltr", intlTag: "it-IT" },
  { code: "ja-JP", name: "Japanese", nativeName: "日本語", dir: "ltr", intlTag: "ja-JP" },
  { code: "ka-GE", name: "Georgian", nativeName: "ქართული", dir: "ltr", intlTag: "ka-GE" },
  { code: "ko-KR", name: "Korean", nativeName: "한국어", dir: "ltr", intlTag: "ko-KR" },
  { code: "lb-LU", name: "Luxembourgish", nativeName: "Lëtzebuergesch", dir: "ltr", intlTag: "lb-LU" },
  { code: "lt-LT", name: "Lithuanian", nativeName: "Lietuvių", dir: "ltr", intlTag: "lt-LT" },
  { code: "lv-LV", name: "Latvian", nativeName: "Latviešu", dir: "ltr", intlTag: "lv-LV" },
  { code: "mk-MK", name: "Macedonian", nativeName: "Македонски", dir: "ltr", intlTag: "mk-MK" },
  { code: "ms-MY", name: "Malay", nativeName: "Bahasa Melayu", dir: "ltr", intlTag: "ms-MY" },
  { code: "mt-MT", name: "Maltese", nativeName: "Malti", dir: "ltr", intlTag: "mt-MT" },
  { code: "nb-NO", name: "Norwegian Bokmål", nativeName: "Norsk bokmål", dir: "ltr", intlTag: "nb-NO" },
  { code: "nl-NL", name: "Dutch", nativeName: "Nederlands", dir: "ltr", intlTag: "nl-NL" },
  { code: "pl-PL", name: "Polish", nativeName: "Polski", dir: "ltr", intlTag: "pl-PL" },
  { code: "pt-BR", name: "Portuguese (Brazil)", nativeName: "Português (Brasil)", dir: "ltr", intlTag: "pt-BR" },
  { code: "pt-PT", name: "Portuguese (Portugal)", nativeName: "Português", dir: "ltr", intlTag: "pt-PT" },
  { code: "ro-RO", name: "Romanian", nativeName: "Română", dir: "ltr", intlTag: "ro-RO" },
  { code: "ru-RU", name: "Russian", nativeName: "Русский", dir: "ltr", intlTag: "ru-RU" },
  { code: "sk-SK", name: "Slovak", nativeName: "Slovenčina", dir: "ltr", intlTag: "sk-SK" },
  { code: "sl-SI", name: "Slovenian", nativeName: "Slovenščina", dir: "ltr", intlTag: "sl-SI" },
  { code: "sq-AL", name: "Albanian", nativeName: "Shqip", dir: "ltr", intlTag: "sq-AL" },
  { code: "sr-RS", name: "Serbian", nativeName: "Српски", dir: "ltr", intlTag: "sr-RS" },
  { code: "sv-SE", name: "Swedish", nativeName: "Svenska", dir: "ltr", intlTag: "sv-SE" },
  { code: "th-TH", name: "Thai", nativeName: "ไทย", dir: "ltr", intlTag: "th-TH" },
  { code: "tr-TR", name: "Turkish", nativeName: "Türkçe", dir: "ltr", intlTag: "tr-TR" },
  { code: "uk-UA", name: "Ukrainian", nativeName: "Українська", dir: "ltr", intlTag: "uk-UA" },
  { code: "vi-VN", name: "Vietnamese", nativeName: "Tiếng Việt", dir: "ltr", intlTag: "vi-VN" },
  { code: "zh-CN", name: "Chinese (Simplified)", nativeName: "简体中文", dir: "ltr", intlTag: "zh-CN" },
  { code: "zh-TW", name: "Chinese (Traditional)", nativeName: "繁體中文", dir: "ltr", intlTag: "zh-TW" },
] as const;

export type LocaleCode = (typeof SUPPORTED_LOCALES)[number]["code"];
export type LocaleMetadata = (typeof SUPPORTED_LOCALES)[number];

export const localeSchema = z.enum(
  SUPPORTED_LOCALES.map((locale) => locale.code) as [LocaleCode, ...LocaleCode[]],
);
export type Locale = z.infer<typeof localeSchema>;

const LOCALES_BY_CODE = new Map<string, LocaleMetadata>(
  SUPPORTED_LOCALES.map((locale) => [locale.code, locale]),
);

/** Metadata for a supported locale; falls back to the default locale. */
export function localeMetadata(code: LocaleCode): LocaleMetadata {
  return LOCALES_BY_CODE.get(code) ?? SUPPORTED_LOCALES.find((locale) => locale.code === "en-GB")!;
}

export function isRtlLocale(code: LocaleCode): boolean {
  return localeMetadata(code).dir === "rtl";
}
