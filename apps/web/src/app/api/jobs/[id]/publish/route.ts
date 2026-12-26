import type { NextResponse } from "next/server";
import { proxyJobAction } from "../action.ts";

export async function POST(
  request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await segment.params;
  return proxyJobAction(request, id, "publish");
}
