import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    slug: { type: "string" },
    name: { type: "string" },
    domain: { type: "string" },
    "admin-email": { type: "string" },
    "admin-name": { type: "string", default: "Tenant Admin" },
    "admin-password": { type: "string" },
    "platform-host": { type: "string", default: "riverton.localhost" },
    "platform-email": {
      type: "string",
      default: process.env.SEED_PLATFORM_ADMIN_EMAIL ?? "platform@civitas.test",
    },
  },
});

const identityUrl = process.env.IDENTITY_URL ?? "http://127.0.0.1:4001";
const platformPassword =
  process.env.SEED_PLATFORM_ADMIN_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD;
if (!platformPassword) {
  console.error(
    "Set SEED_PLATFORM_ADMIN_PASSWORD (or SEED_ADMIN_PASSWORD) to the platform admin password",
  );
  process.exit(1);
}
const adminPassword =
  values["admin-password"] ??
  process.env.CIVITAS_NEW_TENANT_ADMIN_PASSWORD;

for (const [key, value] of Object.entries({
  slug: values.slug,
  name: values.name,
  domain: values.domain,
  "admin-email": values["admin-email"],
})) {
  if (!value) {
    console.error(`Missing --${key}`);
    process.exit(1);
  }
}
if (!adminPassword) {
  console.error(
    "Missing --admin-password (or CIVITAS_NEW_TENANT_ADMIN_PASSWORD)",
  );
  process.exit(1);
}

const login = await fetch(`${identityUrl}/auth/login`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-forwarded-host": values["platform-host"] ?? "riverton.localhost",
  },
  body: JSON.stringify({
    email: values["platform-email"],
    password: platformPassword,
  }),
});
if (!login.ok) {
  console.error(`Platform admin login failed (${login.status})`);
  process.exit(1);
}
const cookies = login.headers.getSetCookie();
const accessCookie = cookies
  .map((cookie) => cookie.split(";")[0] ?? "")
  .find((pair) => pair.startsWith("civitas_access="));
if (!accessCookie) {
  console.error("Login response did not set an access cookie");
  process.exit(1);
}

const response = await fetch(`${identityUrl}/platform/tenants`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    authorization: `Bearer ${accessCookie.slice("civitas_access=".length)}`,
  },
  body: JSON.stringify({
    slug: values.slug,
    name: values.name,
    domain: values.domain,
    adminEmail: values["admin-email"],
    adminDisplayName: values["admin-name"],
    adminPassword,
  }),
});
const body = await response.text();
if (!response.ok) {
  console.error(`Provisioning failed (${response.status}): ${body}`);
  process.exit(1);
}
console.log(body);
