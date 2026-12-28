import { describe, expect, it, vi } from "vitest";
import type { Pool } from "@civitas/db";
import type { JetStreamClient, JsMsg, NatsConnection } from "nats";
import {
  OPEN_DATA_EXPORT_DURABLE,
  OPEN_DATA_EXPORT_SUBJECT,
  ensureEventInfrastructure,
} from "../../src/nats.ts";
import {
  OPEN_DATA_EXPORT_MAX_DELIVERIES,
  handleOpenDataExportMessage,
} from "../../src/open-data-export.ts";
import { makeOpenDataExportMessage } from "../open-data-export-message.ts";

const logger = { info: () => {}, warn: () => {}, error: () => {} };

async function setupInfrastructure() {
  const addConsumer = vi.fn(
    async (
      _stream: string,
      _config: {
        durable_name?: string;
        filter_subject?: string;
        max_deliver?: number;
      },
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
    ([, config]) => config.durable_name === OPEN_DATA_EXPORT_DURABLE,
  );
  return { infrastructure, exportRegistration };
}

function invalidMessage(deliveryCount: number): {
  message: JsMsg;
  ack: ReturnType<typeof vi.fn>;
  nak: ReturnType<typeof vi.fn>;
  working: ReturnType<typeof vi.fn>;
} {
  const ack = vi.fn();
  const nak = vi.fn();
  const working = vi.fn();
  return {
    message: makeOpenDataExportMessage({
      subject: OPEN_DATA_EXPORT_SUBJECT,
      data: new TextEncoder().encode("{not json"),
      deliveryCount,
      ack,
      nak,
      working,
    }),
    ack,
    nak,
    working,
  };
}

function handlerOptions(
  publishDeadLetter: (
    subject: string,
    raw: Uint8Array,
    metadata: { deliveryCount: number; reason: string },
  ) => Promise<void>,
) {
  return {
    js: {} as JetStreamClient,
    deps: { geospatialPool: {} as Pool, logger },
    publishDeadLetter,
  };
}

describe("open data export NATS infrastructure", () => {
  it("uses a dedicated durable with an exact subject filter and bounded delivery", async () => {
    const { infrastructure, exportRegistration } =
      await setupInfrastructure();
    expect(exportRegistration).toBeDefined();
    const config = exportRegistration?.[1];
    expect(config?.filter_subject).toBe(OPEN_DATA_EXPORT_SUBJECT);
    expect(config?.max_deliver).toBe(OPEN_DATA_EXPORT_MAX_DELIVERIES);
    expect(OPEN_DATA_EXPORT_SUBJECT).toBe(
      "civitas.events.geospatial.open-data-export.requested",
    );
    expect(infrastructure.exportConsumer).toBe(
      infrastructure.openDataExportConsumer,
    );
  });

  it("applies the registered bound to decode and dead-letter failures", async () => {
    const { exportRegistration } = await setupInfrastructure();
    const maxDeliver =
      exportRegistration?.[1].max_deliver ??
      OPEN_DATA_EXPORT_MAX_DELIVERIES;
    expect(maxDeliver).toBe(OPEN_DATA_EXPORT_MAX_DELIVERIES);
    const publishDeadLetter = vi.fn(async () => undefined);
    const options = handlerOptions(publishDeadLetter);

    const atBound = invalidMessage(maxDeliver);
    await handleOpenDataExportMessage(options, atBound.message);
    expect(publishDeadLetter).toHaveBeenCalledOnce();
    expect(atBound.ack).toHaveBeenCalled();
    expect(atBound.nak).not.toHaveBeenCalled();

    const retry = invalidMessage(maxDeliver - 1);
    await handleOpenDataExportMessage(options, retry.message);
    expect(retry.nak).toHaveBeenCalled();
    expect(retry.ack).not.toHaveBeenCalled();
    expect(publishDeadLetter).toHaveBeenCalledOnce();

    const failedPublish = vi.fn(async () => {
      throw new Error("dead-letter unavailable");
    });
    const failed = invalidMessage(maxDeliver);
    await handleOpenDataExportMessage(
      { ...options, publishDeadLetter: failedPublish },
      failed.message,
    );
    expect(failed.nak).toHaveBeenCalled();
    expect(failed.ack).not.toHaveBeenCalled();
  });
});
