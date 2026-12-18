import Link from "next/link";
import { NoticeBoard } from "@/components/notice-board";
import { fetchNotices } from "@/lib/content";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function NoticesPage() {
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
          <h1>Notices</h1>
          <p>Sign in to manage municipal notices.</p>
          <Link className="button" href="/login">
            Sign in
          </Link>
        </section>
      </main>
    );
  }
  const notices = await fetchNotices(token);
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
          {session.permissions.includes("admin:manage") ? (
            <Link className="button ghost" href="/team">
              Team
            </Link>
          ) : null}
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Municipal notices</h2>
            <p className="muted">
              Drafts are private. Only published public notices appear on the
              citizen portal.
            </p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        <NoticeBoard
          initialNotices={notices}
          canWrite={session.permissions.includes("content:write")}
        />
      </section>
    </main>
  );
}
