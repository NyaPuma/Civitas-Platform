import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

async function accessToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(ACCESS_COOKIE)?.value ?? null;
}

function unauthorized(): NextResponse {
  return NextResponse.json(
    { error: { code: "unauthorized", message: "Sign in required" } },
    { status: 401 },
  );
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const token = await accessToken();
  if (!token) return unauthorized();
  const { id } = await params;
  return upstreamJson(`${operationsUrl()}/protection/plans/${id}`, {
    headers: { authorization: `Bearer ${token}` },
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const token = await accessToken();
  if (!token) return unauthorized();
  const { id } = await params;
  return upstreamJson(`${operationsUrl()}/protection/plans/${id}`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: await request.text(),
  });
}
