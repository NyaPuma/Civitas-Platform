import {
  OPEN_DATA_DEFAULT_LIST_LIMIT,
  listLayersResponseSchema,
  openDataDatasetInputSchema,
  openDataDatasetListResponseSchema,
  openDataDatasetSchema,
  openDataDatasetUpdateSchema,
  openDataPublicDatasetListResponseSchema,
  openDataPublicListQuerySchema,
  type Layer,
  type OpenDataDataset,
  type OpenDataDatasetInput,
  type OpenDataDatasetListResponse,
  type OpenDataDatasetUpdateInput,
  type OpenDataPublicDatasetListResponse,
  type OpenDataPublicListQuery,
  type OpenDataPublicationState,
} from "@civitas/contracts";

export interface OpenDataPublicListQueryInput {
  q?: string;
  category?: string;
  keyword?: string;
  limit?: number;
  offset?: number;
}

export interface OpenDataStaffListQueryInput {
  q?: string;
  status?: OpenDataPublicationState;
  limit?: number;
  offset?: number;
}

export type OpenDataResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "not_found" }
  | { kind: "unavailable"; status: number };

export type OpenDataFormResult<T> =
  | { success: true; data: T }
  | { success: false; error: "invalid" };

/** All editor values remain strings until the contract boundary validates them. */
export interface OpenDataDatasetFormState {
  slug: string;
  title: string;
  description: string;
  layerId: string;
  keywords: string;
  categories: string;
  publisher: string;
  contact: string;
  minLon: string;
  minLat: string;
  maxLon: string;
  maxLat: string;
  temporalStart: string;
  temporalEnd: string;
  licence: string;
  updateFrequency: string;
  geojson: boolean;
  publicationDate: string;
  modificationDate: string;
  provenance: string;
  allowedProperties: string;
}

export function emptyOpenDataDatasetForm(layerId = ""): OpenDataDatasetFormState {
  return {
    slug: "",
    title: "",
    description: "",
    layerId,
    keywords: "",
    categories: "",
    publisher: "",
    contact: "",
    minLon: "",
    minLat: "",
    maxLon: "",
    maxLat: "",
    temporalStart: "",
    temporalEnd: "",
    licence: "CC-BY-4.0",
    updateFrequency: "weekly",
    geojson: true,
    publicationDate: "",
    modificationDate: "",
    provenance: "",
    allowedProperties: "",
  };
}

function toDatetimeLocal(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 16);
}

