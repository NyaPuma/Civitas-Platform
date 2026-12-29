import { generateKeyPairSync, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const envPath = path.join(root, ".env");
const examplePath = path.join(root, ".env.example");
if (!existsSync(envPath)) {
  copyFileSync(examplePath, envPath);
  console.log("Created .env from .env.example");
}

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const privatePem = privateKey
  .export({ type: "pkcs8", format: "pem" })
  .toString();
const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();

const lines = readFileSync(envPath, "utf8")
  .split("\n")
  .filter(
    (line) =>
      !line.startsWith("AUTH_PRIVATE_KEY_BASE64=") &&
      !line.startsWith("AUTH_PUBLIC_KEY_BASE64="),
  );
lines.push(
  `AUTH_PRIVATE_KEY_BASE64=${Buffer.from(privatePem).toString("base64")}`,
  `AUTH_PUBLIC_KEY_BASE64=${Buffer.from(publicPem).toString("base64")}`,
  `FIELD_ENCRYPTION_KEY_BASE64=${randomBytes(32).toString("base64")}`,
  "",
);
writeFileSync(envPath, lines.join("\n"));
console.log(
  "Wrote a fresh Ed25519 key pair + field-encryption key to .env (existing sessions and encrypted fields become invalid).",
);
