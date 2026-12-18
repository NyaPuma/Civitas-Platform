import Link from "next/link";
import { notFound } from "next/navigation";
import { IncidentStatusControls } from "@/components/incident-status-controls";
import { IncidentAssignments } from "@/components/incident-assignments";
import {
  fetchAssignments,
  fetchIncident,
  fetchIncidentHistory,
  fetchResources,
} from "@/lib/operations";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export default async function IncidentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tenant = await resolveTenant();
  const session = await getSession();
  const token = await getAccessToken();
  if (!tenant || !session || !token) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>Incident</h1>
          <p>Sign in to view operational incidents.</p>
          <Link className="button" href="/login">
            Sign in
          </Link>
        </section>
      </main>
    );
  }
  const { id } = await params;
  const incident = await fetchIncident(token, id);
  if (!incident) notFound();
  const history = await fetchIncidentHistory(token, id);
  const assignments = await fetchAssignments(token, id);
  const resources = await fetchResources(token);

  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">{tenant.name}</p>
          <h1>{incident.title}</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/">
            Dashboard
          </Link>
        </nav>
      </header>
      <section className="card" aria-labelledby="incident-heading">
        <div className="card-header">
          <div>
            <h2 id="incident-heading">Incident details</h2>
            <p className="muted">
              {incident.type.replace("_", " ")}
              {incident.location ? ` · ${incident.location}` : ""}
            </p>
          </div>
          <div className="incident-meta">
            <span className={`severity severity-${incident.severity}`}>
              {incident.severity}
            </span>
            <span className={`badge status-${incident.status}`}>
              {incident.status}
            </span>
          </div>
        </div>
        {incident.description ? <p>{incident.description}</p> : null}
        <p className="muted">
          Reported {dateFormat.format(new Date(incident.occurredAt))} UTC ·
          version {incident.version}
        </p>

        {session.permissions.includes("incidents:write") ? (
          <IncidentStatusControls incident={incident} />
        ) : null}

        <IncidentAssignments
          incidentId={incident.id}
          incidentVersion={incident.version}
          assignments={assignments}
          resources={resources}
          canWrite={session.permissions.includes("incidents:write")}
        />

        <h3>History</h3>
        <ol className="timeline">
          {history.map((entry) => (
            <li key={entry.id} className="timeline-entry">
              <span className={`badge status-${entry.toStatus ?? "reported"}`}>
                {entry.action === "created" ? "created" : "status changed"}
              </span>
              <span>
                {entry.fromStatus ? `${entry.fromStatus} → ` : ""}
                {entry.toStatus ?? "unknown"}
              </span>
              <span className="muted">
                {dateFormat.format(new Date(entry.occurredAt))} UTC · actor{" "}
                {entry.actorUserId.slice(0, 8)}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
