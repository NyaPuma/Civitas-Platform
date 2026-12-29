import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptField, encryptField } from "../src/field-crypto.ts";

const key = randomBytes(32).toString("base64");
const otherKey = randomBytes(32).toString("base64");

describe("field encryption", () => {
  it("round-trips plaintext and never stores it verbatim", () => {
    const secret = "JBSWY3DPEHPK3PXP";
    const encrypted = encryptField(secret, key);
    expect(encrypted.startsWith("v1.")).toBe(true);
    expect(encrypted).not.toContain(secret);
    expect(decryptField(encrypted, key)).toBe(secret);
  });

  it("uses a fresh IV per encryption", () => {
    expect(encryptField("same", key)).not.toBe(encryptField("same", key));
  });

  it("fails closed on a wrong key, tampering and malformed keys", () => {
    const encrypted = encryptField("sensitive", key);
    expect(() => decryptField(encrypted, otherKey)).toThrow();
    const parts = encrypted.split(".");
    const data = parts[3] ?? "";
    parts[3] = (data.startsWith("A") ? "B" : "A") + data.slice(1);
    expect(() => decryptField(parts.join("."), key)).toThrow();
    expect(() => encryptField("x", "short")).toThrow(/32 bytes/);
    expect(() => decryptField("not-encrypted", key)).toThrow(/format/);
  });
});
