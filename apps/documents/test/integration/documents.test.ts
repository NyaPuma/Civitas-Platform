import { createHash } from "node:crypto";
import { withTenantTransaction } from "@civitas/db";
import { eventEnvelopeSchema } from "@civitas/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createDocumentsTestApp,
  integrationEnabled,
  migrateDocumentsTestDatabase,
  newTenantFixture,
  resetDocumentsTestDatabase,
  tokenFor,
  type DocumentsTestApp,
  type TenantFixture,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("documents and media", () => {
  let test: DocumentsTestApp;
  let alpha: TenantFixture;
  let beta: TenantFixture;
  let alphaToken: string;
  let betaToken: string;

  beforeAll(async () => {
    await migrateDocumentsTestDatabase();
    test = await createDocumentsTestApp();
    alpha = test.alpha;
    beta = newTenantFixture();
    alphaToken = await tokenFor(test.keys, alpha);
    betaToken = await tokenFor(test.keys, beta);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetDocumentsTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  async function upload(
    payload: string,
    headers: Record<string, string> = {},
    token = alphaToken,
  ) {
    return test.built.app.inject({
      method: "POST",
      url: "/documents",
      headers: {
        ...auth(token),
        "content-type": "text/plain",
        "x-document-title": "Emergency plan",
        "x-document-category": "plan",
        "x-filename": "plan v1.txt",
        ...headers,
      },
      payload,
    });
  }

  it("streams an upload and returns it through a scoped signed URL", async () => {
    const payload = "Municipal emergency plan v1";
    const response = await upload(payload);
    expect(response.statusCode).toBe(201);
    const document = response.json() as {
      id: string;
      filename: string;
      sizeBytes: number;
      checksumSha256: string;
      contentType: string;
    };
    expect(document.filename).toBe("plan_v1.txt");
    expect(document.contentType).toBe("text/plain");
    expect(document.sizeBytes).toBe(Buffer.byteLength(payload));
    expect(document.checksumSha256).toBe(
      createHash("sha256").update(payload).digest("hex"),
    );

    const list = await test.built.app.inject({
      method: "GET",
      url: "/documents",
      headers: auth(alphaToken),
    });
    expect(
      (list.json() as { items: Array<{ id: string }> }).items.map((item) => item.id),
    ).toEqual([document.id]);

    const download = await test.built.app.inject({
      method: "GET",
      url: `/documents/${document.id}/download-url`,
      headers: auth(alphaToken),
    });
    expect(download.statusCode).toBe(200);
    const { url, expiresAt } = download.json() as {
      url: string;
      expiresAt: string;
    };
    expect(url).toContain(`tenants/${alpha.tenantId}/`);
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now());
    const object = await fetch(url);
    expect(object.status).toBe(200);
    expect(await object.text()).toBe(payload);
  });

  it("does not expose another tenant's documents", async () => {
    const uploaded = await upload("private document");
    const id = (uploaded.json() as { id: string }).id;
    const list = await test.built.app.inject({
      method: "GET",
      url: "/documents",
      headers: auth(betaToken),
    });
    expect((list.json() as { items: unknown[] }).items).toHaveLength(0);
    const download = await test.built.app.inject({
      method: "GET",
      url: `/documents/${id}/download-url`,
      headers: auth(betaToken),
    });
    expect(download.statusCode).toBe(404);
    const removal = await test.built.app.inject({
      method: "DELETE",
      url: `/documents/${id}`,
      headers: auth(betaToken),
    });
    expect(removal.statusCode).toBe(404);
  });

  it("rejects a disallowed content type", async () => {
    const response = await upload("binary", {
      "content-type": "application/x-msdownload",
    });
    expect(response.statusCode).toBe(400);
  });

  it("rejects an oversized upload", async () => {
    const response = await upload("x".repeat(2_000));
    expect(response.statusCode).toBe(413);
  });

  it("rejects writes from a read-only role", async () => {
    const viewerToken = await tokenFor(
      test.keys,
      alpha,
      ["documents:read"],
      "viewer",
    );
    const response = await upload("read only", {}, viewerToken);
    expect(response.statusCode).toBe(403);
  });

  it("emits outbox events for uploads and deletes", async () => {
    const uploaded = await upload("event document");
    const id = (uploaded.json() as { id: string }).id;
    await test.built.app.inject({
      method: "DELETE",
      url: `/documents/${id}`,
      headers: auth(alphaToken),
    });
    const events = await withTenantTransaction(
      test.built.pool,
      { tenantId: alpha.tenantId, actorId: alpha.userId },
      async (client) =>
        (
          await client.query<{ payload: unknown }>(
            "SELECT payload FROM outbox ORDER BY occurred_at",
          )
        ).rows,
    );
    const envelopes = events.map((event) =>
      eventEnvelopeSchema.parse(event.payload),
    );
    expect(envelopes.map((envelope) => envelope.eventType)).toEqual([
      "documents.document.uploaded",
      "documents.document.deleted",
    ]);
    expect(
      envelopes.every((envelope) => envelope.tenantId === alpha.tenantId),
    ).toBe(true);
  });

  it("exposes only published documents on the public endpoint", async () => {
    const published = await upload("public bytes");
    const publishedId = (published.json() as { id: string }).id;
    await upload("private bytes");

    const empty = await test.built.app.inject({
      method: "GET",
      url: "/public/documents",
      headers: { host: "alpha.test" },
    });
    expect((empty.json() as { items: unknown[] }).items).toHaveLength(0);

    const toggle = await test.built.app.inject({
      method: "PATCH",
      url: `/documents/${publishedId}`,
      headers: auth(alphaToken),
      payload: { public: true },
    });
    expect(toggle.statusCode).toBe(200);
    expect((toggle.json() as { public: boolean }).public).toBe(true);

    const list = await test.built.app.inject({
      method: "GET",
      url: "/public/documents",
      headers: { host: "alpha.test" },
    });
    expect(list.statusCode).toBe(200);
    const body = list.json() as {
      tenantName: string;
      items: Array<{ url: string; title: string }>;
    };
    expect(body.tenantName).toBe("Alpha");
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.title).toBe("Emergency plan");
    const object = await fetch(body.items[0]!.url);
    expect(await object.text()).toBe("public bytes");

    const unknown = await test.built.app.inject({
      method: "GET",
      url: "/public/documents",
      headers: { host: "unknown.test" },
    });
    expect(unknown.statusCode).toBe(404);
  });

  it("deletes the metadata and the stored object", async () => {
    const uploaded = await upload("to be deleted");
    const id = (uploaded.json() as { id: string }).id;
    const download = await test.built.app.inject({
      method: "GET",
      url: `/documents/${id}/download-url`,
      headers: auth(alphaToken),
    });
    const { url } = download.json() as { url: string };
    const removal = await test.built.app.inject({
      method: "DELETE",
      url: `/documents/${id}`,
      headers: auth(alphaToken),
    });
    expect(removal.statusCode).toBe(204);
    expect((await fetch(url)).status).toBe(404);
    const list = await test.built.app.inject({
      method: "GET",
      url: "/documents",
      headers: auth(alphaToken),
    });
    expect((list.json() as { items: unknown[] }).items).toHaveLength(0);
  });
});
