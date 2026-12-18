import Link from "next/link";
import type { ListAuditEventsResponse } from "@civitas/contracts";
import { workerUrl } from "@/lib/env";
import { getAccessToken, getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "short",
  timeStyle: "medium",
  timeZone: "UTC",
});

async function fetchAuditEvents(
  accessToken: string,
): Promise<ListAuditEventsResponse> {
  try {
    const response = await fetch(`${workerUrl()}/audit-events?limit=100`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { items: [], nextCursor: null };
    return (await response.json()) as ListAuditEventsResponse;
  } catch {
    return { items: [], nextCursor: null };
  }
}

export default async function AuditPage() {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>Audit log</h1>
          <p>Sign in to inspect the audit trail.</p>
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
          <h1>Audit log</h1>
          <p>Only tenant administrators can read the audit trail.</p>
          <Link className="button ghost" href="/">
            Back to dashboard
          </Link>
        </section>
      </main>
    );
  }
  const audit = await fetchAuditEvents(token);
  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">Municipal administration</p>
          <h1>Audit log</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/">
            Dashboard
          </Link>
        </nav>
      </header>
      <section className="card" aria-labelledby="audit-heading">
        <div className="card-header">
          <div>
            <h2 id="audit-heading">Recorded domain events</h2>
            <p className="muted">
              Durable events projected for this municipality, newest first.
            </p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        {audit.items.length === 0 ? (
          <p className="muted">No audit events recorded yet.</p>
        ) : (
          <ul className="feature-list">
            {audit.items.map((event) => (
              <li key={event.id} className="feature-item">
                <span className="badge">{event.eventType}</span>
                <span className="feature-props">
                  {event.aggregateType} {event.aggregateId.slice(0, 8)} · v
                  {event.aggregateVersion} · actor {event.actorId.slice(0, 8)}
                </span>
                <span className="muted">
                  {dateFormat.format(new Date(event.recordedAt))} UTC
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
