import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type {
  CreatePublicProposalRequest,
  ProposalCategory,
  ProposalStatus,
  PublicProposal,
} from "@civitas/contracts";
import { ConflictError, NotFoundError } from "@civitas/service-kit";
import { buildParticipationEvent, insertParticipationEvent } from "./events.ts";

const PUBLIC_COLUMNS = `id, cycle_id, reference, title, description, category,
                        estimated_cost_cents, geometry_lon, geometry_lat,
                        status, submitted_at,
                        EXISTS (SELECT 1 FROM proposal_revisions r
                                WHERE r.proposal_id = proposals.id) AS revised`;

interface ProposalRow {
  id: string;
  cycle_id: string;
  reference: string;
  title: string;
  description: string;
  category: ProposalCategory;
  estimated_cost_cents: string | null;
  geometry_lon: number | null;
  geometry_lat: number | null;
  status: ProposalStatus;
  submitted_at: Date;
  revised: boolean;
}

function geometryOf(
  row: Pick<ProposalRow, "geometry_lon" | "geometry_lat">,
): PublicProposal["geometry"] {
  return row.geometry_lon === null || row.geometry_lat === null
    ? null
    : { lon: row.geometry_lon, lat: row.geometry_lat };
}

function mapPublicProposal(row: ProposalRow): PublicProposal {
  return {
    id: row.id,
    cycleId: row.cycle_id,
    reference: row.reference,
    title: row.title,
    description: row.description,
    category: row.category,
    estimatedCostCents:
      row.estimated_cost_cents === null
        ? null
        : Number(row.estimated_cost_cents),
    geometry: geometryOf(row),
    status: "published",
    revised: row.revised,
    submittedAt: row.submitted_at.toISOString(),
  };
}

interface CycleRow {
  year: number;
  status: string;
}

/**
 * Anonymous submission. The tenant comes from the verified host (never the
 * body), the cycle must belong to that tenant and be open for proposals, and
 * the row is written under the system actor because the citizen has no
 * identity. The reference is drawn from a per-tenant counter in the same
 * transaction, so a burst can never reuse a number.
 */
export async function createPublicProposal(
  pool: Pool,
  tenantId: string,
  input: CreatePublicProposalRequest,
  correlationId: string,
): Promise<{ reference: string }> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const cycleResult = await client.query<CycleRow>(
        `SELECT id, year, status FROM budget_cycles
         WHERE id = $1 AND tenant_id = $2
         FOR SHARE`,
        [input.cycleId, tenantId],
      );
      const cycle = cycleResult.rows[0];
      if (!cycle) throw new NotFoundError("Budget cycle not found");
      if (cycle.status !== "submission") {
        throw new ConflictError("The budget cycle is not accepting proposals");
      }

      const counter = await client.query<{ last_sequence: number }>(
        `INSERT INTO proposal_counters (tenant_id, last_sequence)
         VALUES ($1, 1)
         ON CONFLICT (tenant_id) DO UPDATE
           SET last_sequence = proposal_counters.last_sequence + 1
         RETURNING last_sequence`,
        [tenantId],
      );
      const sequence = counter.rows[0]?.last_sequence;
      if (sequence === undefined) {
        throw new Error("Proposal counter returned no row");
      }
      const reference = `PB-${cycle.year}-${sequence}`;

      const inserted = await client.query<{ id: string; reference: string }>(
        `INSERT INTO proposals
           (tenant_id, cycle_id, reference, title, description, category,
            geometry_lon, geometry_lat, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, reference`,
        [
          tenantId,
          input.cycleId,
          reference,
          input.title,
          input.description,
          input.category,
          input.geometry?.lon ?? null,
          input.geometry?.lat ?? null,
          SYSTEM_ACTOR_ID,
        ],
      );
      const row = inserted.rows[0];
      if (!row) throw new Error("Proposal insert returned no row");

      // Staff hint only: the event carries no citizen text and no location.
      await insertParticipationEvent(
        client,
        buildParticipationEvent({
          eventType: "participation.proposal.submitted",
          tenantId,
          actorId: SYSTEM_ACTOR_ID,
          aggregateType: "proposal",
          aggregateId: row.id,
          correlationId,
          data: {
            proposalId: row.id,
            reference: row.reference,
            cycleId: input.cycleId,
          },
        }),
      );
      return { reference: row.reference };
    },
  );
}

/**
 * Public list: published proposals for the host tenant only. The optional
 * cycle filter is validated by the route and applied in SQL.
 */
export async function listPublicProposals(
  pool: Pool,
  tenantId: string,
  cycleId?: string,
): Promise<PublicProposal[]> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<ProposalRow>(
        `SELECT ${PUBLIC_COLUMNS} FROM proposals
         WHERE tenant_id = $1 AND status = 'published'
           AND ($2::uuid IS NULL OR cycle_id = $2)
         ORDER BY submitted_at DESC, id DESC
         LIMIT 100`,
        [tenantId, cycleId ?? null],
      );
      return result.rows.map(mapPublicProposal);
    },
  );
}

/** Public detail: another tenant's proposal, a draft or a rejected one 404s. */
export async function getPublicProposal(
  pool: Pool,
  tenantId: string,
  id: string,
): Promise<PublicProposal> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<ProposalRow>(
        `SELECT ${PUBLIC_COLUMNS} FROM proposals
         WHERE id = $1 AND tenant_id = $2 AND status = 'published'`,
        [id, tenantId],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("Proposal not found");
      return mapPublicProposal(row);
    },
  );
}
