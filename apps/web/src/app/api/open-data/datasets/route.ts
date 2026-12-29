import { NextResponse } from "next/server";
import {
  OPEN_DATA_DEFAULT_LIST_LIMIT,
  OPEN_DATA_MAX_LIST_LIMIT,
  OPEN_DATA_PUBLICATION_STATES,
  openDataDatasetInputSchema,
  openDataDatasetListResponseSchema,
  openDataDatasetSchema,
  type OpenDataPublicationState,
} from "@civitas/contracts";
import { proxyStaffOpenData } from "../proxy";

function invalidRequest(message: string): NextResponse {
  return NextResponse.json(
    { error: { code: "invalid_request", message } },
    { status: 400 },
  );
}

function staffQuery(request: Request): string | null {
  const url = new URL(request.url);
  const limit = Number(url.searchParams.get("limit") ?? OPEN_DATA_DEFAULT_LIST_LIMIT);
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const q = url.searchParams.get("q") ?? undefined;
  const status = url.searchParams.get("status") ?? undefined;
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > OPEN_DATA_MAX_LIST_LIMIT ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    (q !== undefined && q.length > 200) ||
    (status !== undefined &&
      !OPEN_DATA_PUBLICATION_STATES.includes(status as OpenDataPublicationState))
  ) {
    return null;
  }
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (status) params.set("status", status);
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  return params.toString();
}

export async function GET(request: Request): Promise<NextResponse> {
  const query = staffQuery(request);
  if (query === null) return invalidRequest("Invalid dataset query");
  return proxyStaffOpenData(request, {
    path: "/open-data/datasets",
    permission: "layers:read",
    query,
    schema: openDataDatasetListResponseSchema,
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  const parsed = openDataDatasetInputSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) return invalidRequest("Invalid dataset metadata");
  return proxyStaffOpenData(request, {
    path: "/open-data/datasets",
    permission: "layers:write",
    method: "POST",
    body: parsed.data,
    query: "",
    schema: openDataDatasetSchema,
  });
}
