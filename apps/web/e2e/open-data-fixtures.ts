import pg from "pg";

/** Fixed, fictitious records keep visual captures deterministic and repeatable. */
const fixtureId = (prefix: string, sequence: number): string =>
  `${prefix}-0000-4000-8000-${String(sequence).padStart(12, "0")}`;

export const ALPHA = {
  host: "alderbank.localhost",
  origin: "http://alderbank.localhost:3000",
  tenantId: fixtureId("10000000", 1),
  slug: "alderbank-catalogue",
  name: "Alderbank",
  adminId: fixtureId("20000000", 1),
  adminEmail: "catalogue.admin@alderbank.test",
  viewerId: fixtureId("20000000", 2),
  viewerEmail: "catalogue.viewer@alderbank.test",
  lifecycleLayerId: fixtureId("30000000", 8),
} as const;

export const BETA = {
  host: "brookhaven.localhost",
  origin: "http://brookhaven.localhost:3000",
  tenantId: fixtureId("10000000", 2),
  slug: "brookhaven-catalogue",
  name: "Brookhaven",
  adminId: fixtureId("20000000", 3),
  adminEmail: "catalogue.admin@brookhaven.test",
} as const;

const TENANT_IDS = [ALPHA.tenantId, BETA.tenantId];
const USER_IDS = [ALPHA.adminId, ALPHA.viewerId, BETA.adminId];
const USER_EMAILS = [ALPHA.adminEmail, ALPHA.viewerEmail, BETA.adminEmail];

type PublicationState = "draft" | "published" | "withdrawn";

interface DatasetFixture {
  id: string;
  layerId: string;
  importId: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  keyword: string;
  publisher: string;
  status: PublicationState;
  featureCount: number;
  updatedAt: string;
}

interface TenantFixture {
  tenantId: string;
  adminId: string;
}

const ALPHA_DATASETS: DatasetFixture[] = [
  {
    id: fixtureId("40000000", 1),
    layerId: fixtureId("30000000", 1),
    importId: fixtureId("50000000", 1),
    slug: "shared-roads",
    title: "Alderbank shared roads",
    description: "Fictitious road centrelines for the Alderbank catalogue journey.",
    category: "roads",
    keyword: "roads",
    publisher: "Alderbank Mapping Office",
    status: "published",
    featureCount: 1,
    updatedAt: "2026-02-01T10:00:00.000Z",
  },
  {
    id: fixtureId("40000000", 2),
    layerId: fixtureId("30000000", 2),
    importId: fixtureId("50000000", 2),
    slug: "alderbank-cycling",
    title: "Alderbank cycling routes",
    description: "Fictitious cycling routes through the Alderbank town centre.",
    category: "transport",
    keyword: "cycling",
    publisher: "Alderbank Active Travel Team",
    status: "published",
    featureCount: 0,
    updatedAt: "2026-02-02T10:00:00.000Z",
  },
  {
    id: fixtureId("40000000", 3),
    layerId: fixtureId("30000000", 3),
    importId: fixtureId("50000000", 3),
    slug: "alderbank-bus-stops",
    title: "Alderbank bus stops",
    description: "Fictitious bus stop locations for the Alderbank transport network.",
    category: "transport",
    keyword: "public transport",
    publisher: "Alderbank Transport Office",
    status: "published",
    featureCount: 0,
    updatedAt: "2026-02-03T10:00:00.000Z",
  },
  {
    id: fixtureId("40000000", 4),
    layerId: fixtureId("30000000", 4),
    importId: fixtureId("50000000", 4),
    slug: "alderbank-retired",
    title: "Alderbank retired dataset",
    description: "A withdrawn fictitious dataset retained to verify publication states.",
    category: "archive",
    keyword: "retired",
    publisher: "Alderbank Mapping Office",
    status: "withdrawn",
    featureCount: 0,
    updatedAt: "2026-02-05T10:00:00.000Z",
  },
  {
    id: fixtureId("40000000", 5),
    layerId: fixtureId("30000000", 5),
    importId: fixtureId("50000000", 5),
    slug: "alderbank-export",
    title: "Alderbank export routes",
    description: "A fictitious route collection large enough to exercise queued exports.",
    category: "export",
    keyword: "export",
    publisher: "Alderbank Mapping Office",
    status: "published",
    featureCount: 101,
    updatedAt: "2026-02-04T10:00:00.000Z",
  },
];

const BETA_DATASETS: DatasetFixture[] = [
  {
    id: fixtureId("40000000", 6),
    layerId: fixtureId("30000000", 6),
    importId: fixtureId("50000000", 6),
    slug: "shared-roads",
    title: "Brookhaven unpublished roads",
    description: "A Brookhaven draft with the same slug as the Alderbank dataset.",
    category: "roads",
    keyword: "draft roads",
    publisher: "Brookhaven Mapping Office",
    status: "draft",
    featureCount: 1,
    updatedAt: "2026-02-06T10:00:00.000Z",
  },
  {
    id: fixtureId("40000000", 7),
    layerId: fixtureId("30000000", 7),
    importId: fixtureId("50000000", 7),
    slug: "brookhaven-open-parks",
    title: "Brookhaven open parks",
    description: "Fictitious park boundaries published only by Brookhaven.",
    category: "environment",
    keyword: "parks",
    publisher: "Brookhaven Environment Team",
    status: "published",
    featureCount: 1,
    updatedAt: "2026-02-07T10:00:00.000Z",
  },
];

