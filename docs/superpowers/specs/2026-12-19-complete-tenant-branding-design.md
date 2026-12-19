# Complete tenant branding experience

Date: 2026-12-19
Status: draft for approval
Scope: `apps/web`, `apps/identity`, `packages/contracts`, docs and tests.

## Intent

Finish the branding foundation that already exists (tenant accent, surface tint,
font key, logo storage, server-side contrast validation, CSS custom properties)
into a complete experience: tenant identity in the shell, real typography
options, a faithful live preview, accessible live contrast feedback, one shared
token system, and tests that prove tenant isolation. Nothing is rebuilt.

## Goals

- The tenant logo and name appear in one global header on public and
  authenticated pages, with a Civitas fallback and no cross-tenant leakage.
- All three selectable fonts are actually bundled and legible across scripts.
- The settings preview shows the real component language and reacts instantly.
- The form shows the actual contrast ratios, pass/fail per pair, and an
  accessible suggested colour before a failed combination can be saved.
- Frontend and backend share one contrast implementation.
- Every brand-coloured element uses a token; severity colours stay semantic.
- Tenant isolation, authorization, caching and public logo access are tested.

## Non-goals

- Rebuilding identity, tenant resolution or branding storage.
- Arbitrary tenant CSS, font uploads or runtime style injection.
- A second design system or a separate preview-only visual language.
- Operational modules unrelated to branding.

## Anti-goals

- A tenant accent that redefines incident severity, warning or success.
- A preview that looks different from the shipped app.
- A client-side contrast rule that can disagree with the server.
- A logo that leaks between hosts through the 60 s host cache or HTTP cache.

## Constraints

- Curated tokens only: accent, surface tint, font key, logo.
- The server remains the authority for contrast; the client mirrors the same
  pure functions.
- WCAG 2.2 AA: 4.5:1 text, 3:1 large text and UI/focus.
- Next.js 16 App Router, React 19, Node 24, 53 locales with RTL.
- No new infrastructure; the existing Docker Compose stack is the test bed.

## Approaches and decisions

### Where the shared contrast logic lives

| Option | Trade-off |
|---|---|
| A. `@civitas/contracts` | Already imported by web, identity and tests; holds pure domain functions (`riskLevelFor`); browser-safe, zero dependencies. |
| B. New `@civitas/branding` package | Clear name, but a whole workspace package for ~120 lines and one consumer pair. |
| C. `@civitas/service-kit` | Server runtime; the web client cannot import it safely. |

**Chosen: A.** Move the pure math from `branding-contrast.ts` into contracts as
`contrast.ts` (relative luminance, ratio, readable ink, nearest passing shade)
and add `evaluateBrandingContrast(input)` returning **all three** measured
pairs (`foreground`, `background`, `ratio`, `minimum`, `passes`, `suggested`),
so the form can show every ratio while the server checks the same result. The
identity keeps `BrandingContrastError` and a thin `assertBrandingContrast`
wrapper built on that result; the web imports the evaluation directly and its
duplicated math in `branding.ts` is deleted (it keeps only the CSS property
mapping). Tests move with the module.

### The global identity header

| Option | Trade-off |
|---|---|
| A. Extend the existing `.locale-bar` into a real header | One place, already rendered by the layout on every route, already receives the tenant. |
| B. New header per page | Duplicates markup in 15 pages and drifts. |
| C. Global header plus removing page mastheads | Cleanest long term, but rewrites every page's hierarchy in a branding phase. |

**Chosen: A.** `AppHeader` replaces the locale bar: tenant logo from the
existing web proxy `/api/tenant/logo?v=<logoVersion>` (identity serves
`/public/tenant-logo`), tenant name, a Civitas wordmark fallback (there is no
Civitas graphic mark in the repository, and this phase does not invent
identity artwork), and the language switcher. Page mastheads keep their page
context. Logo `<img>` uses the stored alt text and falls back to the wordmark
when no logo exists or the image fails; `loading="eager"` and a fixed box
avoid layout shift. `apps/web/e2e/locale.spec.ts` locates `.locale-bar select`,
so the header keeps that selector stable or the spec is updated in the same
change.

### The preview

**Chosen: reuse the real classes.** A `BrandingPreview` section receives the
draft accent/surface/font and renders real `.button`, `.button.ghost`, `.card`,
`.field`, `.data-table`, `.badge`, `.severity-*`, link and focus examples.
Because `globals.css` resolves the aliases (`--accent`, `--bg`, `--font-ui`, …)
at `:root`, overriding only `--brand-*` on the wrapper would leave components
on the saved values; the wrapper therefore redeclares the alias block from the
draft values (never on `:root`, which would repaint the page). Examples are
chosen so each draft token is actually consumed: buttons and badges for accent,
the page ground and table stripes for surface, headings and body for the font
key, plus the tenant logo and municipality name. It updates on every keystroke
and is labelled as a preview (`aria-labelledby`, `role="region"`).

