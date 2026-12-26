-- Tenant enumeration for the ballot-receipt retention sweep.
--
-- ballot_receipts has FORCE row level security and its owner
-- (civitas_migrator, NOBYPASSRLS) is subject to the tenant policy, so a plain
-- SECURITY DEFINER function owned by the migrator sees no rows from other
-- tenants (verified empirically; `SET row_security = off` errors under
-- FORCE). The narrow exception below is a SELECT policy scoped to the owner
-- role and gated on a transaction-local flag that only the function sets, so
-- neither civitas_app (directly, even when spoofing the flag) nor the migrator
-- outside the function can read across tenants through it. The function
-- returns tenant ids only — never receipt hashes or cycle ids.

CREATE POLICY ballot_receipts_retention_enumeration ON ballot_receipts
  FOR SELECT TO civitas_migrator
  USING (current_setting('app.retention_enumeration', true) = '1');

CREATE FUNCTION participation_retention_tenant_ids(retention_days integer)
RETURNS SETOF uuid
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM set_config('app.retention_enumeration', '1', true);
  RETURN QUERY
    SELECT DISTINCT tenant_id
    FROM ballot_receipts
    WHERE created_at < now() - retention_days * interval '1 day';
END;
$$;

REVOKE ALL ON FUNCTION participation_retention_tenant_ids(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION participation_retention_tenant_ids(integer)
  TO civitas_app;