let identity: pg.Client | undefined;
let geospatial: pg.Client | undefined;

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} missing`);
  return value;
}

async function connect(name: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: requiredEnv(name) });
  await client.connect();
  return client;
}

/** Run a statement with the same tenant RLS context as the services. */
async function tenantSql(
  client: pg.Client,
  tenantId: string,
  sql: string,
  values: unknown[] = [],
): Promise<pg.QueryResult> {
  await client.query("BEGIN");
  try {
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await client.query(sql, values);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function seedLayer(
  tenant: TenantFixture,
  layerId: string,
  importId: string,
  slug: string,
  name: string,
  featureCount: number,
): Promise<void> {
  if (!geospatial) throw new Error("geospatial fixture connection missing");
  await tenantSql(
    geospatial,
    tenant.tenantId,
    `INSERT INTO layers
       (id, tenant_id, slug, name, category, description, geometry_type,
        feature_count, bbox_xmin, bbox_ymin, bbox_xmax, bbox_ymax,
        created_by, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'reference', $5, 'Point', $6,
             -8.7, 41.1, -8.5, 41.3, $7,
             '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    [
      layerId,
      tenant.tenantId,
      `${slug}-layer`,
      name,
      `${name} fictitious source layer`,
      featureCount,
      tenant.adminId,
    ],
  );
  await tenantSql(
    geospatial,
    tenant.tenantId,
    `INSERT INTO import_jobs
       (id, tenant_id, layer_id, status, source_name, spool_path,
        checksum_sha256, bytes, total_features, imported_features, created_by,
        created_at, started_at, completed_at)
     VALUES ($1, $2, $3, 'completed', $4, $5, $6, 100, $7, $7, $8,
             '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z',
             '2026-01-02T00:00:00Z')`,
    [
      importId,
      tenant.tenantId,
      layerId,
      `${slug}.geojson`,
      `/fixtures/${slug}.geojson`,
      `fixture-${slug}`,
      featureCount,
      tenant.adminId,
    ],
  );
  if (featureCount > 0) {
    await tenantSql(
      geospatial,
      tenant.tenantId,
      `INSERT INTO layer_features
         (tenant_id, layer_id, import_job_id, geometry, properties, source_feature_id)
       SELECT $1, $2, $3,
              ST_SetSRID(ST_MakePoint(-8.65 + (n % 20) * 0.01,
                                      41.15 + (n % 20) * 0.01), 4326),
              jsonb_build_object('name', 'Fictitious route ' || n,
                                 'length_m', n, 'private_note', 'staff only'),
              'feature-' || n
       FROM generate_series(1, $4) AS n`,
      [tenant.tenantId, layerId, importId, featureCount],
    );
  }
}

async function seedDataset(
  tenant: TenantFixture,
  dataset: DatasetFixture,
): Promise<void> {
  if (!geospatial) throw new Error("geospatial fixture connection missing");
  await seedLayer(
    tenant,
    dataset.layerId,
    dataset.importId,
    dataset.slug,
    dataset.title,
    dataset.featureCount,
  );
  const publishedAt =
    dataset.status === "draft" ? null : "2026-02-01T10:00:00.000Z";
  const withdrawnAt =
    dataset.status === "withdrawn" ? "2026-03-01T10:00:00.000Z" : null;
  await tenantSql(
    geospatial,
    tenant.tenantId,
    `INSERT INTO open_data_datasets
       (id, tenant_id, slug, title, description, keywords, categories,
        publisher, contact, bbox_xmin, bbox_ymin, bbox_xmax, bbox_ymax,
        temporal_start, temporal_end, licence, update_frequency, formats, format,
        publication_date, modification_date, provenance, allowed_properties,
        status, version, published_at, withdrawn_at, created_by, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9,
             -8.7, 41.1, -8.5, 41.3,
             '2026-01-01T00:00:00Z', '2026-12-31T23:59:59Z',
             'CC-BY-4.0', 'weekly', '["geojson"]'::jsonb, 'geojson',
             '2026-01-15T10:00:00Z', '2026-02-01T10:00:00Z',
             '{"source":"Fictitious municipal survey"}'::jsonb,
             '["name","length_m"]'::jsonb,
             $10, 1, $11, $12, $13, '2026-01-01T00:00:00Z', $14)`,
    [
      dataset.id,
      tenant.tenantId,
      dataset.slug,
      dataset.title,
      dataset.description,
      JSON.stringify([dataset.keyword]),
      JSON.stringify([dataset.category]),
      dataset.publisher,
      `staff@${tenant.tenantId === ALPHA.tenantId ? "alderbank" : "brookhaven"}.test`,
      dataset.status,
      publishedAt,
      withdrawnAt,
      tenant.adminId,
      dataset.updatedAt,
    ],
  );
  await tenantSql(
    geospatial,
    tenant.tenantId,
    `INSERT INTO open_data_dataset_layers (tenant_id, dataset_id, layer_id)
     VALUES ($1, $2, $3)`,
    [tenant.tenantId, dataset.id, dataset.layerId],
  );
}

