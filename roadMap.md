# Road Map of future

## Observations

### Game play

- in the Eclaire
  - [x] the choices are too easy to guess by knowing one word or by looking at punctuation (upgraded house Éclair cards, AI prompts, and strict distractor validation)

- in the interdit
  - [x] really confusing game flow where we dont really identify who is having which role before (added explicit phone role banners + TV cast role pills with avatars)

- in Bluff
  - [x] too complicated and too involved (added Step 1–3 indicators, coaching, `bluffAssist` house auto-decoys, and progressive Truth-first reveal)

- in Phrase
  - [x] show every player's answer on TV at end of round (reuses TV answer breakdown with correct, wrong, and timed-out answers)

- in tv screen
  - [x] need more elaborate animation for entertainment involving avatar and player feedback (added lobby join pops, leaderboard lock-in/score-gain/shake animations, picker chip pops, and avatar-tagged reaction bubbles)

- in content studio creator
  - [x] when we generate card from AI we need to make things a little more complex for player (hard distractor prompts + copy-editor enforcement + strict punctuation/length/cognate checks)
  - [x] make sure duplicates or similar cards are not inserted (added fuzzy near-duplicate filtering against 120 recent targets + surfaced skipped counts/reasons in Studio)

- in game master screen
  - [x] more control over points and players (added host `±` point adjustments per player)
  - [x] more visibility into player status (added live/offline presence badges and locked-in status indicators)
  - [x] more control over timers (added `+15s` / `+30s` timer extension)

### Broken Features

- [x] avatar AI generation returned the same style with glasses (added 5 distinct styles across Generate/Selfie/Draw, varied lighting moods, and explicit anti-glasses guardrails unless requested)
- [x] avatar drawing on phone didn't let you tap single points on the canvas (hardened pointer capture, sub-threshold tap-to-dot handling, WebKit dot rendering, and Dot/Med/Bold brush sizes)
- [x] avatar changes in game didn't save (added debounced auto-save, save-on-Done flush, preserved server portraits on color edits, and surfaced real server errors)
- [x] no way for player to change difficulty once registered (added `level` action + Chill/Spicy toggles in lobby, intro, and results)
- [x] players were able to have multiple registered names in the same room (added `clientKey` same-device seat reclaim + case/accent-insensitive unique display name enforcement)

## Next Games Ideas

- [x] Imposter (`L’Imposteur` — secret French word for crewmates, vague hint for hidden Imposter, phone-typed clues with leak prevention, clue board voting, caught/escaped scoring, Studio/AI support, and 12 starter cards)
- [x] Scattergories (`Le Petit Bac` — French-friendly letter wheel, 4 bilingual category sheets, debounced drafts, AI French judge with article/accent normalization & offline fallback, duplicate zeroing, live Host answer overrides, Studio/AI support, and 10 starter sheets)

## Next Features

- [x] ability for distant players to play without seeing the TV screen (full personal phone board on `/play` enabled by default with a `Board: On / Off` toggle, including Éclair/Bluff prompts, pronunciation notes, audio playback, and breakdowns even when a local TV is on)
  - [x] Mini-TV distant experience (`Board: On`): ambient stage atmosphere + finale/podium glows, non-blocking `PhoneCelebrationBanner` + `ConfettiBurst`, live `PhoneCastBar` lock-in cascade (`X/N locked`) & avatar-anchored reaction bubbles, floating reaction toast fallback, mode reveal flourishes (Phrase tiles, Bluff 3D truth flip, Imposter spotlight, Scatter avatars + corrections, Éclair glow, Taboo team scores + buzz shake), Fastest & Bonus Mic community badges, and sequenced 3-2-1 `PhonePodium`
  - [x] Opt-in distant Phone Audio (`Sound: Off / On`, off by default to avoid room echo) playing room SFX, urgent countdown ticks, and auto-spoken French reveal TTS via `playerToken`
  - [x] Responsive two-column iPad/desktop `Board: On` stage (`lg:max-w-5xl` + live `flip`-animated `PhoneStandingsPanel` sidebar) while keeping phones and `Board: Off` compact
- [x] scores tracked by game and by room as two distinct values (`gameScore` resets per game, cumulative room `score` persists across games until host reset)
- [x] TV Animation Tiers (CSS + Canvas 2D + MP4, zero new npm dependencies):
  - [x] Presentation director (`src/lib/tv/presentation.ts`) unifying celebration priorities, durations, per-round intros, reveal slams, and lock-in cascades
  - [x] Tier 1 — Game-show punch: reveal slam accents, hotter streak embers + heat meter, golden lead-change throne spotlight + crown bursts, dual-cannon sweep volleys, kind-tuned `ConfettiBurst`, and snappy per-round intros
  - [x] Tier 2 — Character TV: one-shot lock-in cascade, avatar-anchored reaction bubbles (with off-stage lane fallback), sequenced 3-2-1 podium ceremony + top-3 podium cutscene cast, and smooth `flip` lobby join polish
  - [x] Tier 3 — Finale & mode flourishes: 2X finale stage vignette + orbiting badges, Phrase assembling tiles, Bluff 3D truth card flip, Imposter spotlight/dim reveal, Éclair/Scatter/Taboo accents, and subtle idle stage light sweeps (all respecting `prefers-reduced-motion`)
