import Link from "next/link";
import { TeamBoard } from "@/components/team-board";
import { fetchMembers } from "@/lib/identity";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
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
          <h1>Team</h1>
          <p>Sign in to manage municipal users and roles.</p>
          <Link className="button" href="/login">
            Sign in
          </Link>
        </section>
      </main>
    );
  }
  if (!session.permissions.includes("admin:manage")) {
    return (
      <main className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>Team</h1>
          <p>You do not have permission to manage members of this municipality.</p>
          <Link className="button ghost" href="/">
            Back to dashboard
          </Link>
        </section>
      </main>
    );
  }
  const members = await fetchMembers(token);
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
          <Link className="button ghost" href="/resources">
            Resources
          </Link>
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Team and roles</h2>
            <p className="muted">
              Members of this municipality. The last administrator cannot be
              removed or demoted.
            </p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        <TeamBoard initialMembers={members} currentUserId={session.id} />
      </section>
    </main>
  );
}
