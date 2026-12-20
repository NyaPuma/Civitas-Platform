import type { ReactNode } from "react";

export interface CivicMetadataItem {
  label: string;
  value: ReactNode;
}

export interface CivicMetadataProps {
  items: CivicMetadataItem[];
}

export function CivicMetadata({ items }: CivicMetadataProps) {
  return (
    <dl className="civic-metadata">
      {items.map((item, index) => (
        <div className="civic-metadata-item" key={`${item.label}-${index}`}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
