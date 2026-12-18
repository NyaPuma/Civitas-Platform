import {
  SpanKind,
  SpanStatusCode,
  context,
  propagation,
  trace,
  type Span,
  type Tracer,
} from "@opentelemetry/api";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";
import type { TraceContext } from "./trace.ts";
import { continueOrStartTrace } from "./trace.ts";

let provider: NodeTracerProvider | null = null;

export interface TelemetryOptions {
  serviceName: string;
  endpoint?: string;
}

/**
 * Registers an OTLP HTTP trace exporter when an endpoint is configured.
 * Without an endpoint the OpenTelemetry API stays a no-op but still yields
 * valid span contexts, so trace ids remain consistent in logs.
 */
export function initTelemetry(options: TelemetryOptions): boolean {
  const endpoint =
    options.endpoint ?? process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint) return false;
  const exporter = new OTLPTraceExporter({
    url: `${endpoint.replace(/\/$/, "")}/v1/traces`,
  });
  provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: options.serviceName,
    }),
    spanProcessors: [
      new BatchSpanProcessor(exporter, { maxQueueSize: 1000 }),
    ],
  });
  provider.register();
  return true;
}

export function getTracer(): Tracer {
  return trace.getTracer("civitas", "0.1.0");
}

export async function shutdownTelemetry(): Promise<void> {
  await provider?.shutdown();
  provider = null;
}

function toTraceContext(span: Span): TraceContext {
  const spanContext = span.spanContext();
  return {
    traceId: spanContext.traceId,
    spanId: spanContext.spanId,
    flags: spanContext.traceFlags.toString(16).padStart(2, "0"),
  };
}

/** Starts a server span continuing an inbound W3C trace context, if valid. */
export function startServerSpan(
  name: string,
  headers: Record<string, unknown>,
  attributes: Record<string, string | number>,
): { traceContext: TraceContext; finish: (statusCode: number) => void } {
  const parent = propagation.extract(context.active(), headers);
  const span = getTracer().startSpan(
    name,
    { kind: SpanKind.SERVER, attributes },
    parent,
  );
  const spanContext = span.spanContext();
  // Without a registered provider the no-op tracer returns an all-zero span
  // context; fall back to locally generated ids so logs stay traceable.
  const traceContext =
    spanContext.traceId === "00000000000000000000000000000000"
      ? continueOrStartTrace(headers.traceparent as string | undefined)
      : toTraceContext(span);
  return {
    traceContext,
    finish: (statusCode) =>
      endSpan(
        span,
        { "http.status_code": statusCode },
        statusCode >= 500 ? new Error(`HTTP ${statusCode}`) : undefined,
      ),
  };
}

/** Starts a child span from an event envelope traceparent. */
export function startChildSpan(
  name: string,
  traceparent: string | undefined,
  attributes: Record<string, string | number>,
): Span {
  const parent = traceparent
    ? propagation.extract(context.active(), { traceparent })
    : context.active();
  return getTracer().startSpan(name, { attributes }, parent);
}

export function endSpan(
  span: Span,
  attributes: Record<string, string | number>,
  error?: unknown,
): void {
  span.setAttributes(attributes);
  if (error !== undefined) {
    span.setStatus({ code: SpanStatusCode.ERROR });
    span.recordException(error instanceof Error ? error : String(error));
  }
  span.end();
}
