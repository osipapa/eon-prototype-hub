// Dev preview only: a page written the way the live Safari color pages are
// (plain-text tokens in tables, slash names, var(), hex with opacity, and
// "ink 68%" style values), so token chips and swatches can be checked
// without signing in. Open ?design-preview=safari-color-sample.
export const SAFARI_COLOR_SAMPLE = {
  slug: "safari-color-sample", type: "reference", group_path: "Foundations", title: "Safari color (sample)",
  summary: "Preview of how Safari color tokens render.", status: "published", refs: [], sort_order: 99,
  version: 1, updated_at: "2026-12-08T12:00:00Z",
  body_md: `
In code, slashes become dashes: \`color/background/brand/bold/default\` is \`var(--color-background-brand-bold-default)\`.

Picks which ramps play \`brand\` and \`neutral\`. Don't pick primitives like \`pink-600\` directly.

## Brand · pink

| Step | Hex | Step | Hex |
| --- | --- | --- | --- |
| 100 | #FDF7FB | 800 | #B744A4 |
| 600 (core) | #EA73D3 | 1600 (ink) | #0B0D10 |

## Most-used roles

| Token | Light | Dark | Use for |
| --- | --- | --- | --- |
| color.text | #0B0D10 | #FBFBFA | Primary text |
| color.text.subtle | ink 68% | white 64% | Secondary text |
| color.border | #6B7280 20% | #A1A7B3 15% | Default hairline |
| color.border.brand / selected | #B744A4 | #EA73D3 | Brand and selected borders |
| color.background.brand.subtlest | pink 12% | pink 9% | Brand tint |

## Status

| Role | Text (light / dark) | Border (light / dark) | Background |
| --- | --- | --- | --- |
| Danger | #E31C29 / #FB4649 | #E31C29 / #FB4649 | red 700 at 12% / 9% |

## Design tokens

| Token | Light | Dark |
| --- | --- | --- |
| elevation.surface.raised | #FFFFFF | #151618 |
| chart.categorical.1 | #DF52C9 | #EA73D3 |
`.trim() + "\n",
};
