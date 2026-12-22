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
  expectedVersion: z.number().int().positive(),
});
export type UpdateBudgetCycleRequest = z.infer<
  typeof updateBudgetCycleRequestSchema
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
 * validation at the BFF instead of reaching a page.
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
  submittedAt: z.string(),
});
export type PublicProposal = z.infer<typeof publicProposalSchema>;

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
