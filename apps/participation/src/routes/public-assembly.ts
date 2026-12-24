import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { listPublicDocumentsResponseSchema } from "@civitas/contracts";
import { NotFoundError } from "@civitas/service-kit";
import { requestHost, type TenantResolver } from "@civitas/tenancy";
import { requireHostTenant } from "../host-tenant.ts";
import {
  getPublicAssemblyMeeting,
  listPublicAssemblyMeetings,
  mapPublicMeeting,
} from "../assemblies.ts";

/** A minutes document confirmed public through the documents public route. */
export interface PublicMinutesLink {
  title: string;
  url: string;
}

/**
 * Resolves an internal minutes document id to a public link, or null when the
 * document is not public. The id itself is never projected to citizens.
 */
export type MinutesResolver = (
  host: string,
  documentId: string,
) => Promise<PublicMinutesLink | null>;

export interface PublicAssemblyRouteDeps {
  pool: Pool;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
  resolveMinutes?: MinutesResolver;
}

/**
 * Production resolver: asks the documents service's host-resolved public
 * route for this tenant's public documents and matches the id there. Any
 * failure fails closed to no minutes link.
 */
export function createPublicMinutesResolver(documentsUrl: string): MinutesResolver {
  return async (host, documentId) => {
    try {
      const response = await fetch(`${documentsUrl}/public/documents`, {
        headers: { "x-forwarded-host": host },
        signal: AbortSignal.timeout(2_000),
      });
      if (!response.ok) return null;
      const parsed = listPublicDocumentsResponseSchema.safeParse(
        await response.json(),
      );
      if (!parsed.success) return null;
      const document = parsed.data.items.find((item) => item.id === documentId);
      return document ? { title: document.title, url: document.url } : null;
    } catch {
      return null;
    }
  };
}

const idParamsSchema = z.object({ id: z.string().uuid() });

/**
 * Unauthenticated read path for the citizen assembly portal. The tenant comes
 * from the host (never from the browser) and only published, completed or
 * archived meetings are projected, with their agenda, motions and published
 * voting records. Draft/scheduled meetings and unpublished records 404 or
 * stay absent.
 */
export function registerPublicAssemblyRoutes(
  app: FastifyInstance,
  deps: PublicAssemblyRouteDeps,
): void {
  app.get("/public/assemblies", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const items = await listPublicAssemblyMeetings(deps.pool, tenant.tenantId);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", items });
  });

  app.get("/public/assemblies/:id", async (request, reply) => {
    const tenant = await requireHostTenant(request, deps);
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Assembly meeting not found");
    const { meeting, agendaItems } = await getPublicAssemblyMeeting(
      deps.pool,
      tenant.tenantId,
      parsed.data.id,
    );
    let minutes: PublicMinutesLink | null = null;
    if (meeting.minutesDocumentId && deps.resolveMinutes) {
      const host =
        requestHost({
          host: request.headers.host,
          forwardedHost: request.headers["x-forwarded-host"] as
            | string
            | undefined,
          trustProxy: deps.trustProxy,
        }) ?? "";
      try {
        minutes = await deps.resolveMinutes(host, meeting.minutesDocumentId);
      } catch {
        minutes = null;
      }
    }
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ ...mapPublicMeeting(meeting), minutes, agendaItems });
  });
}
