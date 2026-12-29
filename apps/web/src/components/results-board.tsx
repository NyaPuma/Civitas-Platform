"use client";

import { useCallback, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  listBudgetCyclesResponseSchema,
  resultSnapshotSchema,
  type BudgetCycle,
  type LocaleCode,
  type ResultSnapshot,
} from "@civitas/contracts";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { CivicPagination } from "@/components/civic/civic-pagination";
import { domainLabel } from "@/lib/domain-labels";
import { formatCurrency } from "@/lib/format";

export interface ResultsBoardProps {
  initialCycles: BudgetCycle[];
  canManage: boolean;
  canPublish: boolean;
}

interface BoardMessage {
  tone: "ok" | "error";
  text: string;
}

/**
 * Allocation and publication board. The allocation is always computed by the
 * participation service: this board only sends the cycle version it was
 * shown and renders the stored snapshot that comes back.
 */
export function ResultsBoard({
  initialCycles,
  canManage,
  canPublish,
}: ResultsBoardProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [cycles, setCycles] = useState<BudgetCycle[]>(initialCycles);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<ResultSnapshot | null>(null);
  const [message, setMessage] = useState<BoardMessage | null>(null);
  const [pending, setPending] = useState(false);
  const [shown, setShown] = useState(10);

  const selected = cycles.find((cycle) => cycle.id === selectedId) ?? null;

  const refreshCycles = useCallback(async () => {
    const response = await fetch("/api/participation/cycles", {
      cache: "no-store",
    });
    if (!response.ok) return null;
    const parsed = listBudgetCyclesResponseSchema.safeParse(
      await response.json().catch(() => null),
    );
    if (!parsed.success) return null;
    setCycles(parsed.data.items);
    return parsed.data.items;
  }, []);

  const loadSnapshot = useCallback(async (cycleId: string) => {
    const response = await fetch(
      `/api/participation/cycles/${cycleId}/results`,
      { cache: "no-store" },
    );
    const parsed = resultSnapshotSchema.safeParse(
      await response.json().catch(() => null),
    );
    setSnapshot(parsed.success ? parsed.data : null);
  }, []);

  async function select(id: string): Promise<void> {
    const switching = id !== selectedId;
    setSelectedId(switching ? id : null);
    setSnapshot(null);
    setMessage(null);
    if (switching) await loadSnapshot(id);
  }

  async function act(kind: "compute" | "publish"): Promise<void> {
    if (!selected) return;
    setPending(true);
    setMessage(null);
    try {
      const url =
        kind === "compute"
          ? `/api/participation/cycles/${selected.id}/results`
          : `/api/participation/cycles/${selected.id}/results/publish`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: selected.version }),
      });
      const parsed = resultSnapshotSchema.safeParse(
        await response.json().catch(() => null),
      );
      if (response.status === 409) {
        setMessage({ tone: "error", text: t("results.conflict") });
        await refreshCycles();
        await loadSnapshot(selected.id);
        return;
      }
      if (!response.ok || !parsed.success) {
        setMessage({ tone: "error", text: t("results.failed") });
        return;
      }
      setSnapshot(parsed.data);
      await refreshCycles();
      if (kind === "publish") {
        setMessage({ tone: "ok", text: t("results.published") });
      }
    } catch {
      setMessage({ tone: "error", text: t("errors.networkTryAgain") });
    } finally {
      setPending(false);
    }
  }

  const computable =
    selected !== null &&
    (selected.status === "closed" || selected.status === "published");

  return (
    <div className="stack">
      {message ? (
        <p
          className={message.tone === "error" ? "alert" : "muted"}
          role={message.tone === "error" ? "alert" : "status"}
        >
          {message.text}
        </p>
      ) : null}

      {cycles.length === 0 ? (
        <p className="muted">{t("results.empty")}</p>
      ) : (
        <>
          <CivicRecordList label={t("results.title")}>
            {cycles.slice(0, shown).map((cycle) => (
              <CivicRecordRow
                key={cycle.id}
                title={cycle.name}
                stamp={domainLabel(t, "cycleStatus", cycle.status)}
                metadata={
                  <>
                    {cycle.year} · {t("participation.budget")}:{" "}
                    {formatCurrency(locale, cycle.budgetCents)} ·{" "}
                    {t("common.version", { version: cycle.version })}
                  </>
                }
                actions={
                  <button
                    className="button ghost"
                    type="button"
                    aria-expanded={selectedId === cycle.id}
                    onClick={() => void select(cycle.id)}
                  >
                    {cycle.year}
                  </button>
                }
              />
            ))}
          </CivicRecordList>
          <CivicPagination
            shown={shown}
            total={cycles.length}
            step={10}
            moreLabel={t("actions.loadMore")}
            onShowMore={() => setShown((prev) => prev + 10)}
            onShowLess={() => setShown(10)}
          />
        </>
      )}

      {selected ? (
        <section className="card stack" aria-label={selected.name}>
          <CivicSectionHeader
            level={3}
            title={selected.name}
            description={
              <>
                {domainLabel(t, "cycleStatus", selected.status)} ·{" "}
                {t("common.version", { version: selected.version })}
              </>
            }
          />
          <div className="masthead-actions">
            {canManage && computable ? (
              <button
                className="button"
                type="button"
                disabled={pending}
                onClick={() => void act("compute")}
              >
                {t("results.compute")}
              </button>
            ) : null}
            {canPublish && selected.status === "closed" && snapshot ? (
              <button
                className="button"
                type="button"
                disabled={pending}
                onClick={() => void act("publish")}
              >
                {t("actions.publish")}
              </button>
            ) : null}
          </div>

          {snapshot ? (
            <>
              <p>
                {t("results.totalAllocated")}:{" "}
                {formatCurrency(locale, snapshot.totalCents)} /{" "}
                {formatCurrency(locale, snapshot.budgetCents)} ·{" "}
                {t("results.ballots")}: {snapshot.ballotCount}
              </p>
              <CivicRecordList label={t("results.title")}>
                {snapshot.allocation.map((entry) => (
                  <CivicRecordRow
                    key={entry.proposalId}
                    title={entry.title}
                    stamp={
                      entry.selected
                        ? t("results.selected")
                        : t("results.notSelected")
                    }
                    metadata={
                      <>
                        {entry.reference} · {t("results.votes")}:{" "}
                        {entry.votes} · {t("proposals.estimatedCost")}:{" "}
                        {entry.estimatedCostCents === null
                          ? t("results.noCost")
                          : formatCurrency(locale, entry.estimatedCostCents)}
                      </>
                    }
                  />
                ))}
              </CivicRecordList>
            </>
          ) : (
            <p className="muted">{t("results.noSnapshot")}</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
