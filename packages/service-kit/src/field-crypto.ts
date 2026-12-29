import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

/**
 * Field-level encryption (AES-256-GCM) for sensitive values at rest:
 * TOTP secrets, whistleblowing payloads, vulnerable-contact notes.
 * The key comes from FIELD_ENCRYPTION_KEY_B64 (base64, 32 bytes); a missing
 * or invalid key fails closed instead of silently storing plaintext.
 * Format: `v1:<iv>.<tag>.<ciphertext>` (all base64url).
 */
function loadKey(keyBase64: string): Buffer {
  const key = Buffer.from(keyBase64, "base64");
  if (key.length !== 32) {
    throw new Error(
      "FIELD_ENCRYPTION_KEY_B64 must decode to exactly 32 bytes",
    );
  }
  return key;
}

export function encryptField(plaintext: string, keyBase64: string): string {
  const key = loadKey(keyBase64);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptField(ciphertext: string, keyBase64: string): string {
  const key = loadKey(keyBase64);
  const [version, ivB64, tagB64, dataB64] = ciphertext.split(".");
  if (
    version !== "v1" ||
    !ivB64 ||
    !tagB64 ||
    dataB64 === undefined
  ) {
    throw new Error("Unsupported encrypted field format");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
