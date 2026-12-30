import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type { CoverageResponse, SupportPointKind } from "@civitas/contracts";

const COVERAGE_KINDS: SupportPointKind[] = [
  "school",
  "pharmacy",
  "shelter",
  "hydrant",
  "health_facility",
  "fire_station",
];

interface NearestRow {
  kind: SupportPointKind;
  name: string;
  distance_metres: number;
  lon: number;
  lat: number;
}

/**
 * Straight-line coverage distances from a point to the nearest active
 * support point of each civic kind. Routing-grade isochrones are a later
 * capability (needs a routable network); distances here are geodesic.
 */
export async function getCoverage(
  pool: Pool,
  tenantId: string,
  point: { lon: number; lat: number },
): Promise<CoverageResponse> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<NearestRow>(
        `SELECT DISTINCT ON (kind) kind, name,
                ST_DistanceSphere(
                  geometry,
                  ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326)
                ) AS distance_metres,
                ST_X(geometry) AS lon, ST_Y(geometry) AS lat
         FROM support_points
         WHERE tenant_id = $1 AND active = true AND kind = ANY($4::text[])
         ORDER BY kind,
                  ST_DistanceSphere(
                    geometry,
                    ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326)
                  ) ASC, name ASC`,
        [tenantId, point.lon, point.lat, COVERAGE_KINDS],
      );
      return {
        point,
        nearestByKind: result.rows.map((row) => ({
          kind: row.kind,
          name: row.name,
          distanceMetres: row.distance_metres,
          lon: row.lon,
          lat: row.lat,
        })),
      };
    },
  );
}
