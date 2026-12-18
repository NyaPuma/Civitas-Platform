import { currentTrace } from "./trace.ts";

export interface LoggerOptions {
  level: string;
  service: string;
  environment: string;
}

/**
 * Options for Fastify's built-in pino logger: structured JSON, secret
 * redaction, and the current trace id on every line.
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
