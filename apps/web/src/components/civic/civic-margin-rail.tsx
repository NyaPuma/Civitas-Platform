import type { ReactNode } from "react";

export interface RailEntry {
  label: string;
  value: ReactNode;
}

export interface CivicMarginRailProps {
  label: string;
  entries: RailEntry[];
}

/** Margin Rail: the page's own contextual metadata, labelled per surface. */
export function CivicMarginRail({ label, entries }: CivicMarginRailProps) {
  if (entries.length === 0) return null;
  return (
    <aside className="civic-rail" role="complementary" aria-label={label}>
      <dl>
        {entries.map((entry, index) => (
          <div className="civic-rail-entry" key={`${entry.label}-${index}`}>
            <dt>{entry.label}</dt>
            <dd>{entry.value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
