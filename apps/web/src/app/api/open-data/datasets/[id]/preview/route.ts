import { NextResponse } from "next/server";
import { openDataDatasetSchema } from "@civitas/contracts";
import { OPEN_DATA_UUID_PATTERN } from "@/lib/open-data";
import { proxyStaffOpenData } from "../../../proxy";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function preview(
  request: Request,
  context: RouteContext,
  method: "GET" | "POST",
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!OPEN_DATA_UUID_PATTERN.test(id)) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid dataset id" } },
      { status: 400 },
    );
  }
  return proxyStaffOpenData(request, {
    path: `/open-data/datasets/${id}/preview`,
    permission: "layers:write",
    method,
    ...(method === "POST" ? { body: {} } : {}),
    query: "",
    schema: openDataDatasetSchema,
  });
}

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  return preview(request, context, "GET");
}

export async function POST(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  return preview(request, context, "POST");
}
