import type { NextResponse } from "next/server";
import { listLayersResponseSchema } from "@civitas/contracts";
import { proxyStaffOpenData } from "../proxy";

export async function GET(request: Request): Promise<NextResponse> {
  return proxyStaffOpenData(request, {
    path: "/layers",
    permission: "layers:read",
    query: "",
    schema: listLayersResponseSchema,
  });
}
