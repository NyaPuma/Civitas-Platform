import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  Animal,
  BulkyPickup,
  BurningRequest,
  CreateAnimalRequest,
  CreateBurningRequest,
  CreateBulkyPickupRequest,
  CreateEnergyReadingRequest,
  CreateSensorRequest,
  CreateSensorResponse,
  CreateWaterQualityReadingRequest,
  CreateWasteScheduleRequest,
  EnergyReading,
  EnergySummary,
  PublicWasteSchedule,
  SensorKind,
  SensorReadingInput,
  SensorSummary,
  WasteSchedule,
  WaterQualityReading,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "@civitas/service-kit";
import { generateTrackingCode } from "./incidents.ts";

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}
function publicScope(tenantId: string) {
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}

// ─── Waste schedules ─────────────────────────────────────────────────────────

const WASTE_COLUMNS = `id, zone_label, waste_type, weekdays, notes, created_at, updated_at`;

interface WasteRow {
  id: string;
  zone_label: string;
  waste_type: WasteSchedule["wasteType"];
  weekdays: number[];
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}

function mapWaste(row: WasteRow): WasteSchedule {
  return {
    id: row.id,
    zoneLabel: row.zone_label,
    wasteType: row.waste_type,
    weekdays: row.weekdays ?? [],
    notes: row.notes,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function createWasteSchedule(
  pool: Pool,
  context: TenantContext,
  input: CreateWasteScheduleRequest,
): Promise<WasteSchedule> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<WasteRow>(
      `INSERT INTO waste_schedules (tenant_id, zone_label, waste_type, weekdays, notes, created_by)
       VALUES ($1, $2, $3, $4::integer[], $5, $6) RETURNING ${WASTE_COLUMNS}`,
      [
        context.tenantId,
        input.zoneLabel,
        input.wasteType,
        input.weekdays,
        input.notes ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Waste schedule insert returned no row");
    return mapWaste(row);
  });
}

export async function listWasteSchedules(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<WasteSchedule>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM waste_schedules WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${WASTE_COLUMNS} FROM waste_schedules
                WHERE tenant_id = $1 ORDER BY zone_label, waste_type, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapWaste,
    }),
  );
}

export async function listPublicWasteSchedules(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicWasteSchedule>> {
  return withTenantTransaction(pool, publicScope(tenantId), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM waste_schedules WHERE tenant_id = $1`,
      countParams: [tenantId],
      dataSql: `SELECT ${WASTE_COLUMNS} FROM waste_schedules
                WHERE tenant_id = $1 ORDER BY zone_label, waste_type, id`,
      dataParams: [tenantId],
      params,
      mapRow: mapWaste,
    }),
  );
}

// ─── Bulky waste pickups ─────────────────────────────────────────────────────

const BULKY_COLUMNS = `id, tracking_code, contact_name, contact, address_label, items_note, preferred_window, scheduled_on, status, created_at, updated_at`;

interface BulkyRow {
  id: string;
  tracking_code: string;
  contact_name: string;
  contact: string;
  address_label: string;
  items_note: string;
  preferred_window: string | null;
  scheduled_on: string | null;
  status: "requested" | "scheduled" | "collected" | "cancelled";
  created_at: Date;
  updated_at: Date;
}

export async function createBulkyPickup(
  pool: Pool,
  tenantId: string,
  input: CreateBulkyPickupRequest,
): Promise<{ trackingCode: string; status: "requested" }> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const code = generateTrackingCode();
      try {
        await client.query(
          `INSERT INTO bulky_pickups
             (tenant_id, tracking_code, contact_name, contact, address_label, items_note, preferred_window)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            tenantId,
            code,
            input.contactName,
            input.contact,
            input.addressLabel,
            input.itemsNote,
            input.preferredWindow ?? null,
          ],
        );
        return { trackingCode: code, status: "requested" as const };
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "23505" &&
          attempt < 2
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new ConflictError("Could not allocate a tracking code");
  });
}

