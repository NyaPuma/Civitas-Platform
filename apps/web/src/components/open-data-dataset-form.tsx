"use client";

import type { FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  OPEN_DATA_LICENCES,
  OPEN_DATA_UPDATE_FREQUENCIES,
  type Layer,
  type OpenDataDataset,
} from "@civitas/contracts";
import type { OpenDataDatasetFormState } from "@/lib/open-data-client";

export interface OpenDataDatasetFormProps {
  value: OpenDataDatasetFormState;
  layers: Layer[];
  isNew: boolean;
  selected: OpenDataDataset | null;
  canWrite: boolean;
  pending: boolean;
  onChange: (value: OpenDataDatasetFormState) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  onPreview: () => void;
  onPublish: () => void;
  onWithdraw: () => void;
}

export function OpenDataDatasetForm({
  value,
  layers,
  isNew,
  selected,
  canWrite,
  pending,
  onChange,
  onSubmit,
  onCancel,
  onPreview,
  onPublish,
  onWithdraw,
}: OpenDataDatasetFormProps) {
  const t = useTranslations("openData");
  if (!canWrite) return null;
  const set = <K extends keyof OpenDataDatasetFormState>(
    key: K,
    next: OpenDataDatasetFormState[K],
  ) => onChange({ ...value, [key]: next });

  return (
    <form className="form" onSubmit={onSubmit} aria-busy={pending}>
      <div className="civic-section-header">
        <div>
          <h2>{isNew ? t("newDataset") : t("editDataset")}</h2>
          <p className="civic-section-description">{t("editorHint")}</p>
        </div>
      </div>

      <div className="row-form">
        <label className="field grow">
          <span>{t("titleLabel")}</span>
          <input
            name="title"
            required
            minLength={1}
            maxLength={200}
            value={value.title}
            onChange={(event) => set("title", event.target.value)}
          />
        </label>
        <label className="field grow">
          <span>{t("slugLabel")}</span>
          <input
            name="slug"
            required
            minLength={1}
            maxLength={80}
            pattern="[a-z0-9](?:[a-z0-9-]*[a-z0-9])?"
            readOnly={!isNew}
            value={value.slug}
            onChange={(event) => set("slug", event.target.value)}
          />
        </label>
      </div>
      <label className="field">
        <span>{t("descriptionLabel")}</span>
        <textarea
          name="description"
          rows={4}
          maxLength={5000}
          value={value.description}
          onChange={(event) => set("description", event.target.value)}
        />
      </label>
      <label className="field">
        <span>{t("layerLabel")}</span>
        <select
          name="layerId"
          required
          value={value.layerId}
          onChange={(event) => set("layerId", event.target.value)}
        >
          <option value="">{t("selectLayer")}</option>
          {layers.map((layer) => (
            <option key={layer.id} value={layer.id}>
              {layer.name} ({layer.slug})
            </option>
          ))}
        </select>
      </label>
      {layers.length === 0 ? (
        <p className="alert" role="alert">
          {t("noLayers")}
        </p>
      ) : null}

      <div className="row-form">
        <label className="field grow">
          <span>{t("keywordsLabel")}</span>
          <input
            name="keywords"
            value={value.keywords}
            aria-describedby="open-data-keywords-hint"
            onChange={(event) => set("keywords", event.target.value)}
          />
          <small id="open-data-keywords-hint" className="muted">
            {t("listHint")}
          </small>
        </label>
        <label className="field grow">
          <span>{t("categoriesLabel")}</span>
          <input
            name="categories"
            value={value.categories}
            aria-describedby="open-data-categories-hint"
            onChange={(event) => set("categories", event.target.value)}
          />
          <small id="open-data-categories-hint" className="muted">
            {t("listHint")}
          </small>
        </label>
      </div>
      <div className="row-form">
        <label className="field grow">
          <span>{t("publisherLabel")}</span>
          <input
            name="publisher"
            maxLength={200}
            value={value.publisher}
            onChange={(event) => set("publisher", event.target.value)}
          />
        </label>
        <label className="field grow">
          <span>{t("contactLabel")}</span>
          <input
            name="contact"
            maxLength={320}
            value={value.contact}
            onChange={(event) => set("contact", event.target.value)}
          />
        </label>
      </div>

      <fieldset className="field">
        <legend>{t("spatialCoverage")}</legend>
        <div className="row-form">
          <label className="field">
            <span>{t("minLon")}</span>
            <input name="minLon" type="number" step="any" min={-180} max={180} value={value.minLon} onChange={(event) => set("minLon", event.target.value)} />
          </label>
          <label className="field">
            <span>{t("minLat")}</span>
            <input name="minLat" type="number" step="any" min={-90} max={90} value={value.minLat} onChange={(event) => set("minLat", event.target.value)} />
          </label>
          <label className="field">
            <span>{t("maxLon")}</span>
            <input name="maxLon" type="number" step="any" min={-180} max={180} value={value.maxLon} onChange={(event) => set("maxLon", event.target.value)} />
          </label>
          <label className="field">
            <span>{t("maxLat")}</span>
            <input name="maxLat" type="number" step="any" min={-90} max={90} value={value.maxLat} onChange={(event) => set("maxLat", event.target.value)} />
          </label>
        </div>
      </fieldset>
      <fieldset className="field">
        <legend>{t("temporalCoverage")}</legend>
        <p className="muted">{t("utcHint")}</p>
        <div className="row-form">
          <label className="field">
            <span>{t("temporalStart")}</span>
            <input name="temporalStart" type="datetime-local" value={value.temporalStart} onChange={(event) => set("temporalStart", event.target.value)} />
          </label>
          <label className="field">
            <span>{t("temporalEnd")}</span>
            <input name="temporalEnd" type="datetime-local" value={value.temporalEnd} onChange={(event) => set("temporalEnd", event.target.value)} />
          </label>
        </div>
      </fieldset>

      <div className="row-form">
        <label className="field">
          <span>{t("licenceLabel")}</span>
          <select name="licence" required value={value.licence} onChange={(event) => set("licence", event.target.value)}>
            {OPEN_DATA_LICENCES.map((licence) => (
              <option key={licence} value={licence}>{licence}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("updateFrequencyLabel")}</span>
          <select name="updateFrequency" required value={value.updateFrequency} onChange={(event) => set("updateFrequency", event.target.value)}>
            {OPEN_DATA_UPDATE_FREQUENCIES.map((frequency) => (
              <option key={frequency} value={frequency}>{t(`frequencies.${frequency}`)}</option>
            ))}
          </select>
        </label>
        <fieldset className="field">
          <legend>{t("formatsLabel")}</legend>
          <label>
            <input name="geojson" type="checkbox" checked={value.geojson} onChange={(event) => set("geojson", event.target.checked)} />
            {t("geojson")}
          </label>
        </fieldset>
      </div>
      <div className="row-form">
        <label className="field">
          <span>{t("publicationDateLabel")}</span>
          <input name="publicationDate" type="datetime-local" value={value.publicationDate} onChange={(event) => set("publicationDate", event.target.value)} />
        </label>
        <label className="field">
          <span>{t("modificationDateLabel")}</span>
          <input name="modificationDate" type="datetime-local" value={value.modificationDate} onChange={(event) => set("modificationDate", event.target.value)} />
        </label>
      </div>
      <label className="field">
        <span>{t("provenance")}</span>
        <textarea name="provenance" rows={4} value={value.provenance} aria-describedby="open-data-provenance-hint" onChange={(event) => set("provenance", event.target.value)} />
        <small id="open-data-provenance-hint" className="muted">{t("provenanceHint")}</small>
      </label>
      <label className="field">
        <span>{t("propertyAllowlist")}</span>
        <input name="allowedProperties" value={value.allowedProperties} aria-describedby="open-data-properties-hint" onChange={(event) => set("allowedProperties", event.target.value)} />
        <small id="open-data-properties-hint" className="muted">{t("propertyHint")}</small>
      </label>

      <div className="staff-entries">
        <button className="button" type="submit" disabled={pending}>
          {pending ? t("saving") : t("saveDataset")}
        </button>
        {!isNew ? (
          <button className="button ghost" type="button" onClick={onCancel} disabled={pending}>
            {t("cancel")}
          </button>
        ) : null}
        {selected && !isNew ? (
          <button className="button ghost" type="button" onClick={onPreview} disabled={pending}>
            {t("preview")}
          </button>
        ) : null}
        {selected && selected.status !== "published" ? (
          <button className="button" type="button" onClick={onPublish} disabled={pending}>
            {t("publish")}
          </button>
        ) : null}
        {selected?.status === "published" ? (
          <button className="button ghost" type="button" onClick={onWithdraw} disabled={pending}>
            {t("withdraw")}
          </button>
        ) : null}
      </div>
    </form>
  );
}
