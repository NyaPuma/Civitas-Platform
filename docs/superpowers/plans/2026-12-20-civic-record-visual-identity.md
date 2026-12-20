# Civic Record Visual Identity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the Civic Record identity across the Civitas web app: one shell with masthead, Margin Rail and navigation; a documented component/token system; `/` as the public portal and `/workspace` as the operational home; every existing route migrated; responsive, RTL and accessible; with axe scans, visual regression coverage and `DESIGN.md`.

**Architecture:** A `CivicShell` in the root layout provides the masthead and a grid wrapper; each page renders its own `CivicMarginRail` as a sibling because layouts cannot see page data. Public and operational pages share the same primitives and tokens but compose them in different modes. No service, schema, auth or permission changes.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, next-intl, Vitest, Playwright, `@axe-core/playwright`, MapLibre.

**Spec:** `docs/superpowers/specs/2026-12-20-civic-record-visual-identity-design.md`

## Global Constraints

- Preserve every existing URL, permission, tenant boundary, workflow and service boundary. The one new route is `/workspace`.
- Tenant identity is server-resolved; only the four `--brand-*` tokens style a tenant. Never tenant CSS.
- Severity/warning/success colours are Civitas-owned and never tenant-controlled.
- All interface copy goes through the 53 catalogs: `en-GB` first, then the other 52 (machine-translated), parity enforced by `apps/web/src/lib/messages.test.ts`.
- Logical CSS properties only (`margin-inline`, `padding-block`, `border-inline`), so RTL works without a second stylesheet.
- WCAG 2.2 AA: focus visible, 44 px targets, status never colour-only, reduced motion honoured.
- No horizontal overflow at 390×844 or 1366×900.
- No new runtime dependency; `@axe-core/playwright` is a dev/test dependency only.
- English identifiers and comments; never introduce the restricted identifiers of the reference projects.
- Keep the application production-buildable at the end of every task.

## Review Focus

- `/` must never expose staff-only data or controls to anonymous visitors after the split; `/workspace` must never render for an anonymous request.
- New navigation entries must not reveal pages a user cannot use (Team/Audit need `admin:manage`, Platform needs `platformAdmin`), while every existing URL stays reachable for those allowed.
- The rail must carry real data, not decoration, and must not duplicate what the page body already says.
- New catalog keys must exist in all 53 catalogs with identical placeholders, or every non-English locale breaks.
- RTL must not mirror-break controls: rail side, table alignment, map toolbar, form fields, focus rings.
- German (long compounds) and Arabic/Hebrew at 390 px must not overflow the masthead, rail, tables or buttons.
- Visual baselines must be deterministic: fonts and data awaited, dynamic regions masked, branding restored.

---

### Task 1: Design tokens and civic primitives

**Files:**
- Modify: `apps/web/src/app/globals.css` (token block)
- Create: `apps/web/src/components/civic/civic-section-header.tsx`, `civic-metadata.tsx`, `civic-status-stamp.tsx`, `civic-empty-state.tsx`
- Create: `apps/web/src/lib/civic-status.ts`
- Test: `apps/web/src/lib/civic-status.test.ts`, `apps/web/src/components/civic/civic-primitives.test.tsx`

**Interfaces:**
- Produces: `type CivicTone = "neutral" | "info" | "success" | "warning" | "critical"`, `statusTone(value: string): CivicTone`, and the four components:
  - `<CivicSectionHeader title description? actions? level? />`
  - `<CivicMetadata items={Array<{ label: string; value: ReactNode }>} />`
  - `<CivicStatusStamp tone={CivicTone}>{children}</CivicStatusStamp>`
  - `<CivicEmptyState title>{children}</CivicEmptyState>`
- Consumes: existing tokens.

- [ ] **Step 1: Write the failing unit test**

