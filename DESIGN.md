# Design — Vault v2 "Instrument"

Recorded from the shipped v2.0.0 build (`css/style.css`). The previous look (v1.8.1) is frozen at `/v1/` and tagged `v1.8.1-blueprint`; see `v1/README.md` to restore it.

## The world
A machined titanium instrument that keeps a league's score. Matte black ground, brushed-metal controls, engraved wide type, real proof photos. The Blender intro film and its last frame are the one big moment; everything after it is quiet.

## Colour (tokens in `:root`, never raw hex elsewhere)
| Token | Use |
|---|---|
| `--ink-0..3` | page, panel, raised/input, hover |
| `--line`, `--line-2`, `--line-3` | hairlines, control borders, hover borders |
| `--text`, `--text-2`, `--text-3` | primary, secondary (8.6:1), tertiary (5.3:1) |
| `--metal-hi/--metal/--metal-lo`, `--metal-ink` | primary buttons, ticket, active marks only |
| `--safe` | proved / chips safe |
| `--last` | last place, missed, sus, danger |
| `--soon` | deadline getting close |

Colour carries meaning only. No gold, no felt green, no violet.

## Type
One family, Archivo, two widths. Headings, numbers and the brand at `font-stretch: 125%`; body at 100%. Mono only for invite codes, proof stamps and the challenge timer. Sizes: `--t-xs` .78, `--t-sm` .875, `--t-base` 1, `--t-md` 1.125, `--t-lg` 1.5rem, `--t-xl` and `--t-2xl` clamp for page and hero titles. Sentence case everywhere; no uppercase labels.

## Shape and depth
Radii: `--r-sm` 8px (controls, tags), `--r` 14px (panels), `--r-full` (only round things: avatars, chips, wallet). Shadows: `--sh-1` (panels that sit on the page), `--sh-2` (sheets, toasts, the ticket).

## Layout
One container: `--wrap` 1120px with `--gutter`. `--edge` puts the hero copy on the same left line as the logo and every section. Logged-out home: hero → sample league (`.show`, sticky copy beside the app frame) → "How a season goes" (`.season`, four beats) → start form beside its live league ticket (`.create` / `.ticket`). Sections are `.land` with a hairline between them.

## Components worth knowing
- **League ticket** (`ticketHtml()` / `updateTicket()`): a metal card that redraws from the create form as you type; it is what friends see.
- **Scoreline** (Solo): two big engraved numbers (chips, on the line) with the stats as a quiet definition list and the rank bar under them. Replaces the old stat tiles.
- **Stake chips** (`.chip-btn`): struck metal coins in four greys; lift on hover, press down on click.
- **Tags** (`.idea`, `.quick button`, `.pill`): square-cornered (8px), not pills.
- Nav icons are custom line icons at 1.6 stroke: standings (League), a chip (Solo), sliders (Settings).

## Motion
`--ease` cubic-bezier(.23,1,.32,1) for everything; never ease-in. Press 120ms with `scale(.97)`, UI state 200ms, sheets and toasts 320ms. The film and the hero entrance are the only long moments. `prefers-reduced-motion` turns all of it off.

## Don'ts
No eyebrow labels above headings, no glass, no emoji as icons, no pulsing decoration, no stripe textures, no casino imagery (odds, jackpots, slots), no invented users, testimonials or numbers.
