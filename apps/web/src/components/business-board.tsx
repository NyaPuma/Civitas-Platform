"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type {
  BusinessListing,
  ListBusinessListingsResponse,
  Pagination,
} from "@civitas/contracts";
import { BUSINESS_CATEGORIES } from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";
import { CivicCollapsibleForm } from "./civic/civic-collapsible-form";
import { CivicPagination } from "./civic/civic-pagination";

export interface BusinessBoardProps {
  initialListings: BusinessListing[];
  initialPagination?: Pagination;
  canWrite: boolean;
}

export function BusinessBoard({
  initialListings,
  initialPagination,
  canWrite,
}: BusinessBoardProps) {
  const t = useTranslations();
  const [listings, setListings] = useState<BusinessListing[]>(initialListings);
  const [pagination, setPagination] = useState<Pagination | null>(
    initialPagination ?? null,
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [shown, setShown] = useState(8);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/business-listings", {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return;
    const body = (await response.json()) as ListBusinessListingsResponse;
    setListings(body.items);
    if (body.pagination) setPagination(body.pagination);
  }, []);

  const loadMore = useCallback(async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    const nextOffset = pagination.offset + pagination.limit;
    try {
      const response = await fetch(
        `/api/business-listings?limit=${pagination.limit}&offset=${nextOffset}`,
        { cache: "no-store", signal: AbortSignal.timeout(5_000) },
      );
      if (!response.ok) {
        setError(t("errors.networkTryAgain"));
        return;
      }
      const body = (await response.json()) as ListBusinessListingsResponse;
      setListings((prev) => [...prev, ...body.items]);
      if (body.pagination) setPagination(body.pagination);
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setLoadingMore(false);
    }
  }, [pagination, loadingMore, t]);

  async function createListing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await fetch("/api/business-listings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: data.get("name"),
          category: data.get("category"),
          description: data.get("description"),
          address: data.get("address") || undefined,
          parish: data.get("parish") || undefined,
          phone: data.get("phone") || undefined,
          email: data.get("email") || undefined,
          website: data.get("website") || undefined,
          lon: Number(data.get("lon")),
          lat: Number(data.get("lat")),
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(payload?.error?.message ?? t("directory.createFailed"));
        return;
      }
      form.reset();
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  async function updateListing(
    event: FormEvent<HTMLFormElement>,
    listing: BusinessListing,
  ) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const data = new FormData(event.currentTarget);
    try {
      const response = await fetch(`/api/business-listings/${listing.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: data.get("name"),
          category: data.get("category"),
          description: data.get("description"),
          address: data.get("address") || undefined,
          parish: data.get("parish") || undefined,
          phone: data.get("phone") || undefined,
          email: data.get("email") || undefined,
          website: data.get("website") || undefined,
          lon: Number(data.get("lon")),
          lat: Number(data.get("lat")),
          expectedVersion: listing.version,
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(payload?.error?.message ?? t("directory.updateFailed"));
        return;
      }
      setEditingId(null);
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  async function action(
    listing: BusinessListing,
    actionName: "publish" | "archive",
  ) {
    setError(null);
    const response = await fetch(
      `/api/business-listings/${listing.id}/${actionName}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: listing.version }),
        signal: AbortSignal.timeout(5_000),
      },
    );
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(payload?.error?.message ?? t("directory.actionFailed"));
    }
    await refresh();
  }

  function listingForm(listing?: BusinessListing, onSubmit?: (e: FormEvent<HTMLFormElement>) => void) {
    return (
      <form className="form" onSubmit={onSubmit}>
        <div className="row-form">
          <label className="field grow">
            <span>{t("fields.name")}</span>
            <input
              name="name"
              required
              minLength={2}
              maxLength={200}
              defaultValue={listing?.name}
            />
          </label>
          <label className="field">
            <span>{t("fields.category")}</span>
            <select name="category" defaultValue={listing?.category ?? "other"}>
              {BUSINESS_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {domainLabel(t, "businessCategory", cat)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          <span>{t("fields.description")}</span>
          <textarea
            name="description"
            required
            minLength={3}
            maxLength={5000}
            rows={3}
            defaultValue={listing?.description}
          />
        </label>
        <div className="row-form">
          <label className="field">
            <span>{t("fields.address")}</span>
            <input
              name="address"
              maxLength={300}
              defaultValue={listing?.address ?? ""}
            />
          </label>
          <label className="field">
            <span>{t("fields.parish")}</span>
            <input
              name="parish"
              maxLength={100}
              defaultValue={listing?.parish ?? ""}
            />
          </label>
        </div>
        <div className="row-form">
          <label className="field">
            <span>{t("fields.phone")}</span>
            <input
              name="phone"
              maxLength={50}
              defaultValue={listing?.phone ?? ""}
            />
          </label>
          <label className="field">
            <span>{t("fields.email")}</span>
            <input
              name="email"
              type="email"
              maxLength={200}
              defaultValue={listing?.email ?? ""}
            />
          </label>
          <label className="field">
            <span>{t("fields.website")}</span>
            <input
              name="website"
              type="url"
              maxLength={500}
              defaultValue={listing?.website ?? ""}
            />
          </label>
        </div>
        <div className="row-form">
          <label className="field">
            <span>{t("fields.longitude")}</span>
            <input
              name="lon"
              type="number"
              step="any"
              required
              defaultValue={listing?.lon ?? -8.61}
            />
          </label>
          <label className="field">
            <span>{t("fields.latitude")}</span>
            <input
              name="lat"
              type="number"
              step="any"
              required
              defaultValue={listing?.lat ?? 41.14}
            />
          </label>
        </div>
        <button className="button" type="submit" disabled={pending}>
          {pending ? t("actions.saving") : listing ? t("actions.saving") : t("directory.createDraft")}
        </button>
      </form>
    );
  }

  return (
    <div className="stack">
      {canWrite ? (
        <CivicCollapsibleForm
          openLabel={`+ ${t("directory.createDraft")}`}
          closeLabel={t("actions.cancel")}
        >
          {listingForm(undefined, createListing)}
        </CivicCollapsibleForm>
      ) : null}

      <div className="civic-filter-bar" role="group" aria-label={t("fields.status")}>
        <button
          type="button"
          className="civic-filter-chip"
          aria-pressed={statusFilter === "all"}
          onClick={() => {
            setStatusFilter("all");
            setShown(8);
          }}
        >
          {listings.length}
        </button>
        {(["draft", "published", "archived"] as const).map((status) => (
          <button
            key={status}
            type="button"
            className="civic-filter-chip"
            aria-pressed={statusFilter === status}
            onClick={() => {
              setStatusFilter(status);
              setShown(8);
            }}
          >
            {domainLabel(t, "businessStatus", status)} (
            {listings.filter((l) => l.status === status).length})
          </button>
        ))}
      </div>

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {(() => {
        const visible =
          statusFilter === "all"
            ? listings
            : listings.filter((l) => l.status === statusFilter);
        if (visible.length === 0) {
          return <p className="muted">{t("directory.emptyBoard")}</p>;
        }
        return (
          <>
            <ul className="notice-list">
              {visible.slice(0, shown).map((listing) => (
            <li key={listing.id} className="notice">
              {editingId === listing.id ? (
                listingForm(listing, (e) => void updateListing(e, listing))
              ) : (
                <>
                  <div className="incident-main">
                    <strong>{listing.name}</strong>
                    <span className="badge">
                      {domainLabel(t, "businessCategory", listing.category)}
                    </span>
                    <span className="badge">
                      {domainLabel(t, "businessStatus", listing.status)}
                    </span>
                  </div>
                  <p>{listing.description}</p>
                  <div className="incident-meta">
                    {listing.address ? <span>{listing.address}</span> : null}
                    {listing.parish ? <span>{listing.parish}</span> : null}
                    {listing.phone ? <span>{listing.phone}</span> : null}
                    <span className="muted">
                      {listing.lon.toFixed(4)}, {listing.lat.toFixed(4)}
                    </span>
                  </div>
                  {canWrite ? (
                    <div className="masthead-actions">
                      {listing.status === "draft" ? (
                        <>
                          <button
                            className="button ghost"
                            type="button"
                            onClick={() => setEditingId(listing.id)}
                          >
                            {t("actions.edit")}
                          </button>
                          <button
                            className="button"
                            type="button"
                            onClick={() => void action(listing, "publish")}
                          >
                            {t("actions.publish")}
                          </button>
                        </>
                      ) : null}
                      {listing.status === "published" ? (
                        <button
                          className="button ghost"
                          type="button"
                          onClick={() => void action(listing, "archive")}
                        >
                          {t("actions.archive")}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )}
            </li>
            ))}
          </ul>
          <CivicPagination
            shown={shown}
            total={visible.length}
            step={8}
            moreLabel={t("actions.loadMore")}
            onShowMore={() => setShown((prev) => prev + 8)}
            onShowLess={() => setShown(8)}
          />
          </>
        );
      })()}

      {pagination?.hasMore ? (
        <div className="masthead-actions">
          <button
            className="button ghost"
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
          >
            {loadingMore ? t("actions.loading") : t("actions.loadMore")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