```ts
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -w @civitas/web -- src/lib/civic-status.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Implement `statusTone`**

A lookup map keyed by the exact API values above, normalising `_`/`-` to one form, returning `neutral` for anything unknown. The map must not include severity colours as states.

- [ ] **Step 4: Add the token scales to `globals.css`**

Inside `:root`: `--space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-5: 24px; --space-6: 32px; --space-7: 48px; --space-8: 64px;` `--text-xs: .75rem; --text-sm: .875rem; --text-base: 1.02rem; --text-lg: 1.2rem; --text-xl: 1.45rem; --text-2xl: 2rem; --text-3xl: 2.9rem;` `--measure: 68ch;` `--rule: 1px solid var(--line); --rule-strong: 1.5px solid var(--line-strong);` `--surface-sunken: color-mix(in srgb, var(--surface) 70%, var(--bg));` and a `--tone-neutral/info/success/warning/critical` set that aliases the existing severity tokens (never new hues).

- [ ] **Step 5: Write the failing component test**

```tsx
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CivicStatusStamp } from "./civic-status-stamp.tsx";
import { CivicMetadata } from "./civic-metadata.tsx";
import { CivicEmptyState } from "./civic-empty-state.tsx";

it("renders a stamp with its tone and text", () => {
  const html = renderToStaticMarkup(<CivicStatusStamp tone="critical">Active</CivicStatusStamp>);
  expect(html).toContain("civic-stamp");
  expect(html).toContain("civic-stamp-critical");
  expect(html).toContain("Active");
});

it("renders metadata as a description list", () => {
  const html = renderToStaticMarkup(<CivicMetadata items={[{ label: "Reference", value: "TA-1" }]} />);
  expect(html).toContain("<dt>Reference</dt>");
  expect(html).toContain("<dd>TA-1</dd>");
});

it("renders an empty state with its title", () => {
  expect(renderToStaticMarkup(<CivicEmptyState title="Nothing yet">Add one.</CivicEmptyState>)).toContain("Nothing yet");
});
```

- [ ] **Step 6: Run it to verify it fails, then implement the components**

Run: `npm test -w @civitas/web -- src/components/civic/civic-primitives.test.tsx`
Expected: FAIL - modules not found.
Implement the four components with tokens only, `CivicSectionHeader` rendering `h2`/`h3` (`level` default 2) plus an optional description and actions slot, and `CivicStatusStamp` a `<span>` with `civic-stamp civic-stamp-<tone>` and no colour-only meaning (text always present). Add their CSS beside the existing families in `globals.css`.

- [ ] **Step 7: Run the tests and typecheck**

Run: `npm test -w @civitas/web -- src/lib/civic-status.test.ts src/components/civic/civic-primitives.test.tsx && npm run typecheck -w @civitas/web`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/web/src/app/globals.css apps/web/src/lib/civic-status.ts apps/web/src/lib/civic-status.test.ts apps/web/src/components/civic
git commit -m "Add Civic Record token scales and primitives"
```

---

### Task 2: Shell, masthead, navigation and Margin Rail

**Files:**
- Create: `apps/web/src/components/civic/civic-shell.tsx`, `civic-masthead.tsx`, `civic-nav.tsx`, `civic-margin-rail.tsx`
- Create: `apps/web/src/lib/navigation.ts`
- Modify: `apps/web/src/app/layout.tsx`, `apps/web/src/components/app-header.tsx`, `apps/web/src/app/globals.css`
- Delete: `apps/web/src/components/app-header.test.ts` (its identity-model test moves to `civic-masthead.test.ts`)
- Test: `apps/web/src/lib/navigation.test.ts`, `apps/web/src/components/civic/civic-margin-rail.test.tsx`, `apps/web/src/components/civic/civic-masthead.test.ts`

