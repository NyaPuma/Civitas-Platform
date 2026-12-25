import { z } from "zod";

export const BUDGET_CYCLE_STATUSES = [
  "draft",
  "submission",
  "review",
  "voting",
  "closed",
  "published",
] as const;
export type BudgetCycleStatus = (typeof BUDGET_CYCLE_STATUSES)[number];

export const CYCLE_TRANSITION_ACTIONS = [
  "publish",
  "close_submission",
  "open_voting",
  "close_voting",
  "publish_results",
  "cancel",
] as const;
export type CycleTransitionAction = (typeof CYCLE_TRANSITION_ACTIONS)[number];

/**
 * The cycle state machine. `cancel` closes a cycle from any pre-voting state;
 * everything else follows the documented lifecycle in order.
 */
const CYCLE_TRANSITIONS: Record<
  BudgetCycleStatus,
  Partial<Record<CycleTransitionAction, BudgetCycleStatus>>
> = {
  draft: { publish: "submission", cancel: "closed" },
  submission: { close_submission: "review", cancel: "closed" },
  review: { open_voting: "voting", cancel: "closed" },
  voting: { close_voting: "closed" },
  closed: { publish_results: "published" },
  published: {},
};

export function nextCycleStatus(
  current: BudgetCycleStatus,
  action: CycleTransitionAction,
): BudgetCycleStatus {
  const target = CYCLE_TRANSITIONS[current][action];
  if (!target) {
    throw new Error(`Invalid cycle transition: ${current} cannot ${action}`);
  }
  return target;
}

export interface CycleWindowInput {
  budgetCents: number;
  minProposalCents: number;
  maxProposalCents: number;
  submissionOpensAt: string;
  submissionClosesAt: string;
  reviewClosesAt: string;
  votingOpensAt: string;
  votingClosesAt: string;
}

/**
 * Pure consistency rules shared by the API and the database: the proposal
 * bounds must fit the budget and the dates must be strictly ordered.
 */
export function validateCycleWindow(input: CycleWindowInput): string[] {
  const errors: string[] = [];
  if (input.minProposalCents > input.maxProposalCents) {
    errors.push("minProposalCents must not exceed maxProposalCents");
  }
  if (input.maxProposalCents > input.budgetCents) {
    errors.push("maxProposalCents must not exceed budgetCents");
  }

  const keys = [
    "submissionOpensAt",
    "submissionClosesAt",
    "reviewClosesAt",
    "votingOpensAt",
    "votingClosesAt",
  ] as const;
  const times = {} as Record<(typeof keys)[number], number>;
  let datesValid = true;
  for (const key of keys) {
    const time = Date.parse(input[key]);
    if (Number.isNaN(time)) {
      errors.push(`${key} must be a valid date`);
      datesValid = false;
    }
    times[key] = time;
  }
  if (!datesValid) return errors;

  if (times.submissionOpensAt >= times.submissionClosesAt) {
    errors.push("submissionClosesAt must be after submissionOpensAt");
  }
  if (times.submissionClosesAt > times.reviewClosesAt) {
    errors.push("reviewClosesAt must not be before submissionClosesAt");
  }
  if (times.reviewClosesAt >= times.votingOpensAt) {
    errors.push("votingOpensAt must be after reviewClosesAt");
  }
  if (times.votingOpensAt >= times.votingClosesAt) {
    errors.push("votingClosesAt must be after votingOpensAt");
  }
  return errors;
}

/**
 * Statuses a cycle can have once it is publicly visible. `draft` is staff-only
 * and must never cross the public boundary.
 */
export const PUBLIC_BUDGET_CYCLE_STATUSES = [
  "submission",
  "review",
  "voting",
  "closed",
  "published",
] as const;
export type PublicBudgetCycleStatus =
  (typeof PUBLIC_BUDGET_CYCLE_STATUSES)[number];

/**
 * The citizen-facing projection of a cycle: scheduling and budget only. Staff
 * fields (author, version, timestamps) are never part of it.
 */
