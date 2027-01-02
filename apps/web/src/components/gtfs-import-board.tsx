"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { CreateGtfsImportResponse } from "@civitas/contracts";
import { gtfsFileProblem } from "@/lib/mobility.ts";

type ImportState =
  | { kind: "idle" }
  | { kind: "uploading"; progress: number }
  | { kind: "done"; summary: CreateGtfsImportResponse }
  | { kind: "invalid"; problem: "empty" | "notZip" | "tooLarge" }
  | { kind: "failed" };

/**
 * GTFS ZIP upload with real progress (XHR, since fetch cannot report upload
 * progress). The geospatial service validates the archive and enforces the
 * 52 MB limit; the preflight here only saves a doomed upload.
 */
export function GtfsImportBoard() {
  const t = useTranslations();
  const [state, setState] = useState<ImportState>({ kind: "idle" });

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.querySelector<HTMLInputElement>('input[type="file"]');
    const file = input?.files?.[0];
    if (!file) return;
    const problem = gtfsFileProblem(file);
    if (problem) {
      setState({ kind: "invalid", problem });
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/geospatial/gtfs/import");
    xhr.setRequestHeader("content-type", "application/zip");
    xhr.timeout = 120_000;
    xhr.upload.onprogress = (progress) => {
      if (progress.lengthComputable) {
        setState({
          kind: "uploading",
          progress: Math.round((progress.loaded / progress.total) * 100),
        });
      }
    };
    xhr.onerror = () => setState({ kind: "failed" });
    xhr.ontimeout = () => setState({ kind: "failed" });
    xhr.onload = () => {
      let summary: CreateGtfsImportResponse | null = null;
      try {
        summary = JSON.parse(xhr.responseText) as CreateGtfsImportResponse;
      } catch {
        summary = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && summary) {
        setState({ kind: "done", summary });
        form.reset();
      } else {
        setState({ kind: "failed" });
      }
    };
    setState({ kind: "uploading", progress: 0 });
    xhr.send(file);
  }

  return (
    <div>
      <form className="inline-form" onSubmit={upload}>
        <label>
          {t("mobility.gtfsFileLabel")}
          <input name="gtfsFile" type="file" accept=".zip,application/zip" required />
        </label>
        <button
          className="button"
          type="submit"
          disabled={state.kind === "uploading"}
        >
          {state.kind === "uploading"
            ? t("mobility.gtfsUploading")
            : t("mobility.gtfsUpload")}
        </button>
      </form>
      <div aria-live="polite">
        {state.kind === "uploading" ? (
          <progress value={state.progress} max={100}>
            {state.progress}%
          </progress>
        ) : null}
        {state.kind === "invalid" ? (
          <p className="degraded-note" role="alert">
            {state.problem === "empty"
              ? t("mobility.gtfsEmptyFile")
              : state.problem === "notZip"
                ? t("mobility.gtfsNotZip")
                : t("mobility.gtfsTooLarge")}
          </p>
        ) : null}
        {state.kind === "failed" ? (
          <p className="degraded-note" role="alert">
            {t("mobility.gtfsImportFailed")}
          </p>
        ) : null}
        {state.kind === "done" ? (
          <p role="status">
            {t("mobility.gtfsImportDone", {
              stops: state.summary.stops,
              routes: state.summary.routes,
              trips: state.summary.trips,
              stopTimes: state.summary.stopTimes,
            })}
          </p>
        ) : null}
      </div>
    </div>
  );
}
