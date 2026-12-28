# Mobile fix plan (branch `mobile-fixes`)

Written before any code was changed. Base: `main` at v3.58 (`ae7d84d`).
Measured in Chrome with phone emulation at 360x740, 390x844 and 430x932 (screen density 3), and desktop 1440x900 (density 2).
"css" is the size on the page, "back" is the number of pixels really drawn.

## Who owns what (proof)

| Animation | Module | Element | Evidence |
|---|---|---|---|
| Solo hourglass | `js/glass.js` | `canvas.gl-canvas` in `.sl .stg-stage` | `attachGlass()` in `js/app.js` calls `VaultGlass.attach` |
| Campaigns circle | `fitFlow()` / `fitFlowPhone()` in `js/app.js` | `video.lgx-vid` (`assets/bg/flow.mp4`, 1920x1200) | the only moving element in `.lgx`; it is a film, not a canvas |
| Campaign peaks | `js/ridge.js` | canvas in `.rd-stage`, `.rd-tstage` | `attachRidges()` |
| Avatar | `js/avatar.js` | `canvas.av-canvas` in `.av-stage` | `attachAvatar()` |
| Home figure | `js/halo.js` | `canvas.halo-canvas` | `Halo.attach` |
| Settings lock | `js/lock.js` | `canvas.lk-canvas` in `.st .stg-stage` | `attachLock()` |

## 1. Solo animation is cut off

- **Symptom:** the hourglass stops at a hard straight line part way down.
- **Repro:** open Solo on any phone size. At 390: the canvas covers y 65 to 699, the box the hourglass is fitted into covers y 496 to 834. The bottom 135px has no canvas behind it.
- **Root cause:** v3.42 moved the goal cards above the hourglass on phones (`css/style.css`, `.sl > .stg-mid { order: 3 }`), but the canvas stayed at the top with a fixed height (`.stg-stage { height: calc(58svh + 9rem) }`). `size()` in `js/glass.js` aims the camera at the frame, which is now mostly outside the canvas. The more text above it, the more is lost, so live goals make it worse.
- **Second cause (flicker):** `size()` calls `renderer.setSize` on every `resize` event. That wipes the canvas even when nothing changed size. Measured: 10 resize events, 10 wipes. iPhones fire these while the address bar slides.
- **Options:** (a) make the canvas as tall as the page: works, but draws up to 3x the pixels for nothing; (b) a bigger fixed height: breaks again when the text changes; (c) put the canvas inside the frame on phones, so they cannot drift apart.
- **Choice:** (c), plus skip `setSize` when the size is the same and redraw in the same step when it is not.
- **Risk:** the page redraw (`morph`) could remove a canvas living in `.stg-frame`. The frame gets `data-keep`. Rotating past 760px has to move the canvas back.
- **Verify:** canvas box contains the frame box at all sizes, after leaving and returning, after rotation, and with four live goals. Wipes from 10 idle resize events: 0.

## 2. Campaigns circle is cut off

- **Symptom:** the ring runs off both sides of the phone.
- **Repro:** open Campaigns on a phone. At 390 the film is 1526px wide, so the ring is about 630px across on a 390px screen.
- **Root cause:** `fitFlowPhone()` makes the ring big enough to surround the whole list (`need / r`) and also makes the film cover the full page height. A tall list on a narrow screen always needs a ring wider than the screen. The film is also stretched: 1526px at density 3 needs 4578 pixels, the file has 1920 (2.4x enlarged, so it looks soft).
- **Options:** (a) shrink the list until it fits: unreadable; (b) render a new tall film: heavy download, and the list still cannot fit; (c) give the ring its own place at the top holding the title, the count and "Start a campaign", with the list below it.
- **Choice:** (c). The ring becomes screen width minus margins, so it is always whole. The film shrinks to about 880px wide, which also makes it sharper (1.4x instead of 2.4x at density 3).
- **Risk:** the campaign list starts lower. At 360x740 the first campaign must still be visible above the tab bar. "Start a campaign" is seen first but stays last in reading order for screen readers.
- **Verify:** ring edges inside the screen with at least 10px spare, ring bottom above the tab bar, 0, 1, 3 and 6 campaigns. Desktop pictures unchanged.

## 3. In-campaign page shows everything at once

- **Symptom:** 3047px of scrolling in the lobby and 3498px in a live campaign at 390 (about four screens).
- **Root cause:** `leagueScreen()` was designed as a desktop poster. On phones the same sections stack with no folding.
- **Options:** bottom sheets hide the page behind them and only show one thing; accordions keep the order and the overview, and more than one can be open.
- **Choice:** accordions, phones only (760px and under). Desktop HTML stays exactly the same. Which sections are open is kept per campaign in `localStorage`, so redraws, live updates and reloads keep it. Rules live in a small testable file, `js/folds.js`.
- **Defaults:** lobby opens "Getting started". A live campaign opens "Your matchup"; the "today" bar with its button is never folded.
- **Badges:** lobby: steps done, players in, pairs. Live: habits done, credits, pairs, proofs, best streak, posts.
- **Risk:** the walkthrough points at things that can be folded: it opens a section for its stop and closes it again after. The credits chart measures itself while folded: it must redraw when opened. The Start button is inside "Invite your friends": the current step in "Getting started" gets a button that opens it.
- **Verify:** open state survives a redraw and a simulated live update; keyboard works; every action present before is still reachable; tap targets 44px or more.