export const publicBudgetCycleSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  year: z.number().int(),
  budgetCents: z.number().int().positive(),
  submissionOpensAt: z.string(),
  submissionClosesAt: z.string(),
  votingOpensAt: z.string(),
  votingClosesAt: z.string(),
  status: z.enum(PUBLIC_BUDGET_CYCLE_STATUSES),
});
export type PublicBudgetCycle = z.infer<typeof publicBudgetCycleSchema>;

export const listPublicBudgetCyclesResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicBudgetCycleSchema),
});
export type ListPublicBudgetCyclesResponse = z.infer<
  typeof listPublicBudgetCyclesResponseSchema
>;

const isoDateTime = z.string().datetime();

/** Approval ballot: the voter may approve at most this many proposals. */
export const DEFAULT_BALLOT_LIMIT = 5;
export const MAX_BALLOT_LIMIT = 20;

export const budgetCycleSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  year: z.number().int(),
  budgetCents: z.number().int().positive(),
  minProposalCents: z.number().int().positive(),
  maxProposalCents: z.number().int().positive(),
  submissionOpensAt: z.string(),
  submissionClosesAt: z.string(),
  reviewClosesAt: z.string(),
  votingOpensAt: z.string(),
  votingClosesAt: z.string(),
  ballotLimit: z.number().int().min(1).max(MAX_BALLOT_LIMIT),
  status: z.enum(BUDGET_CYCLE_STATUSES),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BudgetCycle = z.infer<typeof budgetCycleSchema>;

export const createBudgetCycleRequestSchema = z
  .object({
    name: z.string().trim().min(3).max(200),
    description: z.string().trim().max(20_000).optional(),
    year: z.number().int().min(2000).max(2100),
    budgetCents: z.number().int().positive(),
    minProposalCents: z.number().int().positive(),
    maxProposalCents: z.number().int().positive(),
    submissionOpensAt: isoDateTime,
    submissionClosesAt: isoDateTime,
    reviewClosesAt: isoDateTime,
    votingOpensAt: isoDateTime,
    votingClosesAt: isoDateTime,
    ballotLimit: z.number().int().min(1).max(MAX_BALLOT_LIMIT).optional(),
  })
  .superRefine((value, ctx) => {
    for (const message of validateCycleWindow(value)) {
      ctx.addIssue({ code: "custom", message });
    }
  });
export type CreateBudgetCycleRequest = z.infer<
  typeof createBudgetCycleRequestSchema
>;

export const updateBudgetCycleRequestSchema = z.object({
  name: z.string().trim().min(3).max(200).optional(),
  description: z.string().trim().max(20_000).optional(),
  year: z.number().int().min(2000).max(2100).optional(),
  budgetCents: z.number().int().positive().optional(),
  minProposalCents: z.number().int().positive().optional(),
  maxProposalCents: z.number().int().positive().optional(),
  submissionOpensAt: isoDateTime.optional(),
  submissionClosesAt: isoDateTime.optional(),
  reviewClosesAt: isoDateTime.optional(),
  votingOpensAt: isoDateTime.optional(),
  votingClosesAt: isoDateTime.optional(),
  ballotLimit: z.number().int().min(1).max(MAX_BALLOT_LIMIT).optional(),
  expectedVersion: z.number().int().positive(),
});
export type UpdateBudgetCycleRequest = z.infer<
  typeof updateBudgetCycleRequestSchema
>;

export const listBudgetCyclesResponseSchema = z.object({
  items: z.array(budgetCycleSchema),
});
export type ListBudgetCyclesResponse = z.infer<
  typeof listBudgetCyclesResponseSchema
>;

export const PROPOSAL_CATEGORIES = [
  "mobility",
  "environment",
  "education",
  "culture",
  "social",
  "urbanism",
  "health",
  "other",
] as const;
export type ProposalCategory = (typeof PROPOSAL_CATEGORIES)[number];

/**
 * Proposal lifecycle: staff triage moves a submission through review to a
 * final decision; only `published` crosses the public boundary.
 */
