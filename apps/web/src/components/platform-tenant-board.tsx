"use client";

import { useCallback, useState } from "react";
import type {
  ListPlatformTenantsResponse,
  PlatformTenant,
} from "@civitas/contracts";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "UTC",
});

export interface PlatformTenantBoardProps {
  initialTenants: PlatformTenant[];
}

export function PlatformTenantBoard({
  initialTenants,
}: PlatformTenantBoardProps) {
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
      !window.confirm(
        `Suspend ${tenant.name}? Its members will be signed out and cannot sign in.`,
      )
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
        setError(body?.error?.message ?? "Could not update the tenant");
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
                {tenant.status}
              </span>
              <strong>{tenant.name}</strong>
              <span className="muted">
                {tenant.slug} · {tenant.domains.join(", ") || "no domain"} ·
                since {dateFormat.format(new Date(tenant.createdAt))}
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
                  Suspend
                </button>
              ) : (
                <button
                  className="button"
                  type="button"
                  disabled={busyId === tenant.id}
                  onClick={() => void setStatus(tenant, "active")}
                >
                  Reactivate
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
