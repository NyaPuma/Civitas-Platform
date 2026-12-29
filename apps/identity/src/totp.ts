import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Minimal RFC 6238 TOTP (SHA-1, 6 digits, 30s step) — no extra dependency. */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/=+$/, "").replace(/\s/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error("Invalid base32 secret");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

function hotp(secretBytes: Buffer, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", secretBytes).update(message).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary =
    (((digest[offset]! & 0x7f) << 24) |
      ((digest[offset + 1]! & 0xff) << 16) |
      ((digest[offset + 2]! & 0xff) << 8) |
      (digest[offset + 3]! & 0xff)) >>>
    0;
  return String(binary % 1_000_000).padStart(6, "0");
}

export function totpCode(secretBase32: string, atSeconds = nowSeconds()): string {
  return hotp(base32Decode(secretBase32), Math.floor(atSeconds / 30));
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

/** ±1 step window for clock skew. */
export function verifyTotp(
  secretBase32: string,
  code: string,
  atSeconds = nowSeconds(),
): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  let secretBytes: Buffer;
  try {
    secretBytes = base32Decode(secretBase32);
  } catch {
    return false;
  }
  const counter = Math.floor(atSeconds / 30);
  const candidate = Buffer.from(code, "utf8");
  for (const delta of [-1, 0, 1]) {
    const expected = Buffer.from(hotp(secretBytes, counter + delta), "utf8");
    if (
      expected.length === candidate.length &&
      timingSafeEqual(expected, candidate)
    ) {
      return true;
    }
  }
  return false;
}

export function otpauthUrl(secretBase32: string, account: string, issuer = "Civitas"): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
