import { headers } from "next/headers";
import type {
  AppointmentService,
  Association,
  CommerceListing,
  CultureSpace,
  EducationMeal,
  EmergencyPlan,
  HealthCampaign,
  HousingProperty,
  LibraryBook,
  Incident,
  IncidentAar,
  IncidentHistoryEntry,
  IncidentHistoryResponse,
  IncidentPhoto,
  IncidentResourceAssignment,
  ListAssignmentsResponse,
  ListEmergencyPlansResponse,
  ListIncidentsResponse,
  ListPublicRoadClosuresResponse,
  ListResourcesResponse,
  OperationLogEntry,
  Resource,
  PharmacyDuty,
  PublicWork,
  RoadClosure,
  SchoolRoute,
  ServiceForm,
  Shift,
  TourismRoute,
  StockItem,
  Volunteer,
  VulnerableContact,
  WorkOrder,
} from "@civitas/contracts";

export type DegradedList<T> = { items: T[]; degraded: boolean };
import { operationsUrl } from "./env.ts";
import { collectPages, PAGE_LIMIT } from "./paging.ts";

function pageQuery(cursor: string | null): string {
  const query = new URLSearchParams({ limit: String(PAGE_LIMIT) });
  if (cursor) query.set("cursor", cursor);
  return query.toString();
}

