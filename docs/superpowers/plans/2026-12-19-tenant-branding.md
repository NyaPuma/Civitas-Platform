# Tenant Branding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let each municipality tenant brand the Civitas web UI through curated, contrast-checked tokens (logo, accent, surface tint, font key), delivered with the existing tenant resolve request.

**Architecture:** Branding lives in a `tenant_branding` table owned by the identity control plane. Contracts and colour validation are shared from `@civitas/contracts`; contrast math and persistence live in `apps/identity`; the web app reads the tokens from the resolved tenant and writes four CSS custom properties. No arbitrary tenant CSS ever reaches a page.

**Tech Stack:** TypeScript, Fastify, PostgreSQL, Zod, Next.js App Router, React 19, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-tenant-branding-i18n-and-civic-record-design.md`

## Global Constraints

- Only four tenant tokens reach the page: `--brand-accent`, `--brand-accent-ink`, `--brand-surface`, `--brand-font`. Never arbitrary CSS, HTML or JavaScript.
- Logo: PNG or WebP only, validated by magic bytes, max 64 KB and 512x512, no SVG, alt text required.
- Status colours (critical, warning, success, info) are never tenant-controlled.
- The target tenant always comes from the session (`/tenant/*`) or the URL path (`/platform/tenants/:id/*`), never from a request body.
- Contrast minimums: accent vs white text 4.5:1; body ink `#1a1713` vs surface tint 4.5:1; accent vs surface tint 3:1.
- Identity is the control plane: no RLS on `tenant_branding`; cross-tenant access is enforced in routes and proven by tests.
- Branding saves invalidate the tenant's `host:` entries in Redis, exactly like the tenant status route.
- English code identifiers and comments; keep the current English UI copy until the i18n phase.
- Never introduce the restricted identifiers of the reference projects into code, docs, tests or commit messages.

## Review Focus

- A tenant administrator sending another tenant's id (body, query or header) must not read or change that tenant's branding.
- A logo whose bytes are not PNG/WebP (HTML, SVG, polyglot) must be rejected even when the declared content type is `image/png`.
- A colour pair that passes against white but fails against the surface tint (or vice versa) must be rejected: every surface the colour is used on is measured.
- A missing `tenant_branding` row must yield Civitas defaults, never a 404 or a crash.
- A branding change must not stay stale behind the 60 s host cache.

---

### Task 1: Branding contracts

**Files:**
- Create: `packages/contracts/src/tenant-branding.ts`
- Modify: `packages/contracts/src/index.ts`
- Modify: `packages/contracts/src/tenant-profile.ts` (public tenant info)
- Test: `packages/contracts/test/tenant-branding.test.ts`

**Interfaces:**
- Produces: `tenantBrandingFontKeys`, `tenantBrandingFontKeySchema`, `hexColorSchema`, `tenantBrandingSchema`, `TenantBranding`, `updateTenantBrandingRequestSchema`, `UpdateTenantBrandingRequest`, `uploadTenantLogoRequestSchema`, `UploadTenantLogoRequest`, `publicTenantBrandingSchema`, `PublicTenantBranding`, `tenantBrandingDefaults`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import {
  publicTenantBrandingSchema,
  tenantBrandingSchema,
  updateTenantBrandingRequestSchema,
  uploadTenantLogoRequestSchema,
} from "../src/tenant-branding.ts";

const branding = {
  tenantId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
  accentColor: "#7a2530",
  surfaceTint: "#f6f1e6",
  fontKey: "hyperlegible" as const,
  hasLogo: false,
  logoAlt: null,
  logoVersion: 0,
  updatedAt: "2026-12-19T00:00:00.000Z",
};

describe("tenant branding contracts", () => {
  it("accepts a complete branding record", () => {
    expect(tenantBrandingSchema.parse(branding)).toEqual(branding);
  });

  it("rejects colours that are not lowercase hex", () => {
    expect(() => tenantBrandingSchema.parse({ ...branding, accentColor: "red" })).toThrow();
    expect(() => tenantBrandingSchema.parse({ ...branding, accentColor: "#ABCDEF" })).toThrow();
  });

  it("rejects unknown font keys", () => {
    expect(() => tenantBrandingSchema.parse({ ...branding, fontKey: "comic" })).toThrow();
  });

  it("allows partial updates but not empty colour strings", () => {
    expect(updateTenantBrandingRequestSchema.parse({ accentColor: "#35506b" })).toEqual({
      accentColor: "#35506b",
    });
    expect(() => updateTenantBrandingRequestSchema.parse({ surfaceTint: "" })).toThrow();
  });

  it("requires an alt text and a supported content type for logo uploads", () => {
    expect(() =>
      uploadTenantLogoRequestSchema.parse({ contentType: "image/png", altText: "", dataBase64: "AA==" }),
    ).toThrow();
    expect(() =>
      uploadTenantLogoRequestSchema.parse({ contentType: "image/svg+xml", altText: "Seal", dataBase64: "AA==" }),
    ).toThrow();
  });

  it("keeps the public projection free of internal fields", () => {
    const publicBranding = publicTenantBrandingSchema.parse(branding);
    expect(publicBranding).not.toHaveProperty("tenantId");
    expect(publicBranding).not.toHaveProperty("updatedAt");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -w @civitas/contracts -- test/tenant-branding.test.ts`
Expected: FAIL - cannot resolve `../src/tenant-branding.ts`.

- [ ] **Step 3: Implement the schemas**

In `packages/contracts/src/tenant-branding.ts`:

```ts
import { z } from "zod";

export const hexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/, "Expected #rrggbb");
export const tenantBrandingFontKeys = ["hyperlegible", "source-serif", "plex-sans"] as const;
export const tenantBrandingFontKeySchema = z.enum(tenantBrandingFontKeys);

export const tenantBrandingSchema = z.object({
  tenantId: z.string().uuid(),
  accentColor: hexColorSchema,
  surfaceTint: hexColorSchema,
  fontKey: tenantBrandingFontKeySchema,
  hasLogo: z.boolean(),
  logoAlt: z.string().nullable(),
  logoVersion: z.number().int().nonnegative(),
  updatedAt: z.string(),
});
export type TenantBranding = z.infer<typeof tenantBrandingSchema>;

export const updateTenantBrandingRequestSchema = z.object({
  accentColor: hexColorSchema.optional(),
  surfaceTint: hexColorSchema.optional(),
  fontKey: tenantBrandingFontKeySchema.optional(),
  logoAlt: z.string().trim().min(1).max(160).nullable().optional(),
});
export type UpdateTenantBrandingRequest = z.infer<typeof updateTenantBrandingRequestSchema>;

export const uploadTenantLogoRequestSchema = z.object({
  contentType: z.enum(["image/png", "image/webp"]),
  altText: z.string().trim().min(1).max(160),
  dataBase64: z.string().min(1),
});
export type UploadTenantLogoRequest = z.infer<typeof uploadTenantLogoRequestSchema>;

export const publicTenantBrandingSchema = tenantBrandingSchema.omit({
  tenantId: true,
  updatedAt: true,
});
export type PublicTenantBranding = z.infer<typeof publicTenantBrandingSchema>;

export const tenantBrandingDefaults = {
  accentColor: "#7a2530",
  surfaceTint: "#f6f1e6",
  fontKey: "hyperlegible",
  hasLogo: false,
  logoAlt: null,
  logoVersion: 0,
} as const;
```

Add `export * from "./tenant-branding.ts";` to `packages/contracts/src/index.ts`. In `tenant-profile.ts`, add `branding: publicTenantBrandingSchema.nullable()` to `publicTenantInfoSchema`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -w @civitas/contracts -- test/tenant-branding.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/contracts/src/tenant-branding.ts packages/contracts/src/index.ts packages/contracts/src/tenant-profile.ts packages/contracts/test/tenant-branding.test.ts
git commit -m "Add tenant branding contracts"
```

---

### Task 2: Contrast engine

**Files:**
- Create: `apps/identity/src/branding-contrast.ts`
- Test: `apps/identity/test/unit/branding-contrast.test.ts`

**Interfaces:**
- Consumes: `hexColorSchema` from Task 1.
- Produces:
  - `relativeLuminance(hex: string): number`
  - `contrastRatio(a: string, b: string): number`
  - `readableInk(background: string): "#ffffff" | "#1a1713"`
  - `nearestPassingShade(hex: string, against: string, minimum: number): string`
  - `assertBrandingContrast(input: { accentColor: string; surfaceTint: string }): void` - throws `BrandingContrastError`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import {
  assertBrandingContrast,
  BrandingContrastError,
  contrastRatio,
  nearestPassingShade,
  readableInk,
  relativeLuminance,
} from "../../src/branding-contrast.ts";

describe("branding contrast", () => {
  it("computes WCAG luminance and ratios for known pairs", () => {
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 5);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#7a2530", "#ffffff")).toBeGreaterThan(7);
  });

  it("picks the readable ink for a background", () => {
    expect(readableInk("#7a2530")).toBe("#ffffff");
    expect(readableInk("#f6f1e6")).toBe("#1a1713");
  });

  it("finds a passing shade when the requested one fails", () => {
    const shade = nearestPassingShade("#ffd400", "#ffffff", 4.5);
    expect(contrastRatio(shade, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  it("accepts the default pair", () => {
    expect(() => assertBrandingContrast({ accentColor: "#7a2530", surfaceTint: "#f6f1e6" })).not.toThrow();
  });

  it("rejects an accent unreadable against white and reports the ratio", () => {
    try {
      assertBrandingContrast({ accentColor: "#ffd400", surfaceTint: "#f6f1e6" });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(BrandingContrastError);
      const details = (error as BrandingContrastError).details;
      expect(details.ratio).toBeLessThan(4.5);
      expect(details.suggested).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("rejects an accent that disappears into the surface tint", () => {
    expect(() => assertBrandingContrast({ accentColor: "#f4eee2", surfaceTint: "#f6f1e6" })).toThrow(
      BrandingContrastError,
    );
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -w @civitas/identity -- test/unit/branding-contrast.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Implement the contrast engine**

`relativeLuminance`: parse `#rrggbb`, linearise each channel (`c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4`), return `0.2126r + 0.7152g + 0.0722b`.

`contrastRatio(a, b)`: `(lighter + 0.05) / (darker + 0.05)`.

`readableInk(bg)`: white when `contrastRatio(bg, "#ffffff") >= contrastRatio(bg, "#1a1713")`, else ink.

`nearestPassingShade(hex, against, minimum)`: convert to HSL, binary-search lightness in 24 steps toward the direction (darker for light backgrounds, lighter for dark ones) until the ratio passes, return the first passing hex; if none passes, return `#000000` or `#ffffff` whichever has the higher ratio.

`BrandingContrastError` carries `{ ratio, minimum, surface, suggested }`.

`assertBrandingContrast` measures, in order: accent vs `#ffffff` (min 4.5), `#1a1713` vs surfaceTint (min 4.5), accent vs surfaceTint (min 3). It throws on the first failure with the measured ratio and `nearestPassingShade` for that pair.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -w @civitas/identity -- test/unit/branding-contrast.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/identity/src/branding-contrast.ts apps/identity/test/unit/branding-contrast.test.ts
git commit -m "Add WCAG contrast checks for tenant branding"
```

---

### Task 3: Branding storage and read model

**Files:**
- Create: `apps/identity/migrations/004_tenant_branding.sql`
- Create: `apps/identity/src/tenant-branding.ts`
- Test: `apps/identity/test/integration/tenant-branding.test.ts`

**Interfaces:**
- Consumes: Task 1 contracts.
- Produces:
  - `getTenantBranding(pool: Pool, tenantId: string): Promise<TenantBranding>`
  - `updateTenantBranding(pool: Pool, targetTenantId: string, actorId: string, input: UpdateTenantBrandingRequest): Promise<TenantBranding>`
  - `getTenantLogo(pool: Pool, tenantId: string): Promise<{ bytes: Buffer; contentType: string; alt: string; version: number } | null>`

- [ ] **Step 1: Write the failing test**

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createIdentityTestApp,
  integrationEnabled,
  migrateIdentityTestDatabase,
  resetIdentityTestDatabase,
  seedTenantUser,
  type IdentityTestApp,
} from "../helpers.ts";
import { getTenantBranding, updateTenantBranding } from "../../src/tenant-branding.ts";

describe.skipIf(!integrationEnabled)("tenant branding storage", () => {
  let test: IdentityTestApp;
  let tenantId: string;
  let actorId: string;

  beforeAll(async () => {
    await migrateIdentityTestDatabase();
    test = await createIdentityTestApp();
  });
  afterAll(async () => { await test?.built.app.close(); });
  beforeEach(async () => {
    await resetIdentityTestDatabase();
    const seeded = await seedTenantUser(test.built.pool, {
      slug: "alpha", domain: "alpha.test", email: "admin@alpha.test",
    });
    tenantId = seeded.tenantId;
    actorId = seeded.userId;
  });

  it("returns defaults when the tenant has no branding row", async () => {
    const branding = await getTenantBranding(test.built.pool, tenantId);
    expect(branding).toMatchObject({
      tenantId, accentColor: "#7a2530", surfaceTint: "#f6f1e6",
      fontKey: "hyperlegible", hasLogo: false, logoVersion: 0,
    });
  });

  it("persists an update and reads it back", async () => {
    const updated = await updateTenantBranding(test.built.pool, tenantId, actorId, {
      accentColor: "#35506b", fontKey: "source-serif",
    });
    expect(updated.accentColor).toBe("#35506b");
    expect(updated.fontKey).toBe("source-serif");
    expect((await getTenantBranding(test.built.pool, tenantId)).accentColor).toBe("#35506b");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -w @civitas/identity -- test/integration/tenant-branding.test.ts`
Expected: FAIL - module/table not found.

- [ ] **Step 3: Write the migration**

```sql
-- Per-tenant visual identity. Small, curated tokens only: the web app writes
-- them as CSS custom properties and never accepts tenant CSS.
CREATE TABLE tenant_branding (
  tenant_id uuid PRIMARY KEY REFERENCES tenants (id) ON DELETE CASCADE,
  accent_color text NOT NULL DEFAULT '#7a2530'
    CHECK (accent_color ~ '^#[0-9a-f]{6}$'),
  surface_tint text NOT NULL DEFAULT '#f6f1e6'
    CHECK (surface_tint ~ '^#[0-9a-f]{6}$'),
  font_key text NOT NULL DEFAULT 'hyperlegible'
    CHECK (font_key IN ('hyperlegible', 'source-serif', 'plex-sans')),
  logo_bytes bytea,
  logo_content_type text,
  logo_alt text,
  logo_version integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT tenant_branding_logo_complete CHECK (
    (logo_bytes IS NULL AND logo_content_type IS NULL AND logo_alt IS NULL)
    OR (logo_bytes IS NOT NULL
        AND logo_content_type IN ('image/png', 'image/webp')
        AND logo_alt IS NOT NULL)
  )
);
```

- [ ] **Step 4: Implement the read/update module**

`getTenantBranding` selects the row; when absent returns the defaults from `tenantBrandingDefaults` with `updatedAt: new Date(0).toISOString()`. `updateTenantBranding` merges with the current values and upserts (`ON CONFLICT (tenant_id) DO UPDATE`), returning the contract. `getTenantLogo` selects `logo_bytes, logo_content_type, logo_alt, logo_version` and returns null when absent.

- [ ] **Step 5: Apply the migration locally and run the test**

Run: `npm run migrate -w @civitas/identity && npm test -w @civitas/identity -- test/integration/tenant-branding.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 6: Commit**

```bash
git add apps/identity/migrations/004_tenant_branding.sql apps/identity/src/tenant-branding.ts apps/identity/test/integration/tenant-branding.test.ts
git commit -m "Store tenant branding in the identity control plane"
```

---

### Task 4: Tenant branding routes

**Files:**
- Create: `apps/identity/src/routes/tenant-branding.ts`
- Modify: `apps/identity/src/app.ts`
- Test: `apps/identity/test/integration/tenant-branding.test.ts`

**Interfaces:**
- Consumes: Task 2 `assertBrandingContrast`, Task 3 storage functions, `requireTenantAdmin(pool, claims)`.
- Produces: `registerTenantBrandingRoutes(app, { pool, verifyToken, invalidateHosts })` with `GET /tenant/branding`, `PUT /tenant/branding`.

- [ ] **Step 1: Write the failing test**

Extend the integration suite: log in as `admin@alpha.test` and `ops@alpha.test` (operator) and seed a second tenant `beta`.

```ts
it("lets a tenant admin update branding and reflects it on read", async () => {
  const response = await test.built.app.inject({
    method: "PUT", url: "/tenant/branding",
    headers: { ...auth(adminToken), "content-type": "application/json" },
    payload: { accentColor: "#35506b" },
  });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({ accentColor: "#35506b" });
});

it("rejects a non-admin", async () => {
  const response = await test.built.app.inject({
    method: "PUT", url: "/tenant/branding",
    headers: { ...auth(operatorToken), "content-type": "application/json" },
    payload: { accentColor: "#35506b" },
  });
  expect(response.statusCode).toBe(403);
});

it("rejects an unreadable accent with the measured ratio", async () => {
  const response = await test.built.app.inject({
    method: "PUT", url: "/tenant/branding",
    headers: { ...auth(adminToken), "content-type": "application/json" },
    payload: { accentColor: "#ffd400" },
  });
  expect(response.statusCode).toBe(400);
  expect(response.json().error.message).toMatch(/contrast/i);
});

it("never reaches another tenant", async () => {
  await test.built.app.inject({
    method: "PUT", url: "/tenant/branding",
    headers: { ...auth(betaAdminToken), "content-type": "application/json" },
    payload: { accentColor: "#2f5d50" },
  });
  const alpha = await test.built.app.inject({
    method: "GET", url: "/tenant/branding", headers: auth(adminToken),
  });
  expect(alpha.json().accentColor).toBe("#7a2530");
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -w @civitas/identity -- test/integration/tenant-branding.test.ts`
Expected: FAIL - 404 on `/tenant/branding`.

- [ ] **Step 3: Implement the routes and wire them**

`registerTenantBrandingRoutes` authenticates with `authenticateBearer`, calls
`requireTenantAdmin` on `PUT`, parses with `updateTenantBrandingRequestSchema`,
calls `assertBrandingContrast` with the merged colours, persists with
`updateTenantBranding(pool, claims.tid, claims.sub, body)`, invalidates the
tenant's hosts and returns 200. `GET` returns the caller tenant's branding.
Register it in `apps/identity/src/app.ts` next to the profile routes.

Add `hostsForTenant(pool: Pool, tenantId: string): Promise<string[]>` to
`apps/identity/src/tenant-registry.ts` (select the tenant's domains) and use it
here with the existing `invalidateHosts` dependency. Tasks 5 and 7 reuse it.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -w @civitas/identity -- test/integration/tenant-branding.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/identity/src/routes/tenant-branding.ts apps/identity/src/app.ts apps/identity/test/integration/tenant-branding.test.ts
git commit -m "Expose tenant branding to tenant administrators"
```

---

### Task 5: Logo upload, removal and public serving

**Files:**
- Modify: `apps/identity/src/tenant-branding.ts`
- Modify: `apps/identity/src/routes/tenant-branding.ts`
- Modify: `apps/identity/src/routes/internal.ts`
- Test: `apps/identity/test/integration/tenant-branding.test.ts`

**Interfaces:**
- Produces: `uploadTenantLogo(pool, targetTenantId, actorId, input: UploadTenantLogoRequest)`, `deleteTenantLogo(pool, targetTenantId, actorId)`, routes `PUT|DELETE /tenant/branding/logo`, `GET /public/tenant-logo`.

- [ ] **Step 1: Write the failing test**

```ts
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c626001000000ffff03000006000557bfabd40000000049454e44ae426082",
  "hex",
);

it("uploads a PNG logo with alt text and serves it publicly with an ETag", async () => {
  const upload = await test.built.app.inject({
    method: "PUT", url: "/tenant/branding/logo",
    headers: { ...auth(adminToken), "content-type": "application/json" },
    payload: { contentType: "image/png", altText: "Alpha municipality seal", dataBase64: PNG.toString("base64") },
  });
  expect(upload.statusCode).toBe(200);
  expect(upload.json()).toMatchObject({ hasLogo: true, logoAlt: "Alpha municipality seal", logoVersion: 1 });

  const served = await test.built.app.inject({
    method: "GET", url: "/public/tenant-logo", headers: { host: "alpha.test" },
  });
  expect(served.statusCode).toBe(200);
  expect(served.headers["content-type"]).toBe("image/png");
  expect(served.headers.etag).toBeTruthy();
  expect(served.rawPayload.equals(PNG)).toBe(true);

  const cached = await test.built.app.inject({
    method: "GET", url: "/public/tenant-logo",
    headers: { host: "alpha.test", "if-none-match": String(served.headers.etag) },
  });
  expect(cached.statusCode).toBe(304);
});

it("rejects bytes that are not the declared image type", async () => {
  const response = await test.built.app.inject({
    method: "PUT", url: "/tenant/branding/logo",
    headers: { ...auth(adminToken), "content-type": "application/json" },
    payload: { contentType: "image/png", altText: "Fake", dataBase64: Buffer.from("<svg/>").toString("base64") },
  });
  expect(response.statusCode).toBe(400);
});

it("rejects a logo without alt text and an oversized logo", async () => {
  const noAlt = await test.built.app.inject({
    method: "PUT", url: "/tenant/branding/logo",
    headers: { ...auth(adminToken), "content-type": "application/json" },
    payload: { contentType: "image/png", altText: "", dataBase64: PNG.toString("base64") },
  });
  expect(noAlt.statusCode).toBe(400);
  const big = Buffer.concat([PNG, Buffer.alloc(65 * 1024)]);
  const oversized = await test.built.app.inject({
    method: "PUT", url: "/tenant/branding/logo",
    headers: { ...auth(adminToken), "content-type": "application/json" },
    payload: { contentType: "image/png", altText: "Big", dataBase64: big.toString("base64") },
  });
  expect(oversized.statusCode).toBe(400);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -w @civitas/identity -- test/integration/tenant-branding.test.ts`
Expected: FAIL - 404 on the logo routes.

- [ ] **Step 3: Implement magic-byte validation and the routes**

- Decode base64, cap at 64 KB, detect PNG (`89 50 4e 47`) or WebP (`RIFF....WEBP`) and require it to match `contentType`; reject otherwise with `BadRequestError("Unsupported logo format")`.
- Parse PNG IHDR / WebP dimensions and reject anything larger than 512x512.
- Persist bytes, content type and alt text; increment `logo_version`.
- `PUT /tenant/branding/logo` requires tenant admin; `DELETE` clears the columns and increments the version.
- `GET /public/tenant-logo` resolves the host (`TenantRegistry`), returns 404 without a logo, sets `content-type`, `cache-control: public, max-age=300`, `etag: "logo-<version>"`, and handles `if-none-match` with 304.
- Invalidate hosts after upload/delete with the existing `invalidateHosts`
  dependency and `hostsForTenant` from Task 4.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -w @civitas/identity -- test/integration/tenant-branding.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/identity/src/tenant-branding.ts apps/identity/src/routes/tenant-branding.ts apps/identity/src/routes/internal.ts apps/identity/test/integration/tenant-branding.test.ts
git commit -m "Upload, remove and serve tenant logos safely"
```

---

### Task 6: Platform branding route

**Files:**
- Modify: `apps/identity/src/routes/platform.ts`
- Test: `apps/identity/test/integration/platform.test.ts`

**Interfaces:**
- Consumes: Task 3 `getTenantBranding`/`updateTenantBranding`, Task 2 contrast guard.
- Produces: `GET /platform/tenants/:id/branding`, `PUT /platform/tenants/:id/branding`.

- [ ] **Step 1: Write the failing test**

```ts
it("lets a platform admin brand another tenant", async () => {
  const response = await test.built.app.inject({
    method: "PUT", url: `/platform/tenants/${targetTenantId}/branding`,
    headers: { ...auth(platformToken), "content-type": "application/json" },
    payload: { surfaceTint: "#eef2f6" },
  });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({ tenantId: targetTenantId, surfaceTint: "#eef2f6" });
});

it("rejects a non-platform member on the platform branding route", async () => {
  const response = await test.built.app.inject({
    method: "PUT", url: `/platform/tenants/${targetTenantId}/branding`,
    headers: { ...auth(adminToken), "content-type": "application/json" },
    payload: { surfaceTint: "#eef2f6" },
  });
  expect(response.statusCode).toBe(403);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -w @civitas/identity -- test/integration/platform.test.ts`
Expected: FAIL - 404.

- [ ] **Step 3: Implement the routes**

Mirror the status route: `requirePlatformAdmin`, parse the UUID param, validate the body, run the contrast guard on the merged colours, persist, invalidate the target tenant's hosts, log `tenant branding changed` with `tenantId` and `actorId`, return 200. 404 for unknown tenants.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -w @civitas/identity -- test/integration/platform.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/identity/src/routes/platform.ts apps/identity/test/integration/platform.test.ts
git commit -m "Let platform administrators brand any tenant"
```

---

### Task 7: Branding in tenant resolution and invalidation

**Files:**
- Modify: `apps/identity/src/tenant-registry.ts`
- Modify: `apps/identity/src/routes/internal.ts`
- Modify: `apps/identity/src/routes/tenant-branding.ts`
- Modify: `apps/identity/src/routes/platform.ts`
- Modify: `apps/identity/test/helpers.ts` (optional `redisUrl` for `createIdentityTestApp`)
- Test: `apps/identity/test/integration/tenant-branding.test.ts`

**Interfaces:**
- Produces: `ResolvedTenant.branding: PublicTenantBranding`; `hostsForTenant(pool, tenantId): Promise<string[]>`.
- Consumes: Task 1 `publicTenantBrandingSchema`.

- [ ] **Step 1: Write the failing test**

```ts
it("returns branding with the resolved tenant and refreshes after an update", async () => {
  const first = await test.built.app.inject({
    method: "GET", url: "/internal/tenants/resolve?host=alpha.test",
  });
  expect(first.json().branding).toMatchObject({ accentColor: "#7a2530" });

  await test.built.app.inject({
    method: "PUT", url: "/tenant/branding",
    headers: { ...auth(adminToken), "content-type": "application/json" },
    payload: { accentColor: "#35506b" },
  });
  const second = await test.built.app.inject({
    method: "GET", url: "/internal/tenants/resolve?host=alpha.test",
  });
  expect(second.json().branding.accentColor).toBe("#35506b");
});

it("never serves stale branding from the host cache", async () => {
  // A Redis-backed app: resolve caches host:alpha.test, then a branding save
  // must invalidate it.
  const cached = await createIdentityTestApp({ redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379" });
  try {
    const seeded = await seedTenantUser(cached.built.pool, {
      slug: "cache", domain: "cache.test", email: "admin@cache.test",
    });
    const login = await cached.built.app.inject({
      method: "POST", url: "/auth/login", headers: { host: "cache.test" },
      payload: { email: "admin@cache.test", password: TEST_PASSWORD },
    });
    const token = cookiesFrom(login).accessToken!;
    await cached.built.app.inject({ method: "GET", url: "/internal/tenants/resolve?host=cache.test" });
    expect(await cached.built.redis!.get("host:cache.test")).toBeTruthy();

    const updated = await cached.built.app.inject({
      method: "PUT", url: "/tenant/branding",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      payload: { accentColor: "#35506b" },
    });
    expect(updated.statusCode).toBe(200);
    expect(await cached.built.redis!.get("host:cache.test")).toBeNull();
    const resolved = await cached.built.app.inject({
      method: "GET", url: "/internal/tenants/resolve?host=cache.test",
    });
    expect(resolved.json().branding.accentColor).toBe("#35506b");
    expect(seeded.tenantId).toBeTruthy();
  } finally {
    await cached.built.app.close();
  }
});

it("serves branding on the public tenant info", async () => {
  const response = await test.built.app.inject({
    method: "GET", url: "/public/tenant-info", headers: { host: "alpha.test" },
  });
  expect(response.json().branding).toMatchObject({ fontKey: "hyperlegible" });
});
```

`createIdentityTestApp` gains an optional argument: `createIdentityTestApp(options: { redisUrl?: string | null } = {})` and passes `redisUrl: options.redisUrl ?? null` to `buildIdentityApp`. Existing callers are unchanged.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -w @civitas/identity -- test/integration/tenant-branding.test.ts`
Expected: FAIL - `branding` undefined.

- [ ] **Step 3: Implement**

- `TenantRegistry.resolveHost` selects the branding columns with a
  `LEFT JOIN tenant_branding` and `COALESCE`s the defaults; `ResolvedTenant`
  gains `branding`.
- Both branding routes await `invalidateHosts(await hostsForTenant(pool, tenantId))`
  (`hostsForTenant` exists from Task 4).
- `/internal/tenants/resolve` and `/public/tenant-info` include `branding`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -w @civitas/identity -- test/integration/tenant-branding.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/identity/src/tenant-registry.ts apps/identity/src/routes apps/identity/test/integration/tenant-branding.test.ts
git commit -m "Deliver tenant branding through tenant resolution"
```

---

### Task 8: Web theme delivery and BFF routes

**Files:**
- Modify: `apps/web/src/lib/tenant.ts`
- Modify: `apps/web/src/app/layout.tsx`
- Modify: `apps/web/src/app/globals.css`
- Create: `apps/web/src/lib/branding.ts`
- Create: `apps/web/src/app/api/tenant/branding/route.ts`
- Create: `apps/web/src/app/api/tenant/branding/logo/route.ts`
- Create: `apps/web/src/app/api/tenant/logo/route.ts`
- Modify: `apps/web/src/lib/identity.ts`
- Test: `apps/web/src/lib/branding.test.ts`

**Interfaces:**
- Consumes: `PublicTenantBranding`, `TenantBranding` from Task 1.
- Produces: `brandingStyle(branding): CSSProperties`, `fetchTenantBranding(token)`, and the three BFF routes.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { brandingStyle } from "./branding.ts";

describe("branding style", () => {
  it("maps tokens to the four allowed custom properties", () => {
    const style = brandingStyle({
      accentColor: "#35506b", surfaceTint: "#eef2f6", fontKey: "source-serif",
      hasLogo: false, logoAlt: null, logoVersion: 0,
    }) as Record<string, string>;
    expect(style).toEqual({
      "--brand-accent": "#35506b",
      "--brand-surface": "#eef2f6",
      "--brand-accent-ink": "#ffffff",
      "--brand-font": "var(--font-brand-source-serif)",
    });
  });

  it("uses dark ink on a light accent", () => {
    const style = brandingStyle({
      accentColor: "#ffd400", surfaceTint: "#ffffff", fontKey: "hyperlegible",
      hasLogo: false, logoAlt: null, logoVersion: 0,
    }) as Record<string, string>;
    expect(style["--brand-accent-ink"]).toBe("#1a1713");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -w @civitas/web -- src/lib/branding.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Implement delivery**

- `brandingStyle` returns exactly the four properties; ink is chosen by comparing contrast with white and `#1a1713` (small local helper, mirrored from the server's rule).
- `WebTenant` gains `branding: PublicTenantBranding`.
- `layout.tsx` resolves the tenant and applies `style={brandingStyle(tenant.branding)}` to `<html>`; it must not fail when no tenant resolves.
- `globals.css` declares the defaults on `:root` and the three `--font-brand-*` stacks (font files arrive in the visual phase).
- BFF routes forward to identity: `GET/PUT /tenant/branding`, `PUT/DELETE /tenant/branding/logo`, and `GET /api/tenant/logo` proxying `/public/tenant-logo` while preserving `content-type`, `etag` and `cache-control`.
- `fetchTenantBranding(token)` follows the existing `fetchTenantProfile` pattern.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -w @civitas/web -- src/lib/branding.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/branding.ts apps/web/src/lib/branding.test.ts apps/web/src/lib/tenant.ts apps/web/src/lib/identity.ts apps/web/src/app/layout.tsx apps/web/src/app/globals.css apps/web/src/app/api/tenant
git commit -m "Apply tenant branding tokens to the web shell"
```

---

### Task 9: Tenant branding settings UI

**Files:**
- Create: `apps/web/src/components/tenant-branding-form.tsx`
- Modify: `apps/web/src/app/settings/page.tsx`
- Test: covered by Task 10.

**Interfaces:**
- Consumes: `TenantBranding`, the BFF routes from Task 8.
- Produces: `<TenantBrandingForm initialBranding={TenantBranding} canEdit={boolean} />`.

- [ ] **Step 1: Build the form**

Client component with:
- accent and surface colour inputs (`type="color"` plus a text field for exact hex), labelled exactly `Accent colour` and `Surface tint`,
- font select over `tenantBrandingFontKeys`,
- logo file input (PNG/WebP), alt text input, current logo preview from `/api/tenant/logo?v=<logoVersion>`, remove button,
- a live preview swatch using the chosen accent and tint,
- save/upload handlers identical in shape to `TenantProfileForm` (pending, message, error). The save button is labelled `Save identity`; success shows `Visual identity saved.`; failures render in `<p className="alert" role="alert">`. After a successful save call `router.refresh()` so the server-rendered `<html>` style picks up the new tokens,
- all controls disabled when `canEdit` is false.

- [ ] **Step 2: Add the section to the settings page**

Fetch the branding with `fetchTenantBranding(token)` and render a second card,
"Visual identity", below the municipality profile. Keep the page server-side
and `force-dynamic`.

- [ ] **Step 3: Typecheck and lint**

Run: `npm run typecheck -w @civitas/web && npm run lint`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/components/tenant-branding-form.tsx apps/web/src/app/settings/page.tsx
git commit -m "Add the tenant branding settings form"
```

---

### Task 10: Browser coverage and full verification

**Files:**
- Create: `apps/web/e2e/branding.spec.ts`

**Interfaces:**
- Consumes: everything above; requires infrastructure, seed and the running stack.

- [ ] **Step 1: Write the browser test**

```ts
import { expect, test } from "@playwright/test";

const PASSWORD = process.env.SEED_ADMIN_PASSWORD;
if (!PASSWORD) throw new Error("SEED_ADMIN_PASSWORD missing");

async function login(page, email: string, host: string) {
  await page.goto(`http://${host}:3000/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`http://${host}:3000/`);
}

test.describe.configure({ mode: "serial" });

test("a tenant admin can brand one tenant without touching another", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.goto("http://riverton.localhost:3000/settings");
  await page.getByLabel("Accent colour").fill("#35506b");
  await page.getByRole("button", { name: "Save identity" }).click();
  await expect(page.getByText("Visual identity saved.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("style", /--brand-accent:\s*#35506b/);

  await page.context().clearCookies();
  await login(page, "admin@northport.test", "northport.localhost");
  await page.goto("http://northport.localhost:3000/settings");
  await expect(page.locator("html")).not.toHaveAttribute("style", /#35506b/);

  await page.getByLabel("Accent colour").fill("#7a2530");
  await page.getByRole("button", { name: "Save identity" }).click();
});

test("an unreadable accent is rejected with its measured ratio", async ({ page }) => {
  await login(page, "admin@riverton.test", "riverton.localhost");
  await page.goto("http://riverton.localhost:3000/settings");
  await page.getByLabel("Accent colour").fill("#ffd400");
  await page.getByRole("button", { name: "Save identity" }).click();
  await expect(page.getByRole("alert")).toContainText(/contrast/i);
});
```

- [ ] **Step 2: Run the new spec against the real stack**

Run: `npm run e2e -w @civitas/web -- branding.spec.ts`
Expected: PASS (2 tests). Restore Riverton's accent at the end of the run.

- [ ] **Step 3: Run every quality gate**

```bash
npm run typecheck
npm run lint
npm test
NODE_ENV=production npm run build
npm run e2e -w @civitas/web
```

Expected: all green, including the existing territorial suite.

- [ ] **Step 4: Commit**

```bash
git add apps/web/e2e/branding.spec.ts
git commit -m "Cover tenant branding in the browser"
```
