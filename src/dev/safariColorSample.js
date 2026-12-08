// Dev preview only: the live Safari Color page (Eon Design → Foundations →
// Color, as of 2026-12-08), so token chips, swatches, and color cards can be
// checked without signing in. Open ?design-preview=safari-color-sample.
export const SAFARI_COLOR_SAMPLE = {
  slug: "safari-color-sample", type: "reference", group_path: "Foundations", title: "Safari color (sample)",
  summary: "Safari pairs a pink brand with near-black ink, in three layers (primitives, theme, global roles), each role with a Light and a Dark value.",
  status: "published", refs: [], sort_order: 99, version: 1, updated_at: "2026-12-08T12:00:00Z",
  body_md: `
Safari pairs a pink brand with near-black ink. Primary actions are ink in light mode; pink carries brand, selection, and accents. Reach for a color role, not a raw hex.

All values come from the Safari Figma variables (Safari · Primitives, Safari · Theme, Safari · Global).

## How color is set up

Color comes in three layers. You design and build with the third.

| Layer | Collection | What it holds |
| --- | --- | --- |
| Primitives | Safari · Primitives | Raw ramps: neutral, pink, teal, red, orange, yellow, green, blue, purple, stone, mauve. Never change with theme or mode. |
| Theme | Safari · Theme | Picks which ramps play \`brand\` and \`neutral\`. |
| Global | Safari · Global | Roles like text, border, background, with a Light and a Dark value. |

In code, slashes become dashes: \`color/background/brand/bold/default\` is \`var(--color-background-brand-bold-default)\`.

## Brand · pink

Pink is Eon's signature. Use it for accents, selection, and brand moments.

| Step | Hex | Step | Hex |
| --- | --- | --- | --- |
| 100 | #FDF7FB | 800 | #B744A4 |
| 200 | #FBEBF6 | 900 | #9D3D8D |
| 300 | #F5D2EC | 1000 | #803272 |
| 400 | #F2BFE5 | 1100 | #6A285F |
| 500 | #F2A4DB | 1200 | #491941 |
| 600 (core) | #EA73D3 | 1300 | #381232 |
| 700 | #DF52C9 | 1400 | #290A23 |

## Neutral

Cool gray from white (0) to near-black (1700). It carries text, icons, surfaces, borders, and the ink primary action.

| Step | Hex | Step | Hex |
| --- | --- | --- | --- |
| 0 | #FFFFFF | 900 | #6B7280 |
| 100 | #FBFBFA | 1000 | #5B6170 |
| 200 | #F3F3F3 | 1100 | #3D424B |
| 300 | #E9E9E9 | 1200 | #2A2E35 |
| 400 | #E2E2E2 | 1300 | #232426 |
| 500 | #C9CED6 | 1400 | #1C1D1F |
| 600 | #A1A7B3 | 1500 | #151618 |
| 700 | #8B919D | 1600 (ink) | #0B0D10 |
| 800 | #7B818E | 1700 | #080808 |

## Most-used roles

| Token | Light | Dark | Use for |
| --- | --- | --- | --- |
| color.text | #0B0D10 | #FBFBFA | Primary text |
| color.text.subtle | ink 68% | white 64% | Secondary text |
| color.text.subtlest | ink 60% | white 56% | Meta, placeholders |
| color.text.brand | #DF52C9 | #EA73D3 | Brand text and icons |
| color.text.link | #0052CA | #8FBEFF | Links |
| color.border | #6B7280 20% | #A1A7B3 15% | Default hairline |
| color.border.brand / selected | #B744A4 | #EA73D3 | Brand and selected borders |
| color.border.focused | #0B0D10 | #FBFBFA | Focus ring |
| color.background.neutral.bold | #0B0D10 | #FBFBFA | Ink primary fill |
| color.background.brand.bold | #9D3D8D | #F5D2EC | Bold brand fill |
| color.background.brand.subtlest | pink 12% | pink 9% | Brand tint |

Subtle text and borders are neutral at reduced opacity, so they sit well on any surface.

## Status

| Role | Text (light / dark) | Border (light / dark) | Background |
| --- | --- | --- | --- |
| Danger | #E31C29 / #FB4649 | #E31C29 / #FB4649 | red 700 at 12% / 9% |
| Warning | #C56800 / #F69800 | #DE7F00 / #F69800 | yellow 600 at 12% / 9% |
| Success | #17963D / #40C65A | #17963D / #40C65A | green 700 / 600 at 12% / 9% |
| Information | #1268E9 / #62A2FF | #1268E9 / #62A2FF | blue 700 / 600 at 12% / 9% |
`.trim() + "\n",
};
