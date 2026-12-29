import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  totpCode,
  verifyTotp,
} from "../src/totp.ts";

describe("TOTP (RFC 6238 SHA-1)", () => {
  // Seed "12345678901234567890" (RFC test secret); T=59s → 8-digit 94287082.
  const seed = Buffer.from("12345678901234567890", "ascii");
  const secret = base32Encode(seed);

  it("matches the RFC 6238 test vector (last 6 digits)", () => {
    expect(totpCode(secret, 59)).toBe("287082");
    expect(totpCode(secret, 1111111109)).toBe("081804");
  });

  it("verifies within the ±1 step window and rejects wrong codes", () => {
    const code = totpCode(secret, 1000);
    expect(verifyTotp(secret, code, 1000)).toBe(true);
    expect(verifyTotp(secret, totpCode(secret, 970), 1000)).toBe(true);
    expect(verifyTotp(secret, totpCode(secret, 1030), 1000)).toBe(true);
    expect(verifyTotp(secret, "000000", 1000)).toBe(false);
    expect(verifyTotp(secret, "12345", 1000)).toBe(false);
    expect(verifyTotp("!!!not-base32!!!", code, 1000)).toBe(false);
  });

  it("generates decodable secrets", () => {
    const generated = generateTotpSecret();
    expect(base32Decode(generated)).toHaveLength(20);
  });
});
