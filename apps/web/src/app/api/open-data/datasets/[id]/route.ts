import { NextResponse } from "next/server";
import {
  openDataDatasetSchema,
  openDataDatasetUpdateSchema,
} from "@civitas/contracts";
import { OPEN_DATA_UUID_PATTERN } from "@/lib/open-data";
import { proxyStaffOpenData } from "../../proxy";

interface RouteContext {
  params: Promise<{ id: string }>;
}

function invalidRequest(message: string): NextResponse {
  return NextResponse.json(
    { error: { code: "invalid_request", message } },
    { status: 400 },
  );
}

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!OPEN_DATA_UUID_PATTERN.test(id)) return invalidRequest("Invalid dataset id");
  return proxyStaffOpenData(request, {
    path: `/open-data/datasets/${id}`,
    permission: "layers:read",
    query: "",
    schema: openDataDatasetSchema,
  });
}

export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!OPEN_DATA_UUID_PATTERN.test(id)) return invalidRequest("Invalid dataset id");
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return invalidRequest("Invalid dataset update");
  }
  const { expectedVersion, ...metadata } = body as Record<string, unknown>;
  const parsed = openDataDatasetUpdateSchema.safeParse(metadata);
  if (
    !parsed.success ||
    Object.keys(parsed.data).length === 0 ||
    !Number.isInteger(expectedVersion) ||
    typeof expectedVersion !== "number" ||
    expectedVersion < 1
  ) {
    return invalidRequest("Invalid dataset update or expectedVersion");
  }
  return proxyStaffOpenData(request, {
    path: `/open-data/datasets/${id}`,
    permission: "layers:write",
    method: "PATCH",
    body: { ...parsed.data, expectedVersion },
    query: "",
    schema: openDataDatasetSchema,
  });
}