export async function listBulkyPickups(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<BulkyPickup>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM bulky_pickups WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${BULKY_COLUMNS} FROM bulky_pickups
                WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC`,
      dataParams: [context.tenantId],
      params,
      mapRow: (row: BulkyRow) => ({
        id: row.id,
        trackingCode: row.tracking_code,
        contactName: row.contact_name,
        contact: row.contact,
        addressLabel: row.address_label,
        itemsNote: row.items_note,
        preferredWindow: row.preferred_window,
        scheduledOn: row.scheduled_on,
        status: row.status,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      }),
    }),
  );
}

export async function updateBulkyPickupStatus(
  pool: Pool,
  context: TenantContext,
  id: string,
  status: "requested" | "scheduled" | "collected" | "cancelled",
  scheduledOn?: string,
): Promise<void> {
  await withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query(
      `UPDATE bulky_pickups
       SET status = $3, scheduled_on = coalesce($4::date, scheduled_on), updated_at = now()
       WHERE id = $1 AND tenant_id = $2`,
      [id, context.tenantId, status, scheduledOn ?? null],
    );
    if (result.rowCount === 0) throw new NotFoundError("Bulky pickup not found");
  });
}

// ─── Water quality ───────────────────────────────────────────────────────────

const WATER_COLUMNS = `id, parameter, value, unit, location_label, measured_at, created_at`;

interface WaterRow {
  id: string;
  parameter: string;
  value: number | string;
  unit: string;
  location_label: string | null;
  measured_at: Date;
  created_at: Date;
}

function mapWater(row: WaterRow): WaterQualityReading {
  return {
    id: row.id,
    parameter: row.parameter,
    value: Number(row.value),
    unit: row.unit,
    locationLabel: row.location_label,
    measuredAt: row.measured_at.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

export async function createWaterQualityReading(
  pool: Pool,
  context: TenantContext,
  input: CreateWaterQualityReadingRequest,
): Promise<WaterQualityReading> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<WaterRow>(
      `INSERT INTO water_quality_readings (tenant_id, parameter, value, unit, location_label, measured_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7) RETURNING ${WATER_COLUMNS}`,
      [
        context.tenantId,
        input.parameter,
        input.value,
        input.unit,
        input.locationLabel ?? null,
        input.measuredAt,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Water reading insert returned no row");
    return mapWater(row);
  });
}

export async function listPublicWaterQuality(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<WaterQualityReading>> {
  return withTenantTransaction(pool, publicScope(tenantId), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM water_quality_readings WHERE tenant_id = $1`,
      countParams: [tenantId],
      dataSql: `SELECT ${WATER_COLUMNS} FROM water_quality_readings
                WHERE tenant_id = $1 ORDER BY measured_at DESC, id DESC`,
      dataParams: [tenantId],
      params,
      mapRow: mapWater,
    }),
  );
}

// ─── Animals ─────────────────────────────────────────────────────────────────

const ANIMAL_COLUMNS = `id, species, name, status, sex, sterilized, description, found_location, created_at, updated_at`;

interface AnimalRow {
  id: string;
  species: Animal["species"];
  name: string | null;
  status: Animal["status"];
  sex: Animal["sex"];
  sterilized: boolean;
  description: string;
  found_location: string | null;
  created_at: Date;
  updated_at: Date;
}

function mapAnimal(row: AnimalRow): Animal {
  return {
    id: row.id,
    species: row.species,
    name: row.name,
    status: row.status,
    sex: row.sex,
    sterilized: row.sterilized,
    description: row.description,
    foundLocation: row.found_location,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function createAnimal(
  pool: Pool,
  context: TenantContext,
  input: CreateAnimalRequest,
): Promise<Animal> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<AnimalRow>(
      `INSERT INTO animals (tenant_id, species, name, status, sex, sterilized, description, found_location, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${ANIMAL_COLUMNS}`,
      [
        context.tenantId,
        input.species,
        input.name ?? null,
        input.status,
        input.sex ?? null,
        input.sterilized,
        input.description,
        input.foundLocation ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Animal insert returned no row");
    return mapAnimal(row);
  });
}

export async function listAnimals(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<Animal>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM animals WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${ANIMAL_COLUMNS} FROM animals
                WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapAnimal,
    }),
  );
}

