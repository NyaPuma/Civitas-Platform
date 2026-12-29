import { NextResponse } from "next/server";
import { openDataPublicDatasetListResponseSchema } from "@civitas/contracts";
import {
  openDataListQueryString,
  parsePublicOpenDataQuery,
} from "@/lib/open-data-client";
import { proxyPublicOpenData } from "../proxy";

export async function GET(request: Request): Promise<NextResponse> {
  const parsed = parsePublicOpenDataQuery(new URL(request.url).searchParams);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid catalogue query" } },
      { status: 400 },
    );
  }
  return proxyPublicOpenData(request, {
    path: "/datasets",
    query: openDataListQueryString(parsed.data),
    schema: openDataPublicDatasetListResponseSchema,
  });
}