**Interfaces:**
- Consumes: `SessionUser`, `WebTenant`, `LanguageSwitcher`.
- Produces:
  - `interface NavItem { href: string; labelKey: string; requires?: "admin" | "platform" }`
  - `navigationFor(session: SessionUser | null): NavItem[]`
  - `<CivicShell tenant? locale>{children}</CivicShell>` - renders `CivicMasthead` and `<div className="civic-grid">{children}</div>`.
  - `<CivicMarginRail label entries>{/* RailEntry[] */}</CivicMarginRail>` with `interface RailEntry { label: string; value: ReactNode }`.

- [ ] **Step 1: Write the failing navigation test**

```ts
import { describe, expect, it } from "vitest";
import { navigationFor } from "./navigation.ts";
import type { SessionUser } from "@civitas/contracts";

const base: SessionUser = {
  id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", email: "a@b.pt", displayName: "A",
  tenantId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", tenantSlug: "alpha", tenantName: "Alpha",
  role: "viewer", permissions: [], platformAdmin: false, locale: null,
};

const hrefs = (session: SessionUser | null) => navigationFor(session).map((item) => item.href);

describe("navigationFor", () => {
  it("gives anonymous visitors only public destinations", () => {
    expect(hrefs(null)).toEqual(["/", "/support-points", "/risks", "/map", "/documents", "/login"]);
  });
  it("gives members the operational sections", () => {
    const items = hrefs(base);
    expect(items).toContain("/workspace");
    expect(items).not.toContain("/team");
    expect(items).not.toContain("/platform");
  });
  it("gates administration on admin:manage and platform on platformAdmin", () => {
    const admin = { ...base, role: "tenant_admin" as const, permissions: ["admin:manage"] };
    expect(hrefs(admin)).toEqual(expect.arrayContaining(["/team", "/audit", "/settings"]));
    expect(hrefs({ ...admin, platformAdmin: true })).toContain("/platform");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -w @civitas/web -- src/lib/navigation.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Implement `navigationFor`**

Anonymous list exactly as the test: Home `/`, Support points, Risks, Map, Documents, Sign in. Member list: Workspace `/workspace`, Territorial `/territorial`, Resources, Risks, Support points, Map, Notices, Documents, Settings; plus Team and Audit when `permissions.includes("admin:manage")`; plus Platform when `platformAdmin`. Settings always for members (viewers see it read-only). Order is the reading order of the masthead.

- [ ] **Step 4: Write the failing rail test**

```tsx
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CivicMarginRail } from "./civic-margin-rail.tsx";

it("renders labelled entries as a complementary landmark", () => {
  const html = renderToStaticMarkup(
    <CivicMarginRail label="Record details" entries={[{ label: "Reference", value: "TA-1" }]} />,
  );
  expect(html).toContain('role="complementary"');
  expect(html).toContain("Record details");
  expect(html).toContain("Reference");
  expect(html).toContain("TA-1");
});

it("renders nothing without entries", () => {
  expect(renderToStaticMarkup(<CivicMarginRail label="Record details" entries={[]} />)).toBe("");
});
```

- [ ] **Step 5: Run it to verify it fails, then implement the shell**

Run: `npm test -w @civitas/web -- src/components/civic/civic-margin-rail.test.tsx`
Expected: FAIL - module not found.

Implement:
- `CivicMasthead`: the existing tenant identity (logo, name, Civitas caption), a `CivicNav`, the `LanguageSwitcher`, and a native `<details className="civic-menu">` for mobile.
- `CivicNav`: renders `navigationFor(session)` with `aria-current="page"` when the pathname matches (accept the pathname as a prop from the layout's request headers or a small client wrapper; keep it server-renderable by passing the pathname in).
- `CivicMarginRail`: `<aside role="complementary" aria-label={label}>` with `<dl>` entries; returns `null` for empty entries.
- `CivicShell`: masthead + grid wrapper.
- `layout.tsx` resolves session and tenant once (both already `cache()`d) and renders `CivicShell` around children; `app-header.tsx` is replaced by `civic-masthead.tsx` and deleted.
- CSS: `.civic-masthead`, `.civic-nav`, `.civic-menu`, `.civic-grid` (single column below 1024 px, `minmax(0,1fr) 260px` above with the rail on the inline-end side), `.civic-rail` (sticky, logical padding).
- Catalogs: `nav.workspace` and any other new label key are added to `en-GB.json` first and translated into all 52 other catalogs; `npm test -w @civitas/web -- src/lib/messages.test.ts` stays green.

- [ ] **Step 6: Run the tests and typecheck**

Run: `npm test -w @civitas/web -- src/lib/navigation.test.ts src/components/civic/civic-margin-rail.test.tsx && npm run typecheck -w @civitas/web && npm run lint`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/civic apps/web/src/lib/navigation.ts apps/web/src/lib/navigation.test.ts apps/web/src/app/layout.tsx apps/web/src/app/globals.css
git commit -m "Add the Civic Record shell, navigation and Margin Rail"
```