async function removeFixtures(): Promise<void> {
  if (geospatial) {
    for (const tenantId of TENANT_IDS) {
      await tenantSql(geospatial, tenantId, "DELETE FROM outbox WHERE tenant_id = $1", [tenantId]);
      await tenantSql(geospatial, tenantId, "DELETE FROM open_data_datasets WHERE tenant_id = $1", [tenantId]);
      await tenantSql(geospatial, tenantId, "DELETE FROM layers WHERE tenant_id = $1", [tenantId]);
    }
  }
  if (identity) {
    await identity.query("DELETE FROM tenants WHERE id = ANY($1::uuid[])", [TENANT_IDS]);
    await identity.query(
      "DELETE FROM users WHERE id = ANY($1::uuid[]) OR email = ANY($2::text[])",
      [USER_IDS, USER_EMAILS],
    );
  }
}

export async function seedOpenDataFixtures(): Promise<void> {
  identity = await connect("IDENTITY_MIGRATION_URL");
  geospatial = await connect("GEOSPATIAL_MIGRATION_URL");
  await removeFixtures();

  const password = await identity.query(
    "SELECT password_hash FROM users WHERE email = 'admin@riverton.test'",
  );
  if (password.rowCount !== 1) {
    throw new Error("admin@riverton.test missing: cannot copy its password hash");
  }
  const passwordHash = password.rows[0]?.password_hash as string;

  await identity.query(
    `INSERT INTO tenants (id, slug, name, status)
     VALUES ($1, $2, $3, 'active'), ($4, $5, $6, 'active')`,
    [ALPHA.tenantId, ALPHA.slug, ALPHA.name, BETA.tenantId, BETA.slug, BETA.name],
  );
  await identity.query(
    `INSERT INTO tenant_domains (domain, tenant_id, is_primary)
     VALUES ($1, $2, true), ($3, $4, true)`,
    [ALPHA.host, ALPHA.tenantId, BETA.host, BETA.tenantId],
  );
  await identity.query(
    `INSERT INTO users (id, email, password_hash, display_name)
     VALUES ($1, $2, $5, 'Alderbank Catalogue Administrator'),
            ($3, $4, $5, 'Alderbank Catalogue Viewer'),
            ($6, $7, $5, 'Brookhaven Catalogue Administrator')`,
    [
      ALPHA.adminId,
      ALPHA.adminEmail,
      ALPHA.viewerId,
      ALPHA.viewerEmail,
      passwordHash,
      BETA.adminId,
      BETA.adminEmail,
    ],
  );
  await identity.query(
    `INSERT INTO memberships (tenant_id, user_id, role)
     VALUES ($1, $2, 'tenant_admin'), ($1, $3, 'viewer'), ($4, $5, 'tenant_admin')`,
    [ALPHA.tenantId, ALPHA.adminId, ALPHA.viewerId, BETA.tenantId, BETA.adminId],
  );
  await identity.query(
    `INSERT INTO tenant_profiles (tenant_id, email, address, website)
     VALUES ($1, $2, '1 Catalogue Square', 'https://alderbank.example'),
            ($3, $4, '2 Catalogue Square', 'https://brookhaven.example')`,
    [ALPHA.tenantId, ALPHA.adminEmail, BETA.tenantId, BETA.adminEmail],
  );
  await identity.query(
    "INSERT INTO tenant_branding (tenant_id) VALUES ($1), ($2)",
    [ALPHA.tenantId, BETA.tenantId],
  );

  for (const dataset of ALPHA_DATASETS) {
    await seedDataset(ALPHA, dataset);
  }
  for (const dataset of BETA_DATASETS) {
    await seedDataset(BETA, dataset);
  }
  // This layer is intentionally not related to a dataset: the staff journey
  // creates its first catalogue record through the real form.
  await seedLayer(
    ALPHA,
    ALPHA.lifecycleLayerId,
    fixtureId("50000000", 8),
    "harbour-survey",
    "Alderbank harbour survey",
    1,
  );
}

export async function resetOpenDataJourneyFixtures(): Promise<void> {
  if (!geospatial) throw new Error("geospatial fixture connection missing");
  await tenantSql(
    geospatial,
    ALPHA.tenantId,
    "DELETE FROM open_data_datasets WHERE tenant_id = $1 AND slug = $2",
    [ALPHA.tenantId, "harbour-survey"],
  );
}

export async function removeOpenDataFixtures(): Promise<void> {
  try {
    await removeFixtures();
  } finally {
    await Promise.all([identity?.end(), geospatial?.end()]);
    identity = undefined;
    geospatial = undefined;
  }
}
