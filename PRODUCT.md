# Product

<!-- impeccable:product-schema 1 -->

Facts marked *(inferred)* come from the code, the live site and the owner's brief rather than a direct answer. Confirm or correct them when convenient.

## Platform

web

## Users

- **Primary:** small friend groups (about 3–8 people) who want to push each other on everyday habits: gym, sleep, study, reading, screen time. *(inferred: the owner is a college student and the sample league and suggestions are written for that age group; the app does not restrict who can play.)*
- **The situation:** someone in the group starts a league and texts the invite link; everyone else arrives on a phone from that link, usually without having heard of Vault. Daily use is a quick proof photo from a phone, often from the lock-screen shortcut.
- **Secondary:** individuals using Solo to bet chips on themselves. *(inferred: Solo is labelled as its own tab and secondary to leagues.)*

## Product Purpose

Make habits stick by turning them into a friendly competition with real social stakes but no real money. Success is a group finishing a season with most proofs posted, and the last-place player actually doing the agreed consequence.

## Positioning

Fantasy football for your habits. Unlike stake-money apps, nobody can lose or win money; the stake is social (a consequence the group voted on, like cooking Sunday dinner). Unlike solo habit trackers, proof is a live photo of a random challenge ("hold up three fingers") that friends can call sus, so it is hard to fake.

## Operating Context

- Leagues: start → share invite link → lobby vote on the consequence → season of 1–4 weeks → each player splits 10 chips a day across 1–3 habits → prove each habit daily with a live photo challenge (2-minute window) → friends can vote a proof fake → fewest chips at the end does the consequence; one veto at the finale.
- Guest sign-in only (no email or password); leagues sync through Supabase; Solo stays on the device.
- Installed as a PWA; a lock-screen shortcut opens straight to the proof camera (`#prove`).

## Capabilities and Constraints

- Plain HTML/CSS/JS, no build step, no frameworks (owner decision; see CLAUDE.md "Decisions already made").
- Camera-only proof; no gallery uploads.
- Rules live in `js/core.js` and `js/league.js` and are covered by tests; design work must not change rules.
- Terminology in use: league, season, chips, proof, challenge, sus, consequence, veto, Solo.
- *(inferred)* The "Vault" mechanic that gave the product its name (missed chips locked and earned back) is retired from the UI; the name stays for now. Whether to rename later is undecided.

## Brand Commitments

- Name: **Vault**, with the titanium vault-dial mark and the Blender intro film (`assets/hero/`), whose last frame is the home hero.
- Honesty rules: chips only, no real money, ever; no odds or jackpots; consequences must be nothing dangerous, illegal or public, and nothing that costs over $10. Since v3.0 the card-room look is allowed: a slot-reel reveal for the daily matchup (pure theatre, it never decides anything; pairings are seeded and fixed) and gold-and-felt styling.
- Voice: plain, specific, a little playful ("last place cooks Sunday dinner"), never hype.

## Evidence on Hand

- The intro film and its stills (`assets/hero/`).
- Two licensed sample proof photos (`assets/demo/`, Unsplash, credited in the footer).
- No real users' photos, testimonials, user counts or press exist. Never invent any.

## Product Principles

1. The league is the product: every screen should make it easier to start, join or play a season with friends.
2. Proof over promises: show real proof photos and real standings rather than describing them.
3. Stakes are social, never financial.
4. A friend arriving from an invite link must understand the game and join in under a minute on a phone.
5. Daily use takes seconds: the proof flow is the most-used path and must stay fast.

## Accessibility & Inclusion

Phone-first (test at 375–390px), works one-handed; reduced motion is respected; WCAG AA contrast on the dark theme. *(inferred)*

## v3.0 league rules (rules = 2)
- The creator sets everything in one flow: name, length (days / weeks / months, 1 day to 12 months), 1–15 habits per player, and stakes.
- Stakes: punishment, reward, both, or neither (with an "are you sure?" warning). Punishment tiers: The Mark (fewest chips only), The Reckoning (bottom third, at least 2), The Ruin (everyone without a perfect record). Reward tiers: Laurel (top 3), Gilded (top 2), Sovereign (top 1). Ties at the cut are included; a tier never covers the whole table, and if everyone ties nobody is punished.
- Everyone starts with days x 10 chips. Each day you face one player (random with 3+, fixed with 2, a rotating bye when the count is odd). 10 chips each on the line: clear every habit and they don't, you take their 10; both clear, both gain 10; both miss, both lose 10 to the vault. On a bye, clearing keeps your chips and missing sends 10 to the vault. A proof voted "rigged" doesn't count.
- Rules live in `js/league.js` (`dailySchedule`, `settle`, `settleBye`, `punished`, `rewarded`, `tableFromCloud`) with tests in `tests/table.test.js`.
