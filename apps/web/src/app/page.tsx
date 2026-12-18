import Link from "next/link";
import { realtimePort } from "@/lib/env";
import { fetchIncidents } from "@/lib/operations";
import { fetchPublicDocuments, fetchPublicNotices } from "@/lib/content";
import { fetchPublicTenantInfo } from "@/lib/identity";
import { canWrite, getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";
import { OperationalFeed } from "@/components/operational-feed";

export const dynamic = "force-dynamic";

const noticeDateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "UTC",
});

export default async function HomePage() {
  const tenant = await resolveTenant();
  if (!tenant) {
    return (
      <main className="shell">
        <section className="card empty-state">
          <p className="eyebrow">Civitas</p>
          <h1>Unknown municipality</h1>
          <p>
            This address is not linked to a municipality. Check the URL or
            contact your municipal administrator.
          </p>
        </section>
      </main>
    );
  }
  if (tenant.status !== "active") {
    return (
      <main className="shell">
        <section className="card empty-state">
          <p className="eyebrow">{tenant.name}</p>
          <h1>Service unavailable</h1>
          <p>This municipality&apos;s platform is currently suspended.</p>
        </section>
      </main>
    );
  }

  const session = await getSession();
  const token = await getAccessToken();
  const incidents = session && token ? await fetchIncidents(token) : [];
  const publicNotices = await fetchPublicNotices();
  const publicDocuments = await fetchPublicDocuments();
  const tenantInfo = await fetchPublicTenantInfo();

  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">Municipal operations</p>
          <h1>{tenant.name}</h1>
          {tenantInfo?.emergencyPhone || tenantInfo?.email ? (
            <p className="muted">
              {tenantInfo.emergencyPhone
                ? `Emergency: ${tenantInfo.emergencyPhone}`
                : ""}
              {tenantInfo.emergencyPhone && tenantInfo.email ? " · " : ""}
              {tenantInfo.email ?? ""}
            </p>
          ) : null}
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/support-points">
            Support points
          </Link>
          <Link className="button ghost" href="/risks">
            Risks
          </Link>
          {session ? (
            <>
              <Link className="button ghost" href="/map">
                Operational map
              </Link>
              {session.permissions.includes("territorial:read") ? (
                <Link className="button ghost" href="/territorial">
                  Territorial
                </Link>
              ) : null}
              <Link className="button ghost" href="/resources">
                Resources
              </Link>
              <Link className="button ghost" href="/notices">
                Notices
              </Link>
              <Link className="button ghost" href="/documents">
                Documents
              </Link>
              {session.permissions.includes("support-points:read") ? (
                <Link className="button ghost" href="/support-points/manage">
                  Support points
                </Link>
              ) : null}
              {session.permissions.includes("admin:manage") ? (
                <Link className="button ghost" href="/team">
                  Team
                </Link>
              ) : null}
              {session.permissions.includes("admin:manage") ? (
                <>
                  <Link className="button ghost" href="/settings">
                    Settings
                  </Link>
                  <Link className="button ghost" href="/audit">
                    Audit
                  </Link>
                </>
              ) : null}
              {session.platformAdmin ? (
                <Link className="button ghost" href="/platform">
                  Platform
                </Link>
              ) : null}
              <form action="/api/auth/logout" method="post">
                <button className="button ghost" type="submit">
                  Sign out
                </button>
              </form>
            </>
          ) : (
            <Link className="button" href="/login">
              Sign in
            </Link>
          )}
        </nav>
      </header>

      <section className="card" aria-labelledby="notices-heading">
        <h2 id="notices-heading">Public notices</h2>
        {publicNotices.items.length === 0 ? (
          <p className="muted">No active public notices.</p>
        ) : (
          <ul className="notice-list">
            {publicNotices.items.map((notice) => (
              <li key={notice.id} className="notice">
                <div className="incident-main">
                  <span className={`severity severity-${notice.severity}`}>
                    {notice.severity}
                  </span>
                  <strong>{notice.title}</strong>
                </div>
                <p>{notice.body}</p>
                <span className="muted">
                  {notice.publishedAt
                    ? `Published ${noticeDateFormat.format(new Date(notice.publishedAt))} UTC`
                    : `From ${noticeDateFormat.format(new Date(notice.startsAt))} UTC`}
                  {notice.endsAt
                    ? ` · until ${noticeDateFormat.format(new Date(notice.endsAt))} UTC`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="public-documents-heading">
        <h2 id="public-documents-heading">Public documents</h2>
        {publicDocuments.items.length === 0 ? (
          <p className="muted">No documents have been published yet.</p>
        ) : (
          <ul className="resource-list">
            {publicDocuments.items.map((document) => (
              <li key={document.id} className="resource-item">
                <div className="resource-main">
                  <span className="badge">{document.category}</span>
                  <strong>{document.title}</strong>
                  <span className="muted">{document.filename}</span>
                </div>
                <a className="button ghost" href={document.url}>
                  Download
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {session ? (
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Operational feed</h2>
              <p className="muted">
                {session.displayName} · {session.email}
              </p>
            </div>
            <span className="badge">{session.role.replace("_", " ")}</span>
          </div>
          <OperationalFeed
            initialIncidents={incidents}
            realtimePort={realtimePort()}
            canWrite={canWrite(session)}
          />
        </section>
      ) : (
        <section className="card">
          <h2>Municipal staff area</h2>
          <p>
            Sign in with your municipality account to view the operational
            dashboard and live incident updates.
          </p>
        </section>
      )}
    </main>
  );
}
