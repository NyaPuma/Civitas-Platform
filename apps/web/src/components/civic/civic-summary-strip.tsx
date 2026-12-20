import type { ReactNode } from "react";
import type { CivicTone } from "@/lib/civic-status";

export interface SummaryStripItem {
  label: string;
  value: ReactNode;
  tone?: CivicTone;
}

export interface CivicSummaryStripProps {
  items: SummaryStripItem[];
}

/** Summary strip: the page's headline figures as a ruled ledger row. */
export function CivicSummaryStrip({ items }: CivicSummaryStripProps) {
  return (
    <dl className="civic-summary-strip">
      {items.map((item, index) => (
        <div
          className={`civic-summary-cell${item.tone ? ` civic-summary-${item.tone}` : ""}`}
          key={`${item.label}-${index}`}
        >
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
