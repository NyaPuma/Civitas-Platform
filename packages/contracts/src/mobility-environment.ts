import { z } from "zod";
import { paginationSchema } from "./content.ts";
import { incidentGeometrySchema } from "./incidents.ts";

const dateString = z.string().date();

// ─── Parking permits ─────────────────────────────────────────────────────────

export const createParkingPermitRequestSchema = z
  .object({
    holderName: z.string().trim().min(2).max(160),
    plate: z.string().trim().min(4).max(12),
    zoneLabel: z.string().trim().min(1).max(120),
    validFrom: dateString,
    validTo: dateString,
  })
  .refine((v) => new Date(v.validTo) >= new Date(v.validFrom), {
    message: "validTo must be on or after validFrom",
  });
export type CreateParkingPermitRequest = z.infer<
  typeof createParkingPermitRequestSchema
>;

export const parkingPermitSchema = z.object({
  id: z.string().uuid(),
  holderName: z.string(),
  plate: z.string(),
  zoneLabel: z.string(),
  validFrom: z.string(),
  validTo: z.string(),
  status: z.enum(["active", "expired", "revoked"]),
  createdAt: z.string(),
});
export type ParkingPermit = z.infer<typeof parkingPermitSchema>;

export const listParkingPermitsResponseSchema = z.object({
  items: z.array(parkingPermitSchema),
  pagination: paginationSchema.optional(),
});
export type ListParkingPermitsResponse = z.infer<
  typeof listParkingPermitsResponseSchema
>;

// ─── School routes ───────────────────────────────────────────────────────────

export const createSchoolRouteRequestSchema = z.object({
  label: z.string().trim().min(2).max(200),
  stopsNote: z.string().trim().max(3000).default(""),
  accessible: z.boolean().default(false),
  operatorLabel: z.string().trim().min(1).max(200).optional(),
});
export type CreateSchoolRouteRequest = z.infer<
  typeof createSchoolRouteRequestSchema
>;

export const schoolRouteSchema = z.object({
  id: z.string().uuid(),
  label: z.string(),
  stopsNote: z.string(),
  accessible: z.boolean(),
  operatorLabel: z.string().nullable(),
  createdAt: z.string(),
});
export type SchoolRoute = z.infer<typeof schoolRouteSchema>;

export const listSchoolRoutesResponseSchema = z.object({
  items: z.array(schoolRouteSchema),
  pagination: paginationSchema.optional(),
});
export type ListSchoolRoutesResponse = z.infer<
  typeof listSchoolRoutesResponseSchema
>;

// ─── Public works coordination ───────────────────────────────────────────────

export const PUBLIC_WORK_UTILITIES = [
  "municipal",
  "water",
  "gas",
  "telecom",
  "electricity",
  "other",
] as const;
export type PublicWorkUtility = (typeof PUBLIC_WORK_UTILITIES)[number];

export const createPublicWorkRequestSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    streetLabel: z.string().trim().min(2).max(300),
    utility: z.enum(PUBLIC_WORK_UTILITIES).default("municipal"),
    promoter: z.string().trim().min(1).max(200).optional(),
    startsOn: dateString,
    endsOn: dateString,
  })
  .refine((v) => new Date(v.endsOn) >= new Date(v.startsOn), {
    message: "endsOn must be on or after startsOn",
  });
export type CreatePublicWorkRequest = z.infer<
  typeof createPublicWorkRequestSchema
>;

export const publicWorkSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  streetLabel: z.string(),
  utility: z.enum(PUBLIC_WORK_UTILITIES),
  promoter: z.string().nullable(),
  startsOn: z.string(),
  endsOn: z.string(),
  status: z.enum(["planned", "active", "completed", "cancelled"]),
  createdAt: z.string(),
});
export type PublicWork = z.infer<typeof publicWorkSchema>;

export const createPublicWorkResponseSchema = publicWorkSchema.extend({
  /** Same-street overlapping works detected at creation time. */
  overlaps: z.array(publicWorkSchema),
});
export type CreatePublicWorkResponse = z.infer<
  typeof createPublicWorkResponseSchema
>;

