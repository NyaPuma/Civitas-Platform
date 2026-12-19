import { evaluateBrandingContrast } from "@civitas/contracts";

export interface BrandingContrastDetails {
  ratio: number;
  minimum: number;
  surface: string;
  suggested: string;
}

export class BrandingContrastError extends Error {
  readonly details: BrandingContrastDetails;

  constructor(details: BrandingContrastDetails) {
    super(
      `Contrast ratio ${details.ratio.toFixed(2)} is below ${details.minimum} on ${details.surface}`,
    );
    this.name = "BrandingContrastError";
    this.details = details;
  }
}

export function assertBrandingContrast(input: { accentColor: string; surfaceTint: string }): void {
  const failing = evaluateBrandingContrast(input).pairs.find((pair) => !pair.passes);
  if (failing) {
    throw new BrandingContrastError({
      ratio: failing.ratio,
      minimum: failing.minimum,
      surface: failing.background,
      suggested: failing.suggested,
    });
  }
}
