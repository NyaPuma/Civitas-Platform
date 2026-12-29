"use client";

export interface CivicPaginationProps {
  shown: number;
  total: number;
  step: number;
  moreLabel: string;
  lessLabel?: string;
  onShowMore: () => void;
  onShowLess?: () => void;
}

/**
 * Compact incremental list pager so long registers breathe without dumping
 * dozens of records on screen at once.
 */
export function CivicPagination({
  shown,
  total,
  step,
  moreLabel,
  lessLabel,
  onShowMore,
  onShowLess,
}: CivicPaginationProps) {
  if (total <= step) return null;
  const remaining = Math.max(0, total - shown);
  return (
    <div className="civic-pagination">
      <span className="muted civic-pagination-status">
        {Math.min(shown, total)} / {total}
      </span>
      <div className="civic-pagination-actions">
        {remaining > 0 ? (
          <button type="button" className="button ghost" onClick={onShowMore}>
            {moreLabel} (+{Math.min(step, remaining)})
          </button>
        ) : null}
        {shown > step && onShowLess ? (
          <button type="button" className="button ghost" onClick={onShowLess}>
            {lessLabel ?? "−"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
