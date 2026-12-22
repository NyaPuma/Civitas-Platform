# Design tokens

`apps/web/src/app/globals.css` is the source of truth for the CSS tokens.
`apps/web/src/lib/palette.ts` is the single TypeScript mirror of the colours
that reach MapLibre styles, because MapLibre draws in WebGL and cannot read CSS
custom properties. The design system that composes these tokens is documented
in [DESIGN.md](../../DESIGN.md).

Tokens fall into three groups: the four tenant brand tokens, the aliases they
feed, and Civitas-owned semantic tokens that tenant branding never changes.

## Tenant brand tokens

Set per request on `<html>` by `brandingStyle` (`apps/web/src/lib/branding.ts`)
from the resolved tenant branding. The `:root` declarations are the Civitas
fallbacks used when a tenant has no branding.

| Property | Value | Fallback | Feeds |
|---|---|---|---|
| `--brand-accent` | Tenant accent colour | `#7a2530` | `--accent`, `--accent-hover`, seal band, focus outline, caret, eyebrow, selection |
| `--brand-surface` | Tenant surface tint | `#f6f1e6` | `--bg`, `--row-alt` |
| `--brand-accent-ink` | `readableInk(accent)` (`#ffffff` or `#1a1713`) | `#ffffff` | `--accent-ink`, button label, selection |
| `--brand-font` | `var(--font-brand-<fontKey>)` | `var(--font-brand-hyperlegible)` | `--font-ui` |

Only these four properties are emitted for a tenant. `brandingStyle` never
injects tenant CSS; `apps/web/src/lib/branding.test.ts` asserts the exact set.

## Aliases fed by the brand tokens

Declared in `:root`; every component consumes the alias, not the brand token
directly.

| Alias | Definition | Default |
|---|---|---|
| `--accent` | `var(--brand-accent, #7a2530)` | `#7a2530` |
| `--accent-ink` | `var(--brand-accent-ink, #ffffff)` | `#ffffff` |
| `--accent-hover` | `color-mix(in srgb, var(--brand-accent, #7a2530) 82%, #000000)` | Darkened accent |
| `--bg` | `var(--brand-surface, #f6f1e6)` | `#f6f1e6` |
| `--row-alt` | `color-mix(in srgb, var(--brand-surface, #f6f1e6) 55%, #ffffff)` | Tinted row stripe |
| `--font-ui` | `var(--brand-font)` | Hyperlegible stack |

`--font-display` stays `var(--font-brand-source-serif)` at `:root`, so page
headings keep the Source Serif face whatever brand font is selected. The
settings preview wrapper redeclares `--font-display` from the draft so the
preview shows the selected face.

The body seal band is drawn from `--brand-accent` over `--ink` on `--bg`, so the
accent is also a direct paint, not only an alias.

## Font stacks

`--brand-font` selects one of three stacks. Latin faces are bundled with
`next/font` (`preload: false`, so they stay out of the initial document and a
face is downloaded only when text uses it). Every stack includes the bundled
Noto faces for Arabic, Hebrew, Devanagari and Thai:

| Variable | Latin face | Script fallbacks |
|---|---|---|
| `--font-brand-hyperlegible` | Atkinson Hyperlegible | Noto Arabic/Hebrew/Devanagari/Thai, Noto Sans, Noto Naskh Arabic, Noto Sans CJK SC, Noto Sans Armenian, Noto Sans Georgian |
| `--font-brand-source-serif` | Source Serif 4 | Same scripts with Noto Serif variants, Georgia |
| `--font-brand-plex-sans` | IBM Plex Sans | Same scripts as Hyperlegible |

CJK, Armenian and Georgian use system Noto faces; Greek and Cyrillic are covered
by `Noto Sans`/`Noto Serif`. A bundled CJK face would add megabytes.

## Civitas-owned semantic tokens

These are fixed platform colours. Tenant branding must never reach them: a
tenant accent cannot redefine severity, warning or success.

| Token | Value | Role |
|---|---|---|
| `--danger` | `#9e1b14` | Error and critical state |
| `--warn` | `#8a5a00` | Warning state |
| `--ok` | `#2f6b3a` | Success state |
| `--annotation` | `#35506b` | Links and territorial annotation |
| `--severity-low` | `var(--ok)` `#2f6b3a` | Low severity |
| `--severity-medium` | `var(--warn)` `#8a5a00` | Medium severity |
| `--severity-high` | `#9a4a12` | High severity |
| `--severity-critical` | `var(--danger)` `#9e1b14` | Critical severity |
| `--severity-info` | `var(--ok)` | Informational |
| `--severity-warning` | `var(--warn)` | Warning |
| `--severity-danger` | `var(--danger)` | Danger |

Paper, ink, line and surface tokens (`--surface`, `--ink`, `--ink-soft`,
`--muted`, `--line`, `--line-strong`, `--radius`, `--shadow`) are likewise
Civitas-owned and not tenant-editable.

## Civic Record scales