---

### Task 3: Split `/` public from `/workspace`

**Files:**
- Create: `apps/web/src/app/workspace/page.tsx`
- Modify: `apps/web/src/app/page.tsx`, `apps/web/src/app/login/page.tsx`, `apps/web/src/components/login-form.tsx`
- Modify: `apps/web/e2e/branding.spec.ts`, `apps/web/e2e/locale.spec.ts`, `apps/web/e2e/territorial.spec.ts` (post-login URL)
- Test: the E2E updates plus a new assertion in `apps/web/e2e/locale.spec.ts`.

**Interfaces:**
- Consumes: `getSession`, `resolveTenant`, the operational feed data already fetched by `/`.
- Produces: `/workspace` operational home; `/` public-only; post-login destination `/workspace`.

- [ ] **Step 1: Write the failing E2E assertions**

In `locale.spec.ts` add:

```ts
test("splits the public portal from the staff workspace", async ({ page, context }) => {
  await page.goto("http://riverton.localhost:3000/");
  await expect(page.getByRole("heading", { name: "Public notices" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Operational feed" })).toHaveCount(0);

  const anonymous = await context.newPage();
  await anonymous.goto("http://riverton.localhost:3000/workspace");
  await expect(anonymous).toHaveURL(/\/login/);
  await anonymous.close();

  await uiLogin(page, "admin@riverton.test", "riverton.localhost");
  await expect(page).toHaveURL("http://riverton.localhost:3000/workspace");
  await expect(page.getByRole("heading", { name: "Operational feed" })).toBeVisible();
});
```

