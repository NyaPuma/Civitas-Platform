import type { ReactNode } from "react";

export interface CivicEmptyStateProps {
  title: string;
  children?: ReactNode;
}

export function CivicEmptyState({ title, children }: CivicEmptyStateProps) {
  return (
    <div className="civic-empty-state">
      <p className="civic-empty-state-title">{title}</p>
      {children ? <div className="civic-empty-state-body">{children}</div> : null}
    </div>
  );
}
