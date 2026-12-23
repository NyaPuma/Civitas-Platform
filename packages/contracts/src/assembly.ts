import { z } from "zod";

export const ASSEMBLY_MEETING_TYPES = [
  "ordinary",
  "extraordinary",
  "council",
] as const;
export type AssemblyMeetingType = (typeof ASSEMBLY_MEETING_TYPES)[number];

/**
 * Assembly meeting lifecycle: a draft is scheduled, then published to the
 * citizen portal; after the session it is completed and finally archived.
 * `published`, `completed` and `archived` are the public statuses.
 */
export const ASSEMBLY_MEETING_STATUSES = [
  "draft",
  "scheduled",
  "published",
  "completed",
  "archived",
] as const;
export type AssemblyMeetingStatus =
  (typeof ASSEMBLY_MEETING_STATUSES)[number];

export const PUBLIC_ASSEMBLY_MEETING_STATUSES = [
  "published",
  "completed",
  "archived",
] as const;
export type PublicAssemblyMeetingStatus =
  (typeof PUBLIC_ASSEMBLY_MEETING_STATUSES)[number];

const MEETING_TRANSITIONS: Record<
  AssemblyMeetingStatus,
  readonly AssemblyMeetingStatus[]
> = {
  draft: ["scheduled"],
  scheduled: ["published"],
  published: ["completed", "archived"],
  completed: ["archived"],
  archived: [],
};

export function canTransitionMeeting(
  from: AssemblyMeetingStatus,
  to: AssemblyMeetingStatus,
): boolean {
  return MEETING_TRANSITIONS[from].includes(to);
}

export function nextMeetingStatus(
  from: AssemblyMeetingStatus,
  to: AssemblyMeetingStatus,
): AssemblyMeetingStatus {
  if (!canTransitionMeeting(from, to)) {
    throw new Error(`Invalid meeting transition: ${from} cannot become ${to}`);
  }
  return to;
}

const isoDateTime = z.string().datetime();

export const assemblyMeetingSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  type: z.enum(ASSEMBLY_MEETING_TYPES),
  startsAt: z.string(),
  location: z.string().nullable(),
  status: z.enum(ASSEMBLY_MEETING_STATUSES),
  minutesDocumentId: z.string().uuid().nullable(),
  publishedAt: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AssemblyMeeting = z.infer<typeof assemblyMeetingSchema>;

export const createAssemblyMeetingRequestSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(20_000).optional(),
  type: z.enum(ASSEMBLY_MEETING_TYPES),
  startsAt: isoDateTime,
  location: z.string().trim().max(500).optional(),
  minutesDocumentId: z.string().uuid().optional(),
});
export type CreateAssemblyMeetingRequest = z.infer<
  typeof createAssemblyMeetingRequestSchema
>;

export const updateAssemblyMeetingRequestSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().trim().max(20_000).optional(),
  type: z.enum(ASSEMBLY_MEETING_TYPES).optional(),
  startsAt: isoDateTime.optional(),
  location: z.string().trim().max(500).optional(),
  minutesDocumentId: z.string().uuid().nullable().optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateAssemblyMeetingRequest = z.infer<
  typeof updateAssemblyMeetingRequestSchema
>;

export const transitionAssemblyMeetingRequestSchema = z.object({
  status: z.enum(ASSEMBLY_MEETING_STATUSES),
  expectedVersion: z.number().int().positive(),
});
export type TransitionAssemblyMeetingRequest = z.infer<
  typeof transitionAssemblyMeetingRequestSchema
>;

export const listAssemblyMeetingsResponseSchema = z.object({
  items: z.array(assemblyMeetingSchema),
});
export type ListAssemblyMeetingsResponse = z.infer<
  typeof listAssemblyMeetingsResponseSchema
>;

/** Agenda item lifecycle inside one meeting, ordered by explicit position. */
export const ASSEMBLY_AGENDA_ITEM_STATUSES = [
  "pending",
  "discussed",
  "decided",
  "withdrawn",
] as const;
export type AssemblyAgendaItemStatus =
  (typeof ASSEMBLY_AGENDA_ITEM_STATUSES)[number];

