import type { NextResponse } from "next/server";
import { proxyEditorialAction } from "../action.ts";

export async function POST(
  request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await segment.params;
  return proxyEditorialAction(request, id, "request-changes");
}
