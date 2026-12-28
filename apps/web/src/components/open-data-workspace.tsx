"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  Layer,
  LocaleCode,
  OpenDataDataset,
  OpenDataPagination,
} from "@civitas/contracts";
import { formatDateTime } from "@/lib/format";
import {
  createOpenDataDataset,
  datasetInputFromForm,
  datasetToFormState,
  datasetUpdateFromForm,
  fetchOpenDataLayers,
  fetchStaffOpenDataDataset,
  fetchStaffOpenDataDatasets,
  previewOpenDataDataset,
  transitionOpenDataDataset,
  updateOpenDataDataset,
  type OpenDataDatasetFormState,
  type OpenDataResult,
} from "@/lib/open-data-client";
import { CivicEmptyState } from "./civic/civic-empty-state.tsx";
import { CivicRecordList, CivicRecordRow } from "./civic/civic-record-list.tsx";
import { OpenDataDatasetForm } from "./open-data-dataset-form.tsx";
import { OpenDataStaffMetadata } from "./open-data-staff-metadata.tsx";

export interface OpenDataWorkspaceProps {
  initialDatasets: OpenDataDataset[];
  initialLayers: Layer[];
  initialPagination?: OpenDataPagination;
  canWrite: boolean;
  initialUnavailable?: boolean;
}

type PendingAction =
  | "refresh"
  | "select"
  | "save"
  | "preview"
  | "publish"
  | "withdraw"
  | null;

