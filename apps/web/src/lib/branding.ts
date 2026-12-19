import type { CSSProperties } from "react";
import type { PublicTenantBranding } from "@civitas/contracts";

const LIGHT_INK = "#ffffff";
const DARK_INK = "#1a1713";

function linearize(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  return (
    0.2126 * linearize((value >> 16) & 0xff) +
    0.7152 * linearize((value >> 8) & 0xff) +
    0.0722 * linearize(value & 0xff)
  );
}

function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** Mirrors the identity service rule: whichever ink contrasts more with the accent. */
function accentInk(accent: string): string {
  return contrastRatio(accent, LIGHT_INK) >= contrastRatio(accent, DARK_INK)
    ? LIGHT_INK
    : DARK_INK;
}

/**
 * Only the four approved custom properties are emitted; tenant-provided CSS is
 * never injected.
 */
export function brandingStyle(branding: PublicTenantBranding): CSSProperties {
  return {
    "--brand-accent": branding.accentColor,
    "--brand-surface": branding.surfaceTint,
    "--brand-accent-ink": accentInk(branding.accentColor),
    "--brand-font": `var(--font-brand-${branding.fontKey})`,
  } as CSSProperties;
}
