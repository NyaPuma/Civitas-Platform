"use client";

import { useLocale, useTranslations } from "next-intl";
import type { LocaleCode, OpenDataDataset } from "@civitas/contracts";
import { formatDateTime } from "@/lib/format";
import { CivicMetadata } from "./civic/civic-metadata.tsx";
import { CivicRecordDetail } from "./civic/civic-record-detail.tsx";

export interface OpenDataStaffMetadataProps {
  dataset: OpenDataDataset;
  preview?: boolean;
}

function dateLabel(
  locale: LocaleCode,
  value: string | null,
  fallback: string,
): string {
  return value ? formatDateTime(locale, new Date(value), "UTC") : fallback;
}

function provenanceLabel(
  value: OpenDataDataset["provenance"],
  fallback: string,
): string {
  if (value === null) return fallback;
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** Staff-only projection: never reused by the public detail component. */
export function OpenDataStaffMetadata({
  dataset,
  preview = false,
}: OpenDataStaffMetadataProps) {
  const t = useTranslations("openData");
  const locale = useLocale() as LocaleCode;
  const missing = t("notProvided");
  const temporal =
    dataset.temporalCoverage &&
    (dataset.temporalCoverage.start || dataset.temporalCoverage.end)
      ? `${dateLabel(locale, dataset.temporalCoverage.start, missing)} → ${dateLabel(locale, dataset.temporalCoverage.end, missing)}`
      : missing;
  return (
    <CivicRecordDetail
      id={preview ? "open-data-staff-preview" : "open-data-staff-record"}
      eyebrow={dataset.slug}
      title={dataset.title}
      stamp={<span className="badge">{t(`statuses.${dataset.status}`)}</span>}
      metadata={
        <>
          <span>{t("version", { version: dataset.version })}</span>
          <span>
            {t("updated")}: {dateLabel(locale, dataset.updatedAt, missing)}
          </span>
        </>
      }
    >
      {dataset.description ? <p>{dataset.description}</p> : null}
      <CivicMetadata
        items={[
          { label: t("statusLabel"), value: t(`statuses.${dataset.status}`) },
          { label: t("layerLabel"), value: dataset.layerId },
          {
            label: t("publisherLabel"),
            value: dataset.publisher ?? missing,
          },
          { label: t("contactLabel"), value: dataset.contact ?? missing },
          {
            label: t("spatialCoverage"),
            value: dataset.spatialCoverage
              ? dataset.spatialCoverage.join(", ")
              : missing,
          },
          { label: t("temporalCoverage"), value: temporal },
          { label: t("licenceLabel"), value: dataset.licence },
          {
            label: t("updateFrequencyLabel"),
            value: t(`frequencies.${dataset.updateFrequency}`),
          },
          { label: t("formatsLabel"), value: dataset.formats.join(", ") },
          {
            label: t("publicationDateLabel"),
            value: dateLabel(locale, dataset.publicationDate, missing),
          },
          {
            label: t("modificationDateLabel"),
            value: dateLabel(locale, dataset.modificationDate, missing),
          },
          {
            label: t("provenance"),
            value: provenanceLabel(dataset.provenance, missing),
          },
          {
            label: t("propertyAllowlist"),
            value: dataset.allowedProperties.length
              ? dataset.allowedProperties.join(", ")
              : missing,
          },
          {
            label: t("createdLabel"),
            value: dateLabel(locale, dataset.createdAt, missing),
          },
          {
            label: t("withdrawnLabel"),
            value: dateLabel(locale, dataset.withdrawnAt, missing),
          },
        ]}
      />
    </CivicRecordDetail>
  );
}
