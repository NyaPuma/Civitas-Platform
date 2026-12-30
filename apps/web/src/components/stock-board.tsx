"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { STOCK_MOVEMENT_KINDS, type StockItem } from "@civitas/contracts";

export function StockBoard({
  initialItems,
  canWrite,
}: {
  initialItems: StockItem[];
  canWrite: boolean;
}) {
  const t = useTranslations();
  const [items, setItems] = useState(initialItems);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/protection/stock?limit=100", { cache: "no-store" });
    if (response.ok) setItems(((await response.json()) as { items: StockItem[] }).items);
  }, []);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/protection/stock", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: String(form.get("name") ?? ""),
        unit: String(form.get("unit") ?? "unit"),
        quantity: Number(form.get("quantity") ?? 0),
        reorderThreshold: Number(form.get("reorderThreshold") ?? 0),
        locationLabel: String(form.get("locationLabel") ?? "") || undefined,
      }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return setError(true);
    event.currentTarget.reset();
    await refresh();
  }

  async function onMove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/protection/movements", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        itemId: String(form.get("itemId") ?? ""),
        kind: String(form.get("kind") ?? "issue"),
        delta: Number(form.get("delta") ?? 0),
        reason: String(form.get("reason") ?? "") || undefined,
      }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return setError(true);
    await refresh();
  }

  return (
    <div className="stack">
      {error ? <p role="alert">{t("errors.networkTryAgain")}</p> : null}
      <ul className="record-list">
        {items.map((item) => (
          <li key={item.id}>
            <strong>{item.name}</strong> — {item.quantity} {item.unit}
            {item.belowReorder ? (
              <span className="badge">{t("protection.stockBelow")}</span>
            ) : null}
            {item.locationLabel ? <p>{item.locationLabel}</p> : null}
            {item.expiresOn ? <p>{item.expiresOn}</p> : null}
          </li>
        ))}
      </ul>
      {items.length === 0 ? <p>{t("protection.stockEmpty")}</p> : null}
      {canWrite ? (
        <>
          <form onSubmit={onCreate} className="inline-form">
            <label>{t("protection.stockName")}<input name="name" required /></label>
            <label>{t("protection.stockUnit")}<input name="unit" defaultValue="unit" required /></label>
            <label>{t("protection.stockQty")}<input name="quantity" type="number" min={0} defaultValue={0} required /></label>
            <label>{t("protection.stockThreshold")}<input name="reorderThreshold" type="number" min={0} defaultValue={0} required /></label>
            <label>{t("fields.location")}<input name="locationLabel" /></label>
            <button className="button" type="submit">{t("protection.stockCreate")}</button>
          </form>
          <form onSubmit={onMove} className="inline-form">
            <label>
              {t("protection.stockName")}
              <select name="itemId" required defaultValue={items[0]?.id ?? ""}>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
            <label>
              {t("protection.stockMove")}
              <select name="kind" defaultValue="issue">
                {STOCK_MOVEMENT_KINDS.map((kind) => (
                  <option key={kind} value={kind}>{kind}</option>
                ))}
              </select>
            </label>
            <label>{t("protection.stockDelta")}<input name="delta" type="number" required /></label>
            <label>{t("protection.stockReason")}<input name="reason" /></label>
            <button className="button" type="submit">{t("protection.stockMove")}</button>
          </form>
        </>
      ) : null}
    </div>
  );
}