The visual identity is built on layout and semantic scales in the same `:root`
block. They are fixed platform values, never tenant-editable.

| Group | Tokens | Values |
|---|---|---|
| Spacing | `--space-1` … `--space-8` | `4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`, `64px` |
| Type | `--text-xs` … `--text-3xl` | `0.75rem`, `0.875rem`, `1.02rem`, `1.2rem`, `1.45rem`, `2rem`, `2.9rem` |
| Measure | `--measure` | `68ch` |
| Rules | `--rule`, `--rule-strong` | `1px solid var(--line)`, `1.5px solid var(--line-strong)` |
| Surfaces | `--surface-sunken` | `color-mix(in srgb, var(--surface) 70%, var(--bg))` |
| Tones | `--tone-neutral`, `--tone-info`, `--tone-success`, `--tone-warning`, `--tone-critical` | `var(--ink-soft)` and the severity tokens above |
| Shape | `--radius`, `--shadow` | `3px`; `0 1px 2px rgb(26 23 19 / 0.05), 0 16px 40px -18px rgb(26 23 19 / 0.28)` |

The `--tone-*` aliases mean a status tone is a meaning, never a new hue: a tone
resolves to a Civitas-owned colour (the severity vocabulary or ink), so tenant
branding cannot recolour it. `body` also draws the page's seal band from the
brand tokens: an 8 px `--brand-accent` band over a 2 px `--ink` rule on `--bg`.

## MapLibre mirror (`palette.ts`)

Map styles repeat colours as plain hex values. Keep the mirror and
`globals.css` in sync in the same change.

| `MAP_COLORS` key | Value | Source |
|---|---|---|
| `operational` | `#7a2530` | The brand accent role; mirrors the Civitas default accent |
| `risk` | `#b3540a` | Map layer category, no CSS token |
| `territorial` | `#35506b` | `--annotation` |
| `reference` | `#6b6257` | Map layer category, no CSS token |
| `paper` | `#ede6d6` | Map ground |
| `stroke` | `#ffffff` | Marker halo |

| `SEVERITY_COLORS` key | Value | Mirrors |
|---|---|---|
| `low`, `info` | `#2f6b3a` | `--severity-low`, `--severity-info` |
| `medium`, `warning` | `#8a5a00` | `--severity-medium`, `--severity-warning` |
| `high` | `#9a4a12` | `--severity-high` |
| `critical`, `danger` | `#9e1b14` | `--severity-critical`, `--severity-danger` |

Rules enforced by `apps/web/src/lib/palette.test.ts`:

- `MAP_COLORS.operational` is the brand role and never appears in
  `SEVERITY_COLORS`; tenant branding never changes severity colours.
- The runtime tenant accent is not passed into MapLibre styles: WebGL cannot
  read custom properties, so map colours are the plain hex values above.
- Support-point kinds map to brand/reference roles, never to severity colours.

## Live-map markers

The live map draws HTML markers rather than MapLibre layers, so its pins
consume the CSS tokens directly (`globals.css`, `.live-pin*`):

| Class | Meaning | Paint |
|---|---|---|
| `.live-pin-low`, `.live-pin-medium`, `.live-pin-high`, `.live-pin-critical` | Incident pin by severity | Dot from `--severity-low` … `--severity-critical` |
| `.live-pin-pulsing` + `.live-pin-ring` | Pulse ring for `critical` and `high` only | Ring border from `--severity-high`, `--severity-critical` for critical |
| `.live-pin-event` | Static event pin | Square dot from `--accent` |

The ring animation (`live-pin-pulse`, 1.8 s) is removed under
`prefers-reduced-motion: reduce`; the dot keeps its severity colour. Severity is
never carried by colour alone: the register beside the map repeats it as text.

## The preview wrapper

`previewStyle` (`apps/web/src/components/branding-preview.tsx`) redeclares the
whole alias block from the draft values on the preview section: the four
`--brand-*` properties plus `--accent`, `--accent-ink`, `--accent-hover`,
`--bg`, `--row-alt`, `--font-ui` and `--font-display`. It never writes to
`:root`, which would repaint the page. Incomplete draft hex values fall back to
the Civitas defaults instead of throwing.

## Adding a token

1. **Civitas-owned CSS token:** add it to `:root` in `globals.css` with a short
   comment, use it through components, and update this document. If it reaches
   a MapLibre style, add it to `palette.ts` and `palette.test.ts` in the same
   change.
2. **Tenant-editable brand token:** the four tokens are a curated allowlist,
   not a general mechanism. A new one must be added end to end: the contracts
   schema, type and defaults; the identity mapping plus a database `CHECK`
   constraint in a migration; the web `brandingStyle` and `previewStyle`
   property lists; the contrast pairs if it affects foreground/background
   readability; unit and integration tests for defaults, validation and tenant
   isolation; and this document. Arbitrary CSS properties, tenant CSS or font
   uploads are never accepted.
3. Run `npm run check` and, for UI changes, `npm run e2e -w @civitas/web`.
