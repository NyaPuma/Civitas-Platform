"use client";

import { useCallback, useState, type FormEvent } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type {
  ListPublicBusinessListingsResponse,
  Pagination,
  PublicBusinessListing,
} from "@civitas/contracts";
import { BUSINESS_CATEGORIES } from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";

export interface SuppliersDirectoryProps {
  initialListings: PublicBusinessListing[];
  initialPagination?: Pagination;
}

export function SuppliersDirectory({
  initialListings,
  initialPagination,
}: SuppliersDirectoryProps) {
  const t = useTranslations();
  const [listings, setListings] = useState<PublicBusinessListing[]>(initialListings);
  const [pagination, setPagination] = useState<Pagination | null>(
    initialPagination ?? null,
  );
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [parish, setParish] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Get unique parishes from initial listings for the filter dropdown
  const parishes = [...new Set(listings.map((l) => l.parish).filter(Boolean))].sort() as string[];

  const search = useCallback(
    async (q: string, cat: string, par: string) => {
      setLoading(true);
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (cat) params.set("category", cat);
      if (par) params.set("parish", par);
      params.set("limit", "50");
      params.set("offset", "0");
      try {
        const response = await fetch(
          `/api/public/business-listings?${params.toString()}`,
          {
            cache: "no-store",
            signal: AbortSignal.timeout(5_000),
          },
        );
        if (response.ok) {
          const body = (await response.json()) as ListPublicBusinessListingsResponse;
          setListings(body.items);
          if (body.pagination) setPagination(body.pagination);
        }
      } catch {
        // Keep current listings on error
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const loadMore = useCallback(async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    const nextOffset = pagination.offset + pagination.limit;
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (category) params.set("category", category);
    if (parish) params.set("parish", parish);
    params.set("limit", String(pagination.limit));
    params.set("offset", String(nextOffset));
    try {
      const response = await fetch(
        `/api/public/business-listings?${params.toString()}`,
        { cache: "no-store", signal: AbortSignal.timeout(5_000) },
      );
      if (response.ok) {
        const body = (await response.json()) as ListPublicBusinessListingsResponse;
        setListings((prev) => [...prev, ...body.items]);
        if (body.pagination) setPagination(body.pagination);
      }
    } catch {
      // Keep current listings on error
    } finally {
      setLoadingMore(false);
    }
  }, [pagination, loadingMore, query, category, parish]);

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void search(query, category, parish);
  }

  function onCategoryChange(value: string) {
    setCategory(value);
    void search(query, value, parish);
  }

  function onParishChange(value: string) {
    setParish(value);
    void search(query, category, value);
  }

  function clearFilters() {
    setQuery("");
    setCategory("");
    setParish("");
    void search("", "", "");
  }

  return (
    <div className="stack">
      <form className="form" onSubmit={onSearch}>
        <div className="row-form">
          <label className="field grow">
            <span>{t("directory.searchLabel")}</span>
            <input
              name="q"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("directory.searchPlaceholder")}
            />
          </label>
          <label className="field">
            <span>{t("fields.category")}</span>
            <select value={category} onChange={(e) => onCategoryChange(e.target.value)}>
              <option value="">{t("directory.allCategories")}</option>
              {BUSINESS_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {domainLabel(t, "businessCategory", cat)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("fields.parish")}</span>
            <select value={parish} onChange={(e) => onParishChange(e.target.value)}>
              <option value="">{t("directory.allParishes")}</option>
              {parishes.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <button className="button" type="submit" disabled={loading}>
            {loading ? t("actions.working") : t("directory.searchButton")}
          </button>
          {(query || category || parish) && (
            <button
              className="button ghost"
              type="button"
              onClick={clearFilters}
            >
              {t("directory.clearFilters")}
            </button>
          )}
        </div>
      </form>

      {listings.length === 0 ? (
        <p className="muted">{t("directory.noResults")}</p>
      ) : (
        <ul className="civic-clean-list">
          {listings.map((listing) => (
            <li key={listing.id} className="civic-entry-row">
              <div className="civic-entry-body">
                <div className="civic-entry-title-row">
                  <Link
                    className="civic-entry-title"
                    href={`/suppliers/${listing.id}`}
                  >
                    {listing.name}
                  </Link>
                  <span className="badge">
                    {domainLabel(t, "businessCategory", listing.category)}
                  </span>
                  {listing.parish ? (
                    <span className="badge">{listing.parish}</span>
                  ) : null}
                </div>
                <p>{listing.description}</p>
                <div className="incident-meta">
                  {listing.address ? <span>{listing.address}</span> : null}
                  {listing.phone ? (
                    <a href={`tel:${listing.phone}`}>{listing.phone}</a>
                  ) : null}
                  {listing.email ? (
                    <a href={`mailto:${listing.email}`}>{listing.email}</a>
                  ) : null}
                  {listing.website ? (
                    <a
                      href={listing.website}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t("directory.visitWebsite")}
                    </a>
                  ) : null}
                </div>
              </div>
              <div className="civic-entry-actions">
                <Link
                  className="button ghost"
                  href={`/suppliers/${listing.id}`}
                >
                  {t("directory.viewDetails")}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}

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
