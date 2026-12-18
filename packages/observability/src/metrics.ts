type Labels = Record<string, string>;

const DEFAULT_BUCKETS = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10,
];

function seriesKey(labels: Labels): string {
  return Object.keys(labels)
    .sort()
    .map((key) => `${key}=${labels[key]}`)
    .join(",");
}

function escapeLabel(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
}

function renderLabels(labels: Labels, extra?: [string, string]): string {
  const entries = Object.entries(labels).sort(([a], [b]) => a.localeCompare(b));
  if (extra) entries.push(extra);
  if (entries.length === 0) return "";
  return `{${entries
    .map(([key, value]) => `${key}="${escapeLabel(value)}"`)
    .join(",")}}`;
}

abstract class MetricBase {
  readonly series = new Map<string, Labels>();

  constructor(
    readonly name: string,
    readonly help: string,
    readonly type: "counter" | "gauge" | "histogram",
  ) {}

  abstract render(): string[];

  protected labelsFor(labels: Labels): Labels {
    const key = seriesKey(labels);
    let stored = this.series.get(key);
    if (!stored) {
      stored = { ...labels };
      this.series.set(key, stored);
    }
    return stored;
  }
}

export class Counter extends MetricBase {
  private readonly values = new Map<string, number>();

  constructor(name: string, help: string) {
    super(name, help, "counter");
  }

  inc(labels: Labels = {}, value = 1): void {
    if (value < 0) throw new Error("Counters can only increase");
    const key = seriesKey(this.labelsFor(labels));
    this.values.set(key, (this.values.get(key) ?? 0) + value);
  }

  value(): number {
    let total = 0;
    for (const value of this.values.values()) total += value;
    return total;
  }

  render(): string[] {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} counter`];
    for (const [key, value] of this.values) {
      lines.push(`${this.name}${renderLabels(this.series.get(key) ?? {})} ${value}`);
    }
    return lines;
  }
}

export class Gauge extends MetricBase {
  private readonly values = new Map<string, number>();

  constructor(name: string, help: string) {
    super(name, help, "gauge");
  }

  set(value: number, labels: Labels = {}): void {
    const key = seriesKey(this.labelsFor(labels));
    this.values.set(key, value);
  }

  add(value: number, labels: Labels = {}): void {
    const key = seriesKey(this.labelsFor(labels));
    this.values.set(key, (this.values.get(key) ?? 0) + value);
  }

  render(): string[] {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} gauge`];
    for (const [key, value] of this.values) {
      lines.push(`${this.name}${renderLabels(this.series.get(key) ?? {})} ${value}`);
    }
    return lines;
  }
}

interface HistogramSeries {
  labels: Labels;
  buckets: number[];
  count: number;
  sum: number;
}

export class Histogram extends MetricBase {
  private readonly data = new Map<string, HistogramSeries>();

  constructor(
    name: string,
    help: string,
    readonly buckets: readonly number[] = DEFAULT_BUCKETS,
  ) {
    super(name, help, "histogram");
  }

  observe(value: number, labels: Labels = {}): void {
    const stored = this.labelsFor(labels);
    const key = seriesKey(stored);
    let entry = this.data.get(key);
    if (!entry) {
      entry = {
        labels: stored,
        buckets: this.buckets.map(() => 0),
        count: 0,
        sum: 0,
      };
      this.data.set(key, entry);
    }
    entry.count += 1;
    entry.sum += value;
    this.buckets.forEach((bound, index) => {
      if (value <= bound) {
        entry.buckets[index] = (entry.buckets[index] ?? 0) + 1;
      }
    });
  }

  render(): string[] {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} histogram`];
    for (const entry of this.data.values()) {
      const base = renderLabels(entry.labels).slice(1, -1);
      this.buckets.forEach((bound, index) => {
        const labels = base
          ? `{${base},le="${bound}"}`
          : `{le="${bound}"}`;
        lines.push(`${this.name}_bucket${labels} ${entry.buckets[index] ?? 0}`);
      });
      const infLabels = base ? `{${base},le="+Inf"}` : `{le="+Inf"}`;
      lines.push(`${this.name}_bucket${infLabels} ${entry.count}`);
      lines.push(`${this.name}_sum${renderLabels(entry.labels)} ${entry.sum}`);
      lines.push(`${this.name}_count${renderLabels(entry.labels)} ${entry.count}`);
    }
    return lines;
  }
}

export class MetricsRegistry {
  private readonly metrics: MetricBase[] = [];

  counter(name: string, help: string): Counter {
    const existing = this.metrics.find((metric) => metric.name === name);
    if (existing) {
      if (!(existing instanceof Counter)) throw new Error(`Metric ${name} already registered with another type`);
      return existing;
    }
    const metric = new Counter(name, help);
    this.metrics.push(metric);
    return metric;
  }

  gauge(name: string, help: string): Gauge {
    const existing = this.metrics.find((metric) => metric.name === name);
    if (existing) {
      if (!(existing instanceof Gauge)) throw new Error(`Metric ${name} already registered with another type`);
      return existing;
    }
    const metric = new Gauge(name, help);
    this.metrics.push(metric);
    return metric;
  }

  histogram(name: string, help: string, buckets?: readonly number[]): Histogram {
    const existing = this.metrics.find((metric) => metric.name === name);
    if (existing) {
      if (!(existing instanceof Histogram)) throw new Error(`Metric ${name} already registered with another type`);
      return existing;
    }
    const metric = new Histogram(name, help, buckets);
    this.metrics.push(metric);
    return metric;
  }

  render(): string {
    return this.metrics.flatMap((metric) => metric.render()).join("\n") + "\n";
  }
}
