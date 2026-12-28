# Web message catalogs

One `<locale>.json` file per supported locale, named with the locale codes from `@civitas/contracts`.

- `en-GB.json` is the source catalog: every user-facing string in the web app lives here first, and its wording is what the English browser tests expect.
- `pt-PT.json` is the hand-written Portuguese (Portugal) translation.
- The remaining 51 locales are machine-translated and have not been reviewed by native speakers yet:
  `ar-AE az-AZ be-BY bg-BG bs-BA ca-AD cnr-ME cs-CZ da-DK de-DE el-GR en-US es-ES et-EE fa-IR fi-FI fr-FR he-IL hi-IN hr-HR hu-HU hy-AM id-ID is-IS it-IT ja-JP ka-GE ko-KR lb-LU lt-LT lv-LV mk-MK ms-MY mt-MT nb-NO nl-NL pl-PL pt-BR ro-RO ru-RU sk-SK sl-SI sq-AL sr-RS sv-SE th-TH tr-TR uk-UA vi-VN zh-CN zh-TW`.
  The `openData` namespace in these 51 catalogs is a machine-generated draft, not a professionally reviewed translation. Treat all of these translations as drafts until a native review is recorded here.

## Rules

- All catalogs share the same key paths. Never add, rename or remove a key in one file only.
- Keep ICU placeholder names identical across locales (`{count}`, `{date}`, `{name}`, ...). Translate the text around a placeholder, never the placeholder itself.
- Do not translate keys, brand names or tenant data (municipality names, notice titles, addresses, upstream error messages).
- Strings are grouped by domain: `common`, `nav`, and one object per page or feature.

`src/lib/messages.test.ts` enforces key and placeholder parity for every JSON file in this directory.