export const assemblyAgendaItemSchema = z.object({
  id: z.string().uuid(),
  meetingId: z.string().uuid(),
  position: z.number().int().positive(),
  title: z.string(),
  description: z.string().nullable(),
  relatedProposalId: z.string().uuid().nullable(),
  status: z.enum(ASSEMBLY_AGENDA_ITEM_STATUSES),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AssemblyAgendaItem = z.infer<typeof assemblyAgendaItemSchema>;

export const createAssemblyAgendaItemRequestSchema = z.object({
  position: z.number().int().positive(),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(20_000).optional(),
  relatedProposalId: z.string().uuid().optional(),
  status: z.enum(ASSEMBLY_AGENDA_ITEM_STATUSES).optional(),
});
export type CreateAssemblyAgendaItemRequest = z.infer<
  typeof createAssemblyAgendaItemRequestSchema
>;

export const updateAssemblyAgendaItemRequestSchema = z.object({
  position: z.number().int().positive().optional(),
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().trim().max(20_000).optional(),
  relatedProposalId: z.string().uuid().nullable().optional(),
  status: z.enum(ASSEMBLY_AGENDA_ITEM_STATUSES).optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateAssemblyAgendaItemRequest = z.infer<
  typeof updateAssemblyAgendaItemRequestSchema
>;

/**
 * Motion lifecycle: a draft is submitted to the meeting, decided once
 * (approved or rejected) or withdrawn. Decided motions are terminal.
 */
export const ASSEMBLY_MOTION_STATUSES = [
  "draft",
  "submitted",
  "approved",
  "rejected",
  "withdrawn",
] as const;
export type AssemblyMotionStatus = (typeof ASSEMBLY_MOTION_STATUSES)[number];

const MOTION_TRANSITIONS: Record<
  AssemblyMotionStatus,
  readonly AssemblyMotionStatus[]
> = {
  draft: ["submitted", "withdrawn"],
  submitted: ["approved", "rejected", "withdrawn"],
  approved: [],
  rejected: [],
  withdrawn: [],
};

/** Motion statuses in which the assembly has taken a decision. */
export const DECIDED_ASSEMBLY_MOTION_STATUSES = [
  "approved",
  "rejected",
] as const;

export function canTransitionMotion(
  from: AssemblyMotionStatus,
  to: AssemblyMotionStatus,
): boolean {
  return MOTION_TRANSITIONS[from].includes(to);
}

export function nextMotionStatus(
  from: AssemblyMotionStatus,
  to: AssemblyMotionStatus,
): AssemblyMotionStatus {
  if (!canTransitionMotion(from, to)) {
    throw new Error(`Invalid motion transition: ${from} cannot become ${to}`);
  }
  return to;
}

/**
 * Staff projection of a motion. `text` is always the latest append-only
 * version; `textVersion` is that version's number, `version` the optimistic
 * concurrency counter of the motion row.
 */
export const assemblyMotionSchema = z.object({
  id: z.string().uuid(),
  agendaItemId: z.string().uuid(),
  meetingId: z.string().uuid(),
  text: z.string(),
  textVersion: z.number().int().positive(),
  status: z.enum(ASSEMBLY_MOTION_STATUSES),
  decisionText: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AssemblyMotion = z.infer<typeof assemblyMotionSchema>;

export const createAssemblyMotionRequestSchema = z.object({
  text: z.string().trim().min(3).max(10_000),
  decisionText: z.string().trim().max(10_000).optional(),
});
export type CreateAssemblyMotionRequest = z.infer<
  typeof createAssemblyMotionRequestSchema
>;

/** Appends a new text version; the previous version is never rewritten. */
export const amendAssemblyMotionRequestSchema = z.object({
  text: z.string().trim().min(3).max(10_000),
  reason: z.string().trim().max(2_000).optional(),
  expectedVersion: z.number().int().positive(),
});
export type AmendAssemblyMotionRequest = z.infer<
  typeof amendAssemblyMotionRequestSchema
>;

export const updateAssemblyMotionStatusRequestSchema = z.object({
  status: z.enum(ASSEMBLY_MOTION_STATUSES),
  decisionText: z.string().trim().max(10_000).optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateAssemblyMotionStatusRequest = z.infer<
  typeof updateAssemblyMotionStatusRequestSchema
>;

export const assemblyMotionVersionSchema = z.object({
  id: z.string().uuid(),
  motionId: z.string().uuid(),
  versionNumber: z.number().int().positive(),
  text: z.string(),
  editorId: z.string().uuid(),
  reason: z.string().nullable(),
  createdAt: z.string(),
});
export type AssemblyMotionVersion = z.infer<
  typeof assemblyMotionVersionSchema
>;

export const listAssemblyMotionVersionsResponseSchema = z.object({
  items: z.array(assemblyMotionVersionSchema),
});
export type ListAssemblyMotionVersionsResponse = z.infer<
  typeof listAssemblyMotionVersionsResponseSchema
>;

/**
 * The official aggregate outcome of a vote on a motion. There is deliberately
 * no per-member field: no assembly membership or disclosure policy exists, so
 * only totals are ever stored or published.
 */
export const VOTE_OUTCOMES = ["approved", "rejected", "abstained"] as const;
export type VoteOutcome = (typeof VOTE_OUTCOMES)[number];

const voteCount = z.number().int().nonnegative();

export const assemblyVotingRecordSchema = z.object({
  id: z.string().uuid(),
  motionId: z.string().uuid(),
  outcome: z.enum(VOTE_OUTCOMES),
  votesFor: voteCount,
  votesAgainst: voteCount,
  abstentions: voteCount,
  recordedAt: z.string(),
  publishedAt: z.string().nullable(),
});
export type AssemblyVotingRecord = z.infer<
  typeof assemblyVotingRecordSchema
>;

export const createAssemblyVotingRecordRequestSchema = z.object({
  outcome: z.enum(VOTE_OUTCOMES),
  votesFor: voteCount,
  votesAgainst: voteCount,
  abstentions: voteCount,
  publishedAt: isoDateTime.optional(),
});
export type CreateAssemblyVotingRecordRequest = z.infer<
  typeof createAssemblyVotingRecordRequestSchema
>;

export const assemblyMotionWithRecordsSchema = assemblyMotionSchema.extend({
  votingRecords: z.array(assemblyVotingRecordSchema),
});
export type AssemblyMotionWithRecords = z.infer<
  typeof assemblyMotionWithRecordsSchema
>;

export const assemblyAgendaItemDetailSchema =
  assemblyAgendaItemSchema.extend({
    motions: z.array(assemblyMotionWithRecordsSchema),
  });
export type AssemblyAgendaItemDetail = z.infer<
  typeof assemblyAgendaItemDetailSchema
>;

/** Staff detail: the meeting with its ordered agenda, motions and records. */
export const assemblyMeetingDetailSchema = assemblyMeetingSchema.extend({
  agendaItems: z.array(assemblyAgendaItemDetailSchema),
});
export type AssemblyMeetingDetail = z.infer<
  typeof assemblyMeetingDetailSchema
>;

/**
 * Public projection of a meeting. Only published, completed or archived
 * meetings exist here, and staff bookkeeping (version counters, the internal
 * minutes document id, related-proposal links) is stripped: the minutes are
 * resolved through the documents service's public route instead.
 */
export const publicAssemblyMeetingSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  type: z.enum(ASSEMBLY_MEETING_TYPES),
  startsAt: z.string(),
  location: z.string().nullable(),
  status: z.enum(PUBLIC_ASSEMBLY_MEETING_STATUSES),
  publishedAt: z.string().nullable(),
});
export type PublicAssemblyMeeting = z.infer<
  typeof publicAssemblyMeetingSchema
>;

export const listPublicAssemblyMeetingsResponseSchema = z.object({
  items: z.array(publicAssemblyMeetingSchema),
});
export type ListPublicAssemblyMeetingsResponse = z.infer<
  typeof listPublicAssemblyMeetingsResponseSchema
>;

/** A minutes document already confirmed public by the documents service. */
export const publicAssemblyMinutesSchema = z.object({
  title: z.string(),
  url: z.string(),
});
export type PublicAssemblyMinutes = z.infer<
  typeof publicAssemblyMinutesSchema
>;

/** A voting record whose own published_at has been set by staff. */
export const publicAssemblyVotingRecordSchema = z.object({
  id: z.string().uuid(),
  motionId: z.string().uuid(),
  outcome: z.enum(VOTE_OUTCOMES),
  votesFor: voteCount,
  votesAgainst: voteCount,
  abstentions: voteCount,
  publishedAt: z.string(),
});
export type PublicAssemblyVotingRecord = z.infer<
  typeof publicAssemblyVotingRecordSchema
>;

export const publicAssemblyMotionSchema = z.object({
  id: z.string().uuid(),
  agendaItemId: z.string().uuid(),
  meetingId: z.string().uuid(),
  text: z.string(),
  status: z.enum(ASSEMBLY_MOTION_STATUSES),
  decisionText: z.string().nullable(),
  votingRecords: z.array(publicAssemblyVotingRecordSchema),
});
export type PublicAssemblyMotion = z.infer<
  typeof publicAssemblyMotionSchema
>;

export const publicAssemblyAgendaItemSchema = z.object({
  id: z.string().uuid(),
  meetingId: z.string().uuid(),
  position: z.number().int().positive(),
  title: z.string(),
  description: z.string().nullable(),
  status: z.enum(ASSEMBLY_AGENDA_ITEM_STATUSES),
  motions: z.array(publicAssemblyMotionSchema),
});
export type PublicAssemblyAgendaItem = z.infer<
  typeof publicAssemblyAgendaItemSchema
>;

export const publicAssemblyMeetingDetailSchema =
  publicAssemblyMeetingSchema.extend({
    minutes: publicAssemblyMinutesSchema.nullable(),
    agendaItems: z.array(publicAssemblyAgendaItemSchema),
  });
export type PublicAssemblyMeetingDetail = z.infer<
  typeof publicAssemblyMeetingDetailSchema
>;
