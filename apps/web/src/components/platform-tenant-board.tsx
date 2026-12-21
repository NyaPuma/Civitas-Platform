"use client";

import { useCallback, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  ListPlatformTenantsResponse,
  LocaleCode,
  PlatformTenant,
} from "@civitas/contracts";
import { formatDate } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";

export interface PlatformTenantBoardProps {
  initialTenants: PlatformTenant[];
}

export function PlatformTenantBoard({
  initialTenants,
}: PlatformTenantBoardProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [tenants, setTenants] = useState<PlatformTenant[]>(initialTenants);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/platform/tenants", {
      cache: "no-store",
    });
    if (!response.ok) return;
    const body = (await response.json()) as ListPlatformTenantsResponse;
    setTenants(body.items);
  }, []);

  async function setStatus(tenant: PlatformTenant, status: "active" | "suspended") {
    if (
      status === "suspended" &&
      !window.confirm(t("platform.confirmSuspend", { name: tenant.name }))
    ) {
      return;
    }
    setBusyId(tenant.id);
    setError(null);
    try {
      const response = await fetch(
        `/api/platform/tenants/${tenant.id}/status`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status }),
        },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? t("platform.updateFailed"));
        return;
      }
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack">
      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}
      <ul className="resource-list">
        {tenants.map((tenant) => (
          <li key={tenant.id} className="resource-item">
            <div className="resource-main">
              <span
                className={`badge ${tenant.status === "active" ? "status-available" : "status-out_of_service"}`}
              >
                {domainLabel(t, "platformTenantStatus", tenant.status)}
              </span>
              <strong>{tenant.name}</strong>
              <span className="muted">
                {t("platform.tenantMeta", {
                  slug: tenant.slug,
                  domains: tenant.domains.join(", ") || "none",
                  date: formatDate(locale, new Date(tenant.createdAt), "UTC"),
                })}
              </span>
            </div>
            <div className="resource-main">
              {tenant.status === "active" ? (
                <button
                  className="button ghost"
                  type="button"
                  disabled={busyId === tenant.id}
                  onClick={() => void setStatus(tenant, "suspended")}
                >
                  {t("actions.suspend")}
                </button>
              ) : (
                <button
                  className="button"
                  type="button"
                  disabled={busyId === tenant.id}
                  onClick={() => void setStatus(tenant, "active")}
                >
                  {t("actions.reactivate")}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
