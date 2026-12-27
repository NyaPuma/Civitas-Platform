import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CloseJobPostingRequest,
  CreateJobPostingRequest,
  JobEmploymentType,
  JobPosting,
  JobStatus,
  PublicJobPosting,
  PublishJobPostingRequest,
  UpdateJobPostingRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

const COLUMNS = `id, title, department, description, requirements, location,
                  employment_type, status, publish_at, application_deadline,
                  version, created_at, updated_at`;

interface JobPostingRow {
  id: string;
  title: string;
  department: string;
  description: string;
  requirements: string | null;
  location: string | null;
  employment_type: JobEmploymentType;
  status: JobStatus;
  publish_at: Date | null;
  application_deadline: Date;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapJob(row: JobPostingRow): JobPosting {
  return {
    id: row.id,
    title: row.title,
    department: row.department,
    description: row.description,
    requirements: row.requirements,
    location: row.location,
    employmentType: row.employment_type,
    status: row.status,
    publishAt: row.publish_at ? row.publish_at.toISOString() : null,
    applicationDeadline: row.application_deadline.toISOString(),
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function listJobPostings(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<JobPosting>> {
  return withTenantTransaction(pool, tenantScope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM job_postings
                 WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${COLUMNS} FROM job_postings
                WHERE tenant_id = $1
                ORDER BY created_at DESC, id DESC`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapJob,
    }),
  );
}

export async function getJobPosting(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<JobPosting> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<JobPostingRow>(
      `SELECT ${COLUMNS} FROM job_postings
       WHERE id = $1 AND tenant_id = $2`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Job posting not found");
    return mapJob(row);
  });
}

export async function createJobPosting(
  pool: Pool,
  context: TenantContext,
  input: CreateJobPostingRequest,
): Promise<JobPosting> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<JobPostingRow>(
      `INSERT INTO job_postings
         (tenant_id, title, department, description, requirements, location,
          employment_type, application_deadline, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9)
       RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.title,
        input.department,
        input.description,
        input.requirements ?? null,
        input.location ?? null,
        input.employmentType,
        input.applicationDeadline,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Job posting insert returned no row");
    return mapJob(row);
  });
}

export async function updateJobPosting(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateJobPostingRequest,
): Promise<JobPosting> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      version: number;
      status: JobStatus;
    }>(
      `SELECT version, status FROM job_postings
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Job posting not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Job posting was modified by another request");
    }
    if (current.status !== "draft") {
      throw new ConflictError("Only draft job postings can be edited");
    }

    const sets: string[] = [];
    const values: unknown[] = [id, context.tenantId];
    const fieldMap: Array<[keyof UpdateJobPostingRequest, string]> = [
      ["title", "title"],
      ["department", "department"],
      ["description", "description"],
      ["requirements", "requirements"],
      ["location", "location"],
      ["employmentType", "employment_type"],
      ["applicationDeadline", "application_deadline"],
    ];
    for (const [inputKey, column] of fieldMap) {
      const value = input[inputKey];
      if (value !== undefined) {
        sets.push(`${column} = $${values.length + 1}`);
        values.push(value);
      }
    }
    if (sets.length === 0) {
      throw new ConflictError("No changes provided");
    }
    sets.push(`version = version + 1`);
    sets.push(`updated_at = now()`);

    const result = await client.query<JobPostingRow>(
      `UPDATE job_postings
       SET ${sets.join(", ")}
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      values,
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Job posting was modified by another request");
    return mapJob(row);
  });
}

export async function publishJobPosting(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: PublishJobPostingRequest,
): Promise<JobPosting> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      version: number;
      status: JobStatus;
    }>(
      `SELECT version, status FROM job_postings
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Job posting not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Job posting was modified by another request");
    }
    if (current.status !== "draft") {
      throw new ConflictError("Only draft job postings can be published");
    }

    const result = await client.query<JobPostingRow>(
      `UPDATE job_postings
       SET status = 'published', publish_at = now(), version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Job posting was modified by another request");
    return mapJob(row);
  });
}

export async function closeJobPosting(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: CloseJobPostingRequest,
): Promise<JobPosting> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      version: number;
      status: JobStatus;
    }>(
      `SELECT version, status FROM job_postings
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Job posting not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Job posting was modified by another request");
    }
    if (current.status !== "published") {
      throw new ConflictError("Only published job postings can be closed");
    }

    const result = await client.query<JobPostingRow>(
      `UPDATE job_postings
       SET status = 'closed', version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Job posting was modified by another request");
    return mapJob(row);
  });
}

/**
 * Public read path: no credential. The tenant is resolved from the host by
 * the caller; only published jobs whose application deadline has not passed
 * are returned.
 */
export async function listPublicJobPostings(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicJobPosting>> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery<
        {
          id: string;
          title: string;
          department: string;
          description: string;
          requirements: string | null;
          location: string | null;
          employment_type: JobEmploymentType;
          application_deadline: Date;
        },
        PublicJobPosting
      >(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM job_postings
                   WHERE tenant_id = $1
                     AND status = 'published'
                     AND application_deadline > now()`,
        countParams: [tenantId],
        dataSql: `SELECT id, title, department, description, requirements, location,
                         employment_type, application_deadline
                  FROM job_postings
                  WHERE tenant_id = $1
                    AND status = 'published'
                    AND application_deadline > now()
                  ORDER BY publish_at DESC, id`,
        dataParams: [tenantId],
        params,
        mapRow: (row) => ({
          id: row.id,
          title: row.title,
          department: row.department,
          description: row.description,
          requirements: row.requirements,
          location: row.location,
          employmentType: row.employment_type,
          applicationDeadline: row.application_deadline.toISOString(),
        }),
      }),
  );
}

export async function getPublicJobPosting(
  pool: Pool,
  tenantId: string,
  id: string,
): Promise<PublicJobPosting> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<{
        id: string;
        title: string;
        department: string;
        description: string;
        requirements: string | null;
        location: string | null;
        employment_type: JobEmploymentType;
        application_deadline: Date;
      }>(
        `SELECT id, title, department, description, requirements, location,
                employment_type, application_deadline
         FROM job_postings
         WHERE id = $1
           AND tenant_id = $2
           AND status = 'published'
           AND application_deadline > now()`,
        [id, tenantId],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("Job posting not found");
      return {
        id: row.id,
        title: row.title,
        department: row.department,
        description: row.description,
        requirements: row.requirements,
        location: row.location,
        employmentType: row.employment_type,
        applicationDeadline: row.application_deadline.toISOString(),
      };
    },
  );
}
