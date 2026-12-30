"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  WORK_ORDER_PRIORITIES,
  WORK_ORDER_STATUSES,
  type WorkOrder,
} from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";

export function WorkOrdersBoard({
  initialOrders,
  canWrite,
  incidentId,
}: {
  initialOrders: WorkOrder[];
  canWrite: boolean;
  incidentId?: string;
}) {
  const t = useTranslations();
  const [orders, setOrders] = useState(initialOrders);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/work-orders?limit=100", { cache: "no-store" });
    if (response.ok) setOrders(((await response.json()) as { items: WorkOrder[] }).items);
  }, []);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/work-orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: String(form.get("title") ?? ""),
        description: String(form.get("description") ?? ""),
        incidentId: incidentId || undefined,
        teamLabel: String(form.get("teamLabel") ?? "") || undefined,
        priority: String(form.get("priority") ?? "normal"),
        scheduledOn: String(form.get("scheduledOn") ?? "") || undefined,
        costCents: Math.round(Number(form.get("costEuros") ?? 0) * 100),
      }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return setError(true);
    event.currentTarget.reset();
    await refresh();
  }

  async function setStatus(order: WorkOrder, status: string) {
    setError(false);
    const response = await fetch(`/api/work-orders/${order.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status, expectedVersion: order.version }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return setError(true);
    await refresh();
  }

  const visible = incidentId
    ? orders.filter((order) => order.incidentId === incidentId)
    : orders;

  return (
    <div className="stack">
      {error ? <p role="alert">{t("errors.networkTryAgain")}</p> : null}
      <ul className="record-list">
        {visible.map((order) => (
          <li key={order.id}>
            <strong>{order.title}</strong> — {order.priority}
            <p>
              {domainLabel(t, "workOrderStatus", order.status)}
              {order.teamLabel ? ` · ${order.teamLabel}` : ""}
              {order.scheduledOn ? ` · ${order.scheduledOn}` : ""}
            </p>
            {order.description ? <p>{order.description}</p> : null}
            {canWrite ? (
              <label>
                {t("protection.woStatus")}
                <select value={order.status} onChange={(e) => void setStatus(order, e.target.value)}>
                  {WORK_ORDER_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {domainLabel(t, "workOrderStatus", status)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </li>
        ))}
      </ul>
      {visible.length === 0 ? <p>{t("protection.woEmpty")}</p> : null}
      {canWrite ? (
        <form onSubmit={onCreate} className="inline-form">
          <label>{t("protection.woTitleField")}<input name="title" required minLength={3} /></label>
          <label>{t("fields.body")}<input name="description" /></label>
          <label>{t("protection.woTeam")}<input name="teamLabel" /></label>
          <label>
            {t("protection.woPriority")}
            <select name="priority" defaultValue="normal">
              {WORK_ORDER_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>{priority}</option>
              ))}
            </select>
          </label>
          <label>{t("fields.startsAt")}<input name="scheduledOn" type="date" /></label>
          <label>{t("protection.woCost")}<input name="costEuros" type="number" min={0} step="0.01" /></label>
          <button className="button" type="submit">{t("protection.woCreate")}</button>
        </form>
      ) : null}
    </div>
  );
}
