const DEFAULT_IDENTITY_URL = "http://127.0.0.1:4001";
const DEFAULT_OPERATIONS_URL = "http://127.0.0.1:4002";

export function identityUrl(): string {
  return process.env.IDENTITY_URL ?? DEFAULT_IDENTITY_URL;
}

export function operationsUrl(): string {
  return process.env.OPERATIONS_URL ?? DEFAULT_OPERATIONS_URL;
}

/** Port of the realtime gateway in development; same origin when unset. */
export function realtimePort(): string | null {
  return process.env.REALTIME_PORT ?? process.env.NEXT_PUBLIC_REALTIME_PORT ?? "4003";
}
