import Link from "next/link";
import { realtimePort } from "@/lib/env";
import { fetchIncidents } from "@/lib/operations";
import {
  canWrite,
  getAccessToken,
  getSession,
} from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";
import { OperationalFeed } from "@/components/operational-feed";

export const dynamic = "force-dynamic";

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

  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">Municipal operations</p>
          <h1>{tenant.name}</h1>
        </div>
        <nav className="masthead-actions">
          {session ? (
            <>
              <Link className="button ghost" href="/map">
                Operational map
              </Link>
              <Link className="button ghost" href="/resources">
                Resources
              </Link>
              {session.permissions.includes("admin:manage") ? (
                <Link className="button ghost" href="/team">
                  Team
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
          <h2>Public portal</h2>
          <p>
            Sign in with your municipality account to view the operational
            dashboard and live incident updates.
          </p>
        </section>
      )}
    </main>
  );
}
