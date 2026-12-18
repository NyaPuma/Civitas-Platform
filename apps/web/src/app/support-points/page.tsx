import Link from "next/link";
import type { PublicSupportPoint } from "@civitas/contracts";
import { fetchPublicSupportPoints } from "@/lib/geospatial";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const KIND_LABELS: Record<string, string> = {
  shelter: "Shelters",
  meeting_point: "Meeting points",
  health_facility: "Health facilities",
  fire_station: "Fire stations",
  police_station: "Police stations",
  other: "Other support points",
};

const KIND_ORDER = [
  "shelter",
  "meeting_point",
  "health_facility",
  "fire_station",
  "police_station",
  "other",
];

export default async function SupportPointsPage() {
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
  const data = await fetchPublicSupportPoints();
  const grouped = new Map<string, PublicSupportPoint[]>();
  for (const point of data.items) {
    const list = grouped.get(point.kind) ?? [];
    list.push(point);
    grouped.set(point.kind, list);
  }
  const kinds = [...grouped.keys()].sort(
    (a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b),
  );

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
          <Link className="button" href="/login">
            Sign in
          </Link>
        </nav>
      </header>
      <section className="card" aria-labelledby="support-heading">
        <h2 id="support-heading">Support points</h2>
        <p className="muted">
          Shelters, meeting points and health facilities made available by the
          municipality. Contacts are shown only where published.
        </p>
        {data.items.length === 0 ? (
          <p className="muted">No support points are published.</p>
        ) : (
          <div className="stack">
            {kinds.map((kind) => (
              <section key={kind} aria-labelledby={`kind-${kind}`}>
                <h3 id={`kind-${kind}`}>{KIND_LABELS[kind] ?? kind}</h3>
                <ul className="resource-list">
                  {(grouped.get(kind) ?? []).map((point) => (
                    <li key={point.id} className="resource-item">
                      <div className="resource-main">
                        <strong>{point.name}</strong>
                        <span className="muted">
                          {point.address ?? "Address not published"}
                          {point.capacity !== null
                            ? ` · capacity ${point.capacity}`
                            : ""}
                        </span>
                      </div>
                      <span className="muted">
                        {point.lat.toFixed(4)}, {point.lon.toFixed(4)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
