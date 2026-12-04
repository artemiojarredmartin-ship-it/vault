# Design — Vault v3 "Card room after midnight"

Recorded from the shipped v3.0.0 build (`css/style.css`, `js/stage.js`). Earlier looks: v2 "Instrument" is tagged `v2.0.0-blueprint`; v1.8.1 is frozen at `/v1/` (tag `v1.8.1-blueprint`).

## The world
A private card room late at night: near-black lacquer, a pool of green felt under the table, brass and gold edges, ivory type. Quiet and expensive, never loud. The Blender intro film and its last frame still open the app.

## Colour (tokens in `:root`)
| Token | Value | Use |
|---|---|---|
| `--ink-0..3` | #0a0a0c, #121216, #1a1a20, #23232b | page, panels, raised, hover |
| `--line`, `--line-2`, `--line-3` | ivory/gold at 8–15% | hairlines, borders, hover borders |
| `--text`, `--text-2`, `--text-3` | #ede6d6, #b9b1a0, #8a8578 | ivory, secondary, muted |
| `--metal-hi`, `--metal`, `--metal-lo`, `--metal-ink` | #e8cc7a, #c9a24b, #9a7a33, #1b1407 | gold: primary buttons, active marks, numbers that matter |
| `--felt` | #0f3d2e | felt panels (matchup, invite, finale) and the room's ambient light |
| `--last`, `--last-deep` | #e0675c, #7a1c1c | punishment, missed, rigged, short stack |
| `--safe`, `--soon` | | proved, deadline close |

No purple gradients, no glass.

## Type
Cormorant Garamond (`--display`) for headings, the brand, big numbers and names; Inter (`--font`) for UI and body. Numbers use tabular figures (`.num`). Small uppercase gold labels (`.kicker`) are for section labels inside panels only, never as an eyebrow above a page title.

## Surfaces
- `Stage.ambient(variant)`: a fixed layer behind everything with a slow warm light, film grain and vignette. Variants: `room` (default), `felt` (league page), `chips` (create flow), `lounge`.
- `.panel`: lacquered card (gradient, hairline border, soft shadow). `.felt-panel` adds the green felt.
- Gold buttons (`.primary`) lift 1–2px with a gold glow on hover and sink on press; `.gilt` sweeps light across once on arrival and again on hover (never loops).
- Avatars (`.gava`) are monograms with a gold ring; seat colours come from join order (`SEAT_COLORS` in league.js).

## Motion
Easing `cubic-bezier(.22,1,.36,1)` (`--ease`), 220–720ms.
- Page changes: View Transitions blur-and-fade (`Stage.transition`).
- Create flow: each answer dissolves (letters scatter and blur) and resolves into the summary stack top-left with a FLIP (`Stage.resolve`).
- Habit tiles and lists enter staggered (`data-stagger`).
- Matchup: a slot reel spins once a day (2.2s), then a gold flash locks the pair; "Replay" spins it again.
- `prefers-reduced-motion`: everything above becomes a plain fade or nothing.

## Layout
Hero: copy on the left edge, the film in its own 16:9 box on the right sized so the two never overlap (stacks below 1100px). Create flow: summary stack left, one question centred (stack collapses into a compact row on phones). League page order: Today's matchup → Standings → The lounge.

## Don'ts
No eyebrow labels above page titles, no glass, no emoji as icons (emoji only as chat reactions), no looping decoration, no side-stripe borders, no invented users or numbers, no odds or jackpots.
