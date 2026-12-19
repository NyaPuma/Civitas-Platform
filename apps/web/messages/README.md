# Web message catalogs

One `<locale>.json` file per supported locale, named with the locale codes from `@civitas/contracts`.

- `en-GB.json` is the source catalog: every user-facing string in the web app lives here first, and its wording is what the English browser tests expect.
- `pt-PT.json` is the hand-written Portuguese (Portugal) translation.
- The remaining locales are machine-translated and reviewed later; per-locale status is recorded after each translation batch.

## Rules

- All catalogs share the same key paths. Never add, rename or remove a key in one file only.
- Keep ICU placeholder names identical across locales (`{count}`, `{date}`, `{name}`, ...). Translate the text around a placeholder, never the placeholder itself.
- Do not translate keys, brand names or tenant data (municipality names, notice titles, addresses, upstream error messages).
- Strings are grouped by domain: `common`, `nav`, and one object per page or feature.

`src/lib/messages.test.ts` enforces key and placeholder parity for every JSON file in this directory.
