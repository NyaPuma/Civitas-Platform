import Link from "next/link";
import { RiskBoard } from "@/components/risk-board";
import { fetchPublicRisks, fetchRisks } from "@/lib/geospatial";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function RisksPage() {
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
  const publicRisks = await fetchPublicRisks();
  const session = await getSession();
  const token = await getAccessToken();
  const canRead = session?.permissions.includes("risks:read") ?? false;
  const risks = token && canRead ? await fetchRisks(token) : [];

  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">Public information</p>
          <h1>{tenant.name}</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/">
            Home
          </Link>
          {session ? (
            <Link className="button ghost" href="/map">
              Operational map
            </Link>
          ) : (
            <Link className="button" href="/login">
              Sign in
            </Link>
          )}
        </nav>
      </header>

      <section className="card" aria-labelledby="public-risks-heading">
        <h2 id="public-risks-heading">Risk catalogue</h2>
        <p className="muted">
          Hazards identified for this municipality and the measures in place.
        </p>
        {publicRisks.items.length === 0 ? (
          <p className="muted">No risks have been published.</p>
        ) : (
          <ul className="notice-list">
            {publicRisks.items.map((risk) => (
              <li key={risk.id} className="notice">
                <div className="incident-main">
                  <span className={`severity severity-${risk.riskLevel === "critical" ? "danger" : risk.riskLevel === "high" ? "warning" : "info"}`}>
                    {risk.riskLevel}
                  </span>
                  <strong>{risk.name}</strong>
                  <span className="badge">{risk.category}</span>
                  <span className="muted">{risk.geometryType}</span>
                </div>
                {risk.mitigation ? <p>{risk.mitigation}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {session && canRead ? (
        <section className="card" aria-labelledby="manage-risks-heading">
          <div className="card-header">
            <div>
              <h2 id="manage-risks-heading">Manage risks</h2>
              <p className="muted">
                Drafts are private. Only published risks appear above.
              </p>
            </div>
            <span className="badge">{session.role.replace("_", " ")}</span>
          </div>
          <RiskBoard
            initialRisks={risks}
            canWrite={session.permissions.includes("risks:write")}
          />
        </section>
      ) : null}
    </main>
  );
}
