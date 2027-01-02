"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  PUBLIC_WORK_UTILITIES,
  publicWorkSchema,
  type LocaleCode,
  type PublicWork,
} from "@civitas/contracts";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";
import { formatDate } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { mobilityTone } from "@/lib/mobility.ts";

const WORK_STATUSES = publicWorkSchema.shape.status.options;

export function MobilityWorksBoard({ works }: { works: PublicWork[] }) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [utility, setUtility] = useState("");
  const [status, setStatus] = useState("");

  const filtered = works.filter(
    (work) =>
      (!utility || work.utility === utility) &&
      (!status || work.status === status),
  );

  return (
    <div>
      <form className="inline-form">
        <label>
          {t("mobility.worksUtilityFilter")}
          <select value={utility} onChange={(e) => setUtility(e.target.value)}>
            <option value="">{t("mobility.worksAll")}</option>
            {PUBLIC_WORK_UTILITIES.map((value) => (
              <option key={value} value={value}>
                {domainLabel(t, "publicWorkUtility", value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("mobility.worksStatusFilter")}
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{t("mobility.worksAll")}</option>
            {WORK_STATUSES.map((value) => (
              <option key={value} value={value}>
                {domainLabel(t, "publicWorkStatus", value)}
              </option>
            ))}
          </select>
        </label>
      </form>
      {filtered.length === 0 ? (
        <p>{t("mobility.worksEmpty")}</p>
      ) : (
        <CivicRecordList label={t("mobility.worksTitle")}>
          {filtered.map((work) => (
            <CivicRecordRow
              key={work.id}
              title={work.title}
              stamp={
                <CivicStatusStamp tone={mobilityTone(work.status)}>
                  {domainLabel(t, "publicWorkStatus", work.status)}
                </CivicStatusStamp>
              }
              metadata={
                <>
                  <span>{work.streetLabel}</span>
                  <span>
                    {domainLabel(t, "publicWorkUtility", work.utility)}
                  </span>
                  <span>
                    {formatDate(locale, new Date(`${work.startsOn}T00:00:00Z`))} →{" "}
                    {formatDate(locale, new Date(`${work.endsOn}T00:00:00Z`))}
                  </span>
                  {work.promoter ? (
                    <span>
                      {t("mobility.worksPromoter", { promoter: work.promoter })}
                    </span>
                  ) : null}
                </>
              }
            />
          ))}
        </CivicRecordList>
      )}
    </div>
  );
}
