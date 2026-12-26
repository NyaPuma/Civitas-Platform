import { generateKeyPairSync } from "node:crypto";
import type { Role } from "@civitas/contracts";
import {
  createAccessTokenSigner,
  type AccessTokenSigner,
} from "@civitas/service-kit";

export interface TestKeys {
  privateKeyBase64: string;
  publicKeyBase64: string;
  signer: AccessTokenSigner;
}

export async function createTestKeys(): Promise<TestKeys> {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const privatePem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privateKeyBase64 = Buffer.from(privatePem).toString("base64");
  const publicKeyBase64 = Buffer.from(publicPem).toString("base64");
  return {
    privateKeyBase64,
    publicKeyBase64,
    signer: await createAccessTokenSigner(privateKeyBase64, 900),
  };
}

export async function tenantToken(
  keys: TestKeys,
  input: {
    tenantId: string;
    userId: string;
    permissions?: string[];
    role?: Role;
  },
): Promise<string> {
  const signed = await keys.signer({
    userId: input.userId,
    tenantId: input.tenantId,
    sessionId: globalThis.crypto.randomUUID(),
    role: input.role ?? "tenant_admin",
    permissions: input.permissions ?? [
      "incidents:read",
      "incidents:write",
      "layers:read",
      "layers:write",
      "layers:import",
      "resources:read",
      "resources:write",
      "content:read",
      "content:write",
      "content:review",
      "documents:read",
      "documents:write",
      "support-points:read",
      "support-points:write",
      "risks:read",
      "risks:write",
      "territorial:read",
      "territorial:write",
      "admin:manage",
    ],
  });
  return signed.token;
}
