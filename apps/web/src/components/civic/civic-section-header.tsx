import type { ReactNode } from "react";

export interface CivicSectionHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  level?: 2 | 3;
}

export function CivicSectionHeader({
  title,
  description,
  actions,
  level = 2,
}: CivicSectionHeaderProps) {
  const Heading = level === 3 ? "h3" : "h2";
  return (
    <header className="civic-section-header">
      <div>
        <Heading>{title}</Heading>
        {description ? (
          <p className="civic-section-description">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="civic-section-actions">{actions}</div> : null}
    </header>
  );
}
