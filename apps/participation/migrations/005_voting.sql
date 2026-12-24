-- Secure voting infrastructure. Ballots are identity-separated: the voter
-- registry proves one person voted once, the ballots hold the choices, and
-- nothing links the two. Public voting stays disabled until a verified voter
-- identity provider exists; these tables are exercised only with the
-- development fixture provider.

-- Approval ballot with a per-cycle limit (default 5).
ALTER TABLE budget_cycles
  ADD COLUMN ballot_limit integer NOT NULL DEFAULT 5,
  ADD CONSTRAINT budget_cycles_ballot_limit_range CHECK (ballot_limit BETWEEN 1 AND 20);

-- One row per subject and cycle: the unique key is the duplicate prevention,
-- enforced under concurrency by the database, not by a read-then-write.
CREATE TABLE voter_registry (
  tenant_id uuid NOT NULL,
  cycle_id uuid NOT NULL,
  subject_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cycle_id, subject_hash),
  CONSTRAINT voter_registry_cycle_tenant_fk
    FOREIGN KEY (cycle_id, tenant_id) REFERENCES budget_cycles (id, tenant_id),
  CONSTRAINT voter_registry_subject_hash_format CHECK (
    subject_hash ~ '^[0-9a-f]{64}$'
  )
);
CREATE INDEX voter_registry_tenant_idx ON voter_registry (tenant_id, cycle_id);

ALTER TABLE voter_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE voter_registry FORCE ROW LEVEL SECURITY;
CREATE POLICY voter_registry_tenant_isolation ON voter_registry
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- Choices are an ordered array of published-proposal ids; membership and
-- uniqueness are validated in the casting transaction.
CREATE TABLE ballots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  cycle_id uuid NOT NULL,
  choices jsonb NOT NULL,
  cast_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ballots_cycle_tenant_fk
    FOREIGN KEY (cycle_id, tenant_id) REFERENCES budget_cycles (id, tenant_id),
  CONSTRAINT ballots_choices_array CHECK (
    jsonb_typeof(choices) = 'array'
    AND jsonb_array_length(choices) BETWEEN 1 AND 20
  )
);
CREATE INDEX ballots_tenant_cycle_idx ON ballots (tenant_id, cycle_id, cast_at, id);

ALTER TABLE ballots ENABLE ROW LEVEL SECURITY;
ALTER TABLE ballots FORCE ROW LEVEL SECURITY;
CREATE POLICY ballots_tenant_isolation ON ballots
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- The voter's receipt: a hash and the cycle only, never the choices and never
-- a link to the ballot. Deleted after the retention window.
CREATE TABLE ballot_receipts (
  receipt_hash text PRIMARY KEY,
  tenant_id uuid NOT NULL,
  cycle_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ballot_receipts_cycle_tenant_fk
    FOREIGN KEY (cycle_id, tenant_id) REFERENCES budget_cycles (id, tenant_id),
  CONSTRAINT ballot_receipts_hash_format CHECK (
    receipt_hash ~ '^[0-9a-f]{64}$'
  )
);
CREATE INDEX ballot_receipts_tenant_created_idx
  ON ballot_receipts (tenant_id, created_at);

ALTER TABLE ballot_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ballot_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY ballot_receipts_tenant_isolation ON ballot_receipts
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- Deterministic aggregate of a cycle's ballots. The latest snapshot is the
-- authoritative tally; a recompute that disagrees with it fails closed.
CREATE TABLE result_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  cycle_id uuid NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT result_snapshots_cycle_tenant_fk
    FOREIGN KEY (cycle_id, tenant_id) REFERENCES budget_cycles (id, tenant_id)
);
CREATE INDEX result_snapshots_tenant_cycle_idx
  ON result_snapshots (tenant_id, cycle_id, created_at DESC, id DESC);

ALTER TABLE result_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE result_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY result_snapshots_tenant_isolation ON result_snapshots
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
