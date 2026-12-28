import { describe, expect, it, vi } from "vitest";
import type { NatsConnection } from "nats";
import {
  OPEN_DATA_EXPORT_DURABLE,
  OPEN_DATA_EXPORT_SUBJECT,
  ensureEventInfrastructure,
} from "../../src/nats.ts";

describe("open data export NATS infrastructure", () => {
  it("uses a dedicated durable with an exact subject filter", async () => {
    const addConsumer = vi.fn(
      async (
        _stream: string,
        _config: { durable_name?: string; filter_subject?: string },
      ) => ({}),
    );
    const getConsumer = vi.fn(async (_stream: string, name: string) => ({
      name,
    }));
    const connection = {
      jetstreamManager: async () => ({
        streams: {
          info: vi.fn(async () => {
            throw new Error("missing stream");
          }),
          add: vi.fn(async () => ({})),
        },
        consumers: {
          info: vi.fn(async () => {
            throw new Error("missing consumer");
          }),
          add: addConsumer,
        },
      }),
      jetstream: () => ({
        consumers: { get: getConsumer },
      }),
    } as unknown as NatsConnection;

    const infrastructure = await ensureEventInfrastructure(connection);
    const exportRegistration = addConsumer.mock.calls.find(
      ([, config]) =>
        (config as { durable_name?: string }).durable_name ===
        OPEN_DATA_EXPORT_DURABLE,
    );
    expect(exportRegistration).toBeDefined();
    expect(
      (exportRegistration?.[1] as { filter_subject?: string }).filter_subject,
    ).toBe(OPEN_DATA_EXPORT_SUBJECT);
    expect(OPEN_DATA_EXPORT_SUBJECT).toBe(
      "civitas.events.geospatial.open-data-export.requested",
    );
    expect(infrastructure.exportConsumer).toBe(
      infrastructure.openDataExportConsumer,
    );
  });
});
