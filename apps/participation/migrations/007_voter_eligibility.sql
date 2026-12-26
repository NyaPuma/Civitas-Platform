-- Per-cycle voter eligibility registry: one row per eligible identifier,
-- stored only as a peppered HMAC of the normalized eligibility key. Raw
-- identifiers (NIFs etc.) are never persisted here.

CREATE TABLE voter_eligibility (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  cycle_id uuid NOT NULL,
  key_hash text NOT NULL,
  batch_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT voter_eligibility_cycle_tenant_fk
    FOREIGN KEY (cycle_id, tenant_id) REFERENCES budget_cycles (id, tenant_id),
  CONSTRAINT voter_eligibility_tenant_cycle_key_unique
    UNIQUE (tenant_id, cycle_id, key_hash),
  CONSTRAINT voter_eligibility_key_hash_format CHECK (
    key_hash ~ '^[0-9a-f]{64}$'
  )
);
CREATE INDEX voter_eligibility_tenant_cycle_batch_idx
  ON voter_eligibility (tenant_id, cycle_id, batch_id, created_at);

ALTER TABLE voter_eligibility ENABLE ROW LEVEL SECURITY;
ALTER TABLE voter_eligibility FORCE ROW LEVEL SECURITY;
CREATE POLICY voter_eligibility_tenant_isolation ON voter_eligibility
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
