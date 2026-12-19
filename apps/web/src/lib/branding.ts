import type { CSSProperties } from "react";
import {
  evaluateBrandingContrast,
  nearestPassingShade,
  readableInk,
} from "@civitas/contracts";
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

const HEX_COLOR = /^#[0-9a-f]{6}$/;

export type ContrastRowId =
  | "accentOnWhite"
  | "inkOnSurface"
  | "accentOnSurface"
  | "invalid";

export type ContrastMessageKey =
  | "settings.contrastAccentOnWhite"
  | "settings.contrastInkOnSurface"
  | "settings.contrastAccentOnSurface"
  | "settings.contrastInvalid";

export type ContrastMessageFormatter = (
  key: ContrastMessageKey,
  values: { ratio: string; minimum: number },
) => string;

export interface ContrastRow {
  id: ContrastRowId;
  ratio: string;
  minimum: number;
  passes: boolean;
  message: string;
  suggested: string | null;
  target: "accentColor" | "surfaceTint" | null;
}

const PAIR_MESSAGE_KEYS: Record<
  Exclude<ContrastRowId, "invalid">,
  ContrastMessageKey
> = {
  accentOnWhite: "settings.contrastAccentOnWhite",
  inkOnSurface: "settings.contrastInkOnSurface",
  accentOnSurface: "settings.contrastAccentOnSurface",
};

/** English source wording; the form passes next-intl's translator instead. */
const FALLBACK_MESSAGES: Record<
  ContrastMessageKey,
  (values: { ratio: string; minimum: number }) => string
> = {
  "settings.contrastAccentOnWhite": ({ ratio, minimum }) =>
    `White text on this accent is ${ratio}; it needs ${minimum}:1`,
  "settings.contrastInkOnSurface": ({ ratio, minimum }) =>
    `Dark text on this surface is ${ratio}; it needs ${minimum}:1`,
  "settings.contrastAccentOnSurface": ({ ratio, minimum }) =>
    `This accent on the surface is ${ratio}; it needs ${minimum}:1`,
  "settings.contrastInvalid": () =>
    "Enter a complete hex colour for both fields to check contrast.",
};

function fallbackMessage(
  key: ContrastMessageKey,
  values: { ratio: string; minimum: number },
): string {
  return FALLBACK_MESSAGES[key](values);
}

/**
 * One row per measured pair, or a single invalid row when either draft colour
 * is not a complete lowercase hex value (no contrast math runs on bad input).
 */
export function contrastRows(
  input: { accentColor: string; surfaceTint: string },
  format: ContrastMessageFormatter = fallbackMessage,
): ContrastRow[] {
  const accentColor = input.accentColor.trim().toLowerCase();
  const surfaceTint = input.surfaceTint.trim().toLowerCase();
  if (!HEX_COLOR.test(accentColor) || !HEX_COLOR.test(surfaceTint)) {
    return [
      {
        id: "invalid",
        ratio: "",
        minimum: 0,
        passes: false,
        message: format("settings.contrastInvalid", { ratio: "", minimum: 0 }),
        suggested: null,
        target: null,
      },
    ];
  }
  return evaluateBrandingContrast({ accentColor, surfaceTint }).pairs.map(
    (pair) => {
      const ratio = `${pair.ratio.toFixed(2)}:1`;
      // The ink is fixed, so the surface is the field that can fix that pair.
      const target =
        pair.id === "inkOnSurface" ? "surfaceTint" : "accentColor";
      return {
        id: pair.id,
        ratio,
        minimum: pair.minimum,
        passes: pair.passes,
        message: format(PAIR_MESSAGE_KEYS[pair.id], {
          ratio,
          minimum: pair.minimum,
        }),
        suggested:
          target === "surfaceTint"
            ? nearestPassingShade(surfaceTint, pair.foreground, pair.minimum)
            : pair.suggested,
        target,
      };
    },
  );
}
