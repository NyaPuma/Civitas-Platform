import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createStorage, ensureBucket } from "@civitas/object-storage";
import {
  createOperationsTestApp,
  integrationEnabled,
  migrateOperationsTestDatabase,
  newTenantFixture,
  resetOperationsTestDatabase,
  tokenFor,
  type OperationsTestApp,
  type TenantFixture,
} from "../helpers.ts";

const storageEnabled = Boolean(process.env.S3_ENDPOINT);

describe.skipIf(!integrationEnabled || !storageEnabled)(
  "citizen report photos (object storage)",
  () => {
    let test: OperationsTestApp;
    let alpha: TenantFixture;
    let alphaToken: string;

    beforeAll(async () => {
      await migrateOperationsTestDatabase();
      const storage = createStorage({
        endpoint: process.env.S3_ENDPOINT!,
        publicEndpoint: process.env.S3_PUBLIC_ENDPOINT ?? process.env.S3_ENDPOINT!,
        region: process.env.S3_REGION ?? "us-east-1",
        accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "civitas",
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "civitas_dev_only",
        bucket: process.env.S3_BUCKET ?? "civitas-documents",
        forcePathStyle: true,
      });
      await ensureBucket(storage);
      alpha = newTenantFixture();
      test = await createOperationsTestApp({
        withStorage: true,
        resolveTenant: async (host) =>
          host === "alpha.test"
            ? { tenantId: alpha.tenantId, status: "active", slug: "alpha", name: "Alpha" }
            : null,
      });
      alphaToken = await tokenFor(test.keys, alpha);
    });

    afterAll(async () => {
      await test?.built.app.close();
    });

    beforeEach(async () => {
      await resetOperationsTestDatabase();
    });

    it("attaches a photo by tracking code and lists it for staff with a signed URL", async () => {
      const report = await test.built.app.inject({
        method: "POST",
        url: "/public/reports",
        headers: { host: "alpha.test" },
        remoteAddress: "203.0.113.10",
        payload: {
          category: "pothole",
          text: "Deep pothole near the crossing",
          geometry: { lon: -8.62, lat: 41.16 },
        },
      });
      expect(report.statusCode).toBe(201);
      const reportBody = report.json() as {
        trackingCode: string;
        reference: string;
      };
      expect(reportBody.trackingCode).toMatch(/^[0-9A-Z-]{19}$/);

      const photo = await test.built.app.inject({
        method: "POST",
        url: `/public/reports/${reportBody.trackingCode}/photos`,
        headers: { host: "alpha.test", "content-type": "image/jpeg" },
        payload: Buffer.from("ffd8ffe0fakejpegbytes", "binary"),
      });
      expect(photo.statusCode).toBe(201);
      const photoBody = photo.json() as { id: string; incidentId: string };
      expect(photoBody.incidentId).toBeTruthy();

      const listed = await test.built.app.inject({
        method: "GET",
        url: `/incidents/${photoBody.incidentId}/photos`,
        headers: { authorization: `Bearer ${alphaToken}` },
      });
      expect(listed.statusCode).toBe(200);
      const items = (listed.json() as {
        items: Array<Record<string, unknown>>;
      }).items;
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ contentType: "image/jpeg" });
      expect(String(items[0]?.downloadUrl ?? "")).toContain("reports/");
      expect(String(items[0]?.downloadUrl ?? "")).toMatch(/^https?:\/\//);
      const downloaded = await fetch(String(items[0]?.downloadUrl));
      expect(downloaded.ok).toBe(true);
      expect(Buffer.from(await downloaded.arrayBuffer()).toString("binary")).toContain(
        "fakejpegbytes",
      );

      // Unknown code fails closed.
      const unknown = await test.built.app.inject({
        method: "POST",
        url: "/public/reports/ZZZZ-YYYY-XXXX-WWWW/photos",
        headers: { host: "alpha.test", "content-type": "image/jpeg" },
        payload: Buffer.from("jpegbytes"),
      });
      expect(unknown.statusCode).toBe(404);
    });
  },
);
