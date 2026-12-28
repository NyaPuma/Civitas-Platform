import { NextResponse } from "next/server";
import { openDataDatasetSchema } from "@civitas/contracts";
import { OPEN_DATA_UUID_PATTERN } from "@/lib/open-data";
import { proxyStaffOpenData } from "../../proxy";

export interface OpenDataActionContext {
  params: Promise<{ id: string }>;
}

export async function openDataAction(
  request: Request,
  context: OpenDataActionContext,
  action: "publish" | "withdraw",
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!OPEN_DATA_UUID_PATTERN.test(id)) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid dataset id" } },
      { status: 400 },
    );
  }
  const body = await request.json().catch(() => null);
  const expectedVersion =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>).expectedVersion
      : null;
  if (
    typeof expectedVersion !== "number" ||
    !Number.isInteger(expectedVersion) ||
    expectedVersion < 1
  ) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid expectedVersion" } },
      { status: 400 },
    );
  }
  return proxyStaffOpenData(request, {
    path: `/open-data/datasets/${id}/${action}`,
    permission: "layers:write",
    method: "POST",
    body: { expectedVersion },
    query: "",
    schema: openDataDatasetSchema,
  });
}
