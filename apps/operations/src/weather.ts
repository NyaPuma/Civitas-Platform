import { ServiceUnavailableError } from "@civitas/service-kit";

export interface IpmaWarning {
  idAreaAviso: string;
  idRegiao: number;
  awarenessTypeName: string;
  awarenessLevelName: string;
  startTime: string;
  endTime: string;
  text: string;
}

interface IpmaRawWarning {
  idAreaAviso?: unknown;
  idRegiao?: unknown;
  awarenessTypeName?: unknown;
  awarenessLevelName?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  text?: unknown;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown): number {
  return typeof value === "number" ? value : 0;
}

/**
 * IPMA national warnings proxy. The base URL is operator configuration
 * (IPMA_API_BASE_URL); when it points nowhere usable the caller gets an
 * honest 503, never fabricated weather. Warnings are filtered to the
 * requested area code when one is given.
 */
export async function fetchIpmaWarnings(
  baseUrl: string,
  areaCode?: string,
): Promise<IpmaWarning[]> {
  if (!baseUrl) {
    throw new ServiceUnavailableError("Weather service is not configured");
  }
  let response: Response;
  try {
    response = await fetch(
      `${baseUrl.replace(/\/$/, "")}/forecast/warnings/warnings_www.json`,
      { signal: AbortSignal.timeout(5_000) },
    );
  } catch {
    throw new ServiceUnavailableError("Weather service unavailable");
  }
  if (!response.ok) {
    throw new ServiceUnavailableError("Weather service unavailable");
  }
  const payload = (await response.json().catch(() => null)) as
    | IpmaRawWarning[]
    | null;
  if (!Array.isArray(payload)) {
    throw new ServiceUnavailableError("Weather service returned invalid data");
  }
  const warnings: IpmaWarning[] = payload
    .filter(
      (item): item is IpmaRawWarning =>
        typeof item === "object" && item !== null,
    )
    .map((item) => ({
      idAreaAviso: asString(item.idAreaAviso),
      idRegiao: asNumber(item.idRegiao),
      awarenessTypeName: asString(item.awarenessTypeName),
      awarenessLevelName: asString(item.awarenessLevelName),
      startTime: asString(item.startTime),
      endTime: asString(item.endTime),
      text: asString(item.text),
    }))
    .filter((item) => item.idAreaAviso.length > 0);
  if (!areaCode) return warnings;
  const wanted = areaCode.trim().toUpperCase();
  return warnings.filter(
    (item) => item.idAreaAviso.toUpperCase() === wanted,
  );
}
