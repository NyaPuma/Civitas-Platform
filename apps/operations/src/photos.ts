import { randomUUID } from "node:crypto";
import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type { IncidentPhoto } from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { NotFoundError, ServiceUnavailableError } from "@civitas/service-kit";
import {
  presignDownload,
  uploadObject,
  type Storage,
} from "@civitas/object-storage";
import { canonicalTrackingCodeFor } from "./incidents.ts";

export const REPORT_PHOTO_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export function reportPhotoStorageKey(
  tenantId: string,
  incidentId: string,
): string {
  return `reports/${tenantId}/${incidentId}/${randomUUID()}.jpg`;
}

interface PhotoRow {
  id: string;
  incident_id: string;
  storage_key: string;
  content_type: IncidentPhoto["contentType"];
  size_bytes: number;
  created_at: Date;
}

/**
 * Citizen photo attach: the tracking code acts as the bearer capability
 * (same trust as tracking lookup). The browser re-encodes the image through
 * a canvas before upload, which strips EXIF/metadata client-side.
 */
export async function attachReportPhoto(
  pool: Pool,
  storage: Storage | undefined,
  tenantId: string,
  trackingCode: string,
  body: Buffer,
  contentType: string,
  maxBytes: number,
): Promise<{ id: string; incidentId: string; sizeBytes: number }> {
  if (!storage) {
    throw new ServiceUnavailableError(
      "Photo upload is not configured on this deployment",
    );
  }
  if (!(REPORT_PHOTO_CONTENT_TYPES as readonly string[]).includes(contentType)) {
    throw new NotFoundError("Unsupported photo type");
  }
  if (body.length === 0 || body.length > maxBytes) {
    throw new NotFoundError("Photo size out of range");
  }
  const canonical = canonicalTrackingCodeFor(trackingCode);
  if (!canonical) throw new NotFoundError("Report not found");
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const incident = await client.query<{ id: string }>(
        "SELECT id FROM incidents WHERE tenant_id = $1 AND tracking_code = $2",
        [tenantId, canonical],
      );
      const row = incident.rows[0];
      if (!row) throw new NotFoundError("Report not found");
      const key = reportPhotoStorageKey(tenantId, row.id);
      await uploadObject(storage, key, body, contentType);
      const inserted = await client.query<PhotoRow>(
        `INSERT INTO incident_photos (tenant_id, incident_id, storage_key, content_type, size_bytes)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, incident_id, storage_key, content_type, size_bytes, created_at`,
        [tenantId, row.id, key, contentType, body.length],
      );
      const photo = inserted.rows[0];
      if (!photo) throw new Error("Photo insert returned no row");
      return { id: photo.id, incidentId: photo.incident_id, sizeBytes: photo.size_bytes };
    },
  );
}

export async function listIncidentPhotos(
  pool: Pool,
  storage: Storage | undefined,
  context: TenantContext,
  incidentId: string,
  signedUrlTtlSeconds = 300,
): Promise<IncidentPhoto[]> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const incident = await client.query(
        "SELECT 1 FROM incidents WHERE id = $1 AND tenant_id = $2",
        [incidentId, context.tenantId],
      );
      if (!incident.rows[0]) throw new NotFoundError("Incident not found");
      const result = await client.query<PhotoRow>(
        `SELECT id, incident_id, storage_key, content_type, size_bytes, created_at
         FROM incident_photos
         WHERE tenant_id = $1 AND incident_id = $2
         ORDER BY created_at DESC, id DESC`,
        [context.tenantId, incidentId],
      );
      const photos: IncidentPhoto[] = [];
      for (const row of result.rows) {
        photos.push({
          id: row.id,
          incidentId: row.incident_id,
          contentType: row.content_type,
          sizeBytes: row.size_bytes,
          createdAt: row.created_at.toISOString(),
          downloadUrl: storage
            ? await presignDownload(storage, row.storage_key, signedUrlTtlSeconds)
            : null,
        });
      }
      return photos;
    },
  );
}