function fromDatetimeLocal(value: string): string | null {
  if (!value.trim()) return null;
  const candidate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
    ? `${value}:00Z`
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(value)
      ? `${value}Z`
      : value;
  const date = new Date(candidate);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

function metadataList(value: string): string[] {
  return value
    .split(/[\n,]/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function provenanceValue(value: string): unknown {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      // An object-shaped value that is not JSON must not silently become a
      // different, valid string provenance value.
      return { invalidJson: true };
    }
  }
  return trimmed;
}

function optionalNumber(value: string): number | null {
  return value.trim() ? Number(value) : null;
}

function formCandidate(state: OpenDataDatasetFormState): Record<string, unknown> {
  const coordinates = [
    optionalNumber(state.minLon),
    optionalNumber(state.minLat),
    optionalNumber(state.maxLon),
    optionalNumber(state.maxLat),
  ];
  const spatialCoverage = coordinates.every((value) => value === null)
    ? null
    : coordinates.some((value) => value === null)
      ? ["incomplete"]
      : coordinates;
  const temporalCoverage =
    !state.temporalStart && !state.temporalEnd
      ? null
      : {
          start: fromDatetimeLocal(state.temporalStart),
          end: fromDatetimeLocal(state.temporalEnd),
        };
  return {
    slug: state.slug,
    title: state.title,
    description: state.description.trim() || null,
    layerId: state.layerId,
    keywords: metadataList(state.keywords),
    categories: metadataList(state.categories),
    publisher: state.publisher.trim() || null,
    contact: state.contact.trim() || null,
    spatialCoverage,
    temporalCoverage,
    licence: state.licence,
    updateFrequency: state.updateFrequency,
    formats: state.geojson ? ["geojson"] : [],
    format: "geojson",
    publicationDate: fromDatetimeLocal(state.publicationDate),
    modificationDate: fromDatetimeLocal(state.modificationDate),
    provenance: provenanceValue(state.provenance),
    allowedProperties: metadataList(state.allowedProperties),
  };
}

export function datasetInputFromForm(
  state: OpenDataDatasetFormState,
): OpenDataFormResult<OpenDataDatasetInput> {
  const parsed = openDataDatasetInputSchema.safeParse(formCandidate(state));
  return parsed.success
    ? { success: true, data: parsed.data }
    : { success: false, error: "invalid" };
}

export interface OpenDataDatasetUpdatePayload extends OpenDataDatasetUpdateInput {
  expectedVersion: number;
}

export function datasetUpdateFromForm(
  state: OpenDataDatasetFormState,
  expectedVersion: number,
): OpenDataFormResult<OpenDataDatasetUpdatePayload> {
  const input = datasetInputFromForm(state);
  if (!input.success) return input;
  // Slugs identify the resource and are immutable after creation.
  const { slug: _slug, ...metadata } = input.data;
  const parsed = openDataDatasetUpdateSchema.safeParse(metadata);
  if (!parsed.success || !Number.isInteger(expectedVersion) || expectedVersion < 1) {
    return { success: false, error: "invalid" };
  }
  return {
    success: true,
    data: { ...parsed.data, expectedVersion },
  };
}

export function datasetToFormState(
  dataset: OpenDataDataset | null,
  layerId = "",
): OpenDataDatasetFormState {
  if (!dataset) return emptyOpenDataDatasetForm(layerId);
  const [minLon, minLat, maxLon, maxLat] = dataset.spatialCoverage ?? [];
  return {
    slug: dataset.slug,
    title: dataset.title,
    description: dataset.description ?? "",
    layerId: dataset.layerId,
    keywords: dataset.keywords.join(", "),
    categories: dataset.categories.join(", "),
    publisher: dataset.publisher ?? "",
    contact: dataset.contact ?? "",
    minLon: minLon?.toString() ?? "",
    minLat: minLat?.toString() ?? "",
    maxLon: maxLon?.toString() ?? "",
    maxLat: maxLat?.toString() ?? "",
    temporalStart: toDatetimeLocal(dataset.temporalCoverage?.start ?? null),
    temporalEnd: toDatetimeLocal(dataset.temporalCoverage?.end ?? null),
    licence: dataset.licence,
    updateFrequency: dataset.updateFrequency,
    geojson: dataset.formats.includes("geojson"),
    publicationDate: toDatetimeLocal(dataset.publicationDate),
    modificationDate: toDatetimeLocal(dataset.modificationDate),
    provenance:
      dataset.provenance === null
        ? ""
        : typeof dataset.provenance === "string"
          ? dataset.provenance
          : JSON.stringify(dataset.provenance, null, 2),
    allowedProperties: dataset.allowedProperties.join(", "),
  };
}

export function parsePublicOpenDataQuery(
  input: Record<string, string | string[] | undefined> | URLSearchParams,
): OpenDataFormResult<OpenDataPublicListQuery> {
  const entries: Record<string, string> = {};
  if (input instanceof URLSearchParams) {
    for (const [key, value] of input.entries()) entries[key] = value;
  } else {
    for (const [key, value] of Object.entries(input)) {
      const entry = Array.isArray(value) ? value[0] : value;
      if (entry !== undefined) entries[key] = entry;
    }
  }
  const parsed = openDataPublicListQuerySchema.safeParse(entries);
  return parsed.success
    ? { success: true, data: parsed.data }
    : { success: false, error: "invalid" };
}

export function openDataDatasetLinks(slug: string) {
  const encoded = encodeURIComponent(slug);
  return {
    detail: `/open-data/datasets/${encoded}`,
    dcat: `/api/public/open-data/dcat/datasets/${encoded}`,
    ogcCollection: `/api/public/open-data/ogc/collections/${encoded}`,
    ogcItems: `/api/public/open-data/ogc/collections/${encoded}/items`,
    download: `/api/public/open-data/datasets/${encoded}/download`,
  };
}

export function openDataListQueryString(
  query: OpenDataPublicListQueryInput,
): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.category) params.set("category", query.category);
  if (query.keyword) params.set("keyword", query.keyword);
  params.set("limit", String(query.limit ?? OPEN_DATA_DEFAULT_LIST_LIMIT));
  params.set("offset", String(query.offset ?? 0));
  return params.toString();
}

async function responseResult<T>(
  response: Response,
  schema: { safeParse: (value: unknown) => { success: boolean; data?: T } },
  notFound = false,
): Promise<OpenDataResult<T>> {
  if (!response.ok) {
    return notFound && response.status === 404
      ? { kind: "not_found" }
      : { kind: "unavailable", status: response.status };
  }
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success || parsed.data === undefined) {
    return { kind: "unavailable", status: 502 };
  }
  return { kind: "ok", data: parsed.data };
}

