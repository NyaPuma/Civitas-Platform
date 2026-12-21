import type { ReactNode } from "react";

export interface CivicRecordDetailProps {
  /** Anchor and labelling base for the section and its heading. */
  id?: string;
  eyebrow?: ReactNode;
  title: ReactNode;
  stamp?: ReactNode;
  metadata?: ReactNode;
  children: ReactNode;
}

/** One record's detail: identity header, then tables, history and actions. */
export function CivicRecordDetail({
  id,
  eyebrow,
  title,
  stamp,
  metadata,
  children,
}: CivicRecordDetailProps) {
  return (
    <section
      className="card civic-record-detail"
      id={id}
      aria-labelledby={id ? `${id}-heading` : undefined}
    >
      <header className="civic-record-detail-head">
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <div className="civic-record-detail-title">
          <h2 id={id ? `${id}-heading` : undefined}>{title}</h2>
          {stamp ? <span className="civic-record-stamp">{stamp}</span> : null}
        </div>
        {metadata ? (
          <div className="civic-record-detail-meta">{metadata}</div>
        ) : null}
      </header>
      {children}
    </section>
  );
}
