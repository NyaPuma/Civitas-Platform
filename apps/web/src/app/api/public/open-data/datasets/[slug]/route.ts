import { NextResponse } from "next/server";
import { openDataPublicDatasetSchema } from "@civitas/contracts";
import { OPEN_DATA_SLUG_PATTERN } from "@/lib/open-data";
import { proxyPublicOpenData } from "../../proxy";

interface RouteContext {
  params: Promise<{ slug: string }>;
}

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const { slug } = await context.params;
  if (!OPEN_DATA_SLUG_PATTERN.test(slug) || slug.length > 80) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid dataset slug" } },
      { status: 400 },
    );
  }
  return proxyPublicOpenData(request, {
    path: `/datasets/${encodeURIComponent(slug)}`,
    query: "",
    schema: openDataPublicDatasetSchema,
    notFound: true,
  });
}