### Typography

**Chosen: bundle all three Latin faces plus the small non-Latin scripts.**
Atkinson Hyperlegible and Source Serif 4 are already loaded with
`next/font/google`; IBM Plex Sans is added the same way. Latin faces load
`latin-ext` (and `vietnamese` where the family offers it), not just `latin`,
so Polish, Czech, Turkish and Vietnamese do not silently fall back. Brand
faces use `preload: false`: only the face referenced by `--brand-font` is
downloaded, keeping the earlier "only the selected tenant font loads"
constraint. Noto Sans Arabic, Hebrew, Devanagari and Thai are added through
`next/font/google` at 400/700 with their scripts, and `Noto Sans Thai` joins
the fallback stacks. CJK, Greek, Cyrillic, Armenian and Georgian stay on
documented system Noto stacks (a bundled CJK face would add megabytes).

### Live contrast feedback

**Chosen: compute in the client with the shared functions.** On every change
the form normalises the colour to lowercase; incomplete or invalid hex shows an
"invalid colour" state instead of computing, and save stays disabled. For
valid values it measures the same three pairs the server checks (accent/white
4.5, ink/surface 4.5, accent/surface 3), shows each ratio to two decimals with
a pass/fail label and plain-language explanation ("White text on this accent is
3.1:1; it needs 4.5:1"), offers the `nearestPassingShade` suggestion as a
button, and re-evaluates after a suggestion is applied (fixing one pair can
break another). Pass/fail uses the unrounded ratio; only the display rounds.
Save is disabled while any pair fails. The server repeats the check, so a
bypassed client still cannot persist an inaccessible combination.

## Direction contract (Civic Record, this phase's extension)

- **THESIS:** The tenant's identity is the municipality's masthead on every
  page - one header, one seal, one typographic voice - while the operational
  semantics stay Civitas-owned.
- **OWN-WORLD:** Existing Civic Record tokens; the header adds the tenant logo
  and name inside the existing paper-and-ink masthead language, not a new bar.
- **STORY:** A municipal worker or citizen sees whose platform this is before
  any content, and an administrator sees exactly what their choices produce.
- **FIRST VIEWPORT:** Tenant logo + name + language switcher above a hairline
  rule; page masthead below.
- **FORM:** `seed: none (pinned)` - "Complete Tenant Branding Experience ...
  Do not rebuild this system ... Preserve the existing architectural boundaries".
- **FINISH:** `unreviewed and undocumented is unfinished; this build ends with
  the finish review, the verdict, DESIGN.md, and every shipping raster carrying
  its provenance`

## Phases (implementation order)

1. Shared contrast module in contracts; identity and web consume it.
2. Global `AppHeader` with tenant logo/name/fallback.
3. Typography: load IBM Plex Sans + non-Latin subsets; font mapping test.
4. `BrandingPreview` with the real component language.
5. Live contrast feedback and save gating in the branding form.
6. Token audit: replace hardcoded brand colours; keep severity semantics.
7. Isolation/authorization/caching tests for branding and logo routes.
8. Playwright coverage (logo display/removal, font change, preview, invalid
   colours, read-only, two tenants, public/backoffice, mobile, RTL).
9. Documentation: product spec, branding architecture, tokens,
   accessibility, testing.
10. Full quality gates and finish review.

## What is left to the builder

- The header's internal composition and responsive collapse.
- The exact preview sections and their order.
- The contrast matrix wording and suggestion interaction.
- Which hardcoded colours are brand vs semantic (decided per occurrence in
  the plan, with the severity palette listed explicitly).
- Every new interface string goes through the 53 catalogs (`en-GB` first, then
  the other 52 machine catalogs) and `messages/README.md`; the parity test
  enforces it.

## Verification

- Unit: contrast math and suggestions (shared module), ink choice, font key
  mapping, default branding, invalid payloads.
- Integration: branding persistence, logo upload/remove, contrast rejection,
  tenant-admin authorization, cross-tenant read/write denial, public logo
  scoped by host, ETag/304, host-cache invalidation, unknown host 404,
  platform-admin logo routes.
- Playwright: the full list in the brief, using Riverton and Northport.
- Manual: header on public and backoffice at 1366×900 and 390×844, RTL and a
  long German string, preview vs saved result side by side.

## Performance

- One logo request per page (cached by ETag, `max-age=300`), fixed image box
  (no CLS).
- Font growth bounded to three Latin faces plus four small script subsets;
  CJK documented as a system fallback.
- The preview is CSS-only; contrast math is O(1) on keystroke.
