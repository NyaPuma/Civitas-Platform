import type {
  OpenDataLicence,
  OpenDataPublicDataset,
  OpenDataUpdateFrequency,
} from "@civitas/contracts";

/**
 * Official JSON-LD context published with the DCAT-AP 3.0.1 release. The
 * catalogue emits DCAT-AP 3.0.1-aligned JSON-LD only; it makes no certification
 * or conformance claims.
 */
export const DCAT_AP_3_0_1_CONTEXT =
  "https://semiceu.github.io/DCAT-AP/releases/3.0.1/context/dcat-ap.jsonld";

const LICENCE_URLS: Record<OpenDataLicence, string> = {
  "CC-BY-4.0": "https://creativecommons.org/licenses/by/4.0/",
  "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
  "OGL-3.0":
    "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
};

/** DCMI Collection Description Frequency vocabulary URIs. */
const FREQUENCY_IDS: Record<OpenDataUpdateFrequency, string> = {
  continuous: "http://purl.org/cld/freq/continuous",
  daily: "http://purl.org/cld/freq/daily",
  weekly: "http://purl.org/cld/freq/weekly",
  monthly: "http://purl.org/cld/freq/monthly",
  quarterly: "http://purl.org/cld/freq/quarterly",
  yearly: "http://purl.org/cld/freq/annual",
  irregular: "http://purl.org/cld/freq/irregular",
};

export interface DcatDatasetLinks {
  datasetUrl: string;
  /** Live OGC API - Features items endpoint (no export/download execution). */
  itemsUrl: string;
}

/**
 * Builds a DCAT-AP 3.0.1 JSON-LD Dataset from sanitized public metadata only.
 * Contact, provenance, tenant/source identifiers and the property allowlist
 * are never included, and no download URL is emitted (export execution belongs
 * to a later task).
 */
export function buildDcatDataset(
  dataset: OpenDataPublicDataset,
  links: DcatDatasetLinks,
): Record<string, unknown> {
  const node: Record<string, unknown> = {
    // The standalone dataset node is served as application/ld+json and must
    // be processable JSON-LD on its own; embedded catalog datasets carry the
    // same scoped context.
    "@context": DCAT_AP_3_0_1_CONTEXT,
    "@type": "dcat:Dataset",
    "@id": links.datasetUrl,
    "dct:title": dataset.title,
    "dct:license": LICENCE_URLS[dataset.licence],
    "dct:accrualPeriodicity": { "@id": FREQUENCY_IDS[dataset.updateFrequency] },
    // Only the standard, verifiable Distribution fields are emitted: the live
    // API access URL and its media type. No download URL (export execution
    // belongs to a later task) and no unverified endpoint description fields.
    "dcat:distribution": [
      {
        "@type": "dcat:Distribution",
        "dct:title": "GeoJSON features (OGC API - Features)",
        "dcat:accessURL": { "@id": links.itemsUrl },
        "dcat:mediaType": "application/geo+json",
      },
    ],
  };
  if (dataset.description) node["dct:description"] = dataset.description;
  if (dataset.keywords.length > 0) node["dcat:keyword"] = dataset.keywords;
  // dcat:theme has range skos:Concept in DCAT(-AP); plain category literals
  // are not emitted as themes. Categories remain available through the JSON
  // dataset API.
  if (dataset.publisher) {
    node["dct:publisher"] = {
      "@type": "foaf:Agent",
      "foaf:name": dataset.publisher,
    };
  }
  const issued = dataset.publicationDate ?? dataset.publishedAt;
  if (issued) node["dct:issued"] = issued;
  if (dataset.modificationDate) node["dct:modified"] = dataset.modificationDate;
  if (dataset.spatialCoverage) {
    // DCAT 3 dcat:bbox: west south east north, WGS84.
    node["dct:spatial"] = {
      "@type": "dct:Location",
      "dcat:bbox": dataset.spatialCoverage.join(" "),
    };
  }
  if (
    dataset.temporalCoverage &&
    (dataset.temporalCoverage.start || dataset.temporalCoverage.end)
  ) {
    const period: Record<string, string> = { "@type": "dct:Period" };
    if (dataset.temporalCoverage.start) {
      period["schema:startDate"] = dataset.temporalCoverage.start;
    }
    if (dataset.temporalCoverage.end) {
      period["schema:endDate"] = dataset.temporalCoverage.end;
    }
    node["dct:temporal"] = period;
  }
  return node;
}

export interface DcatCatalogInput {
  datasets: OpenDataPublicDataset[];
  /** Public base URL, e.g. https://alpha.test/public/open-data. */
  baseUrl: string;
  title: string;
  publisherName: string;
  datasetUrl: (slug: string) => string;
  itemsUrl: (slug: string) => string;
}

/** Builds the DCAT-AP 3.0.1 JSON-LD Catalog with embedded dataset descriptions. */
export function buildDcatCatalog(
  input: DcatCatalogInput,
): Record<string, unknown> {
  return {
    "@context": DCAT_AP_3_0_1_CONTEXT,
    "@type": "dcat:Catalog",
    "@id": `${input.baseUrl}/dcat`,
    "dct:title": input.title,
    "dct:publisher": {
      "@type": "foaf:Agent",
      "foaf:name": input.publisherName,
    },
    "dcat:dataset": input.datasets.map((dataset) =>
      buildDcatDataset(dataset, {
        datasetUrl: input.datasetUrl(dataset.slug),
        itemsUrl: input.itemsUrl(dataset.slug),
      }),
    ),
  };
}
