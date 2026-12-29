"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  LocaleCode,
  OpenDataPublicDataset,
  OpenDataPublicDatasetListResponse,
} from "@civitas/contracts";
import { formatDateTime } from "@/lib/format";
import {
  fetchPublicOpenDataCatalogue,
  openDataDatasetLinks,
  openDataListQueryString,
  type OpenDataPublicListQueryInput,
  type OpenDataResult,
} from "@/lib/open-data-client";
import { CivicEmptyState } from "./civic/civic-empty-state.tsx";
import { CivicRecordList, CivicRecordRow } from "./civic/civic-record-list.tsx";

export interface OpenDataCatalogueProps {
  initialResult: OpenDataResult<OpenDataPublicDatasetListResponse>;
  initialQuery: OpenDataPublicListQueryInput;
}

function dateLabel(
  locale: LocaleCode,
  value: string | null,
  fallback: string,
): string {
  return value ? formatDateTime(locale, new Date(value), "UTC") : fallback;
}

function coverageLabel(dataset: OpenDataPublicDataset, fallback: string): string {
  return dataset.spatialCoverage
    ? dataset.spatialCoverage.join(", ")
    : fallback;
}

function temporalLabel(
  dataset: OpenDataPublicDataset,
  locale: LocaleCode,
  fallback: string,
): string {
  if (
    !dataset.temporalCoverage ||
    (!dataset.temporalCoverage.start && !dataset.temporalCoverage.end)
  ) {
    return fallback;
  }
  return `${dateLabel(locale, dataset.temporalCoverage.start, fallback)} → ${dateLabel(locale, dataset.temporalCoverage.end, fallback)}`;
}

