import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createContentTestApp,
  integrationEnabled,
  migrateContentTestDatabase,
  resetContentTestDatabase,
  tokenFor,
  type ContentTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("editorial articles workflow", () => {
  let test: ContentTestApp;
  let writerToken: string;
  let reviewerToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let betaToken: string;

  beforeAll(async () => {
    await migrateContentTestDatabase();
    test = await createContentTestApp();
    writerToken = await tokenFor(test.keys, test.alpha, [
      "content:read",
      "content:write",
    ], "operator");
    reviewerToken = await tokenFor(test.keys, test.alpha, [
      "content:read",
      "content:write",
      "content:review",
    ], "tenant_admin");
    operatorToken = await tokenFor(test.keys, test.alpha, [
      "content:read",
      "content:write",
    ], "operator");
    viewerToken = await tokenFor(test.keys, test.alpha, ["content:read"], "viewer");
    betaToken = await tokenFor(test.keys, test.beta, [
      "content:read",
      "content:write",
      "content:review",
    ], "tenant_admin");
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetContentTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  function articleBody(overrides: Record<string, unknown> = {}) {
    return {
      title: "Municipal newsletter",
      body: "Latest news from the municipality",
      ...overrides,
    };
  }

  async function createArticle(
    overrides: Record<string, unknown> = {},
    token = writerToken,
  ): Promise<{ id: string; version: number; status: string }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/editorial/articles",
      headers: auth(token),
      payload: articleBody(overrides),
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; version: number; status: string };
  }

  async function submitForReview(
    id: string,
    version: number,
    token = writerToken,
  ) {
    return test.built.app.inject({
      method: "POST",
      url: `/editorial/articles/${id}/submit`,
      headers: auth(token),
      payload: { expectedVersion: version },
    });
  }

  async function approve(
    id: string,
    version: number,
    publishAt?: string,
    token = reviewerToken,
  ) {
    return test.built.app.inject({
      method: "POST",
      url: `/editorial/articles/${id}/approve`,
      headers: auth(token),
      payload: { expectedVersion: version, publishAt: publishAt ?? new Date().toISOString() },
    });
  }

  async function requestChanges(
    id: string,
    version: number,
    note: string,
    token = reviewerToken,
  ) {
    return test.built.app.inject({
      method: "POST",
      url: `/editorial/articles/${id}/request-changes`,
      headers: auth(token),
      payload: { expectedVersion: version, note },
    });
  }

  async function archive(
    id: string,
    version: number,
    token = reviewerToken,
  ) {
    return test.built.app.inject({
      method: "POST",
      url: `/editorial/articles/${id}/archive`,
      headers: auth(token),
      payload: { expectedVersion: version },
    });
  }

  async function publicArticles(host = "alpha.test") {
    return test.built.app.inject({
      method: "GET",
      url: "/public/editorial/articles",
      headers: { host },
    });
  }

  async function publicArticle(id: string, host = "alpha.test") {
    return test.built.app.inject({
      method: "GET",
      url: `/public/editorial/articles/${id}`,
      headers: { host },
    });
  }

  it("creates a draft article scoped to the tenant", async () => {
    const article = await createArticle();
    expect(article.status).toBe("draft");
    expect(article.version).toBe(1);

    const own = await test.built.app.inject({
      method: "GET",
      url: "/editorial/articles",
      headers: auth(writerToken),
    });
    expect((own.json() as { items: unknown[] }).items).toHaveLength(1);

    const other = await test.built.app.inject({
      method: "GET",
      url: "/editorial/articles",
      headers: auth(betaToken),
    });
    expect((other.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("submits a draft for review", async () => {
    const article = await createArticle();
    const response = await submitForReview(article.id, article.version);
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; version: number };
    expect(body.status).toBe("in_review");
    expect(body.version).toBe(2);
  });

  it("approves an in-review article and sets publishAt", async () => {
    const article = await createArticle();
    await submitForReview(article.id, article.version);
    const publishAt = new Date(Date.now() - 1000).toISOString();
    const response = await approve(article.id, 2, publishAt);
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; publishAt: string; version: number };
    expect(body.status).toBe("approved");
    expect(body.publishAt).toBe(publishAt);
    expect(body.version).toBe(3);
  });

  it("requests changes and returns the article to draft with a note", async () => {
    const article = await createArticle();
    await submitForReview(article.id, article.version);
    const response = await requestChanges(article.id, 2, "Please fix the title");
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; version: number };
    expect(body.status).toBe("draft");
    expect(body.version).toBe(3);
  });

  it("archives an approved article", async () => {
    const article = await createArticle();
    await submitForReview(article.id, article.version);
    await approve(article.id, 2);
    const response = await archive(article.id, 3);
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; version: number };
    expect(body.status).toBe("archived");
    expect(body.version).toBe(4);
  });

  it("rejects invalid transitions", async () => {
    const article = await createArticle();
    // Cannot approve a draft
    const approveDraft = await approve(article.id, 1);
    expect(approveDraft.statusCode).toBe(409);
    // Cannot request changes on a draft
    const requestDraft = await requestChanges(article.id, 1, "note");
    expect(requestDraft.statusCode).toBe(409);
    // Cannot submit an already in-review article
    await submitForReview(article.id, 1);
    const submitAgain = await submitForReview(article.id, 2);
    expect(submitAgain.statusCode).toBe(409);
  });

  it("rejects writes from a read-only role", async () => {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/editorial/articles",
      headers: auth(viewerToken),
      payload: articleBody(),
    });
    expect(response.statusCode).toBe(403);
  });

  it("rejects review actions from an operator without content:review", async () => {
    const article = await createArticle();
    await submitForReview(article.id, article.version);
    const approveOp = await approve(article.id, 2, undefined, operatorToken);
    expect(approveOp.statusCode).toBe(403);
    const requestOp = await requestChanges(article.id, 2, "note", operatorToken);
    expect(requestOp.statusCode).toBe(403);
    const archiveOp = await archive(article.id, 2, operatorToken);
    expect(archiveOp.statusCode).toBe(403);
  });

  it("rejects stale versions", async () => {
    const article = await createArticle();
    await submitForReview(article.id, article.version);
    const stale = await approve(article.id, 1);
    expect(stale.statusCode).toBe(409);
  });

  it("rejects cross-tenant access", async () => {
    const article = await createArticle();
    const crossSubmit = await submitForReview(article.id, 1, betaToken);
    expect(crossSubmit.statusCode).toBe(404);
    const crossGet = await test.built.app.inject({
      method: "GET",
      url: `/editorial/articles/${article.id}`,
      headers: auth(betaToken),
    });
    expect(crossGet.statusCode).toBe(404);
  });

  it("shows only approved due articles publicly", async () => {
    // Draft - hidden
    await createArticle({ title: "Draft article" });
    // In review - hidden
    const inReview = await createArticle({ title: "In review article" });
    await submitForReview(inReview.id, inReview.version);
    // Approved future - hidden
    const future = await createArticle({ title: "Future article" });
    await submitForReview(future.id, future.version);
    const futureDate = new Date(Date.now() + 86_400_000).toISOString();
    await approve(future.id, 2, futureDate);
    // Approved due - visible
    const due = await createArticle({ title: "Due article" });
    await submitForReview(due.id, due.version);
    const dueDate = new Date(Date.now() - 1000).toISOString();
    await approve(due.id, 2, dueDate);
    // Archived - hidden
    const archived = await createArticle({ title: "Archived article" });
    await submitForReview(archived.id, archived.version);
    await approve(archived.id, 2);
    await archive(archived.id, 3);

    const response = await publicArticles();
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ title: string }> };
    expect(body.items.map((i) => i.title)).toEqual(["Due article"]);
    const json = JSON.stringify(body);
    expect(json).not.toContain("Draft article");
    expect(json).not.toContain("In review article");
    expect(json).not.toContain("Future article");
    expect(json).not.toContain("Archived article");
  });

  it("public detail returns only public fields, no internal metadata", async () => {
    const article = await createArticle({ title: "Public article" });
    await submitForReview(article.id, article.version);
    await requestChanges(article.id, 2, "internal review note");
    await submitForReview(article.id, 3);
    await approve(article.id, 4);

    const response = await publicArticle(article.id);
    expect(response.statusCode).toBe(200);
    const body = response.json() as Record<string, unknown>;
    expect(body).toHaveProperty("id");
    expect(body).toHaveProperty("title");
    expect(body).toHaveProperty("body");
    expect(body).toHaveProperty("publishAt");
    const json = JSON.stringify(body);
    expect(json).not.toContain("status");
    expect(json).not.toContain("version");
    expect(json).not.toContain("createdBy");
    expect(json).not.toContain("reviewNote");
    expect(json).not.toContain("internal review note");
    expect(json).not.toContain("tenantId");
  });

  it("public detail returns 404 for non-public articles", async () => {
    const draft = await createArticle({ title: "Draft detail" });
    const draftResponse = await publicArticle(draft.id);
    expect(draftResponse.statusCode).toBe(404);

    const future = await createArticle({ title: "Future detail" });
    await submitForReview(future.id, future.version);
    await approve(future.id, 2, new Date(Date.now() + 86_400_000).toISOString());
    const futureResponse = await publicArticle(future.id);
    expect(futureResponse.statusCode).toBe(404);

    const archived = await createArticle({ title: "Archived detail" });
    await submitForReview(archived.id, archived.version);
    await approve(archived.id, 2);
    await archive(archived.id, 3);
    const archivedResponse = await publicArticle(archived.id);
    expect(archivedResponse.statusCode).toBe(404);
  });

  it("fails closed for unknown host and malformed id", async () => {
    const unknownHost = await publicArticles("unknown.test");
    expect(unknownHost.statusCode).toBe(404);

    const malformed = await publicArticle("not-a-uuid");
    expect(malformed.statusCode).toBe(400);
  });

  it("records an append-only revision for each mutation", async () => {
    const article = await createArticle();
    await submitForReview(article.id, article.version);
    await approve(article.id, 2);
    await archive(article.id, 3);

    // Try to fetch revisions via staff endpoint
    const revisions = await test.built.app.inject({
      method: "GET",
      url: `/editorial/articles/${article.id}/revisions`,
      headers: auth(reviewerToken),
    });
    expect(revisions.statusCode).toBe(200);
    const body = revisions.json() as { items: Array<{ version: number; action: string }> };
    expect(body.items).toHaveLength(4);
    expect(body.items.map((r) => r.version)).toEqual([1, 2, 3, 4]);
    expect(body.items.map((r) => r.action)).toEqual([
      "created",
      "submitted",
      "approved",
      "archived",
    ]);
  });

  it("paginates list results with limit and offset", async () => {
    // Create 3 articles
    await createArticle({ title: "Article 1" });
    await createArticle({ title: "Article 2" });
    await createArticle({ title: "Article 3" });

    // First page: limit=2, offset=0
    const page1 = await test.built.app.inject({
      method: "GET",
      url: "/editorial/articles?limit=2&offset=0",
      headers: auth(writerToken),
    });
    expect(page1.statusCode).toBe(200);
    const body1 = page1.json() as {
      items: unknown[];
      pagination: { total: number; limit: number; offset: number; hasMore: boolean };
    };
    expect(body1.items).toHaveLength(2);
    expect(body1.pagination.total).toBe(3);
    expect(body1.pagination.limit).toBe(2);
    expect(body1.pagination.offset).toBe(0);
    expect(body1.pagination.hasMore).toBe(true);

    // Second page: limit=2, offset=2
    const page2 = await test.built.app.inject({
      method: "GET",
      url: "/editorial/articles?limit=2&offset=2",
      headers: auth(writerToken),
    });
    expect(page2.statusCode).toBe(200);
    const body2 = page2.json() as {
      items: unknown[];
      pagination: { total: number; limit: number; offset: number; hasMore: boolean };
    };
    expect(body2.items).toHaveLength(1);
    expect(body2.pagination.total).toBe(3);
    expect(body2.pagination.limit).toBe(2);
    expect(body2.pagination.offset).toBe(2);
    expect(body2.pagination.hasMore).toBe(false);
  });
});
