# Implementation Plan: Demo Polish

## Overview

Make the existing features demo-ready within three days. Tasks are ordered by demo value; stop after any task and the product is still coherent. Every task is verified with: core Vitest suite, `tsc --noEmit` for touched packages, and `pnpm --filter ./apps/web exec next build`.

## Task Dependency Graph

1->2,3; 3->4; 5 independent; 2+3+4+5->6

## Tasks

- [x] 1. Wire the flow end to end (REQ-D1)
  - Depends on: none
  - Update `apps/web/components/ResurrectButton.tsx`: enabled "Resurrect" button that stores the `AutopsyReport` in `sessionStorage` and navigates to `/resurrect?repo={owner}/{name}`; autopsy page passes the report as a prop
  - Update `apps/web/app/resurrect/page.tsx` / `ResurrectPage.tsx`: read and clear the stored report, POST it to the job-start route; if missing, rebuild the report or show an error state (never start with an empty report)
  - Add a regression test that `Dead` tombstones link to `/autopsy?repo=...` and other statuses do not
  - Verify: Vitest, `tsc --noEmit`, `next build`

- [x] 2. Replay recording (REQ-D2)
  - Depends on: 1
  - Create `packages/core/src/resurrect/recording.ts` with `Recording`, `parseRecording`, `serializeRecording`; export from the resurrect entry point
  - Create `packages/core/tests/resurrect/recording.test.ts` with fast-check round-trip and junk-input properties
  - Create `apps/worker/src/replay-recording.ts` with atomic `writeRecording`, `loadRecording`, `hasRecording` (file name `owner__name.json` after `assertValidRepo`)
  - Update `apps/worker/src/job-runner.ts`: on final status `resurrected`, write the recording; log and swallow write errors
  - Update `apps/worker/src/replay.ts` to read `.json` recordings as well as legacy `.jsonl`
  - Add worker route `GET /recordings/:owner/:name` and the web proxy; show "Watch recorded resurrection" on the resurrect page when it exists
  - Create worker tests with a temp `REPLAY_DIR` and fake runner: resurrected writes; other statuses do not; write failure does not fail the job
  - Verify: Vitest, `tsc --noEmit` (core, worker, web), `next build`

- [x] 3. Halloween UI (REQ-D3)
  - Depends on: 1
  - Define the palette as CSS variables in `globals.css`; add fog layer, moonlit graveyard SVG background and the single `prefers-reduced-motion` block
  - Create `FogLayer.tsx`, `ResurrectionTimeline.tsx` (dig -> heartbeat -> rising), `ZombieRising.tsx`, `ReburiedAnimation.tsx`
  - Restyle `TombstoneCard.tsx` as a tombstone and the autopsy page as a coroner's report (case number, cause of death field, numbered findings)
  - Update `BeforeAfterPanel.tsx` to show "N passing / M failing -> K passing" from parsed `TestCounts` (or "unknown" when null) with a pure, tested formatter
  - Show `ZombieRising` on `resurrected`, `ReburiedAnimation` on failure; announce status via `aria-live`; mark decorative elements `aria-hidden`
  - Add tests: palette contrast ratios meet AA; every animation class is disabled in the reduced-motion block; before/after formatter properties
  - Verify: Vitest, `tsc --noEmit`, `next build`; manual check with reduced motion enabled

- [x] 4. Landing page (REQ-D4)
  - Depends on: 3
  - Update `apps/web/app/page.tsx`: one-line pitch, `GraveyardInput`, `DemoGraves`
  - Create `apps/web/components/DemoGraves.tsx` with three links to `juampi92/auto-updater`, `lambtron/medium-cli`, `tslide/tslide` autopsy pages
  - Add a test that the three demo repos pass the repo-name validation regex
  - Verify: Vitest, `tsc --noEmit`, `next build`

- [ ] 5. Complete coroner narrative (REQ-D5)
  - Depends on: none
  - Update `packages/core/llm/anthropic-provider.ts` and `local-provider.ts`: narrative `maxTokens` to 1024; warn on `stop_reason === 'max_tokens'` / `finish_reason === 'length'`
  - Update `packages/core/llm/narrative-prompt.ts`: require 3 to 5 sentences; keep it the first cached block
  - Update llm tests: request body carries the new `max_tokens`; prompt contains the sentence rule; length-stop logs a warning; cache token logging unchanged
  - Verify: Vitest (`LLM_PROVIDER=none`, all network mocked), `tsc --noEmit`, `next build`

- [ ] 6. Commit real recording and write README (REQ-D2.5, REQ-D6)
  - Depends on: 2, 3, 4, 5
  - Run one live resurrection of `juampi92/auto-updater` with `REPLAY_DIR` set; copy the resulting `owner__name.json` to `fixtures/replays/`. If Docker or the LLM is unavailable, mark this sub-step blocked and do not synthesize a file
  - Create `README.md`: what it is, screenshot placeholders under `docs/screenshots/`, run instructions (web, worker, Docker), env var table (taken from `process.env` usages in the code), "How Kiro was used"
  - Generate the specs, hooks and steering lists from `ls .kiro/specs .kiro/hooks .kiro/steering`; describe the Kiro CLI pipeline and the property-based tests
  - Include only measured numbers
  - Verify: Vitest, `tsc --noEmit`, `next build`; every path and env var named in the README exists in the repo

## Notes

- Priority if time runs out: 1, 2, 3 form the demo; 4 and 5 are small; 6 must land before submission
- All new pure logic lives in `packages/core` with fast-check tests; no `any` in `packages/core`
- No test makes a real LLM, Docker or network call
- Commit messages: `demo-polish: task N - <summary>`