export function OpenDataCatalogue({
  initialResult,
  initialQuery,
}: OpenDataCatalogueProps) {
  const t = useTranslations("openData");
  const locale = useLocale() as LocaleCode;
  const [result, setResult] = useState(initialResult);
  const [query, setQuery] = useState(initialQuery);
  const [draft, setDraft] = useState({
    q: initialQuery.q ?? "",
    category: initialQuery.category ?? "",
    keyword: initialQuery.keyword ?? "",
  });
  const [loading, setLoading] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    setResult(initialResult);
    setQuery(initialQuery);
    setDraft({
      q: initialQuery.q ?? "",
      category: initialQuery.category ?? "",
      keyword: initialQuery.keyword ?? "",
    });
  }, [initialResult, initialQuery]);

  async function load(nextQuery: OpenDataPublicListQueryInput) {
    setLoading(true);
    setAnnouncement(t("loading"));
    const nextResult = await fetchPublicOpenDataCatalogue(nextQuery);
    setResult(nextResult);
    setQuery(nextQuery);
    setLoading(false);
    setAnnouncement(
      nextResult.kind === "ok"
        ? t("resultCount", {
            count: nextResult.data.pagination?.total ?? nextResult.data.items.length,
          })
        : nextResult.kind === "not_found"
          ? t("unavailableBody")
          : t("unavailableBody"),
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void load({
      ...draft,
      limit: query.limit,
      offset: 0,
    });
  }

  function clearFilters() {
    const empty = { q: "", category: "", keyword: "" };
    setDraft(empty);
    void load({ limit: query.limit, offset: 0 });
  }

  const pagination = result.kind === "ok" ? result.data.pagination : undefined;
  const limit = pagination?.limit ?? query.limit ?? 50;
  const offset = pagination?.offset ?? query.offset ?? 0;
  const total = pagination?.total ?? 0;
  const pageNumber = Math.floor(offset / limit) + 1;
  const pageCount = Math.max(1, Math.ceil(total / limit));
  const pageHref = (nextOffset: number) =>
    `/open-data?${openDataListQueryString({ ...query, offset: nextOffset })}`;
  const invalidQuery =
    result.kind === "unavailable" && result.status === 400;

  return (
    <div className="stack" aria-busy={loading}>
      <form className="form" role="search" onSubmit={submit}>
        <div className="row-form">
          <label className="field grow">
            <span>{t("searchLabel")}</span>
            <input
              name="q"
              type="search"
              value={draft.q}
              maxLength={200}
              onChange={(event) =>
                setDraft((current) => ({ ...current, q: event.target.value }))
              }
            />
          </label>
          <label className="field">
            <span>{t("categoryLabel")}</span>
            <input
              name="category"
              value={draft.category}
              maxLength={100}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  category: event.target.value,
                }))
              }
            />
          </label>
          <label className="field">
            <span>{t("keywordLabel")}</span>
            <input
              name="keyword"
              value={draft.keyword}
              maxLength={100}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  keyword: event.target.value,
                }))
              }
            />
          </label>
          <button className="button" type="submit" disabled={loading}>
            {loading ? t("loading") : t("searchButton")}
          </button>
          <button className="button ghost" type="button" onClick={clearFilters}>
            {t("clearFilters")}
          </button>
        </div>
      </form>

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
      {loading ? (
        <p className="muted" role="status">
          {t("loading")}
        </p>
      ) : null}

      {invalidQuery ? (
        <div className="alert" role="alert">
          <p>{t("invalidMetadata")}</p>
          <button
            className="button ghost"
            type="button"
            onClick={clearFilters}
          >
            {t("clearFilters")}
          </button>
        </div>
      ) : result.kind === "unavailable" || result.kind === "not_found" ? (
        <div className="alert" role="alert">
          <p>{t("unavailableTitle")}</p>
          <p>{t("unavailableBody")}</p>
          <button
            className="button ghost"
            type="button"
            onClick={() => void load(query)}
          >
            {t("retry")}
          </button>
        </div>
      ) : result.kind === "ok" ? (
        <>
          <p className="muted" aria-live="polite">
            {t("resultCount", { count: total })}
          </p>
          {result.data.items.length === 0 ? (
            <CivicEmptyState title={t("emptyTitle")}>
              <p>{t("emptyBody")}</p>
            </CivicEmptyState>
          ) : (
            <CivicRecordList label={t("datasets")}>
              {result.data.items.map((dataset) => {
                const links = openDataDatasetLinks(dataset.slug);
                return (
                  <CivicRecordRow
                    key={dataset.id}
                    title={
                      <Link href={links.detail} prefetch={false}>
                        {dataset.title}
                      </Link>
                    }
                    stamp={<span className="badge">{dataset.licence}</span>}
                    metadata={
                      <>
                        {dataset.publisher ? (
                          <span>
                            {t("publisher")}: {dataset.publisher}
                          </span>
                        ) : null}
                        {dataset.categories.length > 0 ? (
                          <span>
                            {t("categories")}: {dataset.categories.join(", ")}
                          </span>
                        ) : null}
                        {dataset.keywords.length > 0 ? (
                          <span>
                            {t("keywords")}: {dataset.keywords.join(", ")}
                          </span>
                        ) : null}
                        <span>
                          {t("spatialCoverage")}: {coverageLabel(dataset, t("notProvided"))}
                        </span>
                        {dataset.temporalCoverage &&
                        (dataset.temporalCoverage.start ||
                          dataset.temporalCoverage.end) ? (
                          <span>
                            {t("temporalCoverage")}: {temporalLabel(dataset, locale, t("notProvided"))}
                          </span>
                        ) : null}
                        <span>
                          {t("updateFrequency")}: {t(`frequencies.${dataset.updateFrequency}`)}
                        </span>
                        <span>
                          {t("modified")}: {dateLabel(locale, dataset.modificationDate, t("notProvided"))}
                        </span>
                      </>
                    }
                    actions={
                      <>
                        <Link
                          className="button ghost"
                          href={links.detail}
                          prefetch={false}
                        >
                          {t("viewDataset")}
                        </Link>
                        <a className="button ghost" href={links.download}>
                          {t("downloadGeojson")}
                        </a>
                        <a
                          className="button ghost"
                          href={links.ogcItems}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {t("ogcItems")}
                        </a>
                      </>
                    }
                  />
                );
              })}
            </CivicRecordList>
          )}
          {pagination && (pagination.hasMore || offset > 0) ? (
            <nav className="row-form" aria-label={t("pagination")}>
              {offset > 0 ? (
                <Link
                  className="button ghost"
                  href={pageHref(Math.max(0, offset - limit))}
                >
                  {t("previous")}
                </Link>
              ) : null}
              <span aria-current="page">
                {t("page", { page: pageNumber })} / {pageCount}
              </span>
              {pagination.hasMore ? (
                <Link
                  className="button ghost"
                  href={pageHref(offset + limit)}
                >
                  {t("next")}
                </Link>
              ) : null}
            </nav>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
