# Accessibility

This document records what the shipped interface does for accessibility. It is
not a certification. Automated axe scans and one keyboard walk run in the
Playwright suite; manual keyboard, zoom and screen-reader review is still
required. The design system behind these rules is documented in
[DESIGN.md](../../DESIGN.md).

## Automated scans

`apps/web/e2e/a11y.spec.ts` runs axe-core (`@axe-core/playwright`) against the
real local stack, tagged for WCAG 2.x A/AA, and fails on serious or critical
violations only:

```bash
npm run e2e -w @civitas/web -- e2e/a11y.spec.ts
```

Scanned surfaces: `/`, `/login`, `/` with the browser advertising Arabic, and,
signed in, `/workspace`, `/settings`, `/territorial` and `/platform`. The same
spec walks the `/workspace` tab order from the skip link: the first stop is the
skip link to `#main-content`, every masthead link is reachable, every stop has a
visible focus indicator, and the Margin Rail takes focus and hands it on again.

axe covers machine-checkable rules only. Findings below the serious impact
level are filtered out rather than asserted, and focus order, reduced motion,
touch-target sizing, zoom and screen-reader output still need human review.

## Contrast

Tenant colours are checked against three pairs before they can be saved:

| Pair | Foreground | Background | Minimum |
|---|---|---|---|
| Accent on white | Accent colour | `#ffffff` | 4.5:1 |
| Ink on surface | `#1a1713` | Surface tint | 4.5:1 |
| Accent on surface | Accent colour | Surface tint | 3:1 |

- The identity service rejects a failing combination with 400 and the measured
  ratio; the settings form disables **Save identity** while any pair fails or a
  colour is incomplete, and shows each ratio with a Pass/Fail label and a
  suggested passing shade.
- Pass/fail is decided on the unrounded ratio; only the display is rounded to
  two decimals.
- `--brand-accent-ink` is not chosen by the tenant: `readableInk` picks white or
  `#1a1713`, whichever contrasts more with the accent, so button labels remain
  readable.
- The three pairs cover button text on the accent, body ink on the surface and
  the accent against the surface. They are not a full-page audit; other
  accent-on-surface text is not separately measured.

## Focus visibility

- Global `:focus-visible` is a 3 px outline in `--brand-accent` with a 2 px
  offset, so keyboard focus is visible on links and buttons.
- Form fields use a 3 px `--brand-accent` outline with a 1 px offset and an
  accent border on focus.
- The validated pairs keep the ring visible where it is drawn: the accent must
  reach 3:1 against the surface and 4.5:1 against white.
- Buttons and form fields have a minimum height of 44 px; the language select
  is 40 px.

## Keyboard

- All branding controls are native `button`, `input`, `select` and
  `input[type=file]` elements; the file upload is triggered by a normal button.
- The colour pickers are labelled with `aria-label`; the hex inputs, font
  select, file input and alt text input are wrapped in labelled fields.
- The suggestion controls are real buttons labelled with the proposed colour
  (`Use #rrggbb`).
- The preview is a `role="region"` labelled by its heading. Its buttons are
  inert `type="button"` examples and its name field is `readOnly`; it exists to
  show the visual language, not to perform actions.
- Viewers get disabled controls plus the note that only tenant administrators
  can change the visual identity.

## Right-to-left

- `<html dir>` comes from the negotiated locale (`isRtlLocale`; Arabic, Hebrew
  and Persian are right-to-left), and `lang` carries the locale code.
- The shell, masthead, rail and locale bar use logical properties
  (`margin-inline-start`, `border-inline-start`, `inset-inline-start`,
  `padding-block`), so they mirror without a separate RTL stylesheet.
- The Arabic browser tests (`ar-AE`) assert `dir="rtl"`, right-to-left computed
  direction in the header and the preview, the translated navigation, and no
  horizontal overflow at 390×844. The a11y spec also scans the Arabic portal
  with axe.
- The portal visual matrix commits captures for `ar-AE`, `fa-IR` and `he-IL`,
  so the three right-to-left locales are compared pixel by pixel as well.

## Non-Latin scripts and type

- Every brand font stack includes the bundled Noto faces for Arabic, Hebrew,
  Devanagari and Thai, so changing the brand font cannot drop those scripts.
- CJK, Armenian and Georgian fall back to system Noto faces; Greek and Cyrillic
  are covered by `Noto Sans`/`Noto Serif`.
- Body text is 1.02 rem with 1.55 line height; headings use `text-wrap: balance`.
- Long tenant names wrap (`overflow-wrap: anywhere`) in the header.

## Logo and alternative text

- Logo alt text is mandatory at upload (1-160 characters) and is stored with
  the image.
- The header image uses the stored alt text, falling back to the tenant name
  when none is set; without a logo, or when the image fails to load, a
  `Civitas` wordmark is shown instead.
- The logo is displayed in a fixed 44×44 box with `object-fit: contain`.

## Forms, errors and announcements

- Error messages render as `<p class="alert" role="alert">`, so they are
  announced when they appear.
- Success messages are muted text without a live-region role.
- The contrast panel is a labelled region (`aria-labelledby`) containing a list
  of rows. Each row states the pair in words, shows the ratio and a textual
  Pass/Fail badge (never colour alone), and offers a suggestion button when one
  exists.
- An incomplete hex value produces one explanatory row and no contrast math.
- The save button is a native disabled button, so its state is exposed to
  assistive technology.

## Language

`<html lang>` is the negotiated locale. The English catalog is the source; 51
of the 53 catalogs are machine translations without native review yet. That
caveat is documented in [testing.md](../operations/testing.md) and
`apps/web/messages/README.md`.

## Verified by tests

The Playwright branding suite covers contrast gating and suggestions, invalid
input, the server-side rejection when the client gate is bypassed, logo alt
text in the header and preview, the read-only viewer form, mobile width
(390 px), and Arabic right-to-left rendering. Contrast math itself is covered by
unit tests in `@civitas/contracts`.

`apps/web/e2e/a11y.spec.ts` adds the axe scans and the keyboard walk described
above. The visual regression suite compares screenshots; it detects visual
change, not accessibility, and a passing baseline is not evidence that a page is
accessible.
