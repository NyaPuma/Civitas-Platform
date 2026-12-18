import { z } from "zod";

export const auditEventSchema = z.object({
  id: z.string().uuid(),
  eventId: z.string().uuid(),
  eventType: z.string(),
  actorType: z.string(),
  actorId: z.string().uuid(),
  aggregateType: z.string(),
  aggregateId: z.string().uuid(),
  aggregateVersion: z.number().int(),
  occurredAt: z.string(),
  recordedAt: z.string(),
});
export type AuditEvent = z.infer<typeof auditEventSchema>;

export const listAuditEventsResponseSchema = z.object({
  items: z.array(auditEventSchema),
  nextCursor: z.string().nullable(),
});
export type ListAuditEventsResponse = z.infer<
  typeof listAuditEventsResponseSchema
>;
