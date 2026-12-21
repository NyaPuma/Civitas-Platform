import type { ReactNode } from "react";

export interface CivicRecordListProps {
  label?: string;
  children: ReactNode;
}

/** A list of records: semantic list, one row per record. */
export function CivicRecordList({ label, children }: CivicRecordListProps) {
  return (
    <ul className="civic-record-list" aria-label={label}>
      {children}
    </ul>
  );
}

export interface CivicRecordRowProps {
  title: ReactNode;
  stamp?: ReactNode;
  metadata?: ReactNode;
  actions?: ReactNode;
}

/** One record in the list: title and stamp first, then metadata and actions. */
export function CivicRecordRow({
  title,
  stamp,
  metadata,
  actions,
}: CivicRecordRowProps) {
  return (
    <li className="civic-record-row">
      <div className="civic-record-main">
        <div className="civic-record-heading">
          <span className="civic-record-title">{title}</span>
          {stamp ? <span className="civic-record-stamp">{stamp}</span> : null}
        </div>
        {metadata ? <div className="civic-record-meta">{metadata}</div> : null}
      </div>
      {actions ? <div className="civic-record-actions">{actions}</div> : null}
    </li>
  );
}
