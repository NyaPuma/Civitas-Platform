import type { ReactNode } from "react";
import type { CivicTone } from "@/lib/civic-status";

export interface CivicStatusStampProps {
  tone: CivicTone;
  children: ReactNode;
}

export function CivicStatusStamp({ tone, children }: CivicStatusStampProps) {
  return <span className={`civic-stamp civic-stamp-${tone}`}>{children}</span>;
}
