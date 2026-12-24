import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { permissionsForRole } from "@civitas/contracts";
import type { HostTenant } from "@civitas/tenancy";
import {
  createParticipationTestApp,
  integrationEnabled,
  migrateParticipationTestDatabase,
  newTenantFixture,
  resetParticipationTestDatabase,
  tokenFor,
  type ParticipationTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("public assembly meetings", () => {
  const alpha = newTenantFixture();
  const beta = newTenantFixture();
  const publicMinutesId = randomUUID();
  const privateMinutesId = randomUUID();

  // The host is the only tenant source on the public path. The minutes
  // resolver stands in for the documents service's public route: only the
  // document it lists is public, everything else fails closed to no link.
  const resolveTenant = async (host: string): Promise<HostTenant | null> => {
    if (host === "alpha.test") {
      return { tenantId: alpha.tenantId, status: "active", name: "Alpha" };
    }
    if (host === "beta.test") {
      return { tenantId: beta.tenantId, status: "active", name: "Beta" };
    }
    if (host === "suspended.test") {
      return { tenantId: alpha.tenantId, status: "suspended" };
    }
    return null;
  };

  const resolveMinutes = async (_host: string, documentId: string) =>
    documentId === publicMinutesId
      ? { title: "Minutes of the published session", url: "https://storage.test/minutes.pdf" }
      : null;

  let test: ParticipationTestApp;
  let adminToken = "";

  beforeAll(async () => {
    await migrateParticipationTestDatabase();
    test = await createParticipationTestApp({ resolveTenant, resolveMinutes });
    adminToken = await tokenFor(test.keys, alpha, [
      ...permissionsForRole("tenant_admin"),
    ]);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetParticipationTestDatabase();
  });

  const auth = () => ({ authorization: `Bearer ${adminToken}` });

  const meetingPayload = (overrides: Record<string, unknown> = {}) => ({
    title: "Ordinary assembly session",
    description: "Monthly municipal assembly",
    type: "ordinary",
    startsAt: "2027-01-10T10:00:00.000Z",
    location: "Council chamber",
    ...overrides,
  });

  interface MeetingBody {
    id: string;
    status: string;
    version: number;
  }

  async function createMeeting(
    overrides: Record<string, unknown> = {},
  ): Promise<MeetingBody> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/assemblies",
      headers: auth(),
      payload: meetingPayload(overrides),
    });
    expect(response.statusCode).toBe(201);
    return response.json() as MeetingBody;
  }

  function transitionMeeting(id: string, status: string, expectedVersion: number) {
    return test.built.app.inject({
      method: "POST",
      url: `/assemblies/${id}/transition`,
      headers: auth(),
      payload: { status, expectedVersion },
    });
  }

  /** Walks a draft meeting to the requested public (or scheduled) status. */
  async function moveMeetingTo(
    meeting: MeetingBody,
    target: "scheduled" | "published" | "completed" | "archived",
  ): Promise<MeetingBody> {
    const path = ["scheduled", "published", "completed", "archived"];
    let current = meeting;
    for (const status of path.slice(0, path.indexOf(target) + 1)) {
      const response = await transitionMeeting(current.id, status, current.version);
      expect(response.statusCode).toBe(200);
      current = response.json() as MeetingBody;
    }
    return current;
  }

  async function createItemWithMotion(
    meetingId: string,
    itemTitle: string,
    motionText: string,
  ): Promise<{ itemId: string; motionId: string }> {
    const item = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meetingId}/agenda-items`,
      headers: auth(),
      payload: { position: 1, title: itemTitle },
    });
    expect(item.statusCode).toBe(201);
    const itemId = (item.json() as { id: string }).id;
    const motion = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meetingId}/agenda-items/${itemId}/motions`,
      headers: auth(),
      payload: { text: motionText },
    });
    expect(motion.statusCode).toBe(201);
    return { itemId, motionId: (motion.json() as { id: string }).id };
  }

  function publicGet(url: string, host: string) {
    return test.built.app.inject({ method: "GET", url, headers: { host } });
  }

  it("rejects unknown and suspended hosts", async () => {
    const meeting = await createMeeting();
    await moveMeetingTo(meeting, "published");
    for (const host of ["unknown.test", "suspended.test"]) {
      expect((await publicGet("/public/assemblies", host)).statusCode, host).toBe(404);
      expect(
        (await publicGet(`/public/assemblies/${meeting.id}`, host)).statusCode,
        host,
      ).toBe(404);
    }
  });

  it("publishes only published, completed and archived meetings", async () => {
    const draft = await createMeeting({ title: "Draft meeting title" });
    const scheduled = await moveMeetingTo(
      await createMeeting({ title: "Scheduled meeting title" }),
      "scheduled",
    );
    const published = await moveMeetingTo(
      await createMeeting({ title: "Published meeting title" }),
      "published",
    );
    const completed = await moveMeetingTo(
      await createMeeting({ title: "Completed meeting title" }),
      "completed",
    );
    const archived = await moveMeetingTo(
      await createMeeting({ title: "Archived meeting title" }),
      "archived",
    );

    const list = await publicGet("/public/assemblies", "alpha.test");
    expect(list.statusCode).toBe(200);
    const body = list.json() as {
      tenantName: string;
      items: Array<{ id: string; title: string; status: string }>;
    };
    expect(body.tenantName).toBe("Alpha");
    expect(body.items.map((item) => item.id).sort()).toEqual(
      [published.id, completed.id, archived.id].sort(),
    );
    expect(JSON.stringify(body)).not.toContain("Draft meeting title");
    expect(JSON.stringify(body)).not.toContain("Scheduled meeting title");

    for (const hidden of [draft, scheduled]) {
      expect(
        (await publicGet(`/public/assemblies/${hidden.id}`, "alpha.test")).statusCode,
      ).toBe(404);
    }
    for (const visible of [published, completed, archived]) {
      expect(
        (await publicGet(`/public/assemblies/${visible.id}`, "alpha.test")).statusCode,
      ).toBe(200);
    }
  });

  it("lets agenda items and motions follow the meeting's visibility", async () => {
    const published = await createMeeting({ title: "Published with agenda" });
    await createItemWithMotion(
      published.id,
      "Public agenda item",
      "Approve the public motion",
    );
    await moveMeetingTo(published, "published");

    const detail = await publicGet(`/public/assemblies/${published.id}`, "alpha.test");
    expect(detail.statusCode).toBe(200);
    const body = detail.json() as {
      agendaItems: Array<{
        title: string;
        motions: Array<{ text: string; status: string }>;
      }>;
    };
    expect(body.agendaItems.map((item) => item.title)).toEqual(["Public agenda item"]);
    expect(body.agendaItems[0]?.motions.map((motion) => motion.text)).toEqual([
      "Approve the public motion",
    ]);

    const draft = await createMeeting({ title: "Draft with agenda" });
    await createItemWithMotion(
      draft.id,
      "Secret agenda item",
      "Approve the secret motion",
    );
    expect(
      (await publicGet(`/public/assemblies/${draft.id}`, "alpha.test")).statusCode,
    ).toBe(404);
    const list = await publicGet("/public/assemblies", "alpha.test");
    expect(list.body).not.toContain("Secret agenda item");
    expect(list.body).not.toContain("Approve the secret motion");
  });

  it("exposes a voting record only when its own published_at is set", async () => {
    const meeting = await createMeeting({ title: "Meeting with a vote" });
    const { itemId, motionId } = await createItemWithMotion(
      meeting.id,
      "Budget item",
      "Approve the annual budget",
    );
    await moveMeetingTo(meeting, "published");

    const submitted = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meeting.id}/agenda-items/${itemId}/motions/${motionId}/status`,
      headers: auth(),
      payload: { status: "submitted", expectedVersion: 1 },
    });
    expect(submitted.statusCode).toBe(200);
    const approved = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meeting.id}/agenda-items/${itemId}/motions/${motionId}/status`,
      headers: auth(),
      payload: {
        status: "approved",
        expectedVersion: submitted.json().version as number,
      },
    });
    expect(approved.statusCode).toBe(200);

    const recorded = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meeting.id}/agenda-items/${itemId}/motions/${motionId}/voting-records`,
      headers: auth(),
      payload: { outcome: "approved", votesFor: 41, votesAgainst: 13, abstentions: 5 },
    });
    expect(recorded.statusCode).toBe(201);
    expect(recorded.json().publishedAt).toBeNull();

    // Recorded but not yet published: the meeting and motion are public,
    // the outcome is not.
    const before = await publicGet(`/public/assemblies/${meeting.id}`, "alpha.test");
    expect(before.statusCode).toBe(200);
    const beforeBody = before.json() as {
      agendaItems: Array<{ motions: Array<{ votingRecords: unknown[] }> }>;
    };
    expect(beforeBody.agendaItems[0]?.motions[0]?.votingRecords).toEqual([]);

    const publish = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meeting.id}/agenda-items/${itemId}/motions/${motionId}/voting-records/${recorded.json().id as string}/publish`,
      headers: auth(),
    });
    expect(publish.statusCode).toBe(200);

    const after = await publicGet(`/public/assemblies/${meeting.id}`, "alpha.test");
    expect(after.statusCode).toBe(200);
    const afterBody = after.json() as {
      agendaItems: Array<{
        motions: Array<{
          votingRecords: Array<{
            outcome: string;
            votesFor: number;
            votesAgainst: number;
            abstentions: number;
            publishedAt: string | null;
          }>;
        }>;
      }>;
    };
    const records = afterBody.agendaItems[0]?.motions[0]?.votingRecords ?? [];
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      outcome: "approved",
      votesFor: 41,
      votesAgainst: 13,
      abstentions: 5,
    });
    expect(records[0]?.publishedAt).not.toBeNull();
  });

  it("links minutes only through the public documents route, without ids", async () => {
    const withPublicMinutes = await moveMeetingTo(
      await createMeeting({
        title: "Minutes are public",
        minutesDocumentId: publicMinutesId,
      }),
      "published",
    );
    const withPrivateMinutes = await moveMeetingTo(
      await createMeeting({
        title: "Minutes stay private",
        minutesDocumentId: privateMinutesId,
      }),
      "published",
    );

    const publicDetail = await publicGet(
      `/public/assemblies/${withPublicMinutes.id}`,
      "alpha.test",
    );
    expect(publicDetail.statusCode).toBe(200);
    expect(publicDetail.body).not.toContain(publicMinutesId);
    expect(
      (publicDetail.json() as { minutes: unknown }).minutes,
    ).toEqual({
      title: "Minutes of the published session",
      url: "https://storage.test/minutes.pdf",
    });

    const privateDetail = await publicGet(
      `/public/assemblies/${withPrivateMinutes.id}`,
      "alpha.test",
    );
    expect(privateDetail.statusCode).toBe(200);
    expect(privateDetail.body).not.toContain(privateMinutesId);
    expect((privateDetail.json() as { minutes: unknown }).minutes).toBeNull();

    const list = await publicGet("/public/assemblies", "alpha.test");
    expect(list.body).not.toContain(publicMinutesId);
    expect(list.body).not.toContain(privateMinutesId);
  });

  it("returns only the public fields, never staff bookkeeping", async () => {
    const meeting = await createMeeting({ title: "Projection meeting" });
    const { itemId, motionId } = await createItemWithMotion(
      meeting.id,
      "Projection item",
      "Projection motion",
    );
    await moveMeetingTo(meeting, "published");
    expect(itemId).toBeTruthy();
    expect(motionId).toBeTruthy();

    const detail = await publicGet(`/public/assemblies/${meeting.id}`, "alpha.test");
    expect(detail.statusCode).toBe(200);
    const body = detail.json() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(
      [
        "agendaItems",
        "description",
        "id",
        "location",
        "minutes",
        "publishedAt",
        "startsAt",
        "status",
        "title",
        "type",
      ].sort(),
    );
    const item = (
      body.agendaItems as Array<Record<string, unknown>>
    )[0]!;
    expect(Object.keys(item).sort()).toEqual(
      ["description", "id", "meetingId", "motions", "position", "status", "title"].sort(),
    );
    const motion = (item.motions as Array<Record<string, unknown>>)[0]!;
    expect(Object.keys(motion).sort()).toEqual(
      [
        "agendaItemId",
        "decisionText",
        "id",
        "meetingId",
        "status",
        "text",
        "votingRecords",
      ].sort(),
    );

    const list = await publicGet("/public/assemblies", "alpha.test");
    const [summary] = (list.json() as { items: Array<Record<string, unknown>> }).items;
    expect(Object.keys(summary!).sort()).toEqual(
      [
        "description",
        "id",
        "location",
        "publishedAt",
        "startsAt",
        "status",
        "title",
        "type",
      ].sort(),
    );
  });

  it("returns nothing for another tenant and 404s malformed ids", async () => {
    const meeting = await moveMeetingTo(
      await createMeeting({ title: "Alpha only" }),
      "published",
    );

    const list = await publicGet("/public/assemblies", "beta.test");
    expect(list.statusCode).toBe(200);
    expect((list.json() as { items: unknown[] }).items).toEqual([]);

    const detail = await publicGet(`/public/assemblies/${meeting.id}`, "beta.test");
    expect(detail.statusCode).toBe(404);

    expect(
      (await publicGet("/public/assemblies/not-a-uuid", "alpha.test")).statusCode,
    ).toBe(404);
  });
});
