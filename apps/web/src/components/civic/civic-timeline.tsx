import type { ReactNode } from "react";

export interface CivicTimelineEntry {
  key: string;
  stamp?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
}

export interface CivicTimelineProps {
  label?: string;
  entries: CivicTimelineEntry[];
}

/** A record's history, in the order the source returns it. */
export function CivicTimeline({ label, entries }: CivicTimelineProps) {
  if (entries.length === 0) return null;
  return (
    <ol className="timeline" aria-label={label}>
      {entries.map((entry) => (
        <li key={entry.key} className="timeline-entry">
          {entry.stamp}
          <span>{entry.title}</span>
          {entry.meta ? <span className="muted">{entry.meta}</span> : null}
        </li>
      ))}
    </ol>
  );
}
