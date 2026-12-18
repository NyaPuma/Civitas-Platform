-- Administrative changes to tenant memberships are audited.
CREATE TABLE membership_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL,
  target_user_id uuid NOT NULL,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT membership_audit_action_valid CHECK (action IN ('invited', 'role_changed', 'removed'))
);
CREATE INDEX membership_audit_tenant_idx ON membership_audit (tenant_id, created_at DESC);
