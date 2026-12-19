import type { CSSProperties } from "react";
import { readableInk } from "@civitas/contracts";
import type { PublicTenantBranding } from "@civitas/contracts";

/**
 * Only the four approved custom properties are emitted; tenant-provided CSS is
 * never injected.
 */
export function brandingStyle(branding: PublicTenantBranding): CSSProperties {
  return {
    "--brand-accent": branding.accentColor,
    "--brand-surface": branding.surfaceTint,
    "--brand-accent-ink": readableInk(branding.accentColor),
    "--brand-font": `var(--font-brand-${branding.fontKey})`,
  } as CSSProperties;
}
