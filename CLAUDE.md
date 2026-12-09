# Vault — notes for AI assistants working in this repo

Read this first, then `DESIGN.md`, `PRODUCT.md`, then `docs/ROADMAP.md`.

## v3.1 (current): new direction
Moving from the gold card room to a dark, high-end, futuristic look. Step one is the home hero: `heroStill()` now renders `.halo-hero` (hairline grid, corner frame, light Inter copy bottom-left, outlined CTA bottom-right) and `js/halo.js` (ES module, Three.js 0.170 from jsDelivr via the importmap in index.html) draws a luminous man made of particles. The body is Blender Studio's realistic male base mesh (CC0), reshaped to an athletic build and posed in Blender (`blender/pose_man.py`, face ironed smooth) and sampled by `blender/export_points.py` into `assets/hero/figure.bin` (~1.5 MB: points inside the body + on the skin with normals); if that file fails to load, the older signed-distance-field body is used. On top: with GPU noise, dissolve/re-form, drifting particles, dust, orbital rings, an orbital structure around the figure (`buildOrbit`: slowly turning irregular geodesic cage with glowing nodes, an inner sphere of fine dots, a faint glass sphere, two tilted orbits with satellites, a tick dial and a dashed ring; lines fade on the far side), bloom and a film pass (per-frame grain, faint flicker, soft highlight roll-off). Tune live with `window.Halo.bloom` / `Halo.mats` or `window.HALO_TUNE` before load. Loading screen: `#boot` in index.html (inline CSS) + `js/boot.js` (canvas 2D, runs first): a sphere split by a glitching data spine (right half dark and cratered, left half breaking into drifting cells), data streaks, moons, orbit arcs, live clock + progress labels, the VAULT wordmark rising in letter by letter with a passing light band; it always plays in full (5.6s, progress on a smooth time curve; longer only if the hero figure (`halo-figure`) isn't ready), then closes into the spine; at the end of the curtain it fires `boot-done`. halo.js renders nothing while `window.__booting` so the two never compete for frames; the figure's entrance starts on `boot-done`. Frame stats: `window.__bootStats`. The Blender vault intro film is retired (`playIntro` returns early). The card-room look is tagged `v3.0.0-cardroom-blueprint`; the rest of the app still uses it until it's redesigned.

## v3.0
Gold "card room after midnight" look (see `DESIGN.md`). Real routes: `#/` home, `#/leagues` (My leagues), `#/leagues/new` (create flow), `#/leagues/<id>` (the table), `#/join/<CODE>` (invite). Legacy `#join=CODE`, `#league`, `#today`, `#prove`, `#settings` still work. Routing is `routeOf` / `applyRoute` / `go()` in app.js; page changes run through `Stage.transition` (View Transitions API).
New leagues are `rules = 2` (rules in `PRODUCT.md`, logic in `js/league.js` v3 section, tests in `tests/table.test.js`); old `rules = 1` leagues keep the v2 screens (`realLeague`, `realInvite`). `js/stage.js` holds the motion helpers (ambient background, page transitions, "dissolve and resolve" between create steps, staggered entrances), all off under reduced motion. The habit picker uses `Content.CATALOG` (15 categories, levels Light/Steady/Hard/Elite). v2 look is tagged `v2.0.0-blueprint`, v1.8.1 lives at `/v1/`.

The sections below describe the older versions and are kept for history.

## What this is (v1.0)
**Fantasy football for your habits.** League-first: friends start a league, vote on the loser's consequence in the lobby, split 10 chips a day across 1–3 habits, prove each habit daily (live photo challenge). Proved = chips safe, missed or voted fake = chips lost. Fewest chips at the end does the consequence (ties all do it; if everyone ties, nobody does). No real money, ever. Solo mode (Today tab, labelled Solo) is the original bet-on-yourself tracker in `settings.simple` mode: a miss just loses the stake. Nav is League / Solo / Settings. The old Vault, Ledger and Learn pages were removed from the app in v1.8 (rules still live in core.js; solo runs in `settings.simple`, so a miss just loses the chips). The bot demo is only reachable when the league server is down.

