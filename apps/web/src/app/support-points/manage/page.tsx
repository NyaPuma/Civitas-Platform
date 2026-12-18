import Link from "next/link";
import { SupportPointBoard } from "@/components/support-point-board";
import { fetchSupportPoints } from "@/lib/geospatial";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ManageSupportPointsPage() {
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
          <h1>Support points</h1>
          <p>Sign in to manage support points.</p>
          <Link className="button" href="/login">
            Sign in
          </Link>
        </section>
      </main>
    );
  }
  if (!session.permissions.includes("support-points:read")) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>Support points</h1>
          <p>You do not have permission to manage support points.</p>
          <Link className="button ghost" href="/">
            Back to dashboard
          </Link>
        </section>
      </main>
    );
  }
  const points = await fetchSupportPoints(token);
  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">Municipal administration</p>
          <h1>{tenant.name}</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/">
            Dashboard
          </Link>
          <Link className="button ghost" href="/support-points">
            Public list
          </Link>
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Support points</h2>
            <p className="muted">
              Shelters, meeting points, facilities and stations. Only active
              points appear on the public list.
            </p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        <SupportPointBoard
          initialPoints={points}
          canWrite={session.permissions.includes("support-points:write")}
        />
      </section>
    </main>
  );
}
