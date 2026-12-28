import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createStorage,
  deleteObject,
  presignDownload,
  uploadObject,
  type Storage,
  type StorageConfig,
} from "../src/storage.ts";

const mocks = vi.hoisted(() => ({
  uploadConstructor: vi.fn(),
  uploadDone: vi.fn(),
  uploadAbort: vi.fn(),
  getSignedUrl: vi.fn(),
}));

vi.mock("@aws-sdk/lib-storage", () => ({
  Upload: class {
    constructor(options: unknown) {
      mocks.uploadConstructor(options);
    }

    done = mocks.uploadDone;
    abort = mocks.uploadAbort;
  },
}));

vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: mocks.getSignedUrl,
}));

const config: StorageConfig = {
  endpoint: "http://internal.test",
  publicEndpoint: "http://public.test",
  region: "us-east-1",
  accessKeyId: "test-access-key",
  secretAccessKey: "test-secret-key",
  bucket: "catalogue-test",
  forcePathStyle: true,
};

function storageWithSend(send: ReturnType<typeof vi.fn>): Storage {
  return {
    internal: { send },
    signing: {},
    bucket: config.bucket,
  } as unknown as Storage;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.uploadDone.mockResolvedValue(undefined);
  mocks.uploadAbort.mockResolvedValue(undefined);
  mocks.getSignedUrl.mockResolvedValue("http://public.test/signed-download");
});

describe("object storage", () => {
  it("keeps internal and public signing endpoints separate", async () => {
    const storage = createStorage(config);

    const internalEndpoint = await storage.internal.config.endpoint!();
    const signingEndpoint = await storage.signing.config.endpoint!();
    expect(internalEndpoint.hostname).toBe("internal.test");
    expect(signingEndpoint.hostname).toBe("public.test");
    expect(storage.bucket).toBe(config.bucket);

    storage.internal.destroy();
    storage.signing.destroy();
  });

  it("passes a tenant-prefixed key and stream body to upload unchanged", async () => {
    const key =
      "tenants/123e4567-e89b-12d3-a456-426614174000/exports/catalogue.geojson";
    const body = Readable.from(['{"type":"FeatureCollection"}']);
    const storage = storageWithSend(vi.fn());

    await uploadObject(storage, key, body, "application/geo+json");

    expect(mocks.uploadConstructor).toHaveBeenCalledWith({
      client: storage.internal,
      params: {
        Bucket: config.bucket,
        Key: key,
        Body: body,
        ContentType: "application/geo+json",
      },
    });
    expect(mocks.uploadDone).toHaveBeenCalledOnce();
  });

  it("accepts a buffer body without applying a size limit", async () => {
    const body = Buffer.from("buffered export");
    const storage = storageWithSend(vi.fn());

    await uploadObject(storage, "exports/buffer.geojson", body, "application/geo+json");

    expect(mocks.uploadConstructor).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({ Body: body }),
      }),
    );
    expect(mocks.uploadDone).toHaveBeenCalledOnce();
  });

  it("signs downloads with the signing client and the original key", async () => {
    const key =
      "tenants/123e4567-e89b-12d3-a456-426614174000/exports/catalogue.geojson";
    const storage = storageWithSend(vi.fn());
    const signing = {} as Storage["signing"];
    storage.signing = signing;

    await expect(presignDownload(storage, key, 120)).resolves.toBe(
      "http://public.test/signed-download",
    );
    expect(mocks.getSignedUrl).toHaveBeenCalledWith(
      signing,
      expect.any(GetObjectCommand),
      { expiresIn: 120 },
    );
    const command = mocks.getSignedUrl.mock.calls[0]?.[1] as GetObjectCommand;
    expect(command.input).toEqual({ Bucket: config.bucket, Key: key });
  });

  it("deletes the exact tenant-prefixed object key", async () => {
    const key =
      "tenants/123e4567-e89b-12d3-a456-426614174000/exports/catalogue.geojson";
    const send = vi.fn().mockResolvedValue({});
    const storage = storageWithSend(send);

    await deleteObject(storage, key);

    const command = send.mock.calls[0]?.[0] as DeleteObjectCommand;
    expect(command).toBeInstanceOf(DeleteObjectCommand);
    expect(command.input).toEqual({ Bucket: config.bucket, Key: key });
  });
});