## 4. Setup never asks for the avatar's body

- **Symptom:** you can reach the avatar page without choosing male or female. It silently shows male.
- **Root cause:** `welcome()` has five steps (name, goals, mode, level, plan) and none ask. `avatarView()` and `attachAvatar()` use `st.sex || 'male'`, which hides the missing answer. Invited friends skip setup completely (`needsSetup()`), so a new setup step alone is not enough.
- **Choice:** a new step before the plan, with a live preview, plus a gate on the avatar page for anyone who arrives with it unset (invited friends, "Skip setup", old accounts). Order and validation live in `js/setup.js` so they can be tested. The male/female choice is the only avatar setting that exists in the code.
- **Existing users:** anyone with a saved choice never sees it again. Anyone who never chose is asked once, on the avatar page only.
- **Risk:** private browsing cannot save; the choice is also kept in memory so nobody loops on the gate.
- **Verify:** tests for order, back, validation and existing users, plus a click-through.

## 5. Fuzzy avatar and animations

- **Symptom:** soft, blurry lines on phones.
- **Root cause:** too few pixels, then enlarged by the phone. At density 3: avatar `css 390x388, back 585x582` (1.5x), home figure 1.6x, peaks, lock and hourglass 2x. `js/avatar.js` line 200 caps phones at 1.5 (added in v3.45 for speed) and has `antialias: false`, so its thin lines are also jagged.
- **Options:** always draw at full density (slowest phones may stutter), or draw at full density and step down only if the phone is slow.
- **Choice:** the second. One shared helper in `js/stage.js`. The avatar also gets real edge smoothing (4 samples). The glow is drawn at the old size, since glow is soft anyway: that keeps its look and saves most of the cost.
- **Risk:** lines are one drawn pixel wide, so at 3x they get thinner and dimmer. Brightness is raised to match.
- **Verify:** backing size equals css size x density (up to 3), close-up before and after, frame times.

## 6. Settings lock is too small

- **Symptom:** the lock is a small object in a lot of black.
- **Repro:** at 390 the whole path of the lock is 190x190px, less than half the screen width.
- **Root cause:** `.st .stg-frame { height: 26svh }` (v3.43). The lock is about as tall as it is wide, so the 219px high box limits it, not the width.
- **Choice:** a box about as tall as the phone is wide, capped so the first setting still shows, and the same canvas-in-frame approach as problem 1. The model is the same file as desktop, so no detail is lost; full density comes from problem 5.
- **Verify:** the lock's full path (`VaultLock._sweep()`) stays inside the canvas and above the tab bar, and fills most of the width at all sizes.

## Order

1 and 6 share the canvas-in-frame change, but each keeps its own commit. Order: 1, 2, 3, 4, 5, 6. Version bump last.

## Assumptions

- "Phone" means 760px wide or less, the size the page already switches at.
- "Avatar settings" means the male/female choice: no other avatar setting exists.
- The brief lists Invite and Getting Started (lobby) with Matchups (live). They never appear together, so both screens are folded.
- Rotating a phone to landscape goes over 760px and gets the desktop layout, as it does today.

## Results (v3.59)

| # | Confirmed cause | Commit |
|---|---|---|
| 1 Solo hourglass | the canvas stayed at the top of the page while the hourglass moved below the goal cards; every resize event also wiped it | `816492a` |
| 2 Campaigns circle | the ring was sized to hold the whole list, so it grew wider than the phone | `f704ff4` |
| 3 Campaign page | every section was always open | `93ef580` |
| 4 Setup order | setup never asked for male or female; the avatar page guessed | `ce2b6e3` |
| 5 Fuzzy avatar | the avatar was drawn at 1.5x and stretched to 3x | `6fc4450` |
| 6 Settings lock | the lock sat in a box 26% of the screen height, and height was the limit | `bf317e5` |

Changed from the plan:

- **5:** the helper is its own file, `js/sharp.js`, so it can be tested. No extra edge smoothing on the avatar: at 3x the steps are too small to see, and it would use a lot more memory. Lines did not need brightening. The glow is drawn at 2x (desktop's size). The home figure stops at 2.25x because it covers the whole screen.
- **5, cost per frame on a Mac at density 3 (before, after):** avatar 2.6, 3.5 ms. Hourglass 2.4, 2.6. Lock 2.8, 3.2. Home figure at the full 3x: 4.0, 8.6, which is why it is capped. Not measured on a real phone.
- **5, slow phones:** if the middle frame of 45 takes over 40 ms, a scene drops 0.75x at a time, never below its old sharpness (the hourglass, lock and peaks stop at 2x).
- **6:** the lock's full path went from 190 to 340px wide on a 390px phone.
- The owner preview panel on the avatar page starts folded on phones: open, it covered the Male and Female buttons. Only the owner sees it.
- `js/stack.js` (create a campaign) stays at 2x.