(Reuse the file's existing login helper; if it waits for `/`, change it to `/workspace`.)

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run e2e -w @civitas/web -- locale.spec.ts`
Expected: FAIL - `/workspace` 404 and login still lands on `/`.

- [ ] **Step 3: Implement**

- `workspace/page.tsx`: `const session = await getSession(); if (!session) redirect("/login");` then the operational feed (moved from `/`) inside the shell with a rail (section index, live state, tenant).
- `page.tsx`: remove the authenticated feed branch; render the public portal only (full composition is Task 4, keep the existing public sections working here).
- `login/page.tsx` and `login-form.tsx`: post-login destination `/workspace`.
- The masthead's Workspace entry is already in Task 2's navigation.

- [ ] **Step 4: Run the E2E and update the other specs**

Run: `npm run e2e -w @civitas/web -- locale.spec.ts branding.spec.ts territorial.spec.ts`
Expected: PASS after updating each spec's post-login wait to `/workspace`.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/workspace apps/web/src/app/page.tsx apps/web/src/app/login apps/web/src/components/login-form.tsx apps/web/e2e
git commit -m "Split the public portal from the staff workspace"
```

---

### Task 4: Public portal composition

**Files:**
- Modify: `apps/web/src/app/page.tsx`, `apps/web/src/app/support-points/page.tsx`, `apps/web/src/app/risks/page.tsx`, `apps/web/src/app/login/page.tsx`, `apps/web/src/app/globals.css`
- Test: `apps/web/e2e/portal.spec.ts` (new)

**Interfaces:**
- Consumes: `fetchPublicTenantInfo`, public notices/documents fetches, support points, risks, `CivicMarginRail`, `CivicSectionHeader`, `CivicRecordList`/`CivicRecordRow` (create in this task: `civic-record-list.tsx`).
- Produces: the public edition composition.

- [ ] **Step 1: Write the failing E2E**

```ts
test("public portal reads as an edition with authority and dates", async ({ page }) => {
  await page.goto("http://riverton.localhost:3000/");
  await expect(page.getByRole("heading", { name: "Public notices" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: /edition/i })).toBeVisible();
  await expect(page.getByText("Riverton").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /sign in/i })).toBeVisible();
  await expect(page.getByText(/incident/i)).toHaveCount(0);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run e2e -w @civitas/web -- portal.spec.ts`
Expected: FAIL - no rail.

- [ ] **Step 3: Implement**

- `CivicRecordList`/`CivicRecordRow` in `components/civic/` (semantic `ul`/`li`, a record title, metadata slot, stamp slot, actions slot; unit test rendering a row).
- `/`: lead notice as the front article (title, body lead, authority + date line), remaining notices as ruled articles, documents as a register, a support/emergency block, and the rail with edition date, issuing authority and reference count.
- `/support-points`: rail with directory count and tenant; grouped records.
- `/risks`: public catalogue in Read mode; the management board stays in Operate mode further down.
- `/login`: narrow Read composition without the rail: civic masthead (identity only), a ruled sign-in card, the language switcher, and a link back to the portal.
- CSS: editorial measure (`--measure`), ruled articles, register rows.

- [ ] **Step 4: Run the E2E and web suite**

Run: `npm run e2e -w @civitas/web -- portal.spec.ts && npm test -w @civitas/web && npm run typecheck -w @civitas/web`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/page.tsx apps/web/src/app/support-points apps/web/src/app/risks apps/web/src/components/civic apps/web/src/app/globals.css apps/web/e2e/portal.spec.ts
git commit -m "Compose the public portal as the published edition"
```

---

### Task 5: Operational workspace and administration boards

**Files:**
- Modify: `apps/web/src/app/workspace/page.tsx`, `apps/web/src/app/resources/page.tsx`, `apps/web/src/app/notices/page.tsx`, `apps/web/src/app/documents/page.tsx`, `apps/web/src/app/support-points/manage/page.tsx`, `apps/web/src/app/team/page.tsx`, `apps/web/src/app/audit/page.tsx`, `apps/web/src/app/settings/page.tsx`, `apps/web/src/app/platform/page.tsx`, `apps/web/src/app/globals.css`
- Create: `apps/web/src/components/civic/civic-summary-strip.tsx`
- Test: `apps/web/src/components/civic/civic-summary-strip.test.tsx`, E2E in `apps/web/e2e/workspace.spec.ts` (new)

**Interfaces:**
- Produces: `<CivicSummaryStrip items={Array<{ label: string; value: ReactNode; tone?: CivicTone }>} />` and the administrative rail entries.

- [ ] **Step 1: Write the failing summary test**

```tsx
it("renders labelled figures", () => {
  const html = renderToStaticMarkup(<CivicSummaryStrip items={[{ label: "Active incidents", value: 3 }]} />);
  expect(html).toContain("Active incidents");
  expect(html).toContain("3");
});
```

- [ ] **Step 2: Run it to verify it fails, then implement**

Run: `npm test -w @civitas/web -- src/components/civic/civic-summary-strip.test.tsx`
Expected: FAIL - module not found. Implement the strip as a `<dl>` with ruled cells.

- [ ] **Step 3: Compose the pages**

- `/workspace`: summary strip (active incidents, resources by state, pending assessments), the live feed, quick record links; rail with section index and live state.
- Each board page: `CivicSectionHeader`, the existing board component (do not rewrite its logic), rail with tenant, role and last update.
- `/settings`: rail with tenant, role, branding version; `/platform`: rail with administrator scope and tenant count; `/audit`: rail with record count; `/team`: rail with member count.
- Keep every existing form, action and permission check.

- [ ] **Step 4: Write and run the E2E**

```ts
test("the workspace shows live operational state and the admin sections are gated", async ({ page }) => {
  await uiLogin(page, "admin@riverton.test", "riverton.localhost");
  await expect(page.getByRole("heading", { name: "Operational feed" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: /workspace/i })).toBeVisible();
  await page.getByRole("link", { name: "Team" }).click();
  await expect(page.getByRole("heading", { name: "Team" })).toBeVisible();
});
```

Run: `npm run e2e -w @civitas/web -- workspace.spec.ts`
Expected: PASS.

- [ ] **Step 5: Run the web suite and commit**

Run: `npm test -w @civitas/web && npm run typecheck -w @civitas/web && npm run lint`

```bash
git add apps/web/src/app apps/web/src/components/civic apps/web/src/app/globals.css apps/web/e2e/workspace.spec.ts
git commit -m "Compose the operational workspace and administration boards"
```

---

### Task 6: Dense technical surfaces - map, territorial, incident detail

**Files:**
- Modify: `apps/web/src/app/map/page.tsx`, `apps/web/src/app/territorial/page.tsx`, `apps/web/src/app/incidents/[id]/page.tsx`, `apps/web/src/components/{map-explorer,territorial-workspace}.tsx` (composition only), `apps/web/src/app/globals.css`
- Test: existing territorial/map E2E remain green; add rail assertions to `apps/web/e2e/workspace.spec.ts`.

**Interfaces:**
- Consumes: `CivicMarginRail`, `CivicRecordDetail`, `CivicDataTable`, `CivicTimeline`, `CivicStatusStamp`.

- [ ] **Step 1: Add the failing rail assertions**

```ts
test("record pages carry their reference and state in the rail", async ({ page }) => {
  await uiLogin(page, "admin@riverton.test", "riverton.localhost");
  await page.goto("http://riverton.localhost:3000/territorial");
  await expect(page.getByRole("complementary", { name: /record/i })).toBeVisible();
  await expect(page.getByRole("complementary", { name: /record/i })).toContainText(/TA-|draft/i);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run e2e -w @civitas/web -- workspace.spec.ts`
Expected: FAIL - no rail on `/territorial`.

- [ ] **Step 3: Implement**

- `/territorial`: rail with section index, selection state, version, analysis phase; the detail panel becomes `CivicRecordDetail` with `CivicDataTable` overlaps and `CivicTimeline` where lifecycle entries exist.
- `/map`: rail with layer, viewport, feature count, support-point count; keep the map canvas and controls untouched functionally.
- `/incidents/[id]`: rail with reference, status stamp, version, updated date, assignments; history through `CivicTimeline`.
- Do not rewrite map or drawing logic; compose around it.

- [ ] **Step 4: Run the dense-page E2E and full web suite**

Run: `npm run e2e -w @civitas/web -- workspace.spec.ts territorial.spec.ts && npm test -w @civitas/web`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/map apps/web/src/app/territorial apps/web/src/app/incidents apps/web/src/components apps/web/src/app/globals.css apps/web/e2e/workspace.spec.ts
git commit -m "Compose the dense record surfaces around the rail"
```

---

### Task 7: Responsive and RTL refinement

**Files:**
- Modify: `apps/web/src/app/globals.css`, `apps/web/src/components/civic/*`, `apps/web/e2e/workspace.spec.ts`
- Test: `apps/web/e2e/workspace.spec.ts` (mobile/RTL additions)

- [ ] **Step 1: Add the failing checks**

```ts
test("mobile and RTL keep the shell usable", async ({ page }) => {
  await uiLogin(page, "admin@riverton.test", "riverton.localhost");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://riverton.localhost:3000/workspace");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(page.getByRole("navigation")).toBeVisible();

  await page.goto("http://riverton.localhost:3000/");
  await page.locator("select").selectOption("ar-AE");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const rtlOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(rtlOverflow).toBeLessThanOrEqual(1);
  await page.locator("select").selectOption("en-GB");
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run e2e -w @civitas/web -- workspace.spec.ts`
Expected: FAIL - overflow or rail/nav layout at 390, or RTL overflow.

- [ ] **Step 3: Fix the layouts**

Replace any physical property found in the new components (`margin-left`, `padding-right`, `text-align: left`) with logical ones. At 390: masthead stacks, nav collapses into the `<details>` menu, rail becomes a horizontal metadata strip above the content, tables scroll in `.table-scroll`. Ensure the masthead handles a long tenant name and German labels.

- [ ] **Step 4: Run the check at both viewports**

Run: `npm run e2e -w @civitas/web -- workspace.spec.ts && npm run e2e -w @civitas/web -- locale.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/globals.css apps/web/src/components/civic apps/web/e2e/workspace.spec.ts
git commit -m "Refine the shell for mobile and right-to-left layouts"
```

---

### Task 8: Accessibility coverage

**Files:**
- Modify: `apps/web/package.json`, `package-lock.json` (add `@axe-core/playwright`)
- Create: `apps/web/e2e/a11y.spec.ts`
- Modify: `apps/web/src/components/civic/*` for anything the scans find

- [ ] **Step 1: Install the scanner**

Run: `npm install -D @axe-core/playwright -w @civitas/web`
Expected: one dev dependency added, no runtime dependency.

- [ ] **Step 2: Write the failing scan**

```ts
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const pages = ["/", "/login"];
for (const path of pages) {
  test(`no serious accessibility violations on ${path}`, async ({ page }) => {
    await page.goto(`http://riverton.localhost:3000${path}`);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
    expect(results.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  });
}
```

Add the signed-in pages (`/workspace`, `/settings`, `/territorial`, `/platform`) in the same file after login.

- [ ] **Step 3: Run it to verify it fails**

Run: `npm run e2e -w @civitas/web -- a11y.spec.ts`
Expected: FAIL - real violations reported (fix them), or PASS only after the fixes below.

- [ ] **Step 4: Fix the violations**

Fix real issues (missing labels, heading order, contrast, landmark structure, duplicate ids); never add an axe exclusion to silence a finding without a documented reason in the test. Re-run until clean.

- [ ] **Step 5: Keyboard check**

Add one test tabbing through the masthead: the first Tab reaches the skip link (add one if missing), the nav links are reachable, focus stays visible (`:focus-visible` outline computed), and the rail does not swallow focus.

- [ ] **Step 6: Run and commit**

Run: `npm run e2e -w @civitas/web -- a11y.spec.ts && npm run typecheck -w @civitas/web && npm run lint`

```bash
git add apps/web/package.json package-lock.json apps/web/e2e/a11y.spec.ts apps/web/src
git commit -m "Scan and fix accessibility across the Civic Record surfaces"
```

---

### Task 9: Visual regression matrix

**Files:**
- Create: `apps/web/e2e/visual.spec.ts`
- Create baseline directory by first run: `apps/web/e2e/visual.spec.ts-snapshots/` (committed)

- [ ] **Step 1: Write the spec with deterministic preparation**

```ts
import { expect, test } from "@playwright/test";

async function settle(page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => { await document.fonts.ready; });
}

