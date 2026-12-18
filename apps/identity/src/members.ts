import type { Pool, PoolClient } from "@civitas/db";
import type {
  AccessTokenClaims,
  InviteMemberRequest,
  Member,
  UpdateMemberRoleRequest,
} from "@civitas/contracts";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  hashPassword,
} from "@civitas/service-kit";

interface MemberRow {
  user_id: string;
  email: string;
  display_name: string;
  status: "active" | "disabled";
  role: Member["role"];
  created_at: Date;
}

function mapMember(row: MemberRow): Member {
  return {
    userId: row.user_id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    createdAt: row.created_at.toISOString(),
  };
}

const MEMBER_SELECT = `SELECT m.user_id, u.email, u.display_name, u.status,
                              m.role, m.created_at
                       FROM memberships m
                       JOIN users u ON u.id = m.user_id`;

/** Privileged operations re-check the actor's live role, not just the token. */
export async function requireTenantAdmin(
  pool: Pool,
  claims: AccessTokenClaims,
): Promise<void> {
  const result = await pool.query<{ role: string }>(
    "SELECT role FROM memberships WHERE tenant_id = $1 AND user_id = $2",
    [claims.tid, claims.sub],
  );
  if (result.rows[0]?.role !== "tenant_admin") {
    throw new ForbiddenError("Tenant administrator required");
  }
}

export async function listMembers(
  pool: Pool,
  tenantId: string,
): Promise<Member[]> {
  const result = await pool.query<MemberRow>(
    `${MEMBER_SELECT} WHERE m.tenant_id = $1 ORDER BY m.created_at ASC`,
    [tenantId],
  );
  return result.rows.map(mapMember);
}

async function loadMember(
  client: PoolClient,
  tenantId: string,
  userId: string,
): Promise<Member> {
  const result = await client.query<MemberRow>(
    `${MEMBER_SELECT} WHERE m.tenant_id = $1 AND m.user_id = $2`,
    [tenantId, userId],
  );
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Member not found");
  return mapMember(row);
}

async function adminCount(
  client: PoolClient,
  tenantId: string,
): Promise<number> {
  const result = await client.query<{ count: string }>(
    "SELECT count(*)::text AS count FROM memberships WHERE tenant_id = $1 AND role = 'tenant_admin'",
    [tenantId],
  );
  return Number(result.rows[0]?.count ?? "0");
}

export async function inviteMember(
  pool: Pool,
  claims: AccessTokenClaims,
  input: InviteMemberRequest,
): Promise<Member> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const email = input.email.trim().toLowerCase();
    const existing = await client.query<{ id: string }>(
      "SELECT id FROM users WHERE email = $1",
      [email],
    );
    let userId = existing.rows[0]?.id;
    if (!userId) {
      if (!input.password) {
        throw new BadRequestError("A password is required for a new account");
      }
      const created = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, display_name)
         VALUES ($1, $2, $3) RETURNING id`,
        [email, await hashPassword(input.password), input.displayName ?? email],
      );
      userId = created.rows[0]?.id;
      if (!userId) throw new Error("User insert returned no row");
    }
    const membership = await client.query(
      `INSERT INTO memberships (tenant_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, user_id) DO NOTHING
       RETURNING tenant_id`,
      [claims.tid, userId, input.role],
    );
    if (membership.rowCount === 0) {
      throw new ConflictError("User is already a member of this tenant");
    }
    await client.query(
      `INSERT INTO membership_audit
         (tenant_id, actor_user_id, target_user_id, action, details)
       VALUES ($1, $2, $3, 'invited', $4)`,
      [claims.tid, claims.sub, userId, { role: input.role }],
    );
    const member = await loadMember(client, claims.tid, userId);
    await client.query("COMMIT");
    return member;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function changeMemberRole(
  pool: Pool,
  claims: AccessTokenClaims,
  targetUserId: string,
  input: UpdateMemberRoleRequest,
): Promise<Member> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const target = await client.query<{ role: string }>(
      "SELECT role FROM memberships WHERE tenant_id = $1 AND user_id = $2 FOR UPDATE",
      [claims.tid, targetUserId],
    );
    const currentRole = target.rows[0]?.role;
    if (!currentRole) throw new NotFoundError("Member not found");
    if (targetUserId === claims.sub) {
      throw new ConflictError("You cannot change your own role");
    }
    if (
      currentRole === "tenant_admin" &&
      input.role !== "tenant_admin" &&
      (await adminCount(client, claims.tid)) <= 1
    ) {
      throw new ConflictError("Tenant must keep at least one administrator");
    }
    await client.query(
      "UPDATE memberships SET role = $3 WHERE tenant_id = $1 AND user_id = $2",
      [claims.tid, targetUserId, input.role],
    );
    await client.query(
      `INSERT INTO membership_audit
         (tenant_id, actor_user_id, target_user_id, action, details)
       VALUES ($1, $2, $3, 'role_changed', $4)`,
      [
        claims.tid,
        claims.sub,
        targetUserId,
        { from: currentRole, to: input.role },
      ],
    );
    const member = await loadMember(client, claims.tid, targetUserId);
    await client.query("COMMIT");
    return member;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function removeMember(
  pool: Pool,
  claims: AccessTokenClaims,
  targetUserId: string,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const target = await client.query<{ role: string }>(
      "SELECT role FROM memberships WHERE tenant_id = $1 AND user_id = $2 FOR UPDATE",
      [claims.tid, targetUserId],
    );
    const currentRole = target.rows[0]?.role;
    if (!currentRole) throw new NotFoundError("Member not found");
    if (targetUserId === claims.sub) {
      throw new ConflictError("You cannot remove your own membership");
    }
    if (
      currentRole === "tenant_admin" &&
      (await adminCount(client, claims.tid)) <= 1
    ) {
      throw new ConflictError("Tenant must keep at least one administrator");
    }
    await client.query(
      "DELETE FROM memberships WHERE tenant_id = $1 AND user_id = $2",
      [claims.tid, targetUserId],
    );
    await client.query(
      `INSERT INTO membership_audit
         (tenant_id, actor_user_id, target_user_id, action, details)
       VALUES ($1, $2, $3, 'removed', $4)`,
      [claims.tid, claims.sub, targetUserId, { role: currentRole }],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
