import { randomUUID, timingSafeEqual } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import { ZodError } from "zod";
import {
  MetricsRegistry,
  initTelemetry,
  loggerOptions,
  runWithTrace,
  shutdownTelemetry,
  startServerSpan,
} from "@civitas/observability";
import { TenantContextError } from "@civitas/tenancy";
import { AppError, RateLimitError } from "./errors.ts";
import type { QuotaBackend } from "./tenant-quota.ts";
import type { TokenVerifier } from "./auth.ts";
import { bearerToken } from "./auth.ts";

export interface ReadinessCheck {
  name: string;
  check: () => Promise<void>;
}

export interface ServiceAppOptions {
  service: string;
  trustProxy?: boolean;
  logLevel?: string;
  environment?: string;
  bodyLimitBytes?: number;
  readinessChecks?: ReadinessCheck[];
  onShutdown?: Array<() => Promise<void>>;
  /** Enables per-tenant request quotas on routes carrying a bearer token. */
  tenantQuota?: QuotaBackend;
  verifyToken?: TokenVerifier;
  /**
   * Route templates (e.g. "/auth/me") that never consume quota. Session
   * introspection is called by the web BFF on every page render; counting it
   * against the tenant API budget turns normal browsing into 429s that look
   * like sign-outs.
   */
  quotaExemptRoutes?: readonly string[];
  /**
   * When set (option or METRICS_TOKEN env), /metrics requires this bearer
   * token. Unset keeps the scrape-friendly open endpoint for private
   * networks; set it whenever services bind beyond trusted infrastructure.
   */
  metricsToken?: string;
}

export interface ServiceApp {
  app: FastifyInstance;
  metrics: MetricsRegistry;
}

/**
 * Common HTTP runtime: structured logging with redaction, W3C trace context,
 * metrics, typed error mapping, health/readiness/metrics endpoints and
 * graceful shutdown.
 */
export async function createServiceApp(
  options: ServiceAppOptions,
): Promise<ServiceApp> {
  const app = Fastify({
    logger: loggerOptions({
      level: options.logLevel ?? "info",
      service: options.service,
      environment: options.environment ?? "development",
    }),
    trustProxy: options.trustProxy ?? false,
    bodyLimit: options.bodyLimitBytes ?? 1024 * 1024,
    genReqId: () => randomUUID(),
  });

  const metrics = new MetricsRegistry();
  const requests = metrics.counter(
    "http_requests_total",
    "HTTP requests by method, route template and status",
  );
  const requestErrors = metrics.counter(
    "http_request_errors_total",
    "HTTP 5xx responses by method and route template",
  );
  const requestDuration = metrics.histogram(
    "http_request_duration_seconds",
    "HTTP request duration in seconds",
  );

  initTelemetry({ serviceName: options.service });

  const requestFinishers = new WeakMap<object, (statusCode: number) => void>();

  app.addHook("onRequest", (request, reply, done) => {
    const { traceContext, finish } = startServerSpan(
      `${request.method} ${request.routeOptions?.url ?? request.url.split("?")[0]}`,
      request.headers,
      { "http.method": request.method, "http.target": request.url.split("?")[0] ?? "/" },
    );
    requestFinishers.set(request, finish);
    reply.header("x-trace-id", traceContext.traceId);
    runWithTrace(traceContext, done);
  });

  app.addHook("onResponse", (request, reply, done) => {
    requestFinishers.get(request)?.(reply.statusCode);
    const route = request.routeOptions?.url ?? "unmatched";
    const method = request.method;
    const status = reply.statusCode;
    requests.inc({ method, route, status: String(status) });
    requestDuration.observe(reply.elapsedTime / 1000, {
      method,
      route,
      status: String(status),
    });
    if (status >= 500) requestErrors.inc({ method, route });
    done();
  });

  if (options.tenantQuota && options.verifyToken) {
    const quota = options.tenantQuota;
    const verifyToken = options.verifyToken;
    const exempt = new Set(options.quotaExemptRoutes ?? []);
    app.addHook("preHandler", async (request) => {
      if (exempt.has(request.routeOptions.url ?? "")) return;
      const token = bearerToken(request.headers.authorization);
      if (!token) return; // public or unauthenticated route: the handler decides
      try {
        const claims = await verifyToken(token);
        const result = await quota.consume(claims.tid);
        if (!result.allowed) throw new RateLimitError(result.retryAfterSeconds);
      } catch (error) {
        // Invalid credentials are the handler's 401, not a quota decision.
        if (error instanceof RateLimitError) throw error;
      }
    });
  }

  app.get("/health", async () => ({
    status: "ok",
    service: options.service,
    uptimeSeconds: Math.round(process.uptime()),
  }));

  app.get("/ready", async (_request, reply) => {
    const checks: Record<string, string> = {};
    let ready = true;
    for (const check of options.readinessChecks ?? []) {
      try {
        await check.check();
        checks[check.name] = "ok";
      } catch {
        checks[check.name] = "unavailable";
        ready = false;
      }
    }
    return reply.code(ready ? 200 : 503).send({
      status: ready ? "ready" : "not_ready",
      checks,
    });
  });

  app.get("/metrics", async (request, reply) => {
    const token = options.metricsToken ?? process.env.METRICS_TOKEN;
    if (token) {
      const presented = bearerToken(request.headers.authorization) ?? "";
      const expected = Buffer.from(token);
      const actual = Buffer.from(presented);
      const matches =
        actual.length === expected.length && timingSafeEqual(actual, expected);
      if (!matches) {
        return reply
          .code(401)
          .send({ error: { code: "unauthorized", message: "Authentication required" } });
      }
    }
    return reply
      .code(200)
      .type("text/plain; version=0.0.4")
      .send(metrics.render());
  });

  app.setNotFoundHandler(async (_request, reply) => {
    return reply
      .code(404)
      .send({ error: { code: "not_found", message: "Route not found" } });
  });

  app.setErrorHandler(async (error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: {
          code: "invalid_request",
          message: "Invalid request",
          details: error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      });
    }
    if (error instanceof TenantContextError) {
      return reply.code(error.httpStatus).send({
        error: { code: error.code, message: error.message },
      });
    }
    if (error instanceof AppError) {
      if (error instanceof RateLimitError) {
        reply.header("retry-after", String(error.retryAfterSeconds));
      }
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
      });
    }
    const frameworkStatus = (error as { statusCode?: unknown }).statusCode;
    if (typeof frameworkStatus === "number" && frameworkStatus < 500) {
      return reply.code(frameworkStatus).send({
        error: {
          code: (error as { code?: string }).code ?? "bad_request",
          message: (error as Error).message,
        },
      });
    }
    request.log.error({ err: error }, "unhandled request error");
    return reply
      .code(500)
      .send({ error: { code: "internal_error", message: "Internal server error" } });
  });

  app.addHook("onClose", async () => {
    for (const shutdown of options.onShutdown ?? []) {
      await shutdown();
    }
    await shutdownTelemetry();
  });

  return { app, metrics };
}

export async function startService(
  app: FastifyInstance,
  options: { port: number; host?: string },
): Promise<void> {
  await app.listen({
    port: options.port,
    host: options.host ?? process.env.HOST ?? "0.0.0.0",
  });
  const shutdown = (signal: NodeJS.Signals) => {
    app.log.info({ signal }, "shutting down");
    app
      .close()
      .then(() => process.exit(0))
      .catch((error: unknown) => {
        app.log.error({ err: error }, "shutdown failed");
        process.exit(1);
      });
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
