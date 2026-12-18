import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { StorageConfig } from "./config.ts";

function clientFor(
  config: StorageConfig,
  endpoint: string,
): S3Client {
  return new S3Client({
    region: config.region,
    endpoint,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

export interface Storage {
  internal: S3Client;
  signing: S3Client;
  bucket: string;
}

export function createStorage(config: StorageConfig): Storage {
  return {
    internal: clientFor(config, config.endpoint),
    // SigV4 signs the host, so presigned URLs must be signed for the endpoint
    // the browser will actually use.
    signing: clientFor(config, config.publicEndpoint),
    bucket: config.bucket,
  };
}

export async function ensureBucket(storage: Storage): Promise<void> {
  try {
    await storage.internal.send(new HeadBucketCommand({ Bucket: storage.bucket }));
  } catch {
    try {
      await storage.internal.send(
        new CreateBucketCommand({ Bucket: storage.bucket }),
      );
    } catch (error) {
      const message = String(error);
      if (!/already exists|BucketAlreadyOwnedByYou/i.test(message)) throw error;
    }
  }
}

export async function presignDownload(
  storage: Storage,
  key: string,
  expiresInSeconds: number,
): Promise<string> {
  return getSignedUrl(
    storage.signing,
    new GetObjectCommand({ Bucket: storage.bucket, Key: key }),
    { expiresIn: expiresInSeconds },
  );
}

export async function deleteObject(
  storage: Storage,
  key: string,
): Promise<void> {
  await storage.internal.send(
    new DeleteObjectCommand({ Bucket: storage.bucket, Key: key }),
  );
}
