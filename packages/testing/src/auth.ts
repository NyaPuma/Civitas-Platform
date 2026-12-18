import { generateKeyPairSync } from "node:crypto";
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