New users can take a 5-step setup flow (optional since v2.0) (`welcome()` in app.js: name → up to 3 goals → friends/solo/both → easy/steady/all in → personal plan). Answers live in `state.settings.profile` and drive `Content.suggestionsFor()` (league goal helper, solo bet prefill, consequence tier). It opens only when asked (`ui.setupOpen`: the form link or Settings → Redo setup). Invite links: `#join=CODE` skips setup and the film and opens `realInvite()` (league name + host via the public `preview_league` RPC, then one form: name + habits → guest sign-in + join). Logged-out visitors who skipped setup see `liveDemo()` under the hero (people who answered setup go straight to the form, with their name and intensity folded into one-line `details.known` rows) (the real league screen filled with a sample league, The Grind House; proof photos in `assets/demo/` are Unsplash, credited in the footer), then start a league from one combined form (`createCard`: name, league name, habits prefilled from the setup plan, season, vibe). Then the cinematic intro (`playIntro()`, Blender video in `assets/hero/`, once per browser session) plays and fades into the League home, which always starts with the still hero (`heroStill()`, the video's last frame) — signed-in users see their leagues below it. Returning users get intro → hero on open.

### Original concept
A bet-on-yourself accountability web app. Set a goal, stake credits, prove it
before the deadline, keep the credits. Miss it and the stake is **locked in a
Vault, not lost**: three chances to earn it back with a measurably harder
challenge; after 30 days it decays to a destination the user chose. **We never
keep forfeited money.** Phase 0 (current) is play credits only, no backend.

The original build prompt with competitor research is `docs/BET_ON_YOURSELF_PROMPT.md`.

## Live site
https://artemiojarredmartin-ship-it.github.io/vault/ (GitHub Pages from `main`; pushing to main deploys). `#prove` is the one-tap proof page used by the phone lock-screen shortcut.

## Commands
```bash
npm test                        # node --test, covers js/core.js
python3 -m http.server 8765     # serve; open http://localhost:8765
```
No build step. No dependencies. Plain HTML/CSS/JS, ES2020, no modules in the
browser (scripts attach globals: Core, Storage, Camera, Feedback, Content).

## Architecture
| File | Role |
|---|---|
| `js/core.js` | **All rules.** Pure functions over a plain state object. Every time-based function takes `now` (ms). Works in node and browser. If you change a rule, change it here and add a test. |
| `js/app.js` | UI. One `state`, `render()` rebuilds the active tab from scratch; event delegation on `document`. Sheets (prove / earn-it-back) render into `#sheet-root`. Countdowns update via `data-countdown` without re-rendering. |
| `js/storage.js` | localStorage key `vault.v1`; IndexedDB `vault-media` for proof photos. Import refuses files that fail `Core.checkInvariants`. |
| `js/camera.js` | `getUserMedia` capture, stamps proof code + time, downscales to ≤640px JPEG. |
| `js/feedback.js` | Gibb supportive-vs-defensive language helper (from the Checkpoint prototype). Not wired into the Vault UI yet; intended for partner messages in Phase 1. |
| `js/content.js` | Learn content, prompts, decay destinations. |
| `js/league.js` | League demo rules (fantasy-style habit league vs 5 bot friends): round-robin matchups, scoring (+10 proof, +2/day streak capped at +10, −5 miss, −20 voted fake), sus votes, punishment tiers + vetted custom ones, finale + one veto. Pure, takes `rand`. Stored under localStorage `vault.league.demo.v1`; never touches credits. UI lives in app.js (`league()`). Tests in `tests/league.test.js`. |
| `js/cloud.js` | Real leagues via Supabase (project `yqkzpiobjjvgxakggjee`). Guest (anonymous) sign-in + name, create/join by invite code (`#join=CODE`), proofs with photos (private `proofs` bucket), sus votes, reactions, chat, punishment votes, realtime feed. The publishable key in this file is public by design; Row Level Security in `supabase/leagues.sql` does the protecting. `League.fromCloud` turns rows into scores (misses are derived, no cron). |
| `supabase/leagues.sql` | Database schema + RLS + RPCs (create/join/start league, set_result/use_veto/mark_served). Helpers live in the `private` schema. Apply changes through the Supabase connector, then copy them here. |
| `sw.js` + `manifest.webmanifest` | Installable app + offline. Network-first service worker; bump `VERSION` there together with the `?v=` tags in index.html. Manifest shortcut "Prove it now" → `#prove`. |
| `tests/core.test.js` | 22 tests incl. a 300-step random fuzz on the money invariant. |

## Invariants (tests assert these; keep them true)
- `wallet + atStake + inVault + decayed == granted` at all times (`Core.checkInvariants`).
- A redemption must be harder on ≥1 dimension (`Core.harderBy`): amount ≥1.5×, window ≤50%, or stricter proof.
- `chancesLeft` never negative; decayed entries can't be redeemed; full redemption success costs no chance.
- `Core.tick` is idempotent.
- Grace: 1 token per 3 consecutive wins, max 3 held; `extendBet` adds 24h once per bet and costs a token.
- Live challenges: photo proof starts with `Core.drawChallenge` (random text from `Content.pickChallenge`, matched to the bet title's category). The photo's `shotAt` must fall inside the 2-minute window (`RULES.CHALLENGE_WINDOW_MS`). Redrawing restarts the window; reopening the sheet keeps the live one (no rerolling for an easy one). Core only checks the window when a challenge exists; the UI always draws one first.
- Leagues: voiding a proof by sus vote needs a majority of the other players AND at least 2 votes (so a 2-player league can't be griefed). Odd player counts: the bye player plays the week's average.
- Rank (`Core.rank`) is cosmetic only: points = bets won + entries fully earned back. It never touches credits.

## Conventions
- Rules in `core.js`, never in `app.js`. UI calls Core and shows the thrown message as a toast (`tryRun`).
- `now()` in app.js includes `settings.clockOffset` (the Settings "time machine"). Never call `Date.now()` directly in Core.
- Escape all user text with `esc()` before putting it in HTML.
- Look: v3.0 card room, see `DESIGN.md`. (Older v2.0 notes: one token set in `css/style.css`, Archivo only (125% wide for headings/numbers, 100% for text), colour only for meaning (safe/last/soon). First visit is no longer gated by setup: logged-out visitors see hero → sample league → season strip → create form with a live league ticket; the 5 setup questions open from "Answer 5 quick questions" in the form or Settings (`ui.setupOpen`). The v1.8.1 look is frozen at `/v1/` (tag `v1.8.1-blueprint`). No eyebrow labels above headings, no glass icon cards, no emoji as icons, one entrance animation on the hero. `?dev` in the URL shows the testing tools (sample data, time machine). Older notes: Three.js hero (`js/hero3d.js`: vault dial + chips, studio light; open with `?tweak` for sliders, paste copied settings into DEFAULTS; pure-CSS chips in `heroHtml()` are the fallback). Classy, never flashy: no odds or jackpots (the v3 matchup slot reel is allowed), and copy stays honest (play credits, we never keep money). Bump the `?v=` tags in index.html when CSS/JS change.
- Mobile-first; test at 375px. Dark mode via `prefers-color-scheme`.
- Keep it dependency-free until Phase 1 (Supabase) actually needs otherwise.

## Decisions already made (don't relitigate)
Play money first. We never keep forfeits. Proof tiers gate stake size. Vanilla
JS until Phase 1. Camera-only proof (no gallery uploads); the "camera
unavailable → self-attest" fallback is Phase 0 only and is flagged in the ledger.

## Manual testing recipe
Settings → Load sample data → Today. Place a bet with a "+1 hour" deadline, then
Settings → Time machine → +6 hours to watch it lock; Vault → Earn it back; Time
machine → +31 days to watch decay. Ledger should always say **Balanced**.

Wordmark (v3.4): an original wide geometric VAULT drawn as SVG (Λ without a crossbar, inspired by but not copied from the Astra font); inline in index.html for the loading screen (`.bt-mark`) and the header (`.brand-mark-wm`).
Type (v3.4.1): Michroma (free, wide geometric, close to Astra) via `--display` and `--mono` for headings, nav, buttons, numbers and codes (uppercase for nav/buttons/hero title); Montserrat via `--font` for reading text. `font-synthesis: none` because Michroma has one weight.

Scroll story (v3.5): on the logged-out home (`home()` / `realSignup()`, via `heroStill({ story: true })`) the hero sits sticky inside `.halo-scroll` (n × 100svh). `js/story.js` measures scroll and sets `data-ch` + `window.__storyP`; `halo.js` eases the camera toward the shot for that position (`SHOTS.wide` / `SHOTS.tall`: zoom, focus height, screen position, figure turn, brightness; the head ring is kept behind the head and facing the camera). Chapters (`STORY` in app.js): hero → the league → the proof (close-up) → the chips → the stakes with the Start button. Text sits opposite the figure; CSS reveals each chapter line by line. In the last chapter the figure blends into a second pose made in Blender: `blender/rigpose.py` holds both poses (`STAND`, `OFFER`: floating, right arm reaching toward the Start button palm up, left arm loose at his side, legs trailing); `export_points.py` writes `assets/hero/figure_offer.bin` ('HOFR', then int16 xyz + int8 normal per point, same order as figure.bin) and halo.js mixes `position` → `aPos2` by `uReach`. Check a pose with `Blender -b man_posed.blend --python preview_pose.py -- OFFER <dir>` (front, 3/4, side and a hand close-up). The camera never lets the head go under the header (`hdrK` clamp in `place()`). Signed-in pages keep the single still hero.

Create page (v3.7): `#/leagues/new` is drawn as a cross-section like a scientific poster. `js/stack.js` (ES module, Three.js) renders a tall wireframe box with one undulating wire plane per create step (Title, Campaign, Commitment, Stakes, Habits; colours turn deeper red and the planes churn harder with `Stack.severity()` = how harsh the chosen habit levels are; cream lines that run red where a plane sags), falling streaks, and per-plane peaks (`Stack.text(i, str)` from `stackTexts()` in app.js: each plane's peak positions are fixed per plane, every 3 characters of that step's answer raise one more, heights come from the characters, live while typing) and a fine grid on the walls. The lit plane is the current step; finished ones settle, later ones wait dim. Every frame it also positions the HTML: `.stk-lab` labels at each plane's corner (every step reached so far is a `cf-edit` button, back or forward, tracked by `cf.reached`, `data-sum` keeps the dissolve-and-resolve target) and the `.stk-lead` leader line from the lit plane to the form box `.stk-panel`. App calls `Stack.attach(.stk-stage)` + `Stack.step(n)` in afterRender. The home "Start a league" button grows into the page (`growInto()` in app.js: a black cover expands from the button's outline, the page swaps underneath without a view transition, then the cover lifts while `Stack.replay()` drops the planes in). Create-page colors are scoped by overriding the gold tokens inside `.stk`. Opening sequence (v3.7.6): a flat square fades in, the box rises out of it (`shell` group scaled in y), one seed dot per plane appears top to bottom (`seedDots`, `T_DOT`/`T_GAP`), then all planes open out of their dots at once (`T_OPEN`); the leader line is a stream of soft drifting points on a 2D canvas (`.stk-dust`, `dust()` in stack.js) that draws out after. Box is 6 × 9 × 6 with a fine wall grid. Page background is layered gradients + drafting grid + sheen + grain (`.stk-bg`); the ember glow follows habit severity (`--sev`). Stakes rows each get their own Finalize (`cf-stake-done`) that folds them into a one-line summary (`c.sdone`).

Loading screen (v3.7.7): the top-right label shows today's date (weekday, day month, year); spine blocks and data streaks stay above 78–80% of the height so the tagline and progress label at the bottom are never covered.

v3.7.8: page changes use `Stage.pixelSwap` (fine pixels settle over the screen, page swaps under them, then they clear top to bottom behind a soft scan line; `opts.from` spreads the cover from a point, used by the Start button); the loading screen exits the same way (`dissolve()` in boot.js). Peaks: one main + up to two flanking per layer, each layer's at its own fifth of a turn, lit as solids (slope-based shading), heights scale with habit severity. The leader is a fine still line again. Copy: no casino words in the UI (table → campaign, chips → credits); the credit icon is a hex cell (`chipIco`). Internal names (`chips`, `chipIco`, CSS `chip-*`) are unchanged.

Type (v3.7.9): every word uses **Vault Sans**, our own all-caps face drawn in the same language as the VAULT wordmark (single quadratic corners, Λ without a crossbar, flat cuts). `tools/make_font.py` builds `assets/fonts/vault-sans-{300,400,700}.woff2` (needs `pip3 install --user fonttools skia-pathops brotli`); lowercase maps to the capitals so no `text-transform` is needed. `--font`, `--display` and `--mono` all point at it; Michroma stays loaded only as the fallback for characters it doesn't have (& @ $ accents). Preview every glyph at `tools/specimen.html`. Bump the fonts' `?v=` (style.css, index.html preloads, sw.js) when you rebuild them.

v3.8 (brand, box, flow):
- **Brand:** new mark = a hexagon box with three stacked layer lines, the bottom one red (`BRAND_MARK` in app.js, inline in index.html header, `icons/icon.svg` + PNGs rendered with `qlmanage`). On the home hero the lockup (mark + VAULT wordmark with a soft glow, `.halo-mark`) replaces "AJM Studios 2026" top right; the header brand is hidden until you scroll. The name VAULT is not cleared as a trademark (crowded: a "VAULT" filing exists for a bet-tracking app, and "The Black Vault" is taken) — owner to decide.
- **Home scroll:** `js/story.js` moves exactly one chapter per wheel flick / swipe / arrow key and ignores the rest of a flick's momentum; past the last chapter scrolling is normal. Figure fill 0.82.
- **Rendering:** `render()` patches the DOM in place on the same page (`morph()`), so clicks don't reload sections or replay entrances. `[data-keep]` = leave the node alone (WebGL stages, the leader SVG, the create-page background); `[data-keep-style]` = keep JS-written inline style (stack labels).
- **Create box (`js/stack.js`):** 6 × 11 × 6, one crisp outer frame, inner rounded-corner mesh (subtle). Each layer = top surface + hanging ridged underside (`belly()`, deeper lower down and with intensity), red gathers at the lowest points. Opening: box rises, then layers open one at a time top to bottom (`T_LAYER`, `T_STEP`); no seed dots. Motion runs on an accumulated phase `ph` so severity changes never jolt it. `Stack.levels([...])` (from `cfLevels()` in app.js) sets each layer's intensity: title length, campaign length (log of days), habit count, stakes tier, habit levels; it drives peak height and redness.
- **Create flow:** answers glide to their layer label (`Stage.glide`). Steps 1–4 say Next; the last says Finalize, which preloads the new league then lands in it behind the brand veil. Stakes: plain-language tiers, tap-to-fill ideas, free text, an agreement checkbox (`c.terms`) required when there are stakes. Habits: compact grid incl. Calisthenics and "Your own" (custom habit graded by `Content.gradeHabit`, a first-pass heuristic to replace with a smarter grader later).
- **Transitions:** `Stage.transition(fn, { brand })` = a short dark veil; `brand: true` shows the logo with a drawing line (Start a league, landing in a new league).
- Starting credits 10,000 (`RULES.STARTING_CREDITS`; older saves get topped up once). Footer removed; credits live in Settings → About. `?noboot` skips the loading screen for testing.
