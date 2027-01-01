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

describe.skipIf(!integrationEnabled)("document GED", () => {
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

  async function upload(title: string, token = alphaToken) {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/documents",
      headers: {
        ...auth(token),
        "content-type": "text/plain",
        "x-document-title": title,
        "x-document-category": "plan",
        "x-filename": `${title.replaceAll(" ", "_")}.txt`,
      },
      payload: `content of ${title}`,
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string };
  }

  it("organizes folders, retention, legal hold and versions", async () => {
    const folder = await test.built.app.inject({
      method: "POST",
      url: "/documents/folders",
      headers: auth(alphaToken),
      payload: { name: "Emergency plans" },
    });
    expect(folder.statusCode).toBe(201);
    const folderId = (folder.json() as { id: string }).id;

    const doc = await upload("Plan v1");
    const ged = await test.built.app.inject({
      method: "PATCH",
      url: `/documents/${doc.id}/ged`,
      headers: auth(alphaToken),
      payload: { folderId, retentionUntil: "2030-01-01", legalHold: true },
    });
    expect(ged.statusCode).toBe(200);
    const gedBody = ged.json() as { folderId: string; retentionUntil: string; legalHold: boolean };
    expect(gedBody.folderId).toBe(folderId);
    expect(gedBody.retentionUntil).toBe("2030-01-01");
    expect(gedBody.legalHold).toBe(true);

    const filtered = await test.built.app.inject({
      method: "GET",
      url: `/documents?folderId=${folderId}`,
      headers: auth(alphaToken),
    });
    expect((filtered.json() as { items: { id: string }[] }).items.map((i) => i.id)).toEqual([
      doc.id,
    ]);

    // Retention locked under legal hold; delete blocked too.
    const locked = await test.built.app.inject({
      method: "PATCH",
      url: `/documents/${doc.id}/ged`,
      headers: auth(alphaToken),
      payload: { retentionUntil: "2028-01-01" },
    });
    expect(locked.statusCode).toBe(409);

    const deleted = await test.built.app.inject({
      method: "DELETE",
      url: `/documents/${doc.id}`,
      headers: auth(alphaToken),
    });
    expect(deleted.statusCode).toBe(409);

    // Releasing the hold unlocks retention changes.
    const released = await test.built.app.inject({
      method: "PATCH",
      url: `/documents/${doc.id}/ged`,
      headers: auth(alphaToken),
      payload: { legalHold: false, retentionUntil: "2028-01-01" },
    });
    expect(released.statusCode).toBe(200);

    const v2 = await upload("Plan v2");
    const linked = await test.built.app.inject({
      method: "POST",
      url: `/documents/${v2.id}/link-version`,
      headers: auth(alphaToken),
      payload: { previousDocumentId: doc.id },
    });
    expect(linked.statusCode).toBe(200);
    const linkedBody = linked.json() as { version: number; supersedesDocumentId: string };
    expect(linkedBody.version).toBe(2);
    expect(linkedBody.supersedesDocumentId).toBe(doc.id);

    // Beta cannot see alpha's folders.
    const betaFolders = await test.built.app.inject({
      method: "GET",
      url: "/documents/folders",
      headers: auth(betaToken),
    });
    expect((betaFolders.json() as { items: unknown[] }).items).toEqual([]);
  });
});
