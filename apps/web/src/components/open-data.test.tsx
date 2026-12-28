import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  Layer,
  OpenDataDataset,
  OpenDataPublicDataset,
} from "@civitas/contracts";

vi.mock("next-intl", () => ({
  useLocale: () => "en-GB",
  useTranslations: (namespace = "openData") =>
    (key: string, values: Record<string, string | number> = {}) => {
      const messages: Record<string, string> = {
        "openData.title": "Open data catalogue",
        "openData.searchLabel": "Search datasets",
        "openData.categoryLabel": "Category",
        "openData.keywordLabel": "Keyword",
        "openData.searchButton": "Search",
        "openData.clearFilters": "Clear filters",
        "openData.loading": "Loading datasets…",
        "openData.unavailableTitle": "Catalogue unavailable",
        "openData.unavailableBody": "The catalogue is temporarily unavailable.",
        "openData.invalidMetadata": "Check the dataset metadata, coverage values and catalogue filters.",
        "openData.emptyTitle": "No datasets found",
        "openData.emptyBody": "No published datasets match these filters.",
        "openData.viewDataset": "View dataset",
        "openData.downloadGeojson": "Download GeoJSON",
        "openData.dcat": "DCAT dataset",
        "openData.ogcCollection": "OGC collection",
        "openData.ogcItems": "OGC API items",
        "openData.publisher": "Publisher",
        "openData.licence": "Licence",
        "openData.updateFrequency": "Update frequency",
        "openData.modified": "Last modified",
        "openData.spatialCoverage": "Spatial coverage",
        "openData.temporalCoverage": "Temporal coverage",
        "openData.keywords": "Keywords",
        "openData.categories": "Categories",
        "openData.pagination": "Catalogue pages",
        "openData.previous": "Previous",
        "openData.next": "Next",
        "openData.page": "Page {page}",
        "openData.datasets": "Datasets",
        "openData.newDataset": "Create dataset",
        "openData.selectDataset": "Select dataset",
        "openData.selectDatasetNamed": "Select dataset {name}",
        "openData.saveDataset": "Save dataset",
        "openData.publish": "Publish",
        "openData.withdraw": "Withdraw",
        "openData.preview": "Preview staff projection",
        "openData.readOnly": "Read-only access",
        "openData.propertyAllowlist": "Property allowlist",
        "openData.provenance": "Provenance",
        "openData.titleLabel": "Title",
        "openData.descriptionLabel": "Description",
        "openData.slugLabel": "Slug",
        "openData.layerLabel": "Source layer",
        "openData.publisherLabel": "Publisher",
        "openData.contactLabel": "Contact",
        "openData.licenceLabel": "Licence",
        "openData.updateFrequencyLabel": "Update frequency",
        "openData.publicationDateLabel": "Publication date",
        "openData.modificationDateLabel": "Modification date",
        "openData.formatsLabel": "Distribution formats",
        "openData.geojson": "GeoJSON",
        "openData.status": "Publication state",
        "openData.draft": "Draft",
        "openData.published": "Published",
        "openData.withdrawn": "Withdrawn",
        "openData.saved": "Dataset saved",
        "openData.previewReady": "Staff preview ready",
        "openData.permissionDenied": "You do not have permission to change datasets.",
      };
      const fullKey = key.includes(".") ? key : `${namespace}.${key}`;
      return Object.entries(values).reduce(
        (message, [name, value]) => message.replaceAll(`{${name}}`, String(value)),
        messages[fullKey] ?? fullKey,
      );
    },
}));

import { OpenDataCatalogue } from "./open-data-catalogue.tsx";
import { OpenDataDatasetDetail } from "./open-data-dataset-detail.tsx";
import { OpenDataWorkspace } from "./open-data-workspace.tsx";

const publicDataset: OpenDataPublicDataset = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "road-network",
  title: "Road network",
  description: "Public road geometries",
  keywords: ["roads"],
  categories: ["transport"],
  publisher: "Municipal Mapping Office",
  spatialCoverage: [-9.6, 41, -8.4, 41.3],
  temporalCoverage: { start: "2024-01-01T00:00:00.000Z", end: null },
  licence: "CC-BY-4.0",
  updateFrequency: "weekly",
  formats: ["geojson"],
  format: "geojson",
  publicationDate: "2026-01-15T10:00:00.000Z",
  modificationDate: "2026-02-01T10:00:00.000Z",
  publishedAt: "2026-01-15T10:00:00.000Z",
};

