import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createContentTestApp,
  integrationEnabled,
  migrateContentTestDatabase,
  resetContentTestDatabase,
  tokenFor,
  type ContentTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("job postings", () => {
  let test: ContentTestApp;
  let writerToken: string;
  let viewerToken: string;
  let betaToken: string;

  beforeAll(async () => {
    await migrateContentTestDatabase();
    test = await createContentTestApp();
    writerToken = await tokenFor(test.keys, test.alpha, [
      "content:read",
      "content:write",
    ], "operator");
    viewerToken = await tokenFor(test.keys, test.alpha, ["content:read"], "viewer");
    betaToken = await tokenFor(test.keys, test.beta, [
      "content:read",
      "content:write",
    ], "tenant_admin");
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetContentTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  const futureDate = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toISOString();
  const pastDate = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString();

  function jobBody(overrides: Record<string, unknown> = {}) {
    return {
      title: "Technical Assistant",
      department: "Public Works",
      description: "Support municipal infrastructure projects.",
      requirements: "Degree in civil engineering or equivalent experience.",
      location: "Municipal headquarters",
      employmentType: "full_time",
      applicationDeadline: futureDate(30),
      ...overrides,
    };
  }

  async function createJob(
    overrides: Record<string, unknown> = {},
    token = writerToken,
  ): Promise<{ id: string; version: number; status: string }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/jobs",
      headers: auth(token),
      payload: jobBody(overrides),
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; version: number; status: string };
  }

  async function publish(id: string, version: number, token = writerToken) {
    return test.built.app.inject({
      method: "POST",
      url: `/jobs/${id}/publish`,
      headers: auth(token),
      payload: { expectedVersion: version },
    });
  }

  async function close(id: string, version: number, token = writerToken) {
    return test.built.app.inject({
      method: "POST",
      url: `/jobs/${id}/close`,
      headers: auth(token),
      payload: { expectedVersion: version },
    });
  }

  async function publicJobs(host = "alpha.test") {
    return test.built.app.inject({
      method: "GET",
      url: "/public/jobs",
      headers: { host },
    });
  }

  async function publicJob(id: string, host = "alpha.test") {
    return test.built.app.inject({
      method: "GET",
      url: `/public/jobs/${id}`,
      headers: { host },
    });
  }

  it("creates a draft job posting scoped to the tenant", async () => {
    const job = await createJob();
    expect(job.status).toBe("draft");
    expect(job.version).toBe(1);

    const own = await test.built.app.inject({
      method: "GET",
      url: "/jobs",
      headers: auth(writerToken),
    });
    expect((own.json() as { items: unknown[] }).items).toHaveLength(1);

    const other = await test.built.app.inject({
      method: "GET",
      url: "/jobs",
      headers: auth(betaToken),
    });
    expect((other.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("publishes a draft job posting", async () => {
    const job = await createJob();
    const response = await publish(job.id, job.version);
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; version: number; publishAt: string };
    expect(body.status).toBe("published");
    expect(body.version).toBe(2);
    expect(body.publishAt).toBeTruthy();
  });

  it("closes a published job posting", async () => {
    const job = await createJob();
    await publish(job.id, job.version);
    const response = await close(job.id, 2);
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; version: number };
    expect(body.status).toBe("closed");
    expect(body.version).toBe(3);
  });

  it("rejects invalid transitions", async () => {
    const job = await createJob();
    // Cannot close a draft
    const closeDraft = await close(job.id, 1);
    expect(closeDraft.statusCode).toBe(409);
    // Cannot publish twice
    await publish(job.id, 1);
    const publishAgain = await publish(job.id, 2);
    expect(publishAgain.statusCode).toBe(409);
  });

  it("rejects writes from a read-only role", async () => {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/jobs",
      headers: auth(viewerToken),
      payload: jobBody(),
    });
    expect(response.statusCode).toBe(403);
  });

  it("rejects stale versions", async () => {
    const job = await createJob();
    await publish(job.id, job.version);
    const stale = await close(job.id, 1);
    expect(stale.statusCode).toBe(409);
  });

  it("rejects cross-tenant access", async () => {
    const job = await createJob();
    const crossPublish = await publish(job.id, 1, betaToken);
    expect(crossPublish.statusCode).toBe(404);
    const crossGet = await test.built.app.inject({
      method: "GET",
      url: `/jobs/${job.id}`,
      headers: auth(betaToken),
    });
    expect(crossGet.statusCode).toBe(404);
  });

  it("shows only published jobs with future deadlines publicly", async () => {
    // Draft - hidden
    await createJob({ title: "Draft job" });
    // Published with future deadline - visible
    const published = await createJob({ title: "Open position" });
    await publish(published.id, published.version);
    // Published with past deadline - hidden
    const expired = await createJob({
      title: "Expired position",
      applicationDeadline: pastDate(1),
    });
    await publish(expired.id, expired.version);
    // Closed - hidden
    const closed = await createJob({ title: "Closed position" });
    await publish(closed.id, closed.version);
    await close(closed.id, 2);

    const response = await publicJobs();
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ title: string }> };
    expect(body.items.map((i) => i.title)).toEqual(["Open position"]);
    const json = JSON.stringify(body);
    expect(json).not.toContain("Draft job");
    expect(json).not.toContain("Expired position");
    expect(json).not.toContain("Closed position");
  });

  it("public detail returns only public fields", async () => {
    const job = await createJob({ title: "Public job" });
    await publish(job.id, job.version);

    const response = await publicJob(job.id);
    expect(response.statusCode).toBe(200);
    const body = response.json() as Record<string, unknown>;
    expect(body).toHaveProperty("id");
    expect(body).toHaveProperty("title");
    expect(body).toHaveProperty("department");
    expect(body).toHaveProperty("description");
    expect(body).toHaveProperty("requirements");
    expect(body).toHaveProperty("location");
    expect(body).toHaveProperty("employmentType");
    expect(body).toHaveProperty("applicationDeadline");
    const json = JSON.stringify(body);
    expect(json).not.toContain("status");
    expect(json).not.toContain("version");
    expect(json).not.toContain("createdBy");
    expect(json).not.toContain("tenantId");
  });

  it("public detail returns 404 for non-public jobs", async () => {
    const draft = await createJob({ title: "Draft detail" });
    expect((await publicJob(draft.id)).statusCode).toBe(404);

    const expired = await createJob({
      title: "Expired detail",
      applicationDeadline: pastDate(1),
    });
    await publish(expired.id, expired.version);
    expect((await publicJob(expired.id)).statusCode).toBe(404);

    const closed = await createJob({ title: "Closed detail" });
    await publish(closed.id, closed.version);
    await close(closed.id, 2);
    expect((await publicJob(closed.id)).statusCode).toBe(404);
  });

  it("fails closed for unknown host and malformed id", async () => {
    expect((await publicJobs("unknown.test")).statusCode).toBe(404);
    expect((await publicJob("not-a-uuid")).statusCode).toBe(400);
  });

  it("validates required fields", async () => {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/jobs",
      headers: auth(writerToken),
      payload: { title: "Incomplete" },
    });
    expect(response.statusCode).toBe(400);
  });
});
