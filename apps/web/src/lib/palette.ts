/**
 * Single TypeScript mirror of the colour tokens in `app/globals.css`.
 *
 * MapLibre draws its layers in WebGL, which cannot read CSS custom
 * properties, so every colour that reaches a map style is repeated here as a
 * plain hex value. `globals.css` stays the source of truth: when a token
 * changes there, update this file in the same change.
 *
 * `MAP_COLORS` is brand-driven: the tenant accent only ever reaches a map
 * through `operational`. `SEVERITY_COLORS` mirrors the Civitas-owned severity
 * tokens and must never receive tenant branding.
 */

export const MAP_COLORS = {
  operational: "#7a2530", // --brand-accent (tenant accent)
  risk: "#b3540a", // map layer category only, no CSS token
  territorial: "#35506b", // --annotation
  reference: "#6b6257", // map layer category only, no CSS token
  paper: "#ede6d6", // map ground, no CSS token
  stroke: "#ffffff", // marker halo, no CSS token
} as const;

export const SEVERITY_COLORS = {
  low: "#2f6b3a", // --severity-low (--ok)
  medium: "#8a5a00", // --severity-medium (--warn)
  high: "#9a4a12", // --severity-high
  critical: "#9e1b14", // --severity-critical (--danger)
  info: "#2f6b3a", // --severity-info (--ok)
  warning: "#8a5a00", // --severity-warning (--warn)
  danger: "#9e1b14", // --severity-danger (--danger)
} as const;
