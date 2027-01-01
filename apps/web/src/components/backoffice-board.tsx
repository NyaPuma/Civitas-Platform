"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`request failed: ${response.status}`);
  return response.json();
}
async function postJson(url: string, payload: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`request failed: ${response.status}`);
  return response.json();
}

interface Item {
  id: string;
  [key: string]: unknown;
}

export function BackofficeBoard({ canTreasury }: { canTreasury: boolean }) {
  const t = useTranslations();
  const [assets, setAssets] = useState<Item[]>([]);
  const [due, setDue] = useState<Item[]>([]);
  const [vehicles, setVehicles] = useState<Item[]>([]);
  const [dispatches, setDispatches] = useState<Item[]>([]);
  const [contracts, setContracts] = useState<Item[]>([]);
  const [invoices, setInvoices] = useState<Item[]>([]);
  const [myLeave, setMyLeave] = useState<Item[]>([]);
  const [announcements, setAnnouncements] = useState<Item[]>([]);
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const [a, d, v, disp, c, leave, ann, sum] = await Promise.all([
        fetchJson("/api/operations/backoffice/assets"),
        fetchJson("/api/operations/backoffice/assets/maintenance-due"),
        fetchJson("/api/operations/backoffice/vehicles"),
        fetchJson("/api/operations/backoffice/dispatches"),
        fetchJson("/api/operations/backoffice/contracts/expiring"),
        fetchJson("/api/operations/backoffice/leave-requests/mine"),
        fetchJson("/api/operations/backoffice/announcements"),
        fetchJson("/api/operations/backoffice/bi/summary"),
      ]);
      setAssets((a as { items: Item[] }).items);
      setDue((d as { items: Item[] }).items);
      setVehicles((v as { items: Item[] }).items);
      setDispatches((disp as { items: Item[] }).items);
      setContracts((c as { items: Item[] }).items);
      setMyLeave((leave as { items: Item[] }).items);
      setAnnouncements((ann as { items: Item[] }).items);
      setSummary(sum as Record<string, unknown>);
      if (canTreasury) {
        const inv = await fetchJson("/api/operations/backoffice/invoices");
        setInvoices((inv as { items: Item[] }).items);
      }
    } catch {
      setError(true);
    }
  }, [canTreasury]);

  useEffect(() => {
    void load();
  }, [load]);

  const str = (f: FormData, k: string) => String(f.get(k) ?? "");
  const num = (f: FormData, k: string) => Number(String(f.get(k) ?? 0));

  async function submit(
    event: FormEvent<HTMLFormElement>,
    url: string,
    build: (f: FormData) => unknown,
  ) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    try {
      await postJson(url, build(form));
      event.currentTarget.reset();
      await load();
    } catch {
      setError(true);
    }
  }

  return (
    <div>
      {error ? (
        <p className="degraded-note" role="alert">
          {t("backoffice.formError")}
        </p>
      ) : null}

      {summary ? (
        <section className="card" aria-labelledby="bo-bi">
          <h2 id="bo-bi">{t("backoffice.biTitle")}</h2>
          <p>
            {t("backoffice.biOpenWorkOrders")}: {String(summary.openWorkOrders)} ·{" "}
            {t("backoffice.biMaintenanceDue")}: {String(summary.maintenanceDue30d)} ·{" "}
            {t("backoffice.biStockAlerts")}: {String(summary.stockAlerts)} ·{" "}
            {t("backoffice.biContractsExpiring")}: {String(summary.contractsExpiring)} ·{" "}
            {t("backoffice.biSlaBreaches")}: {String(summary.serviceRequestSlaBreaches)}/
            {String(summary.complaintSlaBreaches)}
          </p>
          <p>
            <a href="/api/operations/backoffice/bi/summary.csv">
              {t("backoffice.biDownloadCsv")}
            </a>
          </p>
        </section>
      ) : null}

      <section className="card" aria-labelledby="bo-assets">
        <h2 id="bo-assets">{t("backoffice.assetsTitle")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/backoffice/assets", (f) => ({
              code: str(f, "code"),
              name: str(f, "name"),
              kind: str(f, "kind"),
              location: str(f, "location") || undefined,
            }))
          }
        >
          <label>{t("backoffice.code")}<input name="code" required /></label>
          <label>{t("backoffice.name")}<input name="name" required /></label>
          <label>{t("backoffice.kind")}<input name="kind" required /></label>
          <label>{t("backoffice.location")}<input name="location" /></label>
          <button className="button" type="submit">{t("backoffice.create")}</button>
        </form>
        <ul className="record-list">
          {assets.map((a) => (
            <li key={a.id}>
              <strong>{String(a.code)}</strong> · {String(a.name)} · {String(a.kind)}
            </li>
          ))}
        </ul>
        {due.length > 0 ? (
          <p>
            {t("backoffice.maintenanceDue")}:{" "}
            {due.map((d) => `${String(d.assetCode)} (${String(d.nextDueOn)})`).join(", ")}
          </p>
        ) : null}
      </section>

      <section className="card" aria-labelledby="bo-fleet">
        <h2 id="bo-fleet">{t("backoffice.fleetTitle")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/backoffice/vehicles", (f) => ({
              plate: str(f, "plate"),
              label: str(f, "label"),
              insuranceExpiresOn: str(f, "insuranceExpiresOn") || undefined,
              inspectionExpiresOn: str(f, "inspectionExpiresOn") || undefined,
            }))
          }
        >
          <label>{t("backoffice.plate")}<input name="plate" required /></label>
          <label>{t("backoffice.label")}<input name="label" required /></label>
          <label>{t("backoffice.insuranceExpires")}<input name="insuranceExpiresOn" type="date" /></label>
          <label>{t("backoffice.inspectionExpires")}<input name="inspectionExpiresOn" type="date" /></label>
          <button className="button" type="submit">{t("backoffice.create")}</button>
        </form>
        <ul className="record-list">
          {vehicles.map((v) => (
            <li key={v.id}>
              <strong>{String(v.plate)}</strong> · {String(v.label)}
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="bo-dispatches">
        <h2 id="bo-dispatches">{t("backoffice.dispatchesTitle")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/backoffice/dispatches", (f) => ({
              title: str(f, "title"),
              body: str(f, "body"),
            }))
          }
        >
          <label>{t("backoffice.title")}<input name="title" required minLength={3} /></label>
          <label>{t("backoffice.body")}<textarea name="body" required rows={3} /></label>
          <button className="button" type="submit">{t("backoffice.create")}</button>
        </form>
        <ul className="record-list">
          {dispatches.map((d) => (
            <li key={d.id}>
              <strong>{String(d.title)}</strong> · {String(d.status)}
              {d.status === "draft" ? (
                <button
                  className="button-secondary"
                  type="button"
                  onClick={() =>
                    void postJson(`/api/operations/backoffice/dispatches/${d.id}/sign`, {})
                      .then(load)
                      .catch(() => setError(true))
                  }
                >
                  {t("backoffice.sign")}
                </button>
              ) : (
                <button
                  className="button-secondary"
                  type="button"
                  onClick={() =>
                    void fetchJson(`/api/operations/backoffice/dispatches/${d.id}/verify`)
                      .then((r) => {
                        const valid = (r as { valid: boolean }).valid;
                        window.alert(valid ? t("backoffice.signatureValid") : t("backoffice.signatureInvalid"));
                      })
                      .catch(() => setError(true))
                  }
                >
                  {t("backoffice.verifySignature")}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="bo-contracts">
        <h2 id="bo-contracts">{t("backoffice.contractsTitle")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/backoffice/contracts", (f) => ({
              title: str(f, "title"),
              supplier: str(f, "supplier"),
              amountCents: Math.round(num(f, "amount") * 100),
              startsOn: str(f, "startsOn"),
              endsOn: str(f, "endsOn"),
              managerName: str(f, "managerName"),
              guaranteeCents: str(f, "guarantee") ? Math.round(num(f, "guarantee") * 100) : undefined,
            }))
          }
        >
          <label>{t("backoffice.title")}<input name="title" required /></label>
          <label>{t("backoffice.supplier")}<input name="supplier" required /></label>
          <label>{t("backoffice.amount")}<input name="amount" type="number" min="0" step="0.01" required /></label>
          <label>{t("backoffice.startsOn")}<input name="startsOn" type="date" required /></label>
          <label>{t("backoffice.endsOn")}<input name="endsOn" type="date" required /></label>
          <label>{t("backoffice.manager")}<input name="managerName" required /></label>
          <label>{t("backoffice.guarantee")}<input name="guarantee" type="number" min="0" step="0.01" /></label>
          <button className="button" type="submit">{t("backoffice.create")}</button>
        </form>
        {contracts.length > 0 ? (
          <p>
            {t("backoffice.expiringSoon")}:{" "}
            {contracts.map((c) => `${String(c.title)} (${String(c.endsOn)})`).join(", ")}
          </p>
        ) : null}
      </section>

      {canTreasury ? (
        <section className="card" aria-labelledby="bo-treasury">
          <h2 id="bo-treasury">{t("backoffice.treasuryTitle")}</h2>
          <form
            className="inline-form"
            onSubmit={(e) =>
              void submit(e, "/api/operations/backoffice/invoices", (f) => ({
                description: str(f, "description"),
                amountCents: Math.round(num(f, "amount") * 100),
                dueOn: str(f, "dueOn"),
                citizenEmail: str(f, "citizenEmail") || undefined,
                instalments: num(f, "instalments") || 1,
              }))
            }
          >
            <label>{t("backoffice.title")}<input name="description" required /></label>
            <label>{t("backoffice.amount")}<input name="amount" type="number" min="0.01" step="0.01" required /></label>
            <label>{t("backoffice.dueOn")}<input name="dueOn" type="date" required /></label>
            <label>{t("backoffice.instalments")}<input name="instalments" type="number" min="1" max="24" defaultValue="1" /></label>
            <label>{t("backoffice.email")}<input name="citizenEmail" type="email" /></label>
            <button className="button" type="submit">{t("backoffice.createInvoice")}</button>
          </form>
          <ul className="record-list">
            {invoices.map((i) => (
              <li key={i.id}>
                <strong>{String(i.code)}</strong> · {String(i.description)} ·{" "}
                {String(i.status)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card" aria-labelledby="bo-employee">
        <h2 id="bo-employee">{t("backoffice.employeeTitle")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/backoffice/leave-requests", (f) => ({
              kind: str(f, "kind"),
              startsOn: str(f, "startsOn"),
              endsOn: str(f, "endsOn"),
              notes: str(f, "notes") || undefined,
            }))
          }
        >
          <label>{t("backoffice.leaveKind")}
            <select name="kind" defaultValue="vacation">
              <option value="vacation">vacation</option>
              <option value="shift_swap">shift_swap</option>
              <option value="training">training</option>
              <option value="other">other</option>
            </select>
          </label>
          <label>{t("backoffice.startsOn")}<input name="startsOn" type="date" required /></label>
          <label>{t("backoffice.endsOn")}<input name="endsOn" type="date" required /></label>
          <label>{t("backoffice.notes")}<input name="notes" /></label>
          <button className="button" type="submit">{t("backoffice.requestLeave")}</button>
        </form>
        <ul className="record-list">
          {myLeave.map((l) => (
            <li key={l.id}>
              {String(l.kind)} · {String(l.startsOn)} → {String(l.endsOn)} · {String(l.status)}
            </li>
          ))}
        </ul>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/backoffice/safety-reports", (f) => ({
              title: str(f, "title"),
              description: str(f, "description"),
              location: str(f, "location") || undefined,
            }))
          }
        >
          <label>{t("backoffice.safetyTitle")}<input name="title" required /></label>
          <label>{t("backoffice.location")}<input name="location" /></label>
          <label>{t("backoffice.body")}<textarea name="description" required rows={2} /></label>
          <button className="button-secondary" type="submit">{t("backoffice.reportSafety")}</button>
        </form>
      </section>

      <section className="card" aria-labelledby="bo-announcements">
        <h2 id="bo-announcements">{t("backoffice.announcementsTitle")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/backoffice/announcements", (f) => ({
              title: str(f, "title"),
              body: str(f, "body"),
              pinned: f.get("pinned") === "on",
            }))
          }
        >
          <label>{t("backoffice.title")}<input name="title" required /></label>
          <label>{t("backoffice.body")}<textarea name="body" required rows={2} /></label>
          <label><input name="pinned" type="checkbox" /> {t("backoffice.pinned")}</label>
          <button className="button" type="submit">{t("backoffice.publish")}</button>
        </form>
        <ul className="record-list">
          {announcements.map((a) => (
            <li key={a.id}>
              <strong>{String(a.title)}</strong>
              <p>{String(a.body)}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
