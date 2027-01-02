# Civitas Design System: the Civic Record

<!-- impeccable:design-map -->
Components (17): Actions, Forms, Maps, Motion, CivicShell, CivicMasthead, CivicNav` (client), CivicMarginRail, CivicSectionHeader, CivicSummaryStrip, CivicRecordList` + `CivicRecordRow, CivicRecordDetail, CivicStatusStamp, CivicMetadata, CivicTimeline, CivicDataTable, CivicEmptyState
Map: apps/web/src/app/globals.css
Map: apps/web/src/components/civic/
Map: apps/web/src/lib/branding.ts
Map: apps/web/src/lib/palette.ts
Map: apps/web/src/app/layout.tsx
Map: apps/web/messages/README.md
Map: apps/web/src/lib/civic-status.ts
Map: apps/web/src/lib/navigation.ts
Full: .impeccable/design-full.md (read a section when you need its detail)

## Colors

Warm paper (`--bg` from tenant `--brand-surface`), ink text, one tenant
accent (`--brand-accent`); severity hues `--danger/--warn/--ok` are
platform-owned and never branded. Dark scheme derives surfaces/ink from the
tenant surface under `prefers-color-scheme: dark`. Full tokens: see Tokens in
the full document.

## Typography

Serif display (`--font-display`, Source Serif) for headings; tenant UI sans
(`--font-ui`, Hyperlegible default) for running text. Fluid `clamp()` scale
`--text-xs`…`--text-3xl`, measure `68ch`. Full rules: Typography and script
coverage in the full document.

## Components

Civic primitives in `apps/web/src/components/civic/` (shell, masthead, nav,
record list/detail, stamps, tables, empty states) over shared tokens;
domain boards are client components on the same vocabulary. Cards use
`--radius-lg` + layered shadow; actions `.button`/`.button-secondary`;
forms `.form`/`.field`/`.inline-form` with explicit degraded states, never
silent empty lists. Full inventory: Component architecture in the full
document.
