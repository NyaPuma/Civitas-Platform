"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { ImportJob, Layer } from "@civitas/contracts";
import { convertImportText, type ConvertedImport } from "@/lib/geo-import";

export function ImportBoard({ layers }: { layers: Layer[] }) {
  const t = useTranslations();
  const [layerId, setLayerId] = useState(layers[0]?.id ?? "");
  const [converted, setConverted] = useState<ConvertedImport | null>(null);
  const [filename, setFilename] = useState("");
  const [job, setJob] = useState<ImportJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (pollRef.current) clearInterval(pollRef.current);
  }, []);

  async function onFile(file: File | null) {
    setError(null);
    setJob(null);
    if (!file) {
      setConverted(null);
      return;
    }
    setFilename(file.name);
    try {
      const text = await file.text();
      setConverted(convertImportText(text, file.name));
    } catch {
      setConverted(null);
      setError(t("territory.importPreview"));
    }
  }

  async function poll(jobId: string) {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      try {
        const response = await fetch(`/api/geospatial/imports/${jobId}`, {
          cache: "no-store",
        });
        if (!response.ok) return;
        const next = (await response.json()) as ImportJob;
        setJob(next);
        if (next.status === "completed" || next.status === "failed") {
          if (pollRef.current) clearInterval(pollRef.current);
          setPending(false);
        }
      } catch {
        // Keep polling until the browser gives up the component.
      }
    }, 2000);
  }

  async function onSubmit() {
    if (!converted || !layerId) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/geospatial/imports/${layerId}`, {
        method: "POST",
        headers: {
          "content-type": "application/x-ndjson",
          "x-source-name": filename || "upload.ndjson",
        },
        body: converted.ndjson,
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw new Error("import failed");
      const created = (await response.json()) as ImportJob;
      setJob(created);
      void poll(created.id);
    } catch {
      setError(t("errors.networkTryAgain"));
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <p>{t("territory.importBody")}</p>
      <label>
        {t("territory.importLayer")}
        <select value={layerId} onChange={(e) => setLayerId(e.target.value)}>
          {layers.map((layer) => (
            <option key={layer.id} value={layer.id}>
              {layer.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("territory.importFile")}
        <input
          type="file"
          accept=".geojson,.json,.csv"
          onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
        />
      </label>
      {converted ? (
        <div>
          <p>
            {t("territory.importPreview")}:{" "}
            {t("territory.importFeatures", { count: converted.count })}
          </p>
          <button
            type="button"
            className="button"
            disabled={pending || converted.count === 0}
            onClick={() => void onSubmit()}
          >
            {t("territory.importSubmit")}
          </button>
        </div>
      ) : null}
      {job ? (
        <div role="status">
          <p>
            {t("territory.importJob")}: <bdi dir="ltr">{job.id}</bdi> ·{" "}
            {t("territory.importStatus")}: {job.status}
          </p>
          <p>
            {t("territory.importedCount")}: {job.importedFeatures} ·{" "}
            {t("territory.rejectedCount")}: {job.rejectedFeatures}
          </p>
          {job.errorSummary ? <p>{job.errorSummary}</p> : null}
        </div>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
