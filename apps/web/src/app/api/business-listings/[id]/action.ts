import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { geospatialUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function proxyBusinessAction(
  request: Request,
  id: string,
  action: string,
): Promise<NextResponse> {
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  if (!UUID.test(id)) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid listing id" } },
      { status: 400 },
    );
  }
  return upstreamJson(
    `${geospatialUrl()}/business-listings/${id}/${action}`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: await request.text(),
    },
  );
}