export async function listPublicAnimals(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<Animal>> {
  return withTenantTransaction(pool, publicScope(tenantId), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM animals WHERE tenant_id = $1`,
      countParams: [tenantId],
      dataSql: `SELECT ${ANIMAL_COLUMNS} FROM animals
                WHERE tenant_id = $1 ORDER BY created_at DESC, id DESC`,
      dataParams: [tenantId],
      params,
      mapRow: mapAnimal,
    }),
  );
}

export async function updateAnimalStatus(
  pool: Pool,
  context: TenantContext,
  id: string,
  status: Animal["status"],
): Promise<Animal> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<AnimalRow>(
      `UPDATE animals SET status = $3, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 RETURNING ${ANIMAL_COLUMNS}`,
      [id, context.tenantId, status],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Animal not found");
    return mapAnimal(row);
  });
}

// ─── Energy readings ─────────────────────────────────────────────────────────

const ENERGY_COLUMNS = `id, building_label, period_month, consumption_kwh, solar_kwh, created_at`;

interface EnergyRow {
  id: string;
  building_label: string;
  period_month: string;
  consumption_kwh: number | string;
  solar_kwh: number | string;
  created_at: Date;
}

function mapEnergy(row: EnergyRow): EnergyReading {
  return {
    id: row.id,
    buildingLabel: row.building_label,
    periodMonth: row.period_month,
    consumptionKwh: Number(row.consumption_kwh),
    solarKwh: Number(row.solar_kwh),
    createdAt: row.created_at.toISOString(),
  };
}

export async function createEnergyReading(
  pool: Pool,
  context: TenantContext,
  input: CreateEnergyReadingRequest,
): Promise<EnergyReading> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    try {
      const result = await client.query<EnergyRow>(
        `INSERT INTO energy_readings (tenant_id, building_label, period_month, consumption_kwh, solar_kwh, created_by)
         VALUES ($1, $2, $3::date, $4, $5, $6) RETURNING ${ENERGY_COLUMNS}`,
        [
          context.tenantId,
          input.buildingLabel,
          input.periodMonth,
          input.consumptionKwh,
          input.solarKwh,
          context.userId,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new ConflictError("Energy reading already exists for this building and month");
      return mapEnergy(row);
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        throw new ConflictError("Energy reading already exists for this building and month");
      }
      throw error;
    }
  });
}

export async function listEnergyReadings(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<EnergyReading>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM energy_readings WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${ENERGY_COLUMNS} FROM energy_readings
                WHERE tenant_id = $1 ORDER BY period_month DESC, building_label, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapEnergy,
    }),
  );
}

export async function getEnergySummary(
  pool: Pool,
  tenantId: string,
): Promise<EnergySummary> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const latest = await client.query<{ period_month: string | null }>(
      "SELECT max(period_month)::text AS period_month FROM energy_readings WHERE tenant_id = $1",
      [tenantId],
    );
    const period = latest.rows[0]?.period_month ?? null;
    const totals = await client.query<{
      buildings: number;
      consumption: string | null;
      solar: string | null;
    }>(
      `SELECT COUNT(DISTINCT building_label)::int AS buildings,
              COALESCE(SUM(consumption_kwh), 0)::text AS consumption,
              COALESCE(SUM(solar_kwh), 0)::text AS solar
       FROM energy_readings
       WHERE tenant_id = $1 AND ($2::date IS NULL OR period_month = $2::date)`,
      [tenantId, period],
    );
    const row = totals.rows[0];
    const solar = Number(row?.solar ?? 0);
    return {
      buildings: row?.buildings ?? 0,
      latestPeriodMonth: period,
      consumptionKwh: Number(row?.consumption ?? 0),
      solarKwh: solar,
      // Grid emission factor ~0.21 kg CO2/kWh (order-of-magnitude planning
      // figure, labelled as such in the UI).
      co2AvoidedKg: Math.round(solar * 0.21 * 10) / 10,
    };
  });
}

// ─── Environmental sensors ───────────────────────────────────────────────────

export function hashSensorToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSensor(
  pool: Pool,
  context: TenantContext,
  input: CreateSensorRequest,
): Promise<CreateSensorResponse> {
  const accessToken = randomBytes(24).toString("base64url");
  return withTenantTransaction(pool, scope(context), async (client) => {
    try {
      const result = await client.query<{
        id: string;
        code: string;
        kind: SensorKind;
        label: string;
        threshold_value: number | string | null;
        threshold_unit: string | null;
        active: boolean;
        created_at: Date;
      }>(
        `INSERT INTO environmental_sensors
           (tenant_id, code, kind, label, access_token_hash, threshold_value, threshold_unit, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, code, kind, label, threshold_value, threshold_unit, active, created_at`,
        [
          context.tenantId,
          input.code,
          input.kind,
          input.label,
          hashSensorToken(accessToken),
          input.thresholdValue ?? null,
          input.thresholdUnit ?? null,
          context.userId,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new ConflictError("Sensor code already exists");
      return {
        id: row.id,
        code: row.code,
        kind: row.kind,
        label: row.label,
        accessToken,
        thresholdValue:
          row.threshold_value === null ? null : Number(row.threshold_value),
        thresholdUnit: row.threshold_unit,
        active: row.active,
        createdAt: row.created_at.toISOString(),
      };
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        throw new ConflictError("Sensor code already exists");
      }
      throw error;
    }
  });
}

/**
 * Sensor ingestion: the station presents its code + token (hashed at rest).
 * Readings are never accepted without a matching active sensor.
 */
export async function ingestSensorReading(
  pool: Pool,
  tenantId: string,
  input: SensorReadingInput,
): Promise<{ accepted: true }> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const sensor = await client.query<{ id: string; active: boolean }>(
      `SELECT id, active FROM environmental_sensors
       WHERE tenant_id = $1 AND code = $2 AND access_token_hash = $3`,
      [tenantId, input.sensorCode, hashSensorToken(input.token)],
    );
    const row = sensor.rows[0];
    if (!row || !row.active) {
      throw new UnauthorizedError("Invalid sensor credentials");
    }
    await client.query(
      `INSERT INTO sensor_readings (tenant_id, sensor_id, value, measured_at)
       VALUES ($1, $2, $3, $4::timestamptz)`,
      [tenantId, row.id, input.value, input.measuredAt],
    );
    return { accepted: true as const };
  });
}

export async function listSensorSummaries(
  pool: Pool,
  tenantId: string,
): Promise<SensorSummary[]> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    const result = await client.query<{
      code: string;
      kind: SensorSummary["kind"];
      label: string;
      threshold_value: number | string | null;
      threshold_unit: string | null;
      latest_value: number | string | null;
      latest_measured_at: Date | null;
      reading_count: number;
    }>(
      `SELECT s.code, s.kind, s.label, s.threshold_value, s.threshold_unit,
              (SELECT r.value FROM sensor_readings r
               WHERE r.sensor_id = s.id ORDER BY r.measured_at DESC, r.id DESC
               LIMIT 1) AS latest_value,
              (SELECT r.measured_at FROM sensor_readings r
               WHERE r.sensor_id = s.id ORDER BY r.measured_at DESC, r.id DESC
               LIMIT 1) AS latest_measured_at,
              (SELECT COUNT(*)::int FROM sensor_readings r WHERE r.sensor_id = s.id) AS reading_count
       FROM environmental_sensors s
       WHERE s.tenant_id = $1 AND s.active = true
       ORDER BY s.kind, s.code`,
      [tenantId],
    );
    return result.rows.map((row) => {
      const latest = row.latest_value === null ? null : Number(row.latest_value);
      const threshold =
        row.threshold_value === null ? null : Number(row.threshold_value);
      return {
        code: row.code,
        kind: row.kind,
        label: row.label,
        latestValue: latest,
        latestMeasuredAt: row.latest_measured_at?.toISOString() ?? null,
        thresholdValue: threshold,
        thresholdUnit: row.threshold_unit,
        aboveThreshold:
          latest !== null && threshold !== null && latest > threshold,
        readingCount: row.reading_count,
      };
    });
  });
}

// ─── Burning requests ────────────────────────────────────────────────────────

const BURNING_COLUMNS = `id, tracking_code, requester_name, contact, location_label, kind, requested_on, status, created_at, updated_at`;

interface BurningRow {
  id: string;
  tracking_code: string;
  requester_name: string;
  contact: string;
  location_label: string;
  kind: BurningRequest["kind"];
  requested_on: string;
  status: BurningRequest["status"];
  created_at: Date;
  updated_at: Date;
}

function mapBurning(row: BurningRow): BurningRequest {
  return {
    id: row.id,
    trackingCode: row.tracking_code,
    requesterName: row.requester_name,
    contact: row.contact,
    locationLabel: row.location_label,
    kind: row.kind,
    requestedOn: row.requested_on,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function createBurningRequest(
  pool: Pool,
  tenantId: string,
  input: CreateBurningRequest,
): Promise<{ trackingCode: string; status: "pending" }> {
  return withTenantTransaction(pool, publicScope(tenantId), async (client) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const code = generateTrackingCode();
      try {
        await client.query(
          `INSERT INTO burning_requests
             (tenant_id, tracking_code, requester_name, contact, location_label, kind, requested_on)
           VALUES ($1, $2, $3, $4, $5, $6, $7::date)`,
          [
            tenantId,
            code,
            input.requesterName,
            input.contact,
            input.locationLabel,
            input.kind,
            input.requestedOn,
          ],
        );
        return { trackingCode: code, status: "pending" as const };
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "23505" &&
          attempt < 2
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new ConflictError("Could not allocate a tracking code");
  });
}

export async function listBurningRequests(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<BurningRequest>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM burning_requests WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${BURNING_COLUMNS} FROM burning_requests
                WHERE tenant_id = $1 ORDER BY requested_on ASC, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapBurning,
    }),
  );
}

export async function updateBurningStatus(
  pool: Pool,
  context: TenantContext,
  id: string,
  status: BurningRequest["status"],
): Promise<BurningRequest> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<BurningRow>(
      `UPDATE burning_requests SET status = $3, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 RETURNING ${BURNING_COLUMNS}`,
      [id, context.tenantId, status],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Burning request not found");
    return mapBurning(row);
  });
}

