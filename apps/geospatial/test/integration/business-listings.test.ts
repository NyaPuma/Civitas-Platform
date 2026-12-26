import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createGeospatialTestApp,
  integrationEnabled,
  migrateGeospatialTestDatabase,
  newTenantFixture,
  resetGeospatialTestDatabase,
  tokenFor,
  type GeospatialTestApp,
  type TenantFixture,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("business directory", () => {
  let test: GeospatialTestApp;
  let beta: TenantFixture;
  let writerToken: string;
  let viewerToken: string;
  let betaToken: string;

  beforeAll(async () => {
    await migrateGeospatialTestDatabase();
    test = await createGeospatialTestApp();
    beta = newTenantFixture();
    writerToken = await tokenFor(test.keys, test.alpha, [
      "support-points:read",
      "support-points:write",
    ], "operator");
    viewerToken = await tokenFor(test.keys, test.alpha, [
      "support-points:read",
    ], "viewer");
    betaToken = await tokenFor(test.keys, beta, [
      "support-points:read",
      "support-points:write",
    ], "tenant_admin");
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetGeospatialTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  function listingBody(overrides: Record<string, unknown> = {}) {
    return {
      name: "Padaria Central",
      category: "restaurant",
      description: "Fresh bread and pastries every morning.",
      address: "Rua Principal 123",
      parish: "Sé",
      phone: "+351 210 123 456",
      email: "info@padaria.example.pt",
      website: "https://padaria.example.pt",
      lon: -8.61,
      lat: 41.14,
      ...overrides,
    };
  }

  async function createListing(
    overrides: Record<string, unknown> = {},
    token = writerToken,
  ): Promise<{ id: string; version: number; status: string }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/business-listings",
      headers: auth(token),
      payload: listingBody(overrides),
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; version: number; status: string };
  }

  async function publish(id: string, version: number, token = writerToken) {
    return test.built.app.inject({
      method: "POST",
      url: `/business-listings/${id}/publish`,
      headers: auth(token),
      payload: { expectedVersion: version },
    });
  }

  async function archive(id: string, version: number, token = writerToken) {
    return test.built.app.inject({
      method: "POST",
      url: `/business-listings/${id}/archive`,
      headers: auth(token),
      payload: { expectedVersion: version },
    });
  }

  async function publicListings(query = "", host = "alpha.test") {
    return test.built.app.inject({
      method: "GET",
      url: `/public/business-listings${query}`,
      headers: { host },
    });
  }

  async function publicListing(id: string, host = "alpha.test") {
    return test.built.app.inject({
      method: "GET",
      url: `/public/business-listings/${id}`,
      headers: { host },
    });
  }

  it("creates a draft listing scoped to the tenant", async () => {
    const listing = await createListing();
    expect(listing.status).toBe("draft");
    expect(listing.version).toBe(1);

    const own = await test.built.app.inject({
      method: "GET",
      url: "/business-listings",
      headers: auth(writerToken),
    });
    expect((own.json() as { items: unknown[] }).items).toHaveLength(1);

    const other = await test.built.app.inject({
      method: "GET",
      url: "/business-listings",
      headers: auth(betaToken),
    });
    expect((other.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("publishes a draft listing", async () => {
    const listing = await createListing();
    const response = await publish(listing.id, listing.version);
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; version: number; publishAt: string };
    expect(body.status).toBe("published");
    expect(body.version).toBe(2);
    expect(body.publishAt).toBeTruthy();
  });

  it("archives a published listing", async () => {
    const listing = await createListing();
    await publish(listing.id, listing.version);
    const response = await archive(listing.id, 2);
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; version: number };
    expect(body.status).toBe("archived");
    expect(body.version).toBe(3);
  });

  it("rejects invalid transitions", async () => {
    const listing = await createListing();
    // Cannot archive a draft
    const archiveDraft = await archive(listing.id, 1);
    expect(archiveDraft.statusCode).toBe(409);
    // Cannot publish twice
    await publish(listing.id, 1);
    const publishAgain = await publish(listing.id, 2);
    expect(publishAgain.statusCode).toBe(409);
  });

  it("rejects writes from a read-only role", async () => {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/business-listings",
      headers: auth(viewerToken),
      payload: listingBody(),
    });
    expect(response.statusCode).toBe(403);
  });

  it("rejects stale versions", async () => {
    const listing = await createListing();
    await publish(listing.id, listing.version);
    const stale = await archive(listing.id, 1);
    expect(stale.statusCode).toBe(409);
  });

  it("rejects cross-tenant access", async () => {
    const listing = await createListing();
    const crossPublish = await publish(listing.id, 1, betaToken);
    expect(crossPublish.statusCode).toBe(404);
    const crossGet = await test.built.app.inject({
      method: "GET",
      url: `/business-listings/${listing.id}`,
      headers: auth(betaToken),
    });
    expect(crossGet.statusCode).toBe(404);
  });

  it("shows only published listings publicly", async () => {
    // Draft - hidden
    await createListing({ name: "Draft business" });
    // Published - visible
    const published = await createListing({ name: "Open business" });
    await publish(published.id, published.version);
    // Archived - hidden
    const archived = await createListing({ name: "Archived business" });
    await publish(archived.id, archived.version);
    await archive(archived.id, 2);

    const response = await publicListings();
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ name: string }> };
    expect(body.items.map((i) => i.name)).toEqual(["Open business"]);
    const json = JSON.stringify(body);
    expect(json).not.toContain("Draft business");
    expect(json).not.toContain("Archived business");
  });

  it("filters public listings by text search", async () => {
    const bakery = await createListing({ name: "Padaria Central" });
    await publish(bakery.id, bakery.version);
    const hardware = await createListing({
      name: "Ferragens do Bairro",
      category: "repair",
      description: "Tools and hardware supplies.",
    });
    await publish(hardware.id, hardware.version);

    const response = await publicListings("?q=padaria");
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ name: string }> };
    expect(body.items.map((i) => i.name)).toEqual(["Padaria Central"]);
  });

  it("filters public listings by category", async () => {
    const bakery = await createListing({ name: "Padaria", category: "restaurant" });
    await publish(bakery.id, bakery.version);
    const hardware = await createListing({ name: "Ferragens", category: "repair" });
    await publish(hardware.id, hardware.version);

    const response = await publicListings("?category=repair");
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ name: string }> };
    expect(body.items.map((i) => i.name)).toEqual(["Ferragens"]);
  });

  it("filters public listings by parish", async () => {
    const listing1 = await createListing({ name: "Business A", parish: "Sé" });
    await publish(listing1.id, listing1.version);
    const listing2 = await createListing({ name: "Business B", parish: "Alcântara" });
    await publish(listing2.id, listing2.version);

    const response = await publicListings("?parish=Alcântara");
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ name: string }> };
    expect(body.items.map((i) => i.name)).toEqual(["Business B"]);
  });

  it("public detail returns contact info but no internal metadata", async () => {
    const listing = await createListing({ name: "Public business" });
    await publish(listing.id, listing.version);

    const response = await publicListing(listing.id);
    expect(response.statusCode).toBe(200);
    const body = response.json() as Record<string, unknown>;
    expect(body).toHaveProperty("id");
    expect(body).toHaveProperty("name");
    expect(body).toHaveProperty("category");
    expect(body).toHaveProperty("description");
    expect(body).toHaveProperty("address");
    expect(body).toHaveProperty("parish");
    expect(body).toHaveProperty("phone");
    expect(body).toHaveProperty("email");
    expect(body).toHaveProperty("website");
    expect(body).toHaveProperty("lon");
    expect(body).toHaveProperty("lat");
    const json = JSON.stringify(body);
    expect(json).not.toContain("status");
    expect(json).not.toContain("version");
    expect(json).not.toContain("createdBy");
    expect(json).not.toContain("tenantId");
  });

  it("public detail returns 404 for non-public listings", async () => {
    const draft = await createListing({ name: "Draft detail" });
    expect((await publicListing(draft.id)).statusCode).toBe(404);

    const archived = await createListing({ name: "Archived detail" });
    await publish(archived.id, archived.version);
    await archive(archived.id, 2);
    expect((await publicListing(archived.id)).statusCode).toBe(404);
  });

  it("fails closed for unknown host and malformed id", async () => {
    expect((await publicListings("", "unknown.test")).statusCode).toBe(404);
    expect((await publicListing("not-a-uuid")).statusCode).toBe(400);
  });

  it("validates required fields", async () => {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/business-listings",
      headers: auth(writerToken),
      payload: { name: "Incomplete" },
    });
    expect(response.statusCode).toBe(400);
  });
});
