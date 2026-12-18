import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { documentsUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Redirects to a short-lived signed URL; the object is never proxied. */
export async function GET(
  _request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await segment.params;
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  if (!UUID.test(id)) return new NextResponse(null, { status: 400 });
  const upstream = await fetch(
    `${documentsUrl()}/documents/${id}/download-url`,
    {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    },
  ).catch(() => null);
  if (!upstream || !upstream.ok) {
    return new NextResponse(null, { status: upstream?.status ?? 503 });
  }
  const { url } = (await upstream.json()) as { url: string };
  return NextResponse.redirect(url, 302);
}

export async function DELETE(
  _request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await segment.params;
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  if (!UUID.test(id)) return new NextResponse(null, { status: 400 });
  const upstream = await fetch(`${documentsUrl()}/documents/${id}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${token}` },
  }).catch(() => null);
  return new NextResponse(null, { status: upstream?.status ?? 503 });
}

export async function PATCH(
  request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await segment.params;
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  if (!UUID.test(id)) return new NextResponse(null, { status: 400 });
  const upstream = await fetch(`${documentsUrl()}/documents/${id}`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: await request.text(),
  }).catch(() => null);
  return new NextResponse(await upstream?.text(), {
    status: upstream?.status ?? 503,
    headers: { "content-type": "application/json" },
  });
}
