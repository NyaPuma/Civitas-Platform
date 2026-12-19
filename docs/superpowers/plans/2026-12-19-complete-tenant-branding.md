# Complete Tenant Branding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the existing tenant branding foundation into a consistent, accessible, tested experience: tenant identity in the shell, real font options, a faithful live preview, live contrast feedback, one shared contrast implementation, token consolidation, isolation tests and documentation.

**Architecture:** The pure contrast rules move into `@civitas/contracts` and are consumed by both identity (authority) and web (feedback). The web layout renders one global `AppHeader` (tenant logo/name/fallback + language switcher) on every host. The settings form gets a `BrandingPreview` that reuses the shipped component classes with draft tokens, and a live contrast panel. MapLibre colours move into one documented palette module. No storage, tenant resolution or service boundary changes.

**Tech Stack:** TypeScript, Next.js 16 App Router, React 19, `next/font`, next-intl, Fastify, PostgreSQL, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-19-complete-tenant-branding-design.md`

## Global Constraints

- Curated tokens only: accent colour, surface tint, font key, logo. Never tenant-provided CSS, arbitrary values, runtime style injection or font uploads.
- Tenant branding never redefines operational severity, warning, success or failure colours.
- The identity service remains the authority for contrast; the client uses the same pure functions, never a second algorithm.
- WCAG thresholds: 4.5:1 for text, 3:1 for large text, UI components and focus.
- Tenant identity always comes from the resolved host or the authenticated session, never a request body.
- Existing routes, permissions, RLS, responsive behaviour and architectural boundaries are preserved.
- All new interface copy goes through the 53 catalogs (`en-GB` first, then the other 52 machine catalogs) and `messages/README.md`; `apps/web/src/lib/messages.test.ts` enforces parity.
- English identifiers and comments; never introduce the restricted identifiers of the reference projects.

## Review Focus

- A tenant logo must never appear for another host, including through the 60 s host cache, the HTTP ETag cache or a stale `logoVersion`.
- The preview must show the *draft* tokens, not the saved ones; a wrapper that only overrides `--brand-*` fails because aliases resolve at `:root`.
- Client contrast pass/fail must use the unrounded ratio, or a displayed 4.50 can pass while the server rejects it.
- Invalid or partial hex input while typing must not crash the form or run the math.
- Switching font keys must change the actual computed family; an option that silently falls back is a failure.
- RTL and long German strings at 390 px must not overflow the header, preview or contrast table.

---

### Task 1: Shared contrast evaluation

**Files:**
- Create: `packages/contracts/src/contrast.ts`
- Modify: `packages/contracts/src/index.ts`, `apps/identity/src/branding-contrast.ts`, `apps/web/src/lib/branding.ts`
- Test: `packages/contracts/test/contrast.test.ts` (move/extend `apps/identity/test/unit/branding-contrast.test.ts`), keep `apps/web/src/lib/branding.test.ts`, `apps/identity/test/unit/branding-contrast.test.ts`

**Interfaces:**
- Produces: `relativeLuminance(hex: string): number`, `contrastRatio(a: string, b: string): number`, `readableInk(background: string): "#ffffff" | "#1a1713"`, `nearestPassingShade(hex: string, against: string, minimum: number): string`, `evaluateBrandingContrast(input: { accentColor: string; surfaceTint: string }): BrandingContrastResult` where `BrandingContrastResult = { passes: boolean; pairs: Array<{ id: "accentOnWhite" | "inkOnSurface" | "accentOnSurface"; foreground: string; background: string; ratio: number; minimum: number; passes: boolean; suggested: string }> }`.
- Consumes: `hexColorSchema` from `tenant-branding.ts`.

- [ ] **Step 1: Write the failing contracts test**

```ts
import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  evaluateBrandingContrast,
  nearestPassingShade,
  readableInk,
} from "../src/contrast.ts";

it("computes WCAG luminance and ratios", () => {
  expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
  expect(readableInk("#7a2530")).toBe("#ffffff");
  expect(readableInk("#f6f1e6")).toBe("#1a1713");
});

it("evaluates every pair the server checks", () => {
  const result = evaluateBrandingContrast({ accentColor: "#7a2530", surfaceTint: "#f6f1e6" });
  expect(result.passes).toBe(true);
  expect(result.pairs.map((pair) => pair.id)).toEqual([
    "accentOnWhite",
    "inkOnSurface",
    "accentOnSurface",
  ]);
  expect(result.pairs.map((pair) => pair.minimum)).toEqual([4.5, 4.5, 3]);
});

