import type { ReactNode } from "react";
import Link from "next/link";
import type { IncidentSeverity, LocaleCode } from "@civitas/contracts";
import { CivicEmptyState } from "@/components/civic/civic-empty-state";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";
import type { CivicTone } from "@/lib/civic-status";
import { statusTone } from "@/lib/civic-status";
import { domainLabel, type Translate } from "@/lib/domain-labels";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { PublicPinView } from "@/lib/public-pins";

const SEVERITY_TONES: Record<IncidentSeverity, CivicTone> = {
  low: "success",
  medium: "warning",
  high: "warning",
  critical: "critical",
};

export interface PublicIncidentRecordsProps {
  t: Translate;
  locale: LocaleCode;
  tenantName: string;
  /** Pins already filtered for this page; null means the load failed. */
  pins: PublicPinView[] | null;
  showPlace: boolean;
  copy: {
    title: string;
    body: string;
    empty: string;
    mapLink: string;
    railLabel: string;
    listed: string;
    loadFailed: string;
    issuingAuthority: string;
    updatedAt: (date: string) => string;
  };
  /** Optional supplementary content rendered cleanly inside <main>. */
  footer?: ReactNode;
}

/**
 * One published record per public pin: reference, type label, severity and
 * status stamps, updated time and a link back to the live map. Only the
 * sanitized projection fields are rendered - never a title, description or
 * location text - so the pages cannot leak staff-only incident content.
 */
export function PublicIncidentRecords({
  t,
  locale,
  tenantName,
  pins,
  showPlace,
  copy,
  footer,
}: PublicIncidentRecordsProps) {
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{tenantName}</p>
          <h1>{copy.title}</h1>
          <p className="edition-subtitle">{copy.body}</p>
        </header>

        <section className="edition-block">
          {pins === null ? (
            <p className="alert" role="alert">
              {copy.loadFailed}
            </p>
          ) : pins.length === 0 ? (
            <CivicEmptyState title={copy.empty} />
          ) : (
            <CivicRecordList>
              {pins.map((pin) => (
                <CivicRecordRow
                  key={pin.reference}
                  title={domainLabel(t, "incidentType", pin.type)}
                  stamp={
                    <>
                      <CivicStatusStamp tone={SEVERITY_TONES[pin.severity]}>
                        {domainLabel(t, "incidentSeverity", pin.severity)}
                      </CivicStatusStamp>
                      <CivicStatusStamp tone={statusTone(pin.status)}>
                        {domainLabel(t, "incidentStatus", pin.status)}
                      </CivicStatusStamp>
                    </>
                  }
                  metadata={
                    <>
                      <span>
                        {t("recordRail.reference")}{" "}
                        {`INC-${pin.reference.slice(0, 8).toUpperCase()}`}
                      </span>
                      {showPlace ? (
                        <span>
                          {pin.lat.toFixed(4)}, {pin.lon.toFixed(4)}
                        </span>
                      ) : null}
                      <time dateTime={pin.updatedAt}>
                        {copy.updatedAt(
                          formatDateTime(locale, new Date(pin.updatedAt), "UTC"),
                        )}
                      </time>
                    </>
                  }
                  actions={
                    <Link className="button ghost" href="/">
                      {copy.mapLink}
                    </Link>
                  }
                />
              ))}
            </CivicRecordList>
          )}
        </section>
        {footer}
      </main>
      <CivicMarginRail
        label={copy.railLabel}
        entries={[
          { label: copy.issuingAuthority, value: tenantName },
          {
            label: copy.listed,
            value: formatNumber(locale, pins?.length ?? 0),
          },
        ]}
      />
    </>
  );
}
