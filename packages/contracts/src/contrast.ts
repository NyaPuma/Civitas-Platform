import { hexColorSchema } from "./tenant-branding.ts";

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb {
  const parsed = hexColorSchema.safeParse(hex);
  if (!parsed.success) throw new Error(`Invalid hex colour: ${hex}`);
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function linearize(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function readableInk(background: string): "#ffffff" | "#1a1713" {
  return contrastRatio(background, "#ffffff") >= contrastRatio(background, "#1a1713")
    ? "#ffffff"
    : "#1a1713";
}

interface Hsl {
  h: number;
  s: number;
  l: number;
}

function hexToHsl(hex: string): Hsl {
  const [r, g, b] = parseHex(hex);
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const delta = max - min;
  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  const hue =
    max === red
      ? (green - blue) / delta + (green < blue ? 6 : 0)
      : max === green
        ? (blue - red) / delta + 2
        : (red - green) / delta + 4;
  return { h: hue * 60, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let rgb: Rgb;
  if (h < 60) rgb = [c, x, 0];
  else if (h < 120) rgb = [x, c, 0];
  else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c];
  else if (h < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return `#${rgb
    .map((channel) => Math.round((channel + m) * 255).toString(16).padStart(2, "0"))
    .join("")}`;
}

export function nearestPassingShade(hex: string, against: string, minimum: number): string {
  if (contrastRatio(hex, against) >= minimum) return hex;
  const { h, s, l } = hexToHsl(hex);
  // Search toward whichever extreme offers the most contrast with the background.
  const target = contrastRatio(against, "#000000") >= contrastRatio(against, "#ffffff") ? 0 : 1;
  const shadeAt = (t: number) => hslToHex(h, s, l + (target - l) * t);
  let low = 0;
  let high = 1;
  let passing: number | null = null;
  for (let step = 0; step < 24; step += 1) {
    const mid = (low + high) / 2;
    if (contrastRatio(shadeAt(mid), against) >= minimum) {
      passing = mid;
      high = mid;
    } else {
      low = mid;
    }
  }
  if (passing !== null) return shadeAt(passing);
  return contrastRatio("#000000", against) >= contrastRatio("#ffffff", against) ? "#000000" : "#ffffff";
}

export type BrandingContrastPairId = "accentOnWhite" | "inkOnSurface" | "accentOnSurface";

export interface BrandingContrastPair {
  id: BrandingContrastPairId;
  foreground: string;
  background: string;
  ratio: number;
  minimum: number;
  passes: boolean;
  suggested: string;
}

export interface BrandingContrastResult {
  passes: boolean;
  pairs: BrandingContrastPair[];
}

const DARK_INK = "#1a1713";

export function evaluateBrandingContrast(input: {
  accentColor: string;
  surfaceTint: string;
}): BrandingContrastResult {
  const checks: Array<Omit<BrandingContrastPair, "ratio" | "passes" | "suggested">> = [
    { id: "accentOnWhite", foreground: input.accentColor, background: "#ffffff", minimum: 4.5 },
    { id: "inkOnSurface", foreground: DARK_INK, background: input.surfaceTint, minimum: 4.5 },
    {
      id: "accentOnSurface",
      foreground: input.accentColor,
      background: input.surfaceTint,
      minimum: 3,
    },
  ];
  const pairs = checks.map((check) => {
    const ratio = contrastRatio(check.foreground, check.background);
    return {
      ...check,
      ratio,
      passes: ratio >= check.minimum,
      suggested: nearestPassingShade(check.foreground, check.background, check.minimum),
    };
  });
  return { passes: pairs.every((pair) => pair.passes), pairs };
}