export const listPublicWorksResponseSchema = z.object({
  items: z.array(publicWorkSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicWorksResponse = z.infer<
  typeof listPublicWorksResponseSchema
>;

// ─── Space occupancy licences ────────────────────────────────────────────────

export const SPACE_LICENCE_KINDS = [
  "terrace",
  "stall",
  "scaffold",
  "fair",
  "other",
] as const;
export type SpaceLicenceKind = (typeof SPACE_LICENCE_KINDS)[number];

export const createSpaceLicenceRequestSchema = z
  .object({
    holderName: z.string().trim().min(2).max(200),
    kind: z.enum(SPACE_LICENCE_KINDS).default("terrace"),
    locationLabel: z.string().trim().min(2).max(300),
    validFrom: dateString,
    validTo: dateString,
  })
  .refine((v) => new Date(v.validTo) >= new Date(v.validFrom), {
    message: "validTo must be on or after validFrom",
  });
export type CreateSpaceLicenceRequest = z.infer<
  typeof createSpaceLicenceRequestSchema
>;

export const spaceLicenceSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  holderName: z.string(),
  kind: z.enum(SPACE_LICENCE_KINDS),
  locationLabel: z.string(),
  validFrom: z.string(),
  validTo: z.string(),
  status: z.enum(["active", "expired", "revoked"]),
  createdAt: z.string(),
});
export type SpaceLicence = z.infer<typeof spaceLicenceSchema>;

export const publicSpaceLicenceSchema = z.object({
  code: z.string(),
  kind: z.enum(SPACE_LICENCE_KINDS),
  locationLabel: z.string(),
  validFrom: z.string(),
  validTo: z.string(),
  status: z.enum(["active", "expired", "revoked"]),
});
export type PublicSpaceLicence = z.infer<typeof publicSpaceLicenceSchema>;

export const listSpaceLicencesResponseSchema = z.object({
  items: z.array(spaceLicenceSchema),
  pagination: paginationSchema.optional(),
});
export type ListSpaceLicencesResponse = z.infer<
  typeof listSpaceLicencesResponseSchema
>;

// ─── Lighting assets ─────────────────────────────────────────────────────────

export const LIGHTING_ASSET_KINDS = ["luminaire", "signal", "bollard"] as const;
export type LightingAssetKind = (typeof LIGHTING_ASSET_KINDS)[number];

export const createLightingAssetRequestSchema = z.object({
  kind: z.enum(LIGHTING_ASSET_KINDS).default("luminaire"),
  label: z.string().trim().min(2).max(200),
  parish: z.string().trim().min(1).max(120).optional(),
  geometry: incidentGeometrySchema.optional(),
  status: z.enum(["working", "faulty", "out", "maintenance"]).default("working"),
});
export type CreateLightingAssetRequest = z.infer<
  typeof createLightingAssetRequestSchema
>;

export const lightingAssetSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(LIGHTING_ASSET_KINDS),
  label: z.string(),
  parish: z.string().nullable(),
  geometry: incidentGeometrySchema.nullable(),
  status: z.enum(["working", "faulty", "out", "maintenance"]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LightingAsset = z.infer<typeof lightingAssetSchema>;

export const listLightingAssetsResponseSchema = z.object({
  items: z.array(lightingAssetSchema),
  pagination: paginationSchema.optional(),
});
export type ListLightingAssetsResponse = z.infer<
  typeof listLightingAssetsResponseSchema
>;

// ─── Waste calendar + bulky pickups ──────────────────────────────────────────

export const WASTE_TYPES = ["residual", "recycling", "organic", "bulky", "green"] as const;
export type WasteType = (typeof WASTE_TYPES)[number];

export const createWasteScheduleRequestSchema = z.object({
  zoneLabel: z.string().trim().min(1).max(200),
  wasteType: z.enum(WASTE_TYPES),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  notes: z.string().trim().min(1).max(1000).optional(),
});
export type CreateWasteScheduleRequest = z.infer<
  typeof createWasteScheduleRequestSchema
>;

export const wasteScheduleSchema = z.object({
  id: z.string().uuid(),
  zoneLabel: z.string(),
  wasteType: z.enum(WASTE_TYPES),
  weekdays: z.array(z.number().int()),
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WasteSchedule = z.infer<typeof wasteScheduleSchema>;

export const publicWasteScheduleSchema = wasteScheduleSchema;
export type PublicWasteSchedule = z.infer<typeof publicWasteScheduleSchema>;

export const listWasteSchedulesResponseSchema = z.object({
  items: z.array(wasteScheduleSchema),
  pagination: paginationSchema.optional(),
});
export type ListWasteSchedulesResponse = z.infer<
  typeof listWasteSchedulesResponseSchema
>;

export const listPublicWasteSchedulesResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(publicWasteScheduleSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicWasteSchedulesResponse = z.infer<
  typeof listPublicWasteSchedulesResponseSchema
>;

export const createBulkyPickupRequestSchema = z.object({
  contactName: z.string().trim().min(2).max(160),
  contact: z.string().trim().min(3).max(250),
  addressLabel: z.string().trim().min(3).max(300),
  itemsNote: z.string().trim().min(3).max(2000),
  preferredWindow: z.string().trim().min(1).max(200).optional(),
});
export type CreateBulkyPickupRequest = z.infer<
  typeof createBulkyPickupRequestSchema
>;

export const bulkyPickupSchema = z.object({
  id: z.string().uuid(),
  trackingCode: z.string(),
  contactName: z.string(),
  contact: z.string(),
  addressLabel: z.string(),
  itemsNote: z.string(),
  preferredWindow: z.string().nullable(),
  scheduledOn: z.string().nullable(),
  status: z.enum(["requested", "scheduled", "collected", "cancelled"]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BulkyPickup = z.infer<typeof bulkyPickupSchema>;

export const createBulkyPickupResponseSchema = z.object({
  trackingCode: z.string(),
  status: z.literal("requested"),
});
export type CreateBulkyPickupResponse = z.infer<
  typeof createBulkyPickupResponseSchema
>;

export const listBulkyPickupsResponseSchema = z.object({
  items: z.array(bulkyPickupSchema),
  pagination: paginationSchema.optional(),
});
export type ListBulkyPickupsResponse = z.infer<
  typeof listBulkyPickupsResponseSchema
>;

// ─── Water quality ───────────────────────────────────────────────────────────

export const createWaterQualityReadingRequestSchema = z.object({
  parameter: z.string().trim().min(1).max(120),
  value: z.number().finite(),
  unit: z.string().trim().min(1).max(40),
  locationLabel: z.string().trim().min(1).max(200).optional(),
  measuredAt: z.string().datetime(),
});
export type CreateWaterQualityReadingRequest = z.infer<
  typeof createWaterQualityReadingRequestSchema
>;

export const waterQualityReadingSchema = z.object({
  id: z.string().uuid(),
  parameter: z.string(),
  value: z.number(),
  unit: z.string(),
  locationLabel: z.string().nullable(),
  measuredAt: z.string(),
  createdAt: z.string(),
});
export type WaterQualityReading = z.infer<typeof waterQualityReadingSchema>;

export const listWaterQualityReadingsResponseSchema = z.object({
  items: z.array(waterQualityReadingSchema),
  pagination: paginationSchema.optional(),
});
export type ListWaterQualityReadingsResponse = z.infer<
  typeof listWaterQualityReadingsResponseSchema
>;

export const listPublicWaterQualityResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(waterQualityReadingSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicWaterQualityResponse = z.infer<
  typeof listPublicWaterQualityResponseSchema
>;

// ─── Animals (CRO / adoption) ────────────────────────────────────────────────

export const ANIMAL_SPECIES = ["dog", "cat", "other"] as const;
export type AnimalSpecies = (typeof ANIMAL_SPECIES)[number];

export const ANIMAL_STATUSES = [
  "available",
  "adopted",
  "lost",
  "found",
  "in_care",
] as const;
export type AnimalStatus = (typeof ANIMAL_STATUSES)[number];

export const createAnimalRequestSchema = z.object({
  species: z.enum(ANIMAL_SPECIES),
  name: z.string().trim().min(1).max(120).optional(),
  status: z.enum(ANIMAL_STATUSES).default("available"),
  sex: z.enum(["male", "female", "unknown"]).optional(),
  sterilized: z.boolean().default(false),
  description: z.string().trim().max(3000).default(""),
  foundLocation: z.string().trim().min(1).max(300).optional(),
});
export type CreateAnimalRequest = z.infer<typeof createAnimalRequestSchema>;

export const updateAnimalRequestSchema = z.object({
  status: z.enum(ANIMAL_STATUSES),
});
export type UpdateAnimalRequest = z.infer<typeof updateAnimalRequestSchema>;

export const animalSchema = z.object({
  id: z.string().uuid(),
  species: z.enum(ANIMAL_SPECIES),
  name: z.string().nullable(),
  status: z.enum(ANIMAL_STATUSES),
  sex: z.enum(["male", "female", "unknown"]).nullable(),
  sterilized: z.boolean(),
  description: z.string(),
  foundLocation: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Animal = z.infer<typeof animalSchema>;

export const listAnimalsResponseSchema = z.object({
  items: z.array(animalSchema),
  pagination: paginationSchema.optional(),
});
export type ListAnimalsResponse = z.infer<typeof listAnimalsResponseSchema>;

export const listPublicAnimalsResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(animalSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicAnimalsResponse = z.infer<
  typeof listPublicAnimalsResponseSchema
>;

// ─── Energy readings ─────────────────────────────────────────────────────────

export const createEnergyReadingRequestSchema = z.object({
  buildingLabel: z.string().trim().min(2).max(200),
  periodMonth: dateString,
  consumptionKwh: z.number().finite().min(0),
  solarKwh: z.number().finite().min(0).default(0),
});
export type CreateEnergyReadingRequest = z.infer<
  typeof createEnergyReadingRequestSchema
>;

export const energyReadingSchema = z.object({
  id: z.string().uuid(),
  buildingLabel: z.string(),
  periodMonth: z.string(),
  consumptionKwh: z.number(),
  solarKwh: z.number(),
  createdAt: z.string(),
});
export type EnergyReading = z.infer<typeof energyReadingSchema>;

export const energySummarySchema = z.object({
  buildings: z.number().int().nonnegative(),
  latestPeriodMonth: z.string().nullable(),
  consumptionKwh: z.number(),
  solarKwh: z.number(),
  co2AvoidedKg: z.number(),
});
export type EnergySummary = z.infer<typeof energySummarySchema>;

export const listEnergyReadingsResponseSchema = z.object({
  items: z.array(energyReadingSchema),
  pagination: paginationSchema.optional(),
});
export type ListEnergyReadingsResponse = z.infer<
  typeof listEnergyReadingsResponseSchema
>;

// ─── Environmental sensors ───────────────────────────────────────────────────

export const SENSOR_KINDS = ["air_quality", "noise", "temperature", "humidity"] as const;
export type SensorKind = (typeof SENSOR_KINDS)[number];

export const createSensorRequestSchema = z.object({
  code: z.string().trim().min(2).max(60),
  kind: z.enum(SENSOR_KINDS),
  label: z.string().trim().min(2).max(200),
  thresholdValue: z.number().finite().optional(),
  thresholdUnit: z.string().trim().min(1).max(40).optional(),
});
export type CreateSensorRequest = z.infer<typeof createSensorRequestSchema>;

export const createSensorResponseSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  kind: z.enum(SENSOR_KINDS),
  label: z.string(),
  accessToken: z.string().min(16),
  thresholdValue: z.number().nullable(),
  thresholdUnit: z.string().nullable(),
  active: z.boolean(),
  createdAt: z.string(),
});
export type CreateSensorResponse = z.infer<typeof createSensorResponseSchema>;

export const sensorReadingInputSchema = z.object({
  sensorCode: z.string().trim().min(2).max(60),
  token: z.string().min(16).max(200),
  value: z.number().finite(),
  measuredAt: z.string().datetime(),
});
export type SensorReadingInput = z.infer<typeof sensorReadingInputSchema>;

export const sensorSummarySchema = z.object({
  code: z.string(),
  kind: z.enum(SENSOR_KINDS),
  label: z.string(),
  latestValue: z.number().nullable(),
  latestMeasuredAt: z.string().nullable(),
  thresholdValue: z.number().nullable(),
  thresholdUnit: z.string().nullable(),
  aboveThreshold: z.boolean(),
  readingCount: z.number().int().nonnegative(),
});
export type SensorSummary = z.infer<typeof sensorSummarySchema>;

export const listSensorSummariesResponseSchema = z.object({
  tenantName: z.string().optional(),
  items: z.array(sensorSummarySchema),
});
export type ListSensorSummariesResponse = z.infer<
  typeof listSensorSummariesResponseSchema
>;

// ─── Burning requests ────────────────────────────────────────────────────────

export const createBurningRequestSchema = z.object({
  requesterName: z.string().trim().min(2).max(160),
  contact: z.string().trim().min(3).max(250),
  locationLabel: z.string().trim().min(3).max(300),
  kind: z.enum(["burning", "burn_off"]).default("burning"),
  requestedOn: dateString,
});
export type CreateBurningRequest = z.infer<typeof createBurningRequestSchema>;

export const burningRequestSchema = z.object({
  id: z.string().uuid(),
  trackingCode: z.string(),
  requesterName: z.string(),
  contact: z.string(),
  locationLabel: z.string(),
  kind: z.enum(["burning", "burn_off"]),
  requestedOn: z.string(),
  status: z.enum(["pending", "authorized", "denied", "completed"]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BurningRequest = z.infer<typeof burningRequestSchema>;

export const createBurningResponseSchema = z.object({
  trackingCode: z.string(),
  status: z.literal("pending"),
});
export type CreateBurningResponse = z.infer<typeof createBurningResponseSchema>;

export const listBurningRequestsResponseSchema = z.object({
  items: z.array(burningRequestSchema),
  pagination: paginationSchema.optional(),
});
export type ListBurningRequestsResponse = z.infer<
  typeof listBurningRequestsResponseSchema
>;

export const createGtfsImportResponseSchema = z.object({
  stops: z.number().int().nonnegative(),
  routes: z.number().int().nonnegative(),
  trips: z.number().int().nonnegative(),
  stopTimes: z.number().int().nonnegative(),
});
export type CreateGtfsImportResponse = z.infer<
  typeof createGtfsImportResponseSchema
>;

export const gtfsStopSchema = z.object({
  stopId: z.string(),
  name: z.string(),
  code: z.string().nullable(),
  lon: z.number().nullable(),
  lat: z.number().nullable(),
});
export type GtfsStop = z.infer<typeof gtfsStopSchema>;

export const listGtfsStopsResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(gtfsStopSchema),
  pagination: paginationSchema.optional(),
});
export type ListGtfsStopsResponse = z.infer<typeof listGtfsStopsResponseSchema>;

export const gtfsDepartureSchema = z.object({
  tripId: z.string(),
  routeId: z.string(),
  routeLabel: z.string().nullable(),
  departureTime: z.string(),
  stopSequence: z.number().int(),
});
export type GtfsDeparture = z.infer<typeof gtfsDepartureSchema>;

export const gtfsDeparturesResponseSchema = z.object({
  stopId: z.string(),
  items: z.array(gtfsDepartureSchema),
});
export type GtfsDeparturesResponse = z.infer<typeof gtfsDeparturesResponseSchema>;

// ─── Accessibility barriers (geospatial) ─────────────────────────────────────

export const BARRIER_KINDS = [
  "missing_ramp",
  "crossing",
  "obstacle",
  "narrow_path",
  "broken_lift",
  "other",
] as const;
export type BarrierKind = (typeof BARRIER_KINDS)[number];

export const createBarrierRequestSchema = z.object({
  kind: z.enum(BARRIER_KINDS).default("obstacle"),
  label: z.string().trim().min(2).max(300),
  parish: z.string().trim().min(1).max(120).optional(),
  lon: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
  status: z.enum(["reported", "planned", "in_progress", "removed"]).default("reported"),
  notes: z.string().trim().min(1).max(2000).optional(),
});
export type CreateBarrierRequest = z.infer<typeof createBarrierRequestSchema>;

export const updateBarrierRequestSchema = z.object({
  status: z.enum(["reported", "planned", "in_progress", "removed"]),
  expectedVersion: z.number().int().positive(),
});
export type UpdateBarrierRequest = z.infer<typeof updateBarrierRequestSchema>;

export const barrierSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(BARRIER_KINDS),
  label: z.string(),
  parish: z.string().nullable(),
  lon: z.number(),
  lat: z.number(),
  status: z.enum(["reported", "planned", "in_progress", "removed"]),
  notes: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Barrier = z.infer<typeof barrierSchema>;

export const listBarriersResponseSchema = z.object({
  items: z.array(barrierSchema),
  pagination: paginationSchema.optional(),
});
export type ListBarriersResponse = z.infer<typeof listBarriersResponseSchema>;

export const listPublicBarriersResponseSchema = z.object({
  tenantName: z.string(),
  items: z.array(barrierSchema),
  pagination: paginationSchema.optional(),
});
export type ListPublicBarriersResponse = z.infer<
  typeof listPublicBarriersResponseSchema
>;
