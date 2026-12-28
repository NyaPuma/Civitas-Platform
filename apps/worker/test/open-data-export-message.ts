import type { JsMsg } from "nats";

export interface TestJsMsgInput {
  subject: string;
  data: Uint8Array;
  deliveryCount: number;
  ack: JsMsg["ack"];
  nak: JsMsg["nak"];
  working: JsMsg["working"];
}

/** Builds a complete JsMsg-shaped test message, including the real API methods. */
export function makeOpenDataExportMessage(
  input: TestJsMsgInput,
): JsMsg {
  return {
    redelivered: input.deliveryCount > 1,
    info: {
      domain: "",
      stream: "CIVITAS_EVENTS",
      consumer: "geospatial-open-data-exports",
      deliveryCount: input.deliveryCount,
      redeliveryCount: input.deliveryCount,
      redelivered: input.deliveryCount > 1,
      streamSequence: input.deliveryCount,
      deliverySequence: input.deliveryCount,
      timestampNanos: 0,
      pending: 0,
    },
    seq: input.deliveryCount,
    headers: undefined,
    data: input.data,
    subject: input.subject,
    sid: 1,
    ack: input.ack,
    nak: input.nak,
    working: input.working,
    next: () => undefined,
    term: () => undefined,
    ackAck: async () => true,
    json: <T>() => undefined as T,
    string: () => "",
  };
}