export async function fetchPublicOpenDataCatalogue(
  query: OpenDataPublicListQueryInput = {},
): Promise<OpenDataResult<OpenDataPublicDatasetListResponse>> {
  try {
    const response = await fetch(
      `/api/public/open-data/datasets?${openDataListQueryString(query)}`,
      { cache: "no-store", signal: AbortSignal.timeout(5_000) },
    );
    return responseResult(response, openDataPublicDatasetListResponseSchema);
  } catch {
    return { kind: "unavailable", status: 503 };
  }
}

async function staffJson(
  path: string,
  init: RequestInit = {},
): Promise<{ response: Response; body: unknown } | null> {
  try {
    const response = await fetch(path, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
      headers: {
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...init.headers,
      },
    });
    return { response, body: await response.json().catch(() => null) };
  } catch {
    return null;
  }
}

function staffResult<T>(
  result: { response: Response; body: unknown } | null,
  schema: { safeParse: (value: unknown) => { success: boolean; data?: T } },
): Promise<OpenDataResult<T>> {
  if (!result) return Promise.resolve({ kind: "unavailable", status: 503 });
  if (!result.response.ok) {
    return Promise.resolve({
      kind: result.response.status === 404 ? "not_found" : "unavailable",
      status: result.response.status,
    } as OpenDataResult<T>);
  }
  const parsed = schema.safeParse(result.body);
  return Promise.resolve(
    parsed.success && parsed.data !== undefined
      ? { kind: "ok", data: parsed.data }
      : { kind: "unavailable", status: 502 },
  );
}

export async function fetchStaffOpenDataDatasets(
  query: OpenDataStaffListQueryInput = {},
): Promise<OpenDataResult<OpenDataDatasetListResponse>> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  params.set("limit", String(query.limit ?? OPEN_DATA_DEFAULT_LIST_LIMIT));
  params.set("offset", String(query.offset ?? 0));
  return staffResult(
    await staffJson(`/api/open-data/datasets?${params.toString()}`),
    openDataDatasetListResponseSchema,
  );
}

export async function fetchStaffOpenDataDataset(
  id: string,
): Promise<OpenDataResult<OpenDataDataset>> {
  return staffResult(
    await staffJson(`/api/open-data/datasets/${encodeURIComponent(id)}`),
    openDataDatasetSchema,
  );
}

export async function fetchOpenDataLayers(): Promise<OpenDataResult<Layer[]>> {
  const result = await staffJson("/api/open-data/layers");
  if (!result) return { kind: "unavailable", status: 503 };
  if (!result.response.ok) {
    return {
      kind: result.response.status === 404 ? "not_found" : "unavailable",
      status: result.response.status,
    };
  }
  const parsed = listLayersResponseSchema.safeParse(result.body);
  return parsed.success
    ? { kind: "ok", data: parsed.data.items }
    : { kind: "unavailable", status: 502 };
}

export async function previewOpenDataDataset(
  id: string,
): Promise<OpenDataResult<OpenDataDataset>> {
  return staffResult(
    await staffJson(`/api/open-data/datasets/${encodeURIComponent(id)}/preview`, {
      method: "POST",
      body: "{}",
    }),
    openDataDatasetSchema,
  );
}

export async function createOpenDataDataset(
  input: OpenDataDatasetInput,
): Promise<OpenDataResult<OpenDataDataset>> {
  return staffResult(
    await staffJson("/api/open-data/datasets", {
      method: "POST",
      body: JSON.stringify(input),
    }),
    openDataDatasetSchema,
  );
}

export async function updateOpenDataDataset(
  id: string,
  input: OpenDataDatasetUpdatePayload,
): Promise<OpenDataResult<OpenDataDataset>> {
  return staffResult(
    await staffJson(`/api/open-data/datasets/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
    openDataDatasetSchema,
  );
}

export async function transitionOpenDataDataset(
  id: string,
  action: "publish" | "withdraw",
  expectedVersion: number,
): Promise<OpenDataResult<OpenDataDataset>> {
  return staffResult(
    await staffJson(
      `/api/open-data/datasets/${encodeURIComponent(id)}/${action}`,
      { method: "POST", body: JSON.stringify({ expectedVersion }) },
    ),
    openDataDatasetSchema,
  );
}