export const PROPOSAL_STATUSES = [
  "submitted",
  "under_review",
  "needs_info",
  "approved",
  "rejected",
  "published",
] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/**
 * Staff status graph: triage starts at `under_review`, information may be
 * requested and resumed, a decision is final, and only an approved proposal
 * can be published. `rejected` and `published` are terminal.
 */
export const PROPOSAL_TRANSITIONS: Record<
  ProposalStatus,
  readonly ProposalStatus[]
> = {
  submitted: ["under_review"],
  under_review: ["needs_info", "approved", "rejected"],
  needs_info: ["under_review"],
  approved: ["published"],
  rejected: [],
  published: [],
};

export function canTransitionProposal(
  from: ProposalStatus,
  to: ProposalStatus,
): boolean {
  return PROPOSAL_TRANSITIONS[from].includes(to);
}

export function nextProposalStatus(
  from: ProposalStatus,
  to: ProposalStatus,
): ProposalStatus {
  if (!canTransitionProposal(from, to)) {
    throw new Error(`Invalid proposal transition: ${from} cannot become ${to}`);
  }
  return to;
}

/** Optional map point for a proposal; the pair is validated together. */
export const proposalGeometrySchema = z.object({
  lon: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
});
export type ProposalGeometry = z.infer<typeof proposalGeometrySchema>;

