import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { permissionsForRole } from "@civitas/contracts";
import {
  createParticipationTestApp,
  integrationEnabled,
  migrateParticipationTestDatabase,
  resetParticipationTestDatabase,
  tokenFor,
  type ParticipationTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("assembly records", () => {
  let test: ParticipationTestApp;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let betaToken: string;

  beforeAll(async () => {
    await migrateParticipationTestDatabase();
    test = await createParticipationTestApp();
    adminToken = await tokenFor(test.keys, test.alpha, [
      ...permissionsForRole("tenant_admin"),
    ]);
    operatorToken = await tokenFor(
      test.keys,
      test.alpha,
      [...permissionsForRole("operator")],
      "operator",
    );
    viewerToken = await tokenFor(
      test.keys,
      test.alpha,
      [...permissionsForRole("viewer")],
      "viewer",
    );
    betaToken = await tokenFor(test.keys, test.beta, [
      ...permissionsForRole("tenant_admin"),
    ]);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetParticipationTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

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
    publishedAt: string | null;
  }

  async function createMeeting(
    token = adminToken,
    overrides: Record<string, unknown> = {},
  ): Promise<MeetingBody> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/assemblies",
      headers: auth(token),
      payload: meetingPayload(overrides),
    });
    expect(response.statusCode).toBe(201);
    return response.json() as MeetingBody;
  }

  function transitionMeeting(id: string, status: string, expectedVersion: number, token = adminToken) {
    return test.built.app.inject({
      method: "POST",
      url: `/assemblies/${id}/transition`,
      headers: auth(token),
      payload: { status, expectedVersion },
    });
  }

  async function publishMeeting(id: string): Promise<MeetingBody> {
    const scheduled = await transitionMeeting(id, "scheduled", 1);
    expect(scheduled.statusCode).toBe(200);
    const published = await transitionMeeting(id, "published", 2);
    expect(published.statusCode).toBe(200);
    return published.json() as MeetingBody;
  }

  function createAgendaItem(
    meetingId: string,
    payload: Record<string, unknown>,
    token = adminToken,
  ) {
    return test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meetingId}/agenda-items`,
      headers: auth(token),
      payload,
    });
  }

  async function createItemWithMotion(
    meetingId: string,
    motionText = "Approve the annual budget",
  ): Promise<{ itemId: string; motionId: string }> {
    const item = await createAgendaItem(meetingId, {
      position: 1,
      title: "Budget approval",
    });
    expect(item.statusCode).toBe(201);
    const itemId = (item.json() as { id: string }).id;
    const motion = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meetingId}/agenda-items/${itemId}/motions`,
      headers: auth(adminToken),
      payload: { text: motionText },
    });
    expect(motion.statusCode).toBe(201);
    return { itemId, motionId: (motion.json() as { id: string }).id };
  }

  function motionStatus(meetingId: string, itemId: string, motionId: string, status: string, expectedVersion: number, token = adminToken) {
    return test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meetingId}/agenda-items/${itemId}/motions/${motionId}/status`,
      headers: auth(token),
      payload: { status, expectedVersion, decisionText: "Recorded in session" },
    });
  }

  function recordVote(meetingId: string, itemId: string, motionId: string, payload: Record<string, unknown>, token = adminToken) {
    return test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meetingId}/agenda-items/${itemId}/motions/${motionId}/voting-records`,
      headers: auth(token),
      payload,
    });
  }

  const votePayload = {
    outcome: "approved",
    votesFor: 7,
    votesAgainst: 2,
    abstentions: 1,
  };

  it("creates a meeting as a tenant admin and rejects viewer and operator writes", async () => {
    const created = await createMeeting();
    expect(created.status).toBe("draft");
    expect(created.version).toBe(1);

    const viewerDenied = await test.built.app.inject({
      method: "POST",
      url: "/assemblies",
      headers: auth(viewerToken),
      payload: meetingPayload(),
    });
    expect(viewerDenied.statusCode).toBe(403);

    const operatorDenied = await createAgendaItem(created.id, {
      position: 1,
      title: "Budget approval",
    }, operatorToken);
    expect(operatorDenied.statusCode).toBe(403);

    const viewerVoteDenied = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${created.id}/agenda-items/x/motions/y/voting-records`,
      headers: auth(viewerToken),
      payload: votePayload,
    });
    expect(viewerVoteDenied.statusCode).toBe(403);
  });

  it("returns agenda items ordered by their explicit position", async () => {
    const meeting = await createMeeting();
    const second = await createAgendaItem(meeting.id, {
      position: 2,
      title: "Second item",
    });
    const first = await createAgendaItem(meeting.id, {
      position: 1,
      title: "First item",
    });
    expect(second.statusCode).toBe(201);
    expect(first.statusCode).toBe(201);

    const detail = await test.built.app.inject({
      method: "GET",
      url: `/assemblies/${meeting.id}`,
      headers: auth(viewerToken),
    });
    expect(detail.statusCode).toBe(200);
    const titles = (
      detail.json() as { agendaItems: { title: string }[] }
    ).agendaItems.map((item) => item.title);
    expect(titles).toEqual(["First item", "Second item"]);
  });

  it("keeps every motion version when a motion is amended", async () => {
    const meeting = await createMeeting();
    const { itemId, motionId } = await createItemWithMotion(
      meeting.id,
      "Approve the annual budget as drafted",
    );

    const amended = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meeting.id}/agenda-items/${itemId}/motions/${motionId}/amendments`,
      headers: auth(adminToken),
      payload: {
        text: "Approve the annual budget with the amended annex",
        reason: "Annex tabled in session",
        expectedVersion: 1,
      },
    });
    expect(amended.statusCode).toBe(201);
    expect(amended.json().text).toBe(
      "Approve the annual budget with the amended annex",
    );
    expect(amended.json().textVersion).toBe(2);

    const versions = await test.built.app.inject({
      method: "GET",
      url: `/assemblies/${meeting.id}/agenda-items/${itemId}/motions/${motionId}/versions`,
      headers: auth(adminToken),
    });
    expect(versions.statusCode).toBe(200);
    const texts = (
      versions.json() as { items: { text: string }[] }
    ).items.map((version) => version.text);
    expect(texts).toEqual([
      "Approve the annual budget as drafted",
      "Approve the annual budget with the amended annex",
    ]);

    const stale = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meeting.id}/agenda-items/${itemId}/motions/${motionId}/amendments`,
      headers: auth(adminToken),
      payload: {
        text: "Approve the annual budget with a late change",
        expectedVersion: 1,
      },
    });
    expect(stale.statusCode).toBe(409);
  });

  it("records a voting record only for a decided motion of a published meeting", async () => {
    const meeting = await createMeeting();
    const { itemId, motionId } = await createItemWithMotion(meeting.id);

    // Draft meeting, draft motion: not a published, decided motion.
    const early = await recordVote(meeting.id, itemId, motionId, votePayload);
    expect(early.statusCode).toBe(409);

    await publishMeeting(meeting.id);

    // Published meeting, still a draft motion.
    const undecided = await recordVote(meeting.id, itemId, motionId, votePayload);
    expect(undecided.statusCode).toBe(409);

    const submitted = await motionStatus(meeting.id, itemId, motionId, "submitted", 1);
    expect(submitted.statusCode).toBe(200);
    const approved = await motionStatus(
      meeting.id,
      itemId,
      motionId,
      "approved",
      submitted.json().version as number,
    );
    expect(approved.statusCode).toBe(200);

    const recorded = await recordVote(meeting.id, itemId, motionId, votePayload);
    expect(recorded.statusCode).toBe(201);
    expect(recorded.json().outcome).toBe("approved");
    expect(recorded.json().votesFor).toBe(7);
    expect(recorded.json().publishedAt).toBeNull();

    // One official aggregate record per motion.
    const duplicate = await recordVote(meeting.id, itemId, motionId, votePayload);
    expect(duplicate.statusCode).toBe(409);

    const publish = await test.built.app.inject({
      method: "POST",
      url: `/assemblies/${meeting.id}/agenda-items/${itemId}/motions/${motionId}/voting-records/${recorded.json().id as string}/publish`,
      headers: auth(adminToken),
    });
    expect(publish.statusCode).toBe(200);
    expect(publish.json().publishedAt).not.toBeNull();
  });

  it("rejects negative counts and unknown outcomes", async () => {
    const meeting = await createMeeting();
    const { itemId, motionId } = await createItemWithMotion(meeting.id);
    await publishMeeting(meeting.id);
    const submitted = await motionStatus(meeting.id, itemId, motionId, "submitted", 1);
    await motionStatus(
      meeting.id,
      itemId,
      motionId,
      "approved",
      submitted.json().version as number,
    );

    const negative = await recordVote(meeting.id, itemId, motionId, {
      ...votePayload,
      votesFor: -1,
    });
    expect(negative.statusCode).toBe(400);

    const badOutcome = await recordVote(meeting.id, itemId, motionId, {
      ...votePayload,
      outcome: "unanimous",
    });
    expect(badOutcome.statusCode).toBe(400);
  });

  it("rejects invalid meeting transitions and stale versions", async () => {
    const meeting = await createMeeting();
    const skipped = await transitionMeeting(meeting.id, "published", 1);
    expect(skipped.statusCode).toBe(409);

    const scheduled = await transitionMeeting(meeting.id, "scheduled", 1);
    expect(scheduled.statusCode).toBe(200);

    const stale = await transitionMeeting(meeting.id, "published", 1);
    expect(stale.statusCode).toBe(409);

    const staleEdit = await test.built.app.inject({
      method: "PATCH",
      url: `/assemblies/${meeting.id}`,
      headers: auth(adminToken),
      payload: { title: "Renamed session", expectedVersion: 1 },
    });
    expect(staleEdit.statusCode).toBe(409);
  });

  it("shows a published meeting through the staff read routes", async () => {
    const meeting = await createMeeting();
    const { itemId, motionId } = await createItemWithMotion(meeting.id);
    const published = await publishMeeting(meeting.id);
    expect(published.publishedAt).not.toBeNull();

    const detail = await test.built.app.inject({
      method: "GET",
      url: `/assemblies/${meeting.id}`,
      headers: auth(viewerToken),
    });
    expect(detail.statusCode).toBe(200);
    const body = detail.json() as {
      status: string;
      agendaItems: { motions: { id: string; text: string }[] }[];
    };
    expect(body.status).toBe("published");
    expect(body.agendaItems[0]?.motions[0]?.id).toBe(motionId);
    expect(body.agendaItems[0]?.motions[0]?.text).toBe(
      "Approve the annual budget",
    );
    expect(itemId).toBeTruthy();
  });

  it("never returns another tenant's meeting, item or motion", async () => {
    const meeting = await createMeeting();
    const { itemId, motionId } = await createItemWithMotion(meeting.id);

    const read = await test.built.app.inject({
      method: "GET",
      url: `/assemblies/${meeting.id}`,
      headers: auth(betaToken),
    });
    expect(read.statusCode).toBe(404);

    const item = await createAgendaItem(
      meeting.id,
      { position: 9, title: "Foreign item" },
      betaToken,
    );
    expect(item.statusCode).toBe(404);

    const vote = await recordVote(
      meeting.id,
      itemId,
      motionId,
      votePayload,
      betaToken,
    );
    expect(vote.statusCode).toBe(404);

    const list = await test.built.app.inject({
      method: "GET",
      url: "/assemblies",
      headers: auth(betaToken),
    });
    expect(list.statusCode).toBe(200);
    expect((list.json() as { items: unknown[] }).items).toHaveLength(0);
  });
});
