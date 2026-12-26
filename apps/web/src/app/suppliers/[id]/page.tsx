import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { fetchPublicBusinessListing } from "@/lib/geospatial";
import { domainLabel } from "@/lib/domain-labels";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SupplierDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const t = await getTranslations();
  const tenant = await resolveTenant();
  if (!tenant) {
    notFound();
  }
  const { id } = await params;
  if (!UUID.test(id)) {
    notFound();
  }
  const listing = await fetchPublicBusinessListing(id);
  if (!listing) {
    notFound();
  }
  return (
    <main id="main-content" tabIndex={-1} className="shell narrow">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{listing.name}</h1>
        <div className="incident-main">
          <span className="badge">
            {domainLabel(t, "businessCategory", listing.category)}
          </span>
          {listing.parish ? <span className="badge">{listing.parish}</span> : null}
        </div>
      </header>
      <article className="card stack">
        <section>
          <h2>{t("suppliers.aboutHeading")}</h2>
          <p>{listing.description}</p>
        </section>
        <dl className="incident-meta">
          {listing.address ? (
            <div>
              <dt>{t("fields.address")}</dt>
              <dd>{listing.address}</dd>
            </div>
          ) : null}
          {listing.parish ? (
            <div>
              <dt>{t("fields.parish")}</dt>
              <dd>{listing.parish}</dd>
            </div>
          ) : null}
          {listing.phone ? (
            <div>
              <dt>{t("fields.phone")}</dt>
              <dd>
                <a href={`tel:${listing.phone}`}>{listing.phone}</a>
              </dd>
            </div>
          ) : null}
          {listing.email ? (
            <div>
              <dt>{t("fields.email")}</dt>
              <dd>
                <a href={`mailto:${listing.email}`}>{listing.email}</a>
              </dd>
            </div>
          ) : null}
          {listing.website ? (
            <div>
              <dt>{t("fields.website")}</dt>
              <dd>
                <a href={listing.website} target="_blank" rel="noopener noreferrer">
                  {listing.website}
                </a>
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{t("fields.location")}</dt>
            <dd>
              {listing.lat.toFixed(4)}, {listing.lon.toFixed(4)}
            </dd>
          </div>
        </dl>
      </article>
      <Link className="button ghost" href="/suppliers">
        {t("suppliers.backToList")}
      </Link>
    </main>
  );
}