/** Staff projection: everything the management board needs, no join data. */
export const proposalSchema = z.object({
  id: z.string().uuid(),
  cycleId: z.string().uuid(),
  reference: z.string().min(1),
  title: z.string(),
  description: z.string(),
  category: z.enum(PROPOSAL_CATEGORIES),
  estimatedCostCents: z.number().int().positive().nullable(),
  geometry: proposalGeometrySchema.nullable(),
  status: z.enum(PROPOSAL_STATUSES),
  version: z.number().int().positive(),
  submittedAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Proposal = z.infer<typeof proposalSchema>;

/**
 * Citizen-facing projection. Only `published` proposals are ever served, so
 * the status is pinned to the one public value: a leaked draft fails
 * validation at the BFF instead of reaching a page. `revised` is true when
 * staff have superseded the citizen's original text (the original stays in
 * the staff-only revision history).
 */
export const publicProposalSchema = z.object({
  id: z.string().uuid(),
  cycleId: z.string().uuid(),
  reference: z.string().min(1),
  title: z.string(),
  description: z.string(),
  category: z.enum(PROPOSAL_CATEGORIES),
  estimatedCostCents: z.number().int().positive().nullable(),
  geometry: proposalGeometrySchema.nullable(),
  status: z.literal("published"),
  revised: z.boolean(),
  submittedAt: z.string(),
});
export type PublicProposal = z.infer<typeof publicProposalSchema>;

/** Staff projection: the proposal plus its evaluation summary. */
export const staffProposalSchema = proposalSchema.extend({
  revised: z.boolean(),
  assessmentCount: z.number().int().nonnegative(),
});
export type StaffProposal = z.infer<typeof staffProposalSchema>;

export const listStaffProposalsResponseSchema = z.object({
  items: z.array(staffProposalSchema),
});
export type ListStaffProposalsResponse = z.infer<
  typeof listStaffProposalsResponseSchema
>;

export const ASSESSMENT_FEASIBILITIES = [
  "feasible",
  "conditional",
  "infeasible",
] as const;
export type AssessmentFeasibility =
  (typeof ASSESSMENT_FEASIBILITIES)[number];

export const ASSESSMENT_ELIGIBILITIES = ["eligible", "ineligible"] as const;
export type AssessmentEligibility =
  (typeof ASSESSMENT_ELIGIBILITIES)[number];

/** The assessor's recommendation; the status route makes the official move. */
export const ASSESSMENT_DECISIONS = [
  "approve",
  "reject",
  "request_info",
] as const;
export type AssessmentDecision = (typeof ASSESSMENT_DECISIONS)[number];

export const createProposalAssessmentRequestSchema = z.object({
  feasibility: z.enum(ASSESSMENT_FEASIBILITIES),
  eligibility: z.enum(ASSESSMENT_ELIGIBILITIES),
  estimatedCostCents: z.number().int().positive().optional(),
  internalNotes: z.string().trim().max(10_000).optional(),
  decision: z.enum(ASSESSMENT_DECISIONS),
});
export type CreateProposalAssessmentRequest = z.infer<
  typeof createProposalAssessmentRequestSchema
>;

export const proposalAssessmentSchema = z.object({
  id: z.string().uuid(),
  proposalId: z.string().uuid(),
  feasibility: z.enum(ASSESSMENT_FEASIBILITIES),
  eligibility: z.enum(ASSESSMENT_ELIGIBILITIES),
  estimatedCostCents: z.number().int().positive().nullable(),
  internalNotes: z.string().nullable(),
  decision: z.enum(ASSESSMENT_DECISIONS),
  assessorId: z.string().uuid(),
  createdAt: z.string(),
});
export type ProposalAssessment = z.infer<typeof proposalAssessmentSchema>;

/** One superseded state; the proposal row always holds the latest text. */
export const proposalRevisionSchema = z.object({
  id: z.string().uuid(),
  proposalId: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  category: z.enum(PROPOSAL_CATEGORIES),
  estimatedCostCents: z.number().int().positive().nullable(),
  editorId: z.string().uuid(),
  reason: z.string(),
  createdAt: z.string(),
});
export type ProposalRevision = z.infer<typeof proposalRevisionSchema>;

export const proposalDocumentSchema = z.object({
  documentId: z.string().uuid(),
  linkedBy: z.string().uuid(),
  linkedAt: z.string(),
});
export type ProposalDocument = z.infer<typeof proposalDocumentSchema>;

export const staffProposalDetailSchema = staffProposalSchema.extend({
  assessments: z.array(proposalAssessmentSchema),
  revisions: z.array(proposalRevisionSchema),
  documents: z.array(proposalDocumentSchema),
});
export type StaffProposalDetail = z.infer<typeof staffProposalDetailSchema>;

export const updateProposalStatusRequestSchema = z.object({
  status: z.enum(PROPOSAL_STATUSES),
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().min(3).max(2_000),
});
export type UpdateProposalStatusRequest = z.infer<
  typeof updateProposalStatusRequestSchema
>;

export const editProposalRequestSchema = z.object({
  title: z.string().trim().min(5).max(200).optional(),
  description: z.string().trim().min(20).max(10_000).optional(),
  category: z.enum(PROPOSAL_CATEGORIES).optional(),
  estimatedCostCents: z.number().int().positive().nullable().optional(),
  reason: z.string().trim().min(3).max(2_000),
  expectedVersion: z.number().int().positive(),
});
export type EditProposalRequest = z.infer<typeof editProposalRequestSchema>;

export const linkProposalDocumentRequestSchema = z.object({
  documentId: z.string().uuid(),
});
export type LinkProposalDocumentRequest = z.infer<
  typeof linkProposalDocumentRequestSchema
>;

export const listProposalDocumentsResponseSchema = z.object({
  items: z.array(proposalDocumentSchema),
});
export type ListProposalDocumentsResponse = z.infer<
  typeof listProposalDocumentsResponseSchema
>;

/**
 * Anonymous submission. No personal data is accepted: the free text is the
 * citizen's own proposal and the `honeypot` field is invisible to people (a
 * filled value means a bot and is silently dropped).
 */
export const createPublicProposalRequestSchema = z.object({
  cycleId: z.string().uuid(),
  title: z.string().trim().min(5).max(200),
  description: z.string().trim().min(20).max(10_000),
  category: z.enum(PROPOSAL_CATEGORIES),
  geometry: proposalGeometrySchema.optional(),
  honeypot: z.string().max(200).optional(),
});
export type CreatePublicProposalRequest = z.infer<
  typeof createPublicProposalRequestSchema
>;

/** Receipt for a submission; the proposal itself stays staff-only. */
export const publicProposalConfirmationSchema = z.object({
  reference: z.string().min(1),
});
export type PublicProposalConfirmation = z.infer<
  typeof publicProposalConfirmationSchema
>;

export const listPublicProposalsResponseSchema = z.object({
  items: z.array(publicProposalSchema),
});
export type ListPublicProposalsResponse = z.infer<
  typeof listPublicProposalsResponseSchema
>;

/**
 * Server-derived voting availability. The browser never reads environment
 * configuration: `votingEnabled` is true only when a voter identity provider
 * is configured and the cycle is in its voting phase. `identityMode` says
 * which provider that is (`none` when no provider is configured), so the UI
 * can render the right sign-in affordance without reading configuration.
 */
export const votingStateSchema = z.object({
  cycleId: z.string().uuid(),
  status: z.enum(PUBLIC_BUDGET_CYCLE_STATUSES),
  votingEnabled: z.boolean(),
  identityMode: z.enum(["oidc", "fixture", "none"]),
  ballotLimit: z.number().int().min(1).max(MAX_BALLOT_LIMIT),
  votingOpensAt: z.string(),
  votingClosesAt: z.string(),
});
export type VotingState = z.infer<typeof votingStateSchema>;

export const voterAssertionRequestSchema = z.object({
  assertion: z.string().trim().min(1).max(4_000),
  /** Disambiguates when more than one cycle is open for voting. */
  cycleId: z.string().uuid().optional(),
});
export type VoterAssertionRequest = z.infer<typeof voterAssertionRequestSchema>;

/** Single-use, short-lived proof that the assertion was verified. */
export const voterAssertionResponseSchema = z.object({
  nonce: z.string().min(16).max(200),
  expiresAt: z.string(),
});
export type VoterAssertionResponse = z.infer<
  typeof voterAssertionResponseSchema
>;

export const castBallotRequestSchema = z.object({
  nonce: z.string().min(16).max(200),
  choices: z.array(z.string().uuid()).min(1).max(MAX_BALLOT_LIMIT),
});
export type CastBallotRequest = z.infer<typeof castBallotRequestSchema>;

/** The receipt is the voter's only proof; it is returned exactly once. */
export const castBallotResponseSchema = z.object({
  receiptHash: z.string().regex(/^[0-9a-f]{64}$/),
  castAt: z.string(),
});
export type CastBallotResponse = z.infer<typeof castBallotResponseSchema>;

/**
 * Staff roll loading. Identifiers cross the boundary only in this request:
 * the service normalizes and HMAC-hashes them server-side, so neither the
 * response nor any stored row ever carries a raw identifier.
 */
export const importEligibilityRequestSchema = z.object({
  identifiers: z.array(z.string().min(1).max(200)).min(1).max(5000),
});
export type ImportEligibilityRequest = z.infer<
  typeof importEligibilityRequestSchema
>;

export const importEligibilityResponseSchema = z.object({
  batchId: z.string().uuid(),
  inserted: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
});
export type ImportEligibilityResponse = z.infer<
  typeof importEligibilityResponseSchema
>;

/** Counts per import batch only; hashes and identifiers never cross back. */
export const eligibilitySummarySchema = z.object({
  total: z.number().int().nonnegative(),
  batches: z.array(
    z.object({
      batchId: z.string().uuid(),
      count: z.number().int().nonnegative(),
      createdAt: z.string(),
    }),
  ),
});
export type EligibilitySummary = z.infer<typeof eligibilitySummarySchema>;

export const resultTallyEntrySchema = z.object({
  proposalId: z.string().uuid(),
  votes: z.number().int().nonnegative(),
});
export type ResultTallyEntry = z.infer<typeof resultTallyEntrySchema>;

/** One eligible proposal as it enters the allocation, before any decision. */
export interface AllocationCandidate {
  proposalId: string;
  reference: string;
  /** Effective cost in cents; null when no cost is known — never selected. */
  estimatedCostCents: number | null;
  votes: number;
  submittedAt: string;
}

export interface BudgetAllocation<
  T extends AllocationCandidate = AllocationCandidate,
> {
  selected: T[];
  unselected: T[];
  totalCents: number;
  ordered: T[];
}

function allocationCost(candidate: AllocationCandidate): number {
  return candidate.estimatedCostCents ?? Number.POSITIVE_INFINITY;
}

/**
 * The deterministic selection rule, implemented once here and executed
 * server-side only: most votes first, then lowest cost, earliest submission
 * and public reference. Selection is greedy — a proposal that does not fit
 * the remaining budget is skipped and cheaper later ones may still be
 * funded — and the total never exceeds the budget. Money is integer cents.
 */
export function allocateBudget<T extends AllocationCandidate>(
  proposals: readonly T[],
  budgetCents: number,
): BudgetAllocation<T> {
  if (!Number.isInteger(budgetCents) || budgetCents < 0) {
    throw new Error("budgetCents must be a nonnegative integer");
  }
  const ordered = [...proposals].sort(
    (left, right) =>
      right.votes - left.votes ||
      allocationCost(left) - allocationCost(right) ||
      Date.parse(left.submittedAt) - Date.parse(right.submittedAt) ||
      left.reference.localeCompare(right.reference) ||
      left.proposalId.localeCompare(right.proposalId),
  );
  const selected: T[] = [];
  const unselected: T[] = [];
  let remainingCents = budgetCents;
  let totalCents = 0;
  for (const candidate of ordered) {
    const cost = candidate.estimatedCostCents;
    if (cost !== null && cost >= 0 && cost <= remainingCents) {
      selected.push(candidate);
      remainingCents -= cost;
      totalCents += cost;
    } else {
      unselected.push(candidate);
    }
  }
  return { selected, unselected, totalCents, ordered };
}

export const computeResultsRequestSchema = z.object({
  expectedVersion: z.number().int().positive(),
});
export type ComputeResultsRequest = z.infer<
  typeof computeResultsRequestSchema
>;

export const publishResultsRequestSchema = z.object({
  expectedVersion: z.number().int().positive(),
});
export type PublishResultsRequest = z.infer<
  typeof publishResultsRequestSchema
>;

/** One eligible proposal in a stored snapshot, in allocation order. */
export const resultAllocationEntrySchema = z.object({
  proposalId: z.string().uuid(),
  reference: z.string().min(1),
  title: z.string(),
  votes: z.number().int().nonnegative(),
  estimatedCostCents: z.number().int().positive().nullable(),
  selected: z.boolean(),
});
export type ResultAllocationEntry = z.infer<
  typeof resultAllocationEntrySchema
>;

/**
 * Deterministic aggregate over the ballots of a cycle plus the allocation
 * they produced. The stored payload is authoritative once published: a
 * recomputation that does not reproduce it exactly fails closed. It
 * contains no voter, no ballot and no choice list.
 */
export const resultSnapshotSchema = z.object({
  cycleId: z.string().uuid(),
  ballotCount: z.number().int().nonnegative(),
  tally: z.array(resultTallyEntrySchema),
  budgetCents: z.number().int().positive(),
  totalCents: z.number().int().nonnegative(),
  allocation: z.array(resultAllocationEntrySchema),
  createdAt: z.string(),
});
export type ResultSnapshot = z.infer<typeof resultSnapshotSchema>;

/**
 * Citizen-facing projection of a published snapshot. Internal fields (tally
 * bookkeeping, snapshot creation time) and ballot-level data never cross
 * this boundary; only the published allocation is visible.
 */
export const publicResultSnapshotSchema = z.object({
  cycleId: z.string().uuid(),
  ballotCount: z.number().int().nonnegative(),
  budgetCents: z.number().int().positive(),
  totalCents: z.number().int().nonnegative(),
  allocation: z.array(resultAllocationEntrySchema),
  publishedAt: z.string(),
});
export type PublicResultSnapshot = z.infer<
  typeof publicResultSnapshotSchema
>;
