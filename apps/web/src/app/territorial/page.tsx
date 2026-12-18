import Link from "next/link";
import { TerritorialWorkspace } from "@/components/territorial-workspace";
import { basemapConfig, realtimePort } from "@/lib/env";
import { fetchTerritorialAssessments } from "@/lib/geospatial";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function TerritorialPage() {
  const tenant = await resolveTenant();
  if (!tenant) {
    return (
      <main className="shell">
        <section className="card empty-state">
          <h1>Unknown municipality</h1>
          <p>This address is not linked to a municipality.</p>
        </section>
      </main>
    );
  }
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) {
    return (
      <main className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>Territorial assessments</h1>
          <p>
            Sign in to analyse development sites against municipal layers and
            risks.
          </p>
          <Link className="button" href="/login">
            Sign in
          </Link>
        </section>
      </main>
    );
  }
  if (!session.permissions.includes("territorial:read")) {
    return (
      <main className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>Territorial assessments</h1>
          <p>Your account does not have access to territorial assessments.</p>
        </section>
      </main>
    );
  }
  const assessments = await fetchTerritorialAssessments(token);

  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">Territorial intelligence</p>
          <h1>{tenant.name}</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/">
            Dashboard
          </Link>
          <Link className="button ghost" href="/map">
            Operational map
          </Link>
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Territorial assessments</h2>
            <p className="muted">
              Draw a site or paste a GeoJSON polygon to measure it in the
              official projection and list overlaps with municipal layers and
              risks.
            </p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        <TerritorialWorkspace
          initialAssessments={assessments}
          canWrite={session.permissions.includes("territorial:write")}
          basemap={basemapConfig()}
          realtimePort={realtimePort()}
        />
      </section>
    </main>
  );
}