/** Every incident, paged by cursor (bounded, see paging.ts). */
export async function fetchIncidents(
  accessToken: string,
): Promise<Incident[]> {
  return collectPages(async (cursor) => {
    const response = await fetch(
      `${operationsUrl()}/incidents?${pageQuery(cursor)}`,
      {
        headers: { authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    return (await response.json()) as ListIncidentsResponse;
  });
}

/** Every resource, paged by cursor (bounded, see paging.ts). */
export async function fetchResources(
  accessToken: string,
): Promise<Resource[]> {
  return collectPages(async (cursor) => {
    try {
      const response = await fetch(
        `${operationsUrl()}/resources?${pageQuery(cursor)}`,
        {
          headers: { authorization: `Bearer ${accessToken}` },
          cache: "no-store",
          signal: AbortSignal.timeout(2_000),
        },
      );
      if (!response.ok) return null;
      return (await response.json()) as ListResourcesResponse;
    } catch {
      return null;
    }
  });
}

export async function fetchIncident(
  accessToken: string,
  id: string,
): Promise<Incident | null> {
  try {
    const response = await fetch(`${operationsUrl()}/incidents/${id}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as Incident;
  } catch {
    return null;
  }
}

export async function fetchIncidentHistory(
  accessToken: string,
  id: string,
): Promise<IncidentHistoryEntry[]> {
  try {
    const response = await fetch(`${operationsUrl()}/incidents/${id}/history`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return [];
    return ((await response.json()) as IncidentHistoryResponse).items;
  } catch {
    return [];
  }
}

export async function fetchAssignments(
  accessToken: string,
  incidentId: string,
): Promise<IncidentResourceAssignment[]> {
  try {
    const response = await fetch(
      `${operationsUrl()}/incidents/${incidentId}/assignments`,
      {
        headers: { authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return [];
    return ((await response.json()) as ListAssignmentsResponse).items;
  } catch {
    return [];
  }
}

async function staffGet<T>(
  accessToken: string,
  path: string,
): Promise<DegradedList<T>> {
  try {
    const response = await fetch(`${operationsUrl()}${path}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return { items: [], degraded: true };
    const body = (await response.json()) as { items: T[] };
    return { items: body.items ?? [], degraded: false };
  } catch {
    return { items: [], degraded: true };
  }
}

async function publicHost(): Promise<string> {
  const requestHeaders = await headers();
  return (
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? ""
  );
}

export function fetchOperationLog(
  accessToken: string,
): Promise<DegradedList<OperationLogEntry>> {
  return staffGet(accessToken, "/protection/log?limit=100");
}

export async function fetchEmergencyPlans(
  accessToken: string,
): Promise<DegradedList<EmergencyPlan>> {
  try {
    const response = await fetch(`${operationsUrl()}/protection/plans`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return { items: [], degraded: true };
    const body = (await response.json()) as ListEmergencyPlansResponse;
    return { items: body.items ?? [], degraded: false };
  } catch {
    return { items: [], degraded: true };
  }
}

export function fetchShifts(
  accessToken: string,
): Promise<DegradedList<Shift>> {
  return staffGet(accessToken, "/protection/shifts?limit=100");
}

export function fetchVolunteers(
  accessToken: string,
): Promise<DegradedList<Volunteer>> {
  return staffGet(accessToken, "/protection/volunteers?limit=100");
}

export function fetchStockItems(
  accessToken: string,
): Promise<DegradedList<StockItem>> {
  return staffGet(accessToken, "/protection/stock/items?limit=100");
}

export function fetchVulnerableContacts(
  accessToken: string,
): Promise<DegradedList<VulnerableContact>> {
  return staffGet(accessToken, "/protection/vulnerable?limit=100");
}

export function fetchStaffRoadClosures(
  accessToken: string,
): Promise<DegradedList<RoadClosure>> {
  return staffGet(accessToken, "/protection/road-closures?limit=100");
}

export function fetchWorkOrders(
  accessToken: string,
): Promise<DegradedList<WorkOrder>> {
  return staffGet(accessToken, "/work-orders?limit=100");
}

export async function fetchPublicRoadClosures(): Promise<
  ListPublicRoadClosuresResponse & { degraded?: boolean }
> {
  try {
    const response = await fetch(`${operationsUrl()}/public/road-closures`, {
      headers: { "x-forwarded-host": await publicHost() },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicRoadClosuresResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

export async function fetchIncidentAar(
  accessToken: string,
  incidentId: string,
): Promise<IncidentAar | null> {
  try {
    const response = await fetch(
      `${operationsUrl()}/incidents/${incidentId}/aar`,
      {
        headers: { authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    return (await response.json()) as IncidentAar;
  } catch {
    return null;
  }
}

export async function fetchIncidentPhotos(
  accessToken: string,
  incidentId: string,
): Promise<IncidentPhoto[]> {
  try {
    const response = await fetch(
      `${operationsUrl()}/incidents/${incidentId}/photos`,
      {
        headers: { authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return [];
    return ((await response.json()) as { items: IncidentPhoto[] }).items;
  } catch {
    return [];
  }
}

export interface WeatherWarning {
  idAreaAviso: string;
  idRegiao: number;
  awarenessTypeName: string;
  awarenessLevelName: string;
  startTime: string;
  endTime: string;
  text: string;
}

export async function fetchPublicServiceForms(): Promise<DegradedList<ServiceForm>> {
  try {
    const response = await fetch(`${operationsUrl()}/public/servico/forms`, {
      headers: { "x-forwarded-host": await publicHost() },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return { items: [], degraded: true };
    const body = (await response.json()) as { items?: ServiceForm[] };
    return { items: body.items ?? [], degraded: false };
  } catch {
    return { items: [], degraded: true };
  }
}

export async function fetchPublicAppointmentServices(): Promise<
  DegradedList<AppointmentService>
> {
  try {
    const response = await fetch(
      `${operationsUrl()}/public/appointments/services`,
      {
        headers: { "x-forwarded-host": await publicHost() },
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      },
    );
    if (!response.ok) return { items: [], degraded: true };
    const body = (await response.json()) as { items?: AppointmentService[] };
    return { items: body.items ?? [], degraded: false };
  } catch {
    return { items: [], degraded: true };
  }
}

async function fetchPublicList<T>(path: string): Promise<DegradedList<T>> {
  try {
    const response = await fetch(`${operationsUrl()}${path}`, {
      headers: { "x-forwarded-host": await publicHost() },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return { items: [], degraded: true };
    const body = (await response.json()) as { items?: T[] };
    return { items: body.items ?? [], degraded: false };
  } catch {
    return { items: [], degraded: true };
  }
}

export const fetchPublicWorks = () =>
  fetchPublicList<PublicWork>("/public/public-works?limit=100");
export const fetchPublicSchoolRoutes = () =>
  fetchPublicList<SchoolRoute>("/public/school-routes?limit=100");
export const fetchHousingProperties = () =>
  fetchPublicList<HousingProperty>("/public/housing/properties");
export const fetchCultureSpaces = () =>
  fetchPublicList<CultureSpace>("/public/culture/spaces");
export const fetchLibraryBooks = () =>
  fetchPublicList<LibraryBook>("/public/library/books");
export const fetchAssociations = () =>
  fetchPublicList<Association>("/public/associations");
export const fetchHealthCampaigns = () =>
  fetchPublicList<HealthCampaign>("/public/health/campaigns");
export const fetchTourismRoutes = () =>
  fetchPublicList<TourismRoute>("/public/tourism/routes");
export const fetchCommerceListings = () =>
  fetchPublicList<CommerceListing>("/public/commerce/listings");
export const fetchPharmacyDutyToday = () =>
  fetchPublicList<PharmacyDuty>(
    `/public/health/pharmacy-duty?date=${new Date().toISOString().slice(0, 10)}`,
  );

export async function fetchEducationMealsWeek(): Promise<DegradedList<EducationMeal>> {
  const from = new Date();
  from.setDate(from.getDate() - 7);
  const to = new Date(from);
  to.setDate(to.getDate() + 14);
  return fetchPublicList<EducationMeal>(
    `/public/education/meals?from=${from.toISOString().slice(0, 10)}&to=${to.toISOString().slice(0, 10)}`,
  );
}

export async function fetchWeatherWarnings(area?: string): Promise<{
  items: WeatherWarning[];
  degraded: boolean;
}> {
  try {
    const qs = area ? `?area=${encodeURIComponent(area)}` : "";
    const response = await fetch(
      `${operationsUrl()}/public/weather/warnings${qs}`,
      {
        headers: { "x-forwarded-host": await publicHost() },
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      },
    );
    if (!response.ok) return { items: [], degraded: true };
    const body = (await response.json()) as { items: WeatherWarning[] };
    return { items: body.items ?? [], degraded: false };
  } catch {
    return { items: [], degraded: true };
  }
}
