"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  LIGHTING_ASSET_KINDS,
  PUBLIC_WORK_UTILITIES,
  SPACE_LICENCE_KINDS,
  lightingAssetSchema,
  type CreatePublicWorkResponse,
  type LightingAsset,
  type LocaleCode,
  type ParkingPermit,
  type PublicWork,
  type SchoolRoute,
  type SpaceLicence,
} from "@civitas/contracts";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";
import { PointMap, type MapPoint } from "@/components/point-map";
import type { BasemapConfig } from "@/lib/env.ts";
import { formatDate } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import {
  daysUntil,
  isValidDateRange,
  mobilityTone,
  parseApiDate,
} from "@/lib/mobility.ts";

async function fetchItems<T>(url: string): Promise<T[]> {
  const response = await fetch(url, {
    cache: "no-store",
    // Generous: first-hit route compilation in dev can exceed a few seconds.
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`request failed: ${response.status}`);
  return ((await response.json()) as { items: T[] }).items ?? [];
}

async function postJson(url: string, payload: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`request failed: ${response.status}`);
  return response.json();
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const optNum = (f: FormData, k: string): number | undefined => {
  const raw = str(f, k);
  if (!raw) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
};

interface SectionProps {
  title: string;
  children: ReactNode;
}

function Section({ title, children }: SectionProps) {
  return (
    <section className="edition-block" aria-label={title}>
      <CivicSectionHeader title={title} />
      {children}
    </section>
  );
}

export function MobilityBoard({
  canWrite,
  basemap,
}: {
  canWrite: boolean;
  basemap: BasemapConfig | null;
}) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [permits, setPermits] = useState<ParkingPermit[]>([]);
  const [routes, setRoutes] = useState<SchoolRoute[]>([]);
  const [works, setWorks] = useState<PublicWork[]>([]);
  const [licences, setLicences] = useState<SpaceLicence[]>([]);
  const [lighting, setLighting] = useState<LightingAsset[]>([]);
  const [failedSections, setFailedSections] = useState<Set<string>>(
    new Set(),
  );
  const [formError, setFormError] = useState(false);
  const [overlaps, setOverlaps] = useState<PublicWork[]>([]);
  const [newLicenceCode, setNewLicenceCode] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const load = useCallback(async () => {
    const loaders: Array<[string, () => Promise<void>]> = [
      [
        "permits",
        async () =>
          setPermits(
            await fetchItems<ParkingPermit>(
              "/api/operations/mobility/parking-permits?limit=100",
            ),
          ),
      ],
      [
        "routes",
        async () =>
          setRoutes(
            await fetchItems<SchoolRoute>(
              "/api/operations/mobility/school-routes?limit=100",
            ),
          ),
      ],
      [
        "works",
        async () =>
          setWorks(
            await fetchItems<PublicWork>(
              "/api/operations/mobility/public-works?limit=100",
            ),
          ),
      ],
      [
        "licences",
        async () =>
          setLicences(
            await fetchItems<SpaceLicence>(
              "/api/operations/mobility/space-licences?limit=100",
            ),
          ),
      ],
      [
        "lighting",
        async () =>
          setLighting(
            await fetchItems<LightingAsset>(
              "/api/operations/mobility/lighting?limit=100",
            ),
          ),
      ],
    ];
    const failed = new Set<string>();
    await Promise.all(
      loaders.map(async ([name, run]) => {
        try {
          await run();
        } catch {
          failed.add(name);
        }
      }),
    );
    setFailedSections(failed);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(
    event: FormEvent<HTMLFormElement>,
    url: string,
    build: (f: FormData) => unknown,
    options?: { dateRange?: [string, string]; onCreated?: (created: never) => void },
  ) {
    event.preventDefault();
    setFormError(false);
    // Capture synchronously: React nulls currentTarget once the synchronous
    // dispatch ends, which is before the awaited request resolves.
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    if (options?.dateRange) {
      const [fromKey, toKey] = options.dateRange;
      if (!isValidDateRange(str(form, fromKey), str(form, toKey))) {
        setFormError(true);
        return;
      }
    }
    try {
      const created = await postJson(url, build(form));
      options?.onCreated?.(created as never);
      formElement.reset();
      await load();
    } catch {
      setFormError(true);
    }
  }

  const failed = (name: string) =>
    failedSections.has(name) ? (
      <p className="degraded-note" role="alert">
        {t("errors.serviceUnavailable")}
      </p>
    ) : null;

  const expiryNote = (validTo: string, status: string): ReactNode => {
    if (status !== "active") return null;
    const days = daysUntil(validTo, today);
    if (days < 0 || days > 30) return null;
    return (
      <span>
        {days === 0
          ? t("mobility.expiresToday")
          : t("mobility.expiresInDays", { count: days })}
      </span>
    );
  };

  const dateRange = (value: string) => formatDate(locale, parseApiDate(value));

  const lightingPoints: MapPoint[] = lighting.flatMap((asset) =>
    asset.geometry
      ? [
          {
            lon: asset.geometry.lon,
            lat: asset.geometry.lat,
            label: `${asset.label} (${domainLabel(t, "lightingStatus", asset.status)})`,
          },
        ]
      : [],
  );

  return (
    <div>
      {formError ? (
        <p className="degraded-note" role="alert">
          {t("mobility.formError")}
        </p>
      ) : null}

      <Section title={t("mobility.permitsTitle")}>
        {failed("permits")}
        {canWrite ? (
          <form
            className="inline-form"
            onSubmit={(e) =>
              void submit(
                e,
                "/api/operations/mobility/parking-permits",
                (f) => ({
                  holderName: str(f, "holderName"),
                  plate: str(f, "plate"),
                  zoneLabel: str(f, "zoneLabel"),
                  validFrom: str(f, "validFrom"),
                  validTo: str(f, "validTo"),
                }),
                { dateRange: ["validFrom", "validTo"] },
              )
            }
          >
            <label>{t("mobility.permitHolder")}<input name="holderName" required /></label>
            <label>{t("mobility.permitPlate")}<input name="plate" required /></label>
            <label>{t("mobility.zoneLabel")}<input name="zoneLabel" required /></label>
            <label>{t("mobility.validFrom")}<input name="validFrom" type="date" required /></label>
            <label>{t("mobility.validTo")}<input name="validTo" type="date" required /></label>
            <button className="button" type="submit">{t("mobility.permitCreate")}</button>
          </form>
        ) : null}
        {permits.length === 0 && !failedSections.has("permits") ? (
          <p>{t("mobility.permitsEmpty")}</p>
        ) : (
          <CivicRecordList label={t("mobility.permitsTitle")}>
            {permits.map((permit) => (
              <CivicRecordRow
                key={permit.id}
                title={`${permit.holderName} · ${permit.plate}`}
                stamp={
                  <CivicStatusStamp tone={mobilityTone(permit.status)}>
                    {domainLabel(t, "parkingPermitStatus", permit.status)}
                  </CivicStatusStamp>
                }
                metadata={
                  <>
                    <span>{permit.zoneLabel}</span>
                    <span>
                      {dateRange(permit.validFrom)} → {dateRange(permit.validTo)}
                    </span>
                    {expiryNote(permit.validTo, permit.status)}
                  </>
                }
              />
            ))}
          </CivicRecordList>
        )}
      </Section>

      <Section title={t("mobility.schoolManageTitle")}>
        {failed("routes")}
        {canWrite ? (
          <form
            className="inline-form"
            onSubmit={(e) =>
              void submit(e, "/api/operations/mobility/school-routes", (f) => ({
                label: str(f, "label"),
                stopsNote: str(f, "stopsNote"),
                accessible: f.get("accessible") === "on",
                operatorLabel: str(f, "operatorLabel") || undefined,
              }))
            }
          >
            <label>{t("mobility.routeLabel")}<input name="label" required /></label>
            <label>{t("mobility.stopsNote")}<textarea name="stopsNote" rows={2} /></label>
            <label>{t("mobility.operatorLabel")}<input name="operatorLabel" /></label>
            <label>
              {t("mobility.accessibleLabel")}
              <input name="accessible" type="checkbox" />
            </label>
            <button className="button" type="submit">{t("mobility.schoolCreate")}</button>
          </form>
        ) : null}
        <CivicRecordList label={t("mobility.schoolManageTitle")}>
          {routes.map((route) => (
            <CivicRecordRow
              key={route.id}
              title={route.label}
              stamp={
                <CivicStatusStamp tone={route.accessible ? "success" : "neutral"}>
                  {route.accessible
                    ? t("mobility.schoolAccessible")
                    : t("mobility.schoolNotAccessible")}
                </CivicStatusStamp>
              }
              metadata={
                <>
                  {route.stopsNote ? <span>{route.stopsNote}</span> : null}
                  {route.operatorLabel ? <span>{route.operatorLabel}</span> : null}
                </>
              }
            />
          ))}
        </CivicRecordList>
      </Section>

      <Section title={t("mobility.worksManageTitle")}>
        {failed("works")}
        {canWrite ? (
          <form
            className="inline-form"
            onSubmit={(e) =>
              void submit(
                e,
                "/api/operations/mobility/public-works",
                (f) => ({
                  title: str(f, "title"),
                  streetLabel: str(f, "streetLabel"),
                  utility: str(f, "utility"),
                  promoter: str(f, "promoter") || undefined,
                  startsOn: str(f, "startsOn"),
                  endsOn: str(f, "endsOn"),
                }),
                {
                  dateRange: ["startsOn", "endsOn"],
                  onCreated: (created) => {
                    const response = created as unknown as CreatePublicWorkResponse;
                    setOverlaps(response.overlaps ?? []);
                  },
                },
              )
            }
          >
            <label>{t("mobility.workTitleLabel")}<input name="title" required minLength={3} /></label>
            <label>{t("mobility.streetLabel")}<input name="streetLabel" required /></label>
            <label>
              {t("mobility.utilityLabel")}
              <select name="utility" defaultValue="municipal">
                {PUBLIC_WORK_UTILITIES.map((value) => (
                  <option key={value} value={value}>
                    {domainLabel(t, "publicWorkUtility", value)}
                  </option>
                ))}
              </select>
            </label>
            <label>{t("mobility.promoterLabel")}<input name="promoter" /></label>
            <label>{t("mobility.startsOn")}<input name="startsOn" type="date" required /></label>
            <label>{t("mobility.endsOn")}<input name="endsOn" type="date" required /></label>
            <button className="button" type="submit">{t("mobility.workCreate")}</button>
          </form>
        ) : null}
        {overlaps.length > 0 ? (
          <section className="card" aria-labelledby="mobility-overlaps">
            <h3 id="mobility-overlaps">{t("mobility.overlapsTitle")}</h3>
            <p>{t("mobility.overlapsBody")}</p>
            <CivicRecordList>
              {overlaps.map((work) => (
                <CivicRecordRow
                  key={work.id}
                  title={work.title}
                  stamp={
                    <CivicStatusStamp tone={mobilityTone(work.status)}>
                      {domainLabel(t, "publicWorkStatus", work.status)}
                    </CivicStatusStamp>
                  }
                  metadata={
                    <span>
                      {work.streetLabel} · {dateRange(work.startsOn)} →{" "}
                      {dateRange(work.endsOn)}
                    </span>
                  }
                />
              ))}
            </CivicRecordList>
          </section>
        ) : null}
        <CivicRecordList label={t("mobility.worksManageTitle")}>
          {works.map((work) => (
            <CivicRecordRow
              key={work.id}
              title={work.title}
              stamp={
                <CivicStatusStamp tone={mobilityTone(work.status)}>
                  {domainLabel(t, "publicWorkStatus", work.status)}
                </CivicStatusStamp>
              }
              metadata={
                <>
                  <span>{work.streetLabel}</span>
                  <span>{domainLabel(t, "publicWorkUtility", work.utility)}</span>
                  <span>
                    {dateRange(work.startsOn)} → {dateRange(work.endsOn)}
                  </span>
                </>
              }
            />
          ))}
        </CivicRecordList>
      </Section>

      <Section title={t("mobility.licencesManageTitle")}>
        {failed("licences")}
        {canWrite ? (
          <form
            className="inline-form"
            onSubmit={(e) =>
              void submit(
                e,
                "/api/operations/mobility/space-licences",
                (f) => ({
                  holderName: str(f, "holderName"),
                  kind: str(f, "kind"),
                  locationLabel: str(f, "locationLabel"),
                  validFrom: str(f, "validFrom"),
                  validTo: str(f, "validTo"),
                }),
                {
                  dateRange: ["validFrom", "validTo"],
                  onCreated: (created) => {
                    const licence = created as unknown as SpaceLicence;
                    setNewLicenceCode(licence.code);
                  },
                },
              )
            }
          >
            <label>{t("mobility.licenceHolder")}<input name="holderName" required /></label>
            <label>
              {t("mobility.licenceKind")}
              <select name="kind" defaultValue="terrace">
                {SPACE_LICENCE_KINDS.map((value) => (
                  <option key={value} value={value}>
                    {domainLabel(t, "spaceLicenceKind", value)}
                  </option>
                ))}
              </select>
            </label>
            <label>{t("mobility.locationLabel")}<input name="locationLabel" required /></label>
            <label>{t("mobility.validFrom")}<input name="validFrom" type="date" required /></label>
            <label>{t("mobility.validTo")}<input name="validTo" type="date" required /></label>
            <button className="button" type="submit">{t("mobility.licenceCreate")}</button>
          </form>
        ) : null}
        {newLicenceCode ? (
          <p role="status">
            {t("mobility.licenceCodeIs", { code: newLicenceCode })}{" "}
            <Link href="/mobility#licence-verify">
              {t("mobility.verifyLicenceLink")}
            </Link>
          </p>
        ) : null}
        <CivicRecordList label={t("mobility.licencesManageTitle")}>
          {licences.map((licence) => (
            <CivicRecordRow
              key={licence.id}
              title={`${licence.code} · ${licence.holderName}`}
              stamp={
                <CivicStatusStamp tone={mobilityTone(licence.status)}>
                  {domainLabel(t, "spaceLicenceStatus", licence.status)}
                </CivicStatusStamp>
              }
              metadata={
                <>
                  <span>
                    {domainLabel(t, "spaceLicenceKind", licence.kind)} ·{" "}
                    {licence.locationLabel}
                  </span>
                  <span>
                    {dateRange(licence.validFrom)} → {dateRange(licence.validTo)}
                  </span>
                  {expiryNote(licence.validTo, licence.status)}
                </>
              }
              actions={
                <Link
                  className="button-secondary"
                  href="/mobility#licence-verify"
                >
                  {t("mobility.verifyLicenceLink")}
                </Link>
              }
            />
          ))}
        </CivicRecordList>
      </Section>

      <Section title={t("mobility.lightingTitle")}>
        {failed("lighting")}
        {canWrite ? (
          <form
            className="inline-form"
            onSubmit={(e) =>
              void submit(e, "/api/operations/mobility/lighting", (f) => {
                const lon = optNum(f, "lon");
                const lat = optNum(f, "lat");
                return {
                  kind: str(f, "kind"),
                  label: str(f, "label"),
                  parish: str(f, "parish") || undefined,
                  geometry:
                    lon !== undefined && lat !== undefined
                      ? { lon, lat }
                      : undefined,
                  status: str(f, "status"),
                };
              })
            }
          >
            <label>
              {t("mobility.lightingKind")}
              <select name="kind" defaultValue="luminaire">
                {LIGHTING_ASSET_KINDS.map((value) => (
                  <option key={value} value={value}>
                    {domainLabel(t, "lightingKind", value)}
                  </option>
                ))}
              </select>
            </label>
            <label>{t("mobility.assetLabel")}<input name="label" required /></label>
            <label>{t("mobility.parishLabel")}<input name="parish" /></label>
            <label>{t("mobility.longitudeLabel")}<input name="lon" type="number" step="any" min="-180" max="180" /></label>
            <label>{t("mobility.latitudeLabel")}<input name="lat" type="number" step="any" min="-90" max="90" /></label>
            <label>
              {t("mobility.lightingStatusLabel")}
              <select name="status" defaultValue="working">
                {lightingAssetSchema.shape.status.options.map((value) => (
                  <option key={value} value={value}>
                    {domainLabel(t, "lightingStatus", value)}
                  </option>
                ))}
              </select>
            </label>
            <button className="button" type="submit">{t("mobility.lightingCreate")}</button>
          </form>
        ) : null}
        {lighting.length === 0 && !failedSections.has("lighting") ? (
          <p>{t("mobility.lightingEmpty")}</p>
        ) : (
          <>
            {lightingPoints.length > 0 ? (
              <PointMap
                basemap={basemap}
                label={t("mobility.lightingTitle")}
                points={lightingPoints}
              />
            ) : null}
            <CivicRecordList label={t("mobility.lightingTitle")}>
              {lighting.map((asset) => (
                <CivicRecordRow
                  key={asset.id}
                  title={asset.label}
                  stamp={
                    <CivicStatusStamp tone={mobilityTone(asset.status)}>
                      {domainLabel(t, "lightingStatus", asset.status)}
                    </CivicStatusStamp>
                  }
                  metadata={
                    <>
                      <span>{domainLabel(t, "lightingKind", asset.kind)}</span>
                      {asset.parish ? <span>{asset.parish}</span> : null}
                      <span>
                        {asset.geometry ? (
                          <bdi dir="ltr">
                            {asset.geometry.lat.toFixed(4)},{" "}
                            {asset.geometry.lon.toFixed(4)}
                          </bdi>
                        ) : (
                          t("mobility.lightingNoCoords")
                        )}
                      </span>
                    </>
                  }
                />
              ))}
            </CivicRecordList>
          </>
        )}
      </Section>
    </div>
  );
}
