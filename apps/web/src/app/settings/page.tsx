import Link from "next/link";
import { TenantProfileForm } from "@/components/tenant-profile-form";
import { fetchTenantProfile } from "@/lib/identity";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const tenant = await resolveTenant();
  const session = await getSession();
  const token = await getAccessToken();
  if (!tenant || !session || !token) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>Settings</h1>
          <p>Sign in to manage your municipality&apos;s settings.</p>
          <Link className="button" href="/login">
            Sign in
          </Link>
        </section>
      </main>
    );
  }
  const profile = await fetchTenantProfile(token);
  if (!profile) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>Settings</h1>
          <p>Could not load the municipality profile.</p>
        </section>
      </main>
    );
  }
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
          <Link className="button ghost" href="/team">
            Team
          </Link>
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Municipality profile</h2>
            <p className="muted">
              Public contact details shown on the citizen portal. Internal
              notes are never published.
            </p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        <TenantProfileForm
          initialProfile={profile}
          canEdit={session.permissions.includes("admin:manage")}
        />
      </section>
    </main>
  );
}
