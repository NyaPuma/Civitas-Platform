import Link from "next/link";
import { PlatformTenantBoard } from "@/components/platform-tenant-board";
import { fetchPlatformTenants } from "@/lib/identity";
import { getAccessToken, getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function PlatformPage() {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>Platform administration</h1>
          <p>Sign in with a platform administrator account.</p>
          <Link className="button" href="/login">
            Sign in
          </Link>
        </section>
      </main>
    );
  }
  if (!session.platformAdmin) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>Platform administration</h1>
          <p>This area is restricted to platform administrators.</p>
          <Link className="button ghost" href="/">
            Back to dashboard
          </Link>
        </section>
      </main>
    );
  }
  const tenants = await fetchPlatformTenants(token);
  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">Platform administration</p>
          <h1>Municipalities</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/">
            Dashboard
          </Link>
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Tenant lifecycle</h2>
            <p className="muted">
              Suspending a municipality signs out its members, blocks sign-in
              and rejects live connections. Operational data stays untouched.
            </p>
          </div>
          <span className="badge">platform admin</span>
        </div>
        <PlatformTenantBoard initialTenants={tenants} />
      </section>
    </main>
  );
}
