-- Participation bounded context. The skeleton only owns the transactional
-- outbox; domain tables arrive with their features.

CREATE TABLE outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  last_error text
);
CREATE INDEX outbox_unpublished_idx ON outbox (occurred_at) WHERE published_at IS NULL;

ALTER TABLE outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY outbox_tenant_isolation ON outbox
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- The relay is the service-internal publisher. It may read and mark rows for
-- all tenants; it has no access to any other table.
CREATE POLICY outbox_relay_select ON outbox FOR SELECT TO civitas_relay USING (true);
CREATE POLICY outbox_relay_update ON outbox FOR UPDATE TO civitas_relay USING (true) WITH CHECK (true);
GRANT SELECT, UPDATE ON outbox TO civitas_relay;