export function OpenDataWorkspace({
  initialDatasets,
  initialLayers,
  initialPagination,
  canWrite,
  initialUnavailable = false,
}: OpenDataWorkspaceProps) {
  const t = useTranslations("openData");
  const locale = useLocale() as LocaleCode;
  const [datasets, setDatasets] = useState(initialDatasets);
  const [layers, setLayers] = useState(initialLayers);
  const [pagination, setPagination] = useState(initialPagination ?? null);
  const [selected, setSelected] = useState<OpenDataDataset | null>(
    initialDatasets[0] ?? null,
  );
  const [form, setForm] = useState<OpenDataDatasetFormState>(() =>
    datasetToFormState(initialDatasets[0] ?? null, initialLayers[0]?.id ?? ""),
  );
  const [isNew, setIsNew] = useState(canWrite && initialDatasets.length === 0);
  const [preview, setPreview] = useState<OpenDataDataset | null>(null);
  const [pending, setPending] = useState<PendingAction>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [loadFailed, setLoadFailed] = useState(initialUnavailable);

  function upsert(dataset: OpenDataDataset) {
    setSelected(dataset);
    setForm(datasetToFormState(dataset));
    setIsNew(false);
    setDatasets((current) => {
      const exists = current.some((item) => item.id === dataset.id);
      return exists
        ? current.map((item) => (item.id === dataset.id ? dataset : item))
        : [dataset, ...current];
    });
  }

  async function refreshList() {
    const result = await fetchStaffOpenDataDatasets({
      limit: pagination?.limit,
      offset: pagination?.offset ?? 0,
    });
    if (result.kind === "ok") {
      setDatasets(result.data.items);
      setPagination(result.data.pagination ?? null);
    } else {
      setError(t("loadFailed"));
    }
  }

  async function loadPage(offset: number) {
    if (!pagination) return;
    setPending("refresh");
    setError(null);
    const result = await fetchStaffOpenDataDatasets({
      limit: pagination.limit,
      offset,
    });
    if (result.kind === "ok") {
      setDatasets(result.data.items);
      setPagination(result.data.pagination ?? null);
    } else {
      setError(t("loadFailed"));
    }
    setPending(null);
  }

  async function refresh() {
    setPending("refresh");
    setError(null);
    const [datasetResult, layerResult] = await Promise.all([
      fetchStaffOpenDataDatasets({
        limit: pagination?.limit,
        offset: pagination?.offset ?? 0,
      }),
      fetchOpenDataLayers(),
    ]);
    if (datasetResult.kind === "ok" && layerResult.kind === "ok") {
      setDatasets(datasetResult.data.items);
      setPagination(datasetResult.data.pagination ?? null);
      setLayers(layerResult.data);
      setLoadFailed(false);
      setNotice(t("refreshed"));
    } else {
      setLoadFailed(true);
      setError(t("unavailableBody"));
    }
    setPending(null);
  }

  async function selectDataset(dataset: OpenDataDataset) {
    setPending("select");
    setError(null);
    const result = await fetchStaffOpenDataDataset(dataset.id);
    if (result.kind === "ok") {
      upsert(result.data);
      setPreview(null);
      setNotice("");
    } else {
      setError(
        result.kind === "unavailable" && result.status === 403
          ? t("permissionDenied")
          : t("loadFailed"),
      );
    }
    setPending(null);
  }

  function startNew() {
    if (!canWrite) return;
    setSelected(null);
    setForm(datasetToFormState(null, layers[0]?.id ?? ""));
    setIsNew(true);
    setPreview(null);
    setError(null);
    setNotice("");
  }

  function cancelEdit() {
    if (selected) {
      setForm(datasetToFormState(selected));
      setIsNew(false);
    } else if (datasets[0]) {
      upsert(datasets[0]);
    } else {
      startNew();
    }
    setPreview(null);
    setError(null);
  }

  function failureMessage(
    result: OpenDataResult<unknown>,
    fallback: string,
  ): string {
    if (result.kind === "unavailable" && result.status === 403) {
      return t("permissionDenied");
    }
    return fallback;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite) return;
    setPending("save");
    setError(null);
    setNotice("");
    if (isNew) {
      const parsed = datasetInputFromForm(form);
      if (!parsed.success) {
        setError(t("invalidMetadata"));
        setPending(null);
        return;
      }
      const result = await createOpenDataDataset(parsed.data);
      if (result.kind === "ok") {
        upsert(result.data);
        setNotice(t("saved"));
        await refreshList();
      } else {
        setError(failureMessage(result, t("saveFailed")));
      }
    } else {
      if (!selected) {
        setError(t("selectDatasetFirst"));
        setPending(null);
        return;
      }
      const parsed = datasetUpdateFromForm(form, selected.version);
      if (!parsed.success) {
        setError(t("invalidMetadata"));
        setPending(null);
        return;
      }
      const result = await updateOpenDataDataset(selected.id, parsed.data);
      if (result.kind === "ok") {
        upsert(result.data);
        setNotice(t("saved"));
        await refreshList();
      } else {
        setError(failureMessage(result, t("saveFailed")));
      }
    }
    setPending(null);
  }

  async function previewDataset() {
    if (!selected || !canWrite) return;
    setPending("preview");
    setError(null);
    const result = await previewOpenDataDataset(selected.id);
    if (result.kind === "ok") {
      setPreview(result.data);
      setNotice(t("previewReady"));
    } else {
      setError(failureMessage(result, t("previewFailed")));
    }
    setPending(null);
  }

  async function transition(action: "publish" | "withdraw") {
    if (!selected || !canWrite) return;
    setPending(action);
    setError(null);
    setNotice("");
    const result = await transitionOpenDataDataset(
      selected.id,
      action,
      selected.version,
    );
    if (result.kind === "ok") {
      upsert(result.data);
      setPreview(null);
      setNotice(action === "publish" ? t("publishedNotice") : t("withdrawnNotice"));
      await refreshList();
    } else {
      setError(failureMessage(result, t("actionFailed")));
      if (result.kind === "unavailable" && result.status === 409) {
        const fresh = await fetchStaffOpenDataDataset(selected.id);
        if (fresh.kind === "ok") upsert(fresh.data);
      }
    }
    setPending(null);
  }

  const pendingLabel =
    pending === "save"
      ? t("saving")
      : pending === "preview"
        ? t("loadingPreview")
        : pending === "refresh" || pending === "select"
          ? t("loading")
          : pending
            ? t("working")
            : "";

  return (
    <div className="stack" aria-busy={pending !== null}>
      <p className="sr-only" role="status" aria-live="polite">
        {pendingLabel || notice}
      </p>
      {loadFailed ? (
        <div className="alert" role="alert">
          <p>{t("unavailableTitle")}</p>
          <p>{t("unavailableBody")}</p>
          <button className="button ghost" type="button" onClick={() => void refresh()}>
            {t("retry")}
          </button>
        </div>
      ) : (
        <>
          <div className="row-form">
            <h2>{t("datasets")}</h2>
            {canWrite ? (
              <button className="button" type="button" onClick={startNew}>
                {t("newDataset")}
              </button>
            ) : (
              <span className="badge">{t("readOnly")}</span>
            )}
          </div>
          {pendingLabel ? <p className="muted" role="status">{pendingLabel}</p> : null}
          {error ? <p className="alert" role="alert">{error}</p> : null}
          {notice ? <p className="muted" role="status">{notice}</p> : null}

          <section className="card" aria-labelledby="open-data-staff-list-heading">
            <h3 id="open-data-staff-list-heading">{t("datasets")}</h3>
            {datasets.length === 0 ? (
              <CivicEmptyState title={t("emptyTitle")}>
                <p>{t("staffEmptyBody")}</p>
              </CivicEmptyState>
            ) : (
              <CivicRecordList label={t("datasets")}>
                {datasets.map((dataset) => (
                  <CivicRecordRow
                    key={dataset.id}
                    title={dataset.title}
                    stamp={<span className="badge">{t(`statuses.${dataset.status}`)}</span>}
                    metadata={
                      <>
                        <span>{t("version", { version: dataset.version })}</span>
                        <span>
                          {t("updated")}: {formatDateTime(locale, new Date(dataset.updatedAt), "UTC")}
                        </span>
                        {dataset.publisher ? <span>{dataset.publisher}</span> : null}
                      </>
                    }
                    actions={
                      <button
                        className="button ghost"
                        type="button"
                        aria-label={t("selectDatasetNamed", { name: dataset.title })}
                        disabled={pending !== null}
                        onClick={() => void selectDataset(dataset)}
                      >
                        {t("selectDataset")}
                      </button>
                    }
                  />
                ))}
              </CivicRecordList>
            )}
            {pagination && (pagination.hasMore || pagination.offset > 0) ? (
              <div className="row-form" aria-label={t("pagination")}>
                {pagination.offset > 0 ? (
                  <button
                    className="button ghost"
                    type="button"
                    disabled={pending !== null}
                    onClick={() =>
                      void loadPage(
                        Math.max(0, pagination.offset - pagination.limit),
                      )
                    }
                  >
                    {t("previous")}
                  </button>
                ) : null}
                <span>{t("page", { page: Math.floor(pagination.offset / pagination.limit) + 1 })}</span>
                {pagination.hasMore ? (
                  <button
                    className="button ghost"
                    type="button"
                    disabled={pending !== null}
                    onClick={() =>
                      void loadPage(pagination.offset + pagination.limit)
                    }
                  >
                    {t("next")}
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>

          <section aria-label={canWrite ? t("editor") : t("recordDetails")}>
            {canWrite ? (
              <OpenDataDatasetForm
                value={form}
                layers={layers}
                isNew={isNew}
                selected={selected}
                canWrite={canWrite}
                pending={pending !== null}
                onChange={setForm}
                onSubmit={(event) => void save(event)}
                onCancel={cancelEdit}
                onPreview={() => void previewDataset()}
                onPublish={() => void transition("publish")}
                onWithdraw={() => void transition("withdraw")}
              />
            ) : selected ? (
              <OpenDataStaffMetadata dataset={selected} />
            ) : (
              <CivicEmptyState title={t("selectDatasetFirst")}>
                <p>{t("staffEmptyBody")}</p>
              </CivicEmptyState>
            )}
            {preview ? <OpenDataStaffMetadata dataset={preview} preview /> : null}
          </section>
        </>
      )}
    </div>
  );
}
