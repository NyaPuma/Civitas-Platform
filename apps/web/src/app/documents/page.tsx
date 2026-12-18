import Link from "next/link";
import { DocumentBoard } from "@/components/document-board";
import { fetchDocuments } from "@/lib/content";
import { realtimePort } from "@/lib/env";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function DocumentsPage() {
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
          <h1>Documents</h1>
          <p>Sign in to manage municipal documents.</p>
          <Link className="button" href="/login">
            Sign in
          </Link>
        </section>
      </main>
    );
  }
  const documents = await fetchDocuments(token);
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
          <Link className="button ghost" href="/notices">
            Notices
          </Link>
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Documents and media</h2>
            <p className="muted">
              Files are stored in object storage under this municipality&apos;s
              namespace and downloaded through short-lived signed links.
            </p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        <DocumentBoard
          initialDocuments={documents}
          realtimePort={realtimePort()}
          canWrite={session.permissions.includes("documents:write")}
        />
      </section>
    </main>
  );
}
