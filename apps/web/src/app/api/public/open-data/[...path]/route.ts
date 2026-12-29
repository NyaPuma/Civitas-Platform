import { NextResponse } from "next/server";
import {
  openDataPublicExportSchema,
  openDataPublicItemsQuerySchema,
} from "@civitas/contracts";
import { OPEN_DATA_SLUG_PATTERN, OPEN_DATA_UUID_PATTERN } from "@/lib/open-data";
import { proxyPublicOpenData } from "../proxy";

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

function invalid(): NextResponse {
  return NextResponse.json(
    { error: { code: "invalid_request", message: "Invalid public resource" } },
    { status: 400 },
  );
}

function validSlug(value: string | undefined): value is string {
  return Boolean(
    value && value.length <= 80 && OPEN_DATA_SLUG_PATTERN.test(value),
  );
}

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const { path } = await context.params;
  if (
    path.length === 0 ||
    path.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    return invalid();
  }
  const [root, ...rest] = path;
  if (root === "exports") {
    if (rest.length !== 1 || !OPEN_DATA_UUID_PATTERN.test(rest[0]!)) {
      return invalid();
    }
    return proxyPublicOpenData(request, {
      path: `/exports/${rest[0]}`,
      query: "",
      schema: openDataPublicExportSchema,
      notFound: true,
    });
  }
  if (root === "dcat") {
    if (rest.length === 0) {
      return proxyPublicOpenData(request, { path: "/dcat", query: "" });
    }
    if (rest.length === 2 && rest[0] === "datasets" && validSlug(rest[1])) {
      return proxyPublicOpenData(request, {
        path: `/dcat/datasets/${encodeURIComponent(rest[1])}`,
        query: "",
        notFound: true,
      });
    }
    return invalid();
  }
  if (root !== "ogc") return invalid();
  if (rest.length === 0) {
    return proxyPublicOpenData(request, { path: "/ogc", query: "" });
  }
  if (rest.length === 1 && (rest[0] === "conformance" || rest[0] === "api")) {
    return proxyPublicOpenData(request, {
      path: `/ogc/${rest[0]}`,
      query: "",
    });
  }
  if (rest[0] !== "collections") return invalid();
  if (rest.length === 1) {
    return proxyPublicOpenData(request, { path: "/ogc/collections", query: "" });
  }
  const slug = rest[1];
  if (!validSlug(slug)) return invalid();
  const collectionPath = `/ogc/collections/${encodeURIComponent(slug)}`;
  if (rest.length === 2) {
    return proxyPublicOpenData(request, {
      path: collectionPath,
      query: "",
      notFound: true,
    });
  }
  if (rest[2] !== "items" || rest.length > 4) return invalid();
  const featureId = rest[3];
  if (featureId && (featureId.length > 200 || featureId === "." || featureId === "..")) {
    return invalid();
  }
  const url = new URL(request.url);
  const parsed = openDataPublicItemsQuerySchema.safeParse(
    Object.fromEntries(url.searchParams.entries()),
  );
  if (!parsed.success) return invalid();
  const query = new URLSearchParams();
  if (parsed.data.bbox) query.set("bbox", parsed.data.bbox.join(","));
  if (parsed.data.datetime) query.set("datetime", parsed.data.datetime);
  query.set("limit", String(parsed.data.limit));
  query.set("offset", String(parsed.data.offset));
  return proxyPublicOpenData(request, {
    path: `${collectionPath}/items${featureId ? `/${encodeURIComponent(featureId)}` : ""}`,
    query: query.toString(),
    notFound: true,
  });
}