it("reports each failing pair with a suggested shade", () => {
  const result = evaluateBrandingContrast({ accentColor: "#ffd400", surfaceTint: "#f6f1e6" });
  expect(result.passes).toBe(false);
  const accent = result.pairs.find((pair) => pair.id === "accentOnWhite")!;
  expect(accent.passes).toBe(false);
  expect(accent.ratio).toBeLessThan(4.5);
  expect(accent.suggested).toMatch(/^#[0-9a-f]{6}$/);
  expect(contrastRatio(accent.suggested, "#ffffff")).toBeGreaterThanOrEqual(4.5);
});

it("never returns a suggestion that still fails when one is reachable", () => {
  const suggested = nearestPassingShade("#ffd400", "#ffffff", 4.5);
  expect(contrastRatio(suggested, "#ffffff")).toBeGreaterThanOrEqual(4.5);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -w @civitas/contracts -- test/contrast.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Move the pure math into contracts**

Move `relativeLuminance`, `contrastRatio`, `readableInk`, `nearestPassingShade` (and their private helpers) from `apps/identity/src/branding-contrast.ts` into `packages/contracts/src/contrast.ts`, unchanged in behaviour. Add `evaluateBrandingContrast` measuring, in order: accent vs `#ffffff` (min 4.5, id `accentOnWhite`), `#1a1713` vs surface (4.5, `inkOnSurface`), accent vs surface (3, `accentOnSurface`); each pair carries `nearestPassingShade` for its foreground against its background.

- [ ] **Step 4: Rewire identity and web**

`apps/identity/src/branding-contrast.ts` keeps `BrandingContrastError` and `assertBrandingContrast`, now built on `evaluateBrandingContrast` (throw on the first failing pair with the same `{ ratio, minimum, surface, suggested }` details). `apps/web/src/lib/branding.ts` imports `readableInk` and deletes its local luminance/ratio helpers.

- [ ] **Step 5: Run all covering tests**

Run: `npm test -w @civitas/contracts && npm test -w @civitas/identity -- test/unit/branding-contrast.test.ts && npm test -w @civitas/web -- src/lib/branding.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/contracts/src/contrast.ts packages/contracts/src/index.ts packages/contracts/test/contrast.test.ts apps/identity/src/branding-contrast.ts apps/identity/test/unit/branding-contrast.test.ts apps/web/src/lib/branding.ts apps/web/src/lib/branding.test.ts
git commit -m "Share contrast evaluation between identity and web"
```

---

### Task 2: Typography availability

**Files:**
- Modify: `apps/web/src/app/layout.tsx`, `apps/web/src/app/globals.css`
- Test: `apps/web/src/lib/branding.test.ts` (font mapping), build output

**Interfaces:**
- Produces: all three `--font-brand-*` values resolve to a loaded `next/font` family; `--font-script-arabic` etc. for the bundled Noto scripts.

- [ ] **Step 1: Extend the failing mapping test**

```ts
import { tenantBrandingDefaults, tenantBrandingFontKeys } from "@civitas/contracts";

it("maps every supported font key to a loaded family variable", () => {
  for (const fontKey of tenantBrandingFontKeys) {
    const style = brandingStyle({ ...tenantBrandingDefaults, fontKey }) as Record<string, string>;
    expect(style["--brand-font"]).toBe(`var(--font-brand-${fontKey})`);
  }
});
```

- [ ] **Step 2: Run it**

Run: `npm test -w @civitas/web -- src/lib/branding.test.ts`
Expected: PASS on the mapping (it already maps), and the next step makes the families real. If it fails, fix the mapping first.

- [ ] **Step 3: Load the missing faces**

In `layout.tsx`, keep Atkinson Hyperlegible and Source Serif 4 but load `subsets: ["latin", "latin-ext"]` (add `"vietnamese"` only where the family supports it), add `IBM_Plex_Sans` (`weight: ["400", "700"]`, same subsets), and add `Noto_Sans_Arabic`, `Noto_Sans_Hebrew`, `Noto_Sans_Devanagari`, `Noto_Sans_Thai` at 400/700. Set `preload: false` on all brand faces; keep `display: "swap"`. Apply every `variable` class to `<html>`.

- [ ] **Step 4: Update the stacks in `globals.css`**

`--font-brand-hyperlegible` starts with `var(--font-atkinson)`, `--font-brand-source-serif` with `var(--font-source-serif)`, `--font-brand-plex-sans` with `var(--font-plex)`. Append the script variables (`var(--font-noto-arabic)`, `var(--font-noto-hebrew)`, `var(--font-noto-devanagari)`, `var(--font-noto-thai)`) and the documented system Noto CJK/Greek/Cyrillic/Armenian/Georgian fallbacks.

- [ ] **Step 5: Verify a production build resolves every font**

Run: `NODE_ENV=production npm run build -w @civitas/web && npm run typecheck -w @civitas/web`
Expected: PASS with no "font not found" or missing-subset error.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/layout.tsx apps/web/src/app/globals.css apps/web/src/lib/branding.test.ts
git commit -m "Bundle every selectable brand font and script fallback"
```

---

### Task 3: Global tenant identity header

**Files:**
- Create: `apps/web/src/components/app-header.tsx`, `apps/web/src/components/tenant-logo.tsx`
- Modify: `apps/web/src/app/layout.tsx`, `apps/web/src/app/globals.css`, `apps/web/e2e/locale.spec.ts` (selector stability)
- Test: `apps/web/src/components/app-header.test.tsx` (new), `apps/web/e2e/branding.spec.ts`

**Interfaces:**
- Consumes: `WebTenant` (name, branding), `LanguageSwitcher`.
- Produces: `<AppHeader tenant={tenant} locale={locale} />` rendered by the root layout on every route; `identityModel(tenant: WebTenant | null): { name: string; logoUrl: string | null; logoAlt: string; showWordmark: boolean }`.

- [ ] **Step 1: Write the failing unit test**

```ts
import { describe, expect, it } from "vitest";
import { identityModel } from "./app-header.tsx";

const tenant = {
  tenantId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
  slug: "alpha", name: "Alpha", status: "active",
  branding: { accentColor: "#7a2530", surfaceTint: "#f6f1e6", fontKey: "hyperlegible", hasLogo: false, logoAlt: null, logoVersion: 0 },
} as const;

it("shows the Civitas wordmark when the tenant has no logo", () => {
  expect(identityModel(tenant)).toEqual({
    name: "Alpha", logoUrl: null, logoAlt: "Alpha", showWordmark: true,
  });
});

it("uses the versioned logo URL and stored alt text when present", () => {
  const withLogo = { ...tenant, branding: { ...tenant.branding, hasLogo: true, logoAlt: "Alpha seal", logoVersion: 3 } };
  expect(identityModel(withLogo)).toEqual({
    name: "Alpha", logoUrl: "/api/tenant/logo?v=3", logoAlt: "Alpha seal", showWordmark: false,
  });
});

it("falls back to Civitas on an unknown host", () => {
  expect(identityModel(null)).toMatchObject({ name: "Civitas", showWordmark: true });
});
```

The rendered header itself is covered by the Playwright spec in Task 8 (it composes a client switcher, so a server-render unit test would need a provider).

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -w @civitas/web -- src/components/app-header.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Implement the header**

`TenantLogo`: if `hasLogo`, an `<img src={/api/tenant/logo?v=<logoVersion>} alt={logoAlt}>` inside a fixed 44×44 box (`object-fit: contain`), with an `onError` fallback to the wordmark (client component); otherwise the Civitas wordmark in the display serif. `AppHeader`: a `<header className="app-header">` containing the identity block (logo + tenant name + "Civitas" caption) on one side and `LanguageSwitcher` on the other; keep the `.locale-bar` class on the switcher container so `locale.spec.ts` keeps working. Replace the locale bar in `layout.tsx` with `<AppHeader tenant={tenant} locale={locale} />` (still inside `NextIntlClientProvider`). When `tenant` is null, show only the Civitas wordmark and the switcher.

- [ ] **Step 4: Style it in `globals.css`**

Paper ground, bottom double rule, logo box, tenant name in the display serif, Civitas caption in small caps, switcher right-aligned; wrap at 640 px with no overflow. Use only tokens.

- [ ] **Step 5: Run the tests**

Run: `npm test -w @civitas/web -- src/components/app-header.test.tsx && npm run typecheck -w @civitas/web && npm run lint`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/app-header.tsx apps/web/src/components/tenant-logo.tsx apps/web/src/components/app-header.test.ts apps/web/src/app/layout.tsx apps/web/src/app/globals.css apps/web/e2e/locale.spec.ts
git commit -m "Show tenant identity in a global application header"
```

---

### Task 4: Live branding preview

**Files:**
- Create: `apps/web/src/components/branding-preview.tsx`
- Modify: `apps/web/src/components/tenant-branding-form.tsx`, `apps/web/src/app/globals.css`
- Test: `apps/web/src/lib/branding.test.ts` (preview token mapping helper), `apps/web/e2e/branding.spec.ts`

**Interfaces:**
- Consumes: shared `readableInk`, `--font-brand-*` mapping.
- Produces: `previewStyle(input: { accentColor: string; surfaceTint: string; fontKey: TenantBranding["fontKey"] }): CSSProperties` and `<BrandingPreview accentColor surfaceTint fontKey tenantName logoUrl logoAlt />`.

- [ ] **Step 1: Write the failing mapping test**

```ts
it("redeclares the resolved aliases from draft values, not only the brand vars", () => {
  const style = previewStyle({ accentColor: "#35506b", surfaceTint: "#eef2f6", fontKey: "source-serif" }) as Record<string, string>;
  expect(style["--accent"]).toBe("#35506b");
  expect(style["--bg"]).toBe("#eef2f6");
  expect(style["--accent-ink"]).toBe("#ffffff");
  expect(style["--font-ui"]).toBe("var(--font-brand-source-serif)");
  expect(style["--brand-accent"]).toBe("#35506b");
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -w @civitas/web -- src/lib/branding.test.ts`
Expected: FAIL - `previewStyle` not exported.

- [ ] **Step 3: Implement `previewStyle` and `BrandingPreview`**

`previewStyle` returns the alias block (`--brand-accent`, `--brand-surface`, `--brand-accent-ink`, `--brand-font`, `--accent`, `--accent-ink`, `--accent-hover`, `--bg`, `--row-alt`, `--font-ui`, `--font-display`) computed from the draft. `BrandingPreview` renders inside a wrapper carrying that style: municipality name + logo, `h3` display heading, body paragraph, primary and ghost buttons, a link, a labelled input, a small table with two rows, three badges (neutral, warning, critical) and a focusable button showing the focus ring. Region labelled by its heading.

- [ ] **Step 4: Use it in the form**

Replace the old single swatch with `<BrandingPreview …/>`, fed by the live `accentColor`, `surfaceTint`, `fontKey`, current logo and tenant name (prop from the settings page).

- [ ] **Step 5: Run the tests**

Run: `npm test -w @civitas/web -- src/lib/branding.test.ts && npm run typecheck -w @civitas/web`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/branding-preview.tsx apps/web/src/components/tenant-branding-form.tsx apps/web/src/app/globals.css apps/web/src/lib/branding.test.ts
git commit -m "Preview real application components while editing branding"
```

---

### Task 5: Live contrast feedback

**Files:**
- Modify: `apps/web/src/components/tenant-branding-form.tsx`
- Test: `apps/web/src/lib/branding.test.ts` (`contrastRows` formatting helper), `apps/web/e2e/branding.spec.ts`

**Interfaces:**
- Consumes: `evaluateBrandingContrast` from Task 1.
- Produces: `contrastRows(input: { accentColor: string; surfaceTint: string }): Array<{ id: string; ratio: string; minimum: number; passes: boolean; message: string }>` and a `<section aria-labelledby="contrast-heading">` in the form.

- [ ] **Step 1: Write the failing test**

```ts
it("formats every pair with its measured ratio and outcome", () => {
  const rows = contrastRows({ accentColor: "#ffd400", surfaceTint: "#f6f1e6" });
  const accent = rows.find((row) => row.id === "accentOnWhite")!;
  expect(accent.passes).toBe(false);
  expect(accent.ratio).toMatch(/^\d+\.\d{2}:1$/);
  expect(accent.message).toMatch(/needs 4\.5:1/);
  expect(rows.find((row) => row.id === "inkOnSurface")!.passes).toBe(true);
});

it("returns an invalid row instead of computing on bad input", () => {
  const rows = contrastRows({ accentColor: "#ff", surfaceTint: "#f6f1e6" });
  expect(rows.every((row) => row.id === "invalid")).toBe(true);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -w @civitas/web -- src/lib/branding.test.ts`
Expected: FAIL - `contrastRows` not exported.

- [ ] **Step 3: Implement**

`contrastRows` normalises lowercase, returns one `invalid` row when either value is not `^#[0-9a-f]{6}$` (no math), otherwise maps `evaluateBrandingContrast` pairs: `ratio: `${pair.ratio.toFixed(2)}:1``, `passes: pair.passes` (unrounded), `message` from the catalog ("White text on this accent is {ratio}; it needs {minimum}:1"), and `suggested`. In the form, render the rows as a table/list with pass/fail text (not colour alone), a suggestion button that applies `nearestPassingShade`, and `disabled` on save when any row fails or is invalid. Re-evaluate after applying a suggestion.

- [ ] **Step 4: Add catalog keys to all 53 files**

Add the new keys to `en-GB.json` and translate them into the other 52 catalogs (one short sentence each), keeping placeholders identical.

- [ ] **Step 5: Run the tests**

Run: `npm test -w @civitas/web -- src/lib/branding.test.ts && npm run typecheck -w @civitas/web && npm run lint`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/tenant-branding-form.tsx apps/web/src/lib/branding.test.ts apps/web/messages
git commit -m "Show live contrast results before branding can be saved"
```

---

### Task 6: Design token consolidation

**Files:**
- Create: `apps/web/src/lib/palette.ts`
- Modify: `apps/web/src/components/map-canvas.tsx`, `apps/web/src/components/territorial-workspace.tsx`, `apps/web/src/lib/support-points-map.ts`, `apps/web/src/app/globals.css`
- Test: `apps/web/src/lib/palette.test.ts`

**Interfaces:**
- Produces: `MAP_COLORS` (brand-driven: operational/accent, risk, territorial, reference), `SEVERITY_COLORS` (low/medium/high/critical/info/warning/danger), `supportPointColor(kind)` unchanged in signature.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { MAP_COLORS, SEVERITY_COLORS } from "./palette.ts";
import { supportPointColor } from "./support-points-map.ts";

it("keeps brand and severity palettes separate", () => {
  expect(MAP_COLORS.operational).toBe("#7a2530");
  expect(Object.values(SEVERITY_COLORS)).not.toContain(MAP_COLORS.operational);
});

it("maps every support point kind to a palette entry", () => {
  expect(supportPointColor("shelter")).toBe(MAP_COLORS.operational);
  expect(supportPointColor("unknown")).toBe(MAP_COLORS.reference);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -w @civitas/web -- src/lib/palette.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Implement and replace literals**

Create `palette.ts` with one documented hex per role (brand roles mirror the CSS defaults; severity roles mirror the CSS severity tokens). Replace the `COLORS`/`SUPPORT_COLORS` literals and every MapLibre paint hex in `territorial-workspace.tsx` with the palette entries. Add a comment in `palette.ts`: MapLibre WebGL cannot read CSS custom properties, so this module is the single TS mirror of the CSS tokens; update both together. Tenant accent reaches the map only through the documented brand role, never severity.

- [ ] **Step 4: Run the tests**

Run: `npm test -w @civitas/web -- src/lib/palette.test.ts src/components/map-canvas.test.ts && npm run typecheck -w @civitas/web`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/palette.ts apps/web/src/lib/palette.test.ts apps/web/src/lib/support-points-map.ts apps/web/src/components/map-canvas.tsx apps/web/src/components/territorial-workspace.tsx apps/web/src/app/globals.css
git commit -m "Consolidate brand and severity colours into documented tokens"
```

---

### Task 7: Isolation, authorization and caching tests

**Files:**
- Modify: `apps/identity/test/integration/tenant-branding.test.ts`, `apps/identity/test/integration/platform.test.ts`
- Test: same files

**Interfaces:**
- Consumes: existing routes and helpers.

- [ ] **Step 1: Add the failing tests**

- Tenant B's admin cannot `GET /public/tenant-logo` for tenant A's host (404 on B's host when B has no logo; A's logo bytes never returned).
- A viewer and an operator get 403 on `PUT`/`DELETE /tenant/branding/logo`.
- Cross-tenant: A's admin uploads a logo; B's branding read has `hasLogo: false`.
- `GET /public/tenant-logo` returns 304 with the same ETag, 404 for an unknown host, and a new ETag after a logo replacement.
- After a logo upload, the `host:` cache entry is deleted (reuse the Redis-backed app pattern).
- Platform admin uploads and deletes another tenant's logo; unknown tenant is 404 on both verbs.

- [ ] **Step 2: Run them to verify they fail (or prove existing coverage)**

Run: `npm test -w @civitas/identity -- test/integration/tenant-branding.test.ts test/integration/platform.test.ts`
Expected: missing assertions fail; any case already covered is noted in the report instead of duplicated.

- [ ] **Step 3: Implement any missing behaviour the tests reveal**

Fix product code only where a test genuinely fails (do not weaken the test).

- [ ] **Step 4: Run the identity suite**

Run: `npm test -w @civitas/identity`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/identity/test/integration/tenant-branding.test.ts apps/identity/test/integration/platform.test.ts
git commit -m "Prove branding and logo isolation across tenants"
```

---

### Task 8: Browser coverage of the complete workflow

**Files:**
- Modify: `apps/web/e2e/branding.spec.ts`
- Test: same file; requires infra, seed and the running stack.

**Interfaces:**
- Consumes: everything above; seeded Riverton and Northport.

- [ ] **Step 1: Add the failing tests**

- Upload a 1×1 PNG logo with alt text through Settings; the header shows `<img alt>` and the preview shows it; remove it and the header falls back to the Civitas wordmark.
- Change the font select and assert the computed `font-family` of a preview heading changes.
- The preview reflects a new accent before saving (computed style of a preview primary button); after save the page header band matches.
- An unreadable accent shows at least one failing ratio, a suggestion button, and a disabled `Save identity`.
- A viewer sees the branding form disabled.
- Riverton and Northport show independent header identities.
- The public portal (`/`) and the backoffice (`/settings`) show the same tenant identity.
- At 390 px the header and contrast panel do not overflow.
- With `ar-AE` selected, the header and preview render `dir="rtl"` without overflow.

Restore every changed tenant value and the locale at the end (afterEach/finally).

- [ ] **Step 2: Run the new spec against the real stack**

Run: `npm run e2e -w @civitas/web -- branding.spec.ts`
Expected: PASS. Fix product or test issues, never by weakening the assertion.

- [ ] **Step 3: Run the full E2E suite**

Run: `npm run e2e -w @civitas/web`
Expected: PASS (territorial and locale suites included).

- [ ] **Step 4: Commit**

```bash
git add apps/web/e2e/branding.spec.ts
git commit -m "Cover the complete branding workflow in the browser"
```

---

### Task 9: Documentation

**Files:**
- Create: `docs/architecture/tenant-branding.md`, `docs/architecture/design-tokens.md`, `docs/architecture/accessibility.md`, `docs/operations/testing.md`
- Modify: `README.md`, `apps/web/PRODUCT.md`

**Interfaces:**
- Documents the shipped behaviour only.

- [ ] **Step 1: Write `tenant-branding.md`**

Ownership (identity control plane, `tenant_branding`, no RLS, route-level isolation), the four tokens and their allowed values, logo constraints (PNG/WebP, 64 KB, 512×512, alt text), contrast thresholds and the shared evaluation module, cache/ETag behaviour, and the public vs platform vs tenant routes.

- [ ] **Step 2: Write `design-tokens.md`**

The CSS custom property list (`--brand-*` and the aliases they feed), the TS mirror in `palette.ts` for MapLibre, the severity palette and the rule that tenant branding never changes it, and how to add a token.

- [ ] **Step 3: Write `accessibility.md` and `testing.md`**

Accessibility: contrast rules, focus visibility, keyboard, RTL, non-Latin readability, form error announcement. Testing: unit/integration/browser commands, required infrastructure, seeded tenants, branding E2E coverage and the machine-translation caveat.

- [ ] **Step 4: Update README and PRODUCT.md**

Link the new documents from README and add tenant branding to the product capabilities.

- [ ] **Step 5: Commit**

```bash
git add docs README.md apps/web/PRODUCT.md
git commit -m "Document the complete tenant branding system"
```

---

### Task 10: Full quality gates and finish review

**Files:** none (verification only).

- [ ] **Step 1: Run every gate**

```bash
npm ci
npm run typecheck
npm run lint
npm test
NODE_ENV=production npm run build
npm run e2e -w @civitas/web
node /home/puma/Transferências/Civitas-Workspace/Scripts/check-project-terms.mjs
```

Expected: all green with real infrastructure running. Report actual counts, never a claim.

- [ ] **Step 2: Inspect the final diff**

`git diff --stat origin/main..HEAD`; confirm no unrelated modules, no secrets, no generated output and no restricted identifiers.

- [ ] **Step 3: Report**

Summarise gates, files, deviations and remaining limitations for the final whole-branch review.
