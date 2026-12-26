import { currentTrace } from "./trace.ts";

export interface LoggerOptions {
  level: string;
  service: string;
  environment: string;
}

/**
 * Query parameters whose values must never reach access logs (OAuth
 * callbacks carry single-use codes and login state in the URL).
 */
const SENSITIVE_QUERY_PARAMS = new Set([
  "code",
  "state",
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "assertion",
  "nonce",
  "client_secret",
  "password",
  "secret",
]);

/** Replaces sensitive query values in a request URL; other params pass through. */
export function redactSensitiveQueryParams(url: string): string {
  const queryStart = url.indexOf("?");
  if (queryStart === -1) return url;
  const params = new URLSearchParams(url.slice(queryStart + 1));
  let changed = false;
  for (const key of [...params.keys()]) {
    if (SENSITIVE_QUERY_PARAMS.has(key.toLowerCase())) {
      params.set(key, "[redacted]");
      changed = true;
    }
  }
  return changed ? `${url.slice(0, queryStart)}?${params.toString()}` : url;
}

interface SerializedRequestInput {
  url?: string;
  method?: string;
  httpVersion?: string;
  hostname?: string;
  headers?: Record<string, string | string[] | undefined>;
}

/**
 * Options for Fastify's built-in pino logger: structured JSON, secret
 * redaction, and the current trace id on every line. The request serializer
 * mirrors Fastify's default shape but redacts sensitive query parameters
 * from the logged URL.
 */
export function loggerOptions(options: LoggerOptions) {
  return {
    level: options.level,
    base: { service: options.service, env: options.environment },
    messageKey: "message",
    timestamp: () => `,"time":"${new Date().toISOString()}"`,
    mixin: () => {
      const trace = currentTrace();
      return trace ? { traceId: trace.traceId } : {};
    },
    serializers: {
      req: (request: SerializedRequestInput) => ({
        method: request.method,
        url:
          typeof request.url === "string"
            ? redactSensitiveQueryParams(request.url)
            : request.url,
        version: request.httpVersion,
        hostname: request.hostname,
        headers: request.headers,
      }),
    },
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        'res.headers["set-cookie"]',
        "password",
        "*.password",
        "token",
        "*.token",
        "accessToken",
        "*.accessToken",
        "refreshToken",
        "*.refreshToken",
        "ticket",
        "*.ticket",
      ],
      censor: "[redacted]",
    },
  };
}
