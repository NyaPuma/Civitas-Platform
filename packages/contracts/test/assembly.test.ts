import { describe, expect, it } from "vitest";
import {
  ASSEMBLY_AGENDA_ITEM_STATUSES,
  ASSEMBLY_MEETING_STATUSES,
  ASSEMBLY_MEETING_TYPES,
  ASSEMBLY_MOTION_STATUSES,
  PUBLIC_ASSEMBLY_MEETING_STATUSES,
  VOTE_OUTCOMES,
  assemblyMeetingSchema,
  assemblyVotingRecordSchema,
  canTransitionMeeting,
  canTransitionMotion,
  createAssemblyVotingRecordRequestSchema,
  nextMeetingStatus,
  nextMotionStatus,
} from "../src/assembly.ts";

describe("assembly vocabularies", () => {
  it("pins the documented meeting types and statuses", () => {
    expect(ASSEMBLY_MEETING_TYPES).toEqual([
      "ordinary",
      "extraordinary",
      "council",
    ]);
    expect(ASSEMBLY_MEETING_STATUSES).toEqual([
      "draft",
      "scheduled",
      "published",
      "completed",
      "archived",
    ]);
    expect(PUBLIC_ASSEMBLY_MEETING_STATUSES).toEqual([
      "published",
      "completed",
      "archived",
    ]);
  });

  it("pins the motion statuses and vote outcomes", () => {
    expect(ASSEMBLY_MOTION_STATUSES).toEqual([
      "draft",
      "submitted",
      "approved",
      "rejected",
      "withdrawn",
    ]);
    expect(VOTE_OUTCOMES).toEqual(["approved", "rejected", "abstained"]);
    expect(ASSEMBLY_AGENDA_ITEM_STATUSES).toContain("pending");
  });
});

describe("meeting transitions", () => {
  it("follows the linear lifecycle", () => {
    expect(nextMeetingStatus("draft", "scheduled")).toBe("scheduled");
    expect(nextMeetingStatus("scheduled", "published")).toBe("published");
    expect(nextMeetingStatus("published", "completed")).toBe("completed");
    expect(nextMeetingStatus("completed", "archived")).toBe("archived");
    expect(nextMeetingStatus("published", "archived")).toBe("archived");
  });

  it("rejects skipped or backwards moves", () => {
    expect(() => nextMeetingStatus("draft", "published")).toThrow();
    expect(() => nextMeetingStatus("published", "scheduled")).toThrow();
    expect(() => nextMeetingStatus("archived", "published")).toThrow();
    expect(canTransitionMeeting("draft", "scheduled")).toBe(true);
    expect(canTransitionMeeting("draft", "completed")).toBe(false);
  });
});

describe("motion transitions", () => {
  it("only allows submission, decision or withdrawal", () => {
    expect(nextMotionStatus("draft", "submitted")).toBe("submitted");
    expect(nextMotionStatus("draft", "withdrawn")).toBe("withdrawn");
    expect(nextMotionStatus("submitted", "approved")).toBe("approved");
    expect(nextMotionStatus("submitted", "rejected")).toBe("rejected");
    expect(nextMotionStatus("submitted", "withdrawn")).toBe("withdrawn");
  });

  it("makes decided and withdrawn motions terminal", () => {
    expect(() => nextMotionStatus("draft", "approved")).toThrow();
    expect(() => nextMotionStatus("approved", "submitted")).toThrow();
    expect(() => nextMotionStatus("withdrawn", "approved")).toThrow();
    expect(canTransitionMotion("submitted", "approved")).toBe(true);
    expect(canTransitionMotion("rejected", "approved")).toBe(false);
  });
});

describe("voting records", () => {
  const record = {
    outcome: "approved",
    votesFor: 7,
    votesAgainst: 2,
    abstentions: 1,
  };

  it("accepts aggregate counts and rejects negative or fractional ones", () => {
    expect(createAssemblyVotingRecordRequestSchema.parse(record)).toEqual(
      record,
    );
    expect(
      createAssemblyVotingRecordRequestSchema.safeParse({
        ...record,
        votesFor: -1,
      }).success,
    ).toBe(false);
    expect(
      createAssemblyVotingRecordRequestSchema.safeParse({
        ...record,
        abstentions: 0.5,
      }).success,
    ).toBe(false);
  });

  it("rejects an outcome outside the vocabulary", () => {
    expect(
      createAssemblyVotingRecordRequestSchema.safeParse({
        ...record,
        outcome: "unanimous",
      }).success,
    ).toBe(false);
  });

  it("never accepts a per-member field on the stored record", () => {
    const parsed = assemblyVotingRecordSchema.parse({
      id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
      motionId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
      outcome: "rejected",
      votesFor: 1,
      votesAgainst: 9,
      abstentions: 0,
      recordedAt: "2027-01-10T00:00:00.000Z",
      publishedAt: null,
      memberId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
    });
    expect(parsed).not.toHaveProperty("memberId");
  });
});

describe("assembly meeting schema", () => {
  it("rejects an unknown meeting type", () => {
    expect(
      assemblyMeetingSchema.safeParse({
        id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
        title: "Ordinary session",
        description: null,
        type: "committee",
        startsAt: "2027-01-10T10:00:00.000Z",
        location: null,
        status: "draft",
        minutesDocumentId: null,
        publishedAt: null,
        version: 1,
        createdAt: "2027-01-01T00:00:00.000Z",
        updatedAt: "2027-01-01T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });
});