const desktop = { width: 1366, height: 900 };
const mobile = { width: 390, height: 844 };
const views: Array<[string, string, { width: number; height: number }]> = [
  ["portal", "/", desktop],
  ["portal-mobile", "/", mobile],
  ["login", "/login", desktop],
  ["workspace", "/workspace", desktop],
  ["workspace-mobile", "/workspace", mobile],
  ["incident", "/incidents/<seeded-id>", desktop],
  ["map", "/map", desktop],
  ["territorial", "/territorial", desktop],
  ["settings", "/settings", desktop],
  ["platform", "/platform", desktop],
];

Seed the incident used by the `incident` capture with SQL in `test.beforeAll` (the territorial spec already does this with `pg`), and reuse the existing login helper from `branding.spec.ts` instead of defining a new one.

test.describe("visual", () => {
  for (const [name, path, viewport] of views) {
    test(name, async ({ page }) => {
      await page.setViewportSize(viewport);
      await login(page); // helper: admin@riverton.test
      await page.goto(`http://riverton.localhost:3000${path}`);
      await settle(page);
      await expect(page).toHaveScreenshot(`${name}.png`, {
        fullPage: true,
        maxDiffPixelRatio: 0.01,
        animations: "disabled",
        mask: [page.locator("time"), page.locator(".dot")],
      });
    });
  }

  for (const locale of ["pt-PT", "de-DE", "ar-AE", "fa-IR", "he-IL"]) {
    test(`portal ${locale}`, async ({ page }) => {
      await page.setViewportSize(desktop);
      await page.context().addCookies([{ name: "civitas_locale", value: locale, url: "http://riverton.localhost:3000" }]);
      await page.goto("http://riverton.localhost:3000/");
      await settle(page);
      await expect(page).toHaveScreenshot(`portal-${locale}.png`, { fullPage: true, maxDiffPixelRatio: 0.01 });
    });
  }
});
```

- [ ] **Step 2: Generate the baselines**

Run: `npm run e2e -w @civitas/web -- visual.spec.ts --update-snapshots`
Expected: baselines written and committed; inspect each image for a real, fully loaded page (reject blank or half-loaded captures).

- [ ] **Step 3: Run without updating to prove determinism**

Run twice: `npm run e2e -w @civitas/web -- visual.spec.ts`
Expected: PASS both runs (flaky masking or data must be fixed, not tolerated).

- [ ] **Step 4: Commit**

```bash
git add apps/web/e2e/visual.spec.ts apps/web/e2e/visual.spec.ts-snapshots
git commit -m "Add deterministic visual regression coverage"
```

---

### Task 10: DESIGN.md and architecture documentation

**Files:**
- Create: `DESIGN.md`
- Modify: `docs/architecture/design-tokens.md`, `docs/architecture/accessibility.md`, `docs/operations/testing.md`, `README.md`, `apps/web/PRODUCT.md`

- [ ] **Step 1: Write `DESIGN.md`**

Sections: philosophy, visual direction, tokens (exact names and values that shipped), typography and script coverage, component architecture (each civic component with responsibility and consumer), public portal vs operational workspace, Margin Rail behaviour per surface, tenant branding boundaries, responsive principles (390/1366), accessibility requirements, RTL implementation, and how to extend the system (add a token, add a component, add a page).

- [ ] **Step 2: Update the architecture docs**

Record the new tokens, the axe and visual-regression commands, the shell/navigation contract, and the `/` vs `/workspace` split. Do not document planned behaviour as shipped.

- [ ] **Step 3: Verify every claim against the code**

Run a grep for each component/doc token name you document; fix any mismatch.

- [ ] **Step 4: Commit**

```bash
git add DESIGN.md docs README.md apps/web/PRODUCT.md
git commit -m "Document the shipped Civic Record design system"
```

---

### Task 11: Final gates and delivery

**Files:** none.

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

Expected: all pass with real infrastructure. Report actual counts; a rerun is reported as a rerun, never as a first-run pass.

- [ ] **Step 2: Inspect the final diff**

`git diff --stat origin/main..HEAD` and `git status`; confirm no unrelated modifications, generated files, secrets or restricted identifiers.

- [ ] **Step 3: Prepare the delivery report**

Summary, before/after captures, components, routes, accessibility/RTL/responsive results, test/build results, performance observations, documentation changes, remaining limitations, PR URL (created after the final review).
