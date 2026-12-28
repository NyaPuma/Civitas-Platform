"use client";

import { useLocale, useTranslations } from "next-intl";
import type {
  LocaleCode,
  OpenDataPublicDataset,
} from "@civitas/contracts";
import { formatDateTime } from "@/lib/format";
import { openDataDatasetLinks } from "@/lib/open-data-client";
import { CivicMetadata } from "./civic/civic-metadata.tsx";
import { CivicRecordDetail } from "./civic/civic-record-detail.tsx";

export interface OpenDataDatasetDetailProps {
  dataset: OpenDataPublicDataset;
}

function dateLabel(
  locale: LocaleCode,
  value: string | null,
  fallback: string,
): string {
  return value ? formatDateTime(locale, new Date(value), "UTC") : fallback;
}

export function OpenDataDatasetDetail({
  dataset,
}: OpenDataDatasetDetailProps) {
  const t = useTranslations("openData");
  const locale = useLocale() as LocaleCode;
  const links = openDataDatasetLinks(dataset.slug);
  const temporal =
    dataset.temporalCoverage &&
    (dataset.temporalCoverage.start || dataset.temporalCoverage.end)
      ? `${dateLabel(locale, dataset.temporalCoverage.start, t("notProvided"))} → ${dateLabel(locale, dataset.temporalCoverage.end, t("notProvided"))}`
      : t("notProvided");
  return (
    <CivicRecordDetail
      id="open-data-dataset"
      eyebrow={dataset.slug}
      title={dataset.title}
      stamp={<span className="badge">{dataset.licence}</span>}
      metadata={
        <>
          {dataset.publisher ? <span>{dataset.publisher}</span> : null}
          <span>{t(`frequencies.${dataset.updateFrequency}`)}</span>
          <span>
            {t("modified")}: {dateLabel(locale, dataset.modificationDate, t("notProvided"))}
          </span>
        </>
      }
    >
      {dataset.description ? <p>{dataset.description}</p> : null}
      <CivicMetadata
        items={[
          {
            label: t("publisherLabel"),
            value: dataset.publisher ?? t("notProvided"),
          },
          {
            label: t("licenceLabel"),
            value: dataset.licence,
          },
          {
            label: t("updateFrequencyLabel"),
            value: t(`frequencies.${dataset.updateFrequency}`),
          },
          {
            label: t("spatialCoverage"),
            value: dataset.spatialCoverage
              ? dataset.spatialCoverage.join(", ")
              : t("notProvided"),
          },
          { label: t("temporalCoverage"), value: temporal },
          {
            label: t("keywords"),
            value: dataset.keywords.length
              ? dataset.keywords.join(", ")
              : t("notProvided"),
          },
          {
            label: t("categories"),
            value: dataset.categories.length
              ? dataset.categories.join(", ")
              : t("notProvided"),
          },
          {
            label: t("formatsLabel"),
            value: dataset.formats.join(", "),
          },
          {
            label: t("publicationDateLabel"),
            value: dateLabel(locale, dataset.publicationDate, t("notProvided")),
          },
          {
            label: t("modificationDateLabel"),
            value: dateLabel(locale, dataset.modificationDate, t("notProvided")),
          },
          {
            label: t("publishedLabel"),
            value: dateLabel(locale, dataset.publishedAt, t("notProvided")),
          },
        ]}
      />
      <section aria-labelledby="open-data-resources-heading">
        <h3 id="open-data-resources-heading">{t("resources")}</h3>
        <ul className="quick-links">
          <li>
            <a href={links.dcat} target="_blank" rel="noopener noreferrer">
              {t("dcat")}
            </a>
          </li>
          <li>
            <a href={links.ogcCollection} target="_blank" rel="noopener noreferrer">
              {t("ogcCollection")}
            </a>
          </li>
          <li>
            <a href={links.ogcItems} target="_blank" rel="noopener noreferrer">
              {t("ogcItems")}
            </a>
          </li>
          <li>
            <a className="button" href={links.download}>
              {t("downloadGeojson")}
            </a>
          </li>
        </ul>
      </section>
    </CivicRecordDetail>
  );
}
