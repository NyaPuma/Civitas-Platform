"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  ListPlatformTenantsResponse,
  LocaleCode,
  PlatformTenant,
  TenantDomain,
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
  const [openTenantId, setOpenTenantId] = useState<string | null>(null);
  const [domainsByTenant, setDomainsByTenant] = useState<
    Record<string, TenantDomain[]>
  >({});

  const fetchDomains = useCallback(async (tenantId: string) => {
    const response = await fetch(
      `/api/platform/tenants/${tenantId}/domains`,
      { cache: "no-store" },
    );
    if (!response.ok) return;
    const body = (await response.json()) as { items: TenantDomain[] };
    setDomainsByTenant((current) => ({ ...current, [tenantId]: body.items }));
  }, []);

  async function toggleDomains(tenant: PlatformTenant) {
    if (openTenantId === tenant.id) {
      setOpenTenantId(null);
      return;
    }
    setOpenTenantId(tenant.id);
    await fetchDomains(tenant.id);
  }

  async function onCreateTenant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/platform/tenants", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          slug: String(form.get("slug") ?? ""),
          domain: String(form.get("domain") ?? ""),
          adminEmail: String(form.get("adminEmail") ?? ""),
          adminDisplayName: String(form.get("adminDisplayName") ?? ""),
          adminPassword: String(form.get("adminPassword") ?? ""),
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? t("platform.updateFailed"));
        return;
      }
      event.currentTarget.reset();
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    }
  }

  async function addDomain(event: FormEvent<HTMLFormElement>, tenantId: string) {
    event.preventDefault();
    const domain = String(new FormData(event.currentTarget).get("domain") ?? "");
    const response = await fetch(`/api/platform/tenants/${tenantId}/domains`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ domain }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      setError(t("platform.updateFailed"));
      return;
    }
    event.currentTarget.reset();
    await fetchDomains(tenantId);
    await refresh();
  }

  async function verifyDomain(tenantId: string, domain: string) {
    setError(null);
    const response = await fetch(
      `/api/platform/tenants/${tenantId}/domains/${encodeURIComponent(domain)}/verify`,
      { method: "POST", body: "{}" },
    );
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(body?.error?.message ?? t("platform.updateFailed"));
      return;
    }
    await fetchDomains(tenantId);
  }

  async function removeDomain(tenantId: string, domain: string) {
    const response = await fetch(
      `/api/platform/tenants/${tenantId}/domains/${encodeURIComponent(domain)}`,
      { method: "DELETE" },
    );
    if (!response.ok) {
      setError(t("platform.updateFailed"));
      return;
    }
    await fetchDomains(tenantId);
    await refresh();
  }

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
      <form onSubmit={onCreateTenant} className="stack card">
        <h3>{t("platform.createTenantTitle")}</h3>
        <label>
          {t("fields.name")}
          <input name="name" required minLength={2} maxLength={120} />
        </label>
        <label>
          {t("platform.slug")}
          <input name="slug" required minLength={2} maxLength={63} pattern="[a-z0-9]([a-z0-9-]*[a-z0-9])?" />
        </label>
        <label>
          {t("platform.domain")}
          <input name="domain" required minLength={3} maxLength={253} />
        </label>
        <label>
          {t("platform.adminEmail")}
          <input name="adminEmail" type="email" required maxLength={320} />
        </label>
        <label>
          {t("platform.adminName")}
          <input name="adminDisplayName" required minLength={1} maxLength={120} />
        </label>
        <label>
          {t("platform.adminPassword")}
          <input name="adminPassword" type="password" required minLength={12} maxLength={200} autoComplete="new-password" />
        </label>
        <button type="submit" className="button">
          {t("platform.createTenant")}
        </button>
      </form>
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
            <div className="resource-main">
              <button
                type="button"
                className="button ghost"
                onClick={() => void toggleDomains(tenant)}
              >
                {t("platform.domainsTitle")}
              </button>
            </div>
            {openTenantId === tenant.id ? (
              <div className="stack">
                <ul className="record-list">
                  {(domainsByTenant[tenant.id] ?? []).map((domain) => (
                    <li key={domain.domain}>
                      <bdi dir="ltr">{domain.domain}</bdi> —{" "}
                      {domain.verified || domain.isPrimary
                        ? t("platform.domainsVerified")
                        : t("platform.domainsPending")}
                      {!domain.isPrimary ? (
                        <span className="inline-form">
                          <button type="button" className="button-secondary" onClick={() => void verifyDomain(tenant.id, domain.domain)}>
                            {t("platform.domainsVerify")}
                          </button>
                          <button type="button" className="button-secondary" onClick={() => void removeDomain(tenant.id, domain.domain)}>
                            {t("platform.domainsRemove")}
                          </button>
                        </span>
                      ) : null}
                      {domain.verificationToken && !domain.verified && !domain.isPrimary ? (
                        <p>
                          {t("platform.dnsHint", { domain: domain.domain })}{" "}
                          <bdi dir="ltr"><code>{domain.verificationToken}</code></bdi>
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <form onSubmit={(event) => void addDomain(event, tenant.id)} className="inline-form">
                  <label>
                    {t("platform.domain")}
                    <input name="domain" required minLength={3} maxLength={253} />
                  </label>
                  <button type="submit" className="button">
                    {t("platform.domainsAdd")}
                  </button>
                </form>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