const staffDataset: OpenDataDataset = {
  ...publicDataset,
  tenantId: "33333333-3333-4333-8333-333333333333",
  layerId: "44444444-4444-4444-8444-444444444444",
  contact: "staff-only@example.pt",
  provenance: { source: "Staff source" },
  allowedProperties: ["name"],
  status: "draft",
  version: 2,
  withdrawnAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-02-01T10:00:00.000Z",
};

const layer: Layer = {
  id: staffDataset.layerId,
  slug: "roads",
  name: "Road layer",
  category: "reference",
  description: null,
  geometryType: "LineString",
  featureCount: 10,
  bbox: null,
  version: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("open data components", () => {
  it("renders discovery filters and public metadata without staff fields", () => {
    const html = renderToStaticMarkup(
      <OpenDataCatalogue
        initialResult={{
          kind: "ok",
          data: {
            items: [publicDataset],
            pagination: { total: 1, limit: 50, offset: 0, hasMore: false },
          },
        }}
        initialQuery={{}}
      />,
    );
    expect(html).toContain("Road network");
    expect(html).toContain("Search datasets");
    expect(html).toContain("Municipal Mapping Office");
    expect(html).toContain("CC-BY-4.0");
    expect(html).toContain("Download GeoJSON");
    expect(html).not.toContain("staff-only");
    expect(html).not.toContain("Staff source");
  });

  it("renders an explicit unavailable state instead of an empty catalogue", () => {
    const html = renderToStaticMarkup(
      <OpenDataCatalogue
        initialResult={{ kind: "unavailable", status: 503 }}
        initialQuery={{}}
      />,
    );
    expect(html).toContain("Catalogue unavailable");
    expect(html).toContain("temporarily unavailable");
    expect(html).not.toContain("No datasets found");
  });

  it("distinguishes an invalid query from an upstream outage", () => {
    const html = renderToStaticMarkup(
      <OpenDataCatalogue
        initialResult={{ kind: "unavailable", status: 400 }}
        initialQuery={{}}
      />,
    );
    expect(html).toContain(
      "Check the dataset metadata, coverage values and catalogue filters.",
    );
    expect(html).toContain("Clear filters");
    expect(html).not.toContain("Catalogue unavailable");
  });

  it("renders full public detail and same-origin DCAT, OGC and download links", () => {
    const html = renderToStaticMarkup(
      <OpenDataDatasetDetail dataset={publicDataset} />,
    );
    expect(html).toContain("Road network");
    expect(html).toContain("DCAT dataset");
    expect(html).toContain("OGC collection");
    expect(html).toContain("OGC API items");
    expect(html).toContain("Download GeoJSON");
    expect(html).toContain("/api/public/open-data/dcat/datasets/road-network");
    expect(html).toContain("/api/public/open-data/ogc/collections/road-network/items");
    expect(html).not.toContain("staff-only");
    expect(html).not.toContain("Staff source");
  });

  it("keeps all mutation controls out of the viewer workspace", () => {
    const html = renderToStaticMarkup(
      <OpenDataWorkspace
        initialDatasets={[staffDataset]}
        initialLayers={[layer]}
        canWrite={false}
      />,
    );
    expect(html).toContain("Road network");
    expect(html).toContain("Read-only access");
    expect(html).not.toContain("Save dataset");
    expect(html).not.toContain("Create dataset");
    expect(html).not.toContain(">Publish</button>");
    expect(html).not.toContain(">Withdraw</button>");
    expect(html).not.toContain("Preview staff projection");
    expect(html).not.toContain("<form");
  });

  it("renders the complete metadata editor for a writer", () => {
    const html = renderToStaticMarkup(
      <OpenDataWorkspace
        initialDatasets={[staffDataset]}
        initialLayers={[layer]}
        canWrite
      />,
    );
    expect(html).toContain("Save dataset");
    expect(html).toContain("Create dataset");
    expect(html).toContain("Publish");
    expect(html).toContain("Preview staff projection");
    expect(html).toContain("Property allowlist");
    expect(html).toContain("Provenance");
    expect(html).toContain("Contact");
    expect(html).toContain("<form");
  });
});
