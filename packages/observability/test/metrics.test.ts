import { describe, expect, it } from "vitest";
import { MetricsRegistry } from "../src/metrics.ts";

describe("MetricsRegistry", () => {
  it("renders counters, gauges and histograms in Prometheus format", () => {
    const registry = new MetricsRegistry();
    registry.counter("requests_total", "Requests").inc({ route: "/a", status: "200" });
    registry.counter("requests_total", "Requests").inc({ route: "/a", status: "200" }, 2);
    registry.gauge("connections", "Connections").add(3);
    registry.gauge("connections", "Connections").add(-1);
    const histogram = registry.histogram("duration_seconds", "Duration", [0.1, 1]);
    histogram.observe(0.05, { route: "/a" });
    histogram.observe(0.5, { route: "/a" });

    const output = registry.render();
    expect(output).toContain('requests_total{route="/a",status="200"} 3');
    expect(output).toContain("connections 2");
    expect(output).toContain('duration_seconds_bucket{route="/a",le="0.1"} 1');
    expect(output).toContain('duration_seconds_bucket{route="/a",le="1"} 2');
    expect(output).toContain('duration_seconds_bucket{route="/a",le="+Inf"} 2');
    expect(output).toContain('duration_seconds_count{route="/a"} 2');
  });

  it("escapes label values", () => {
    const registry = new MetricsRegistry();
    registry.counter("errors_total", "Errors").inc({ message: 'quote " and \n newline' });
    expect(registry.render()).toContain('message="quote \\" and \\n newline"');
  });

  it("rejects a conflicting metric type", () => {
    const registry = new MetricsRegistry();
    registry.counter("value", "Value");
    expect(() => registry.gauge("value", "Value")).toThrow();
  });
});
