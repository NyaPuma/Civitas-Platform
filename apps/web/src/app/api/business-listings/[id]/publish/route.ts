import type { NextResponse } from "next/server";
import { proxyBusinessAction } from "../action.ts";

export async function POST(
  request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await segment.params;
  return proxyBusinessAction(request, id, "publish");
}
