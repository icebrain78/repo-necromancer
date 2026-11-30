# Demo Polish – Design

## Architecture overview

```
apps/web
  app/
    page.tsx                  ← landing: pitch, GraveyardInput, DemoGraves
    autopsy/page.tsx          ← coroner's report layout; passes report to ResurrectButton
    resurrect/page.tsx        ← reads report handoff; shows recorded-replay option
    globals.css               ← fog, moon, reduced-motion rules
  components/
    ResurrectButton.tsx       ← enabled; stores report in sessionStorage, navigates
    DemoGraves.tsx            ← three one-click links
    FogLayer.tsx              ← fixed, aria-hidden background
    ResurrectionTimeline.tsx  ← dig -> heartbeat -> rising (extends StageTimeline)
    ZombieRising.tsx          ← CSS/SVG rising animation
    ReburiedAnimation.tsx     ← CSS sinking animation
    BeforeAfterPanel.tsx      ← existing; formats "N passing / M failing -> K passing"
    TombstoneCard.tsx         ← tombstone shape
  app/api/resurrect/          ← existing job start/stream; add recording lookup route

apps/worker
  src/replay-recording.ts     ← writeRecording(), loadRecording(), hasRecording()
  src/job-runner.ts           ← calls writeRecording on status === 'resurrected'
  src/replay.ts               ← reads .json recordings and legacy .jsonl

packages/core
  src/resurrect/recording.ts  ← Recording type, parseRecording(), serializeRecording() (pure)
  llm/                        ← max_tokens and prompt change

fixtures/replays/             ← juampi92__auto-updater.json (real recording)
README.md
```

## Key decisions

### Report handoff (REQ-D1)
The autopsy page is a server component that already holds the `AutopsyReport`. `ResurrectButton` is a client component receiving the report as a prop. On click it writes `sessionStorage['necromancer:report:<repo>']` and calls `router.push('/resurrect?repo=...')`. The resurrect page reads and removes the key, then POSTs to the job-start route. Alternative considered: re-run the autopsy on the resurrect page. Rejected as the default because it repeats network calls and the LLM call. It is the fallback when the key is missing (REQ-D1.2).

### Recording format (REQ-D2)
```ts
interface Recording { repo: string; recordedAt: string; events: ResurrectionEvent[]; result: ResurrectionResult }
```
`parseRecording(unknown): Recording | null` and `serializeRecording` are pure and live in `packages/core` with round-trip property tests. The worker does the I/O: write to `<name>.json.tmp`, then `rename`. File name `owner__name.json` is derived after `assertValidRepo`. The existing replay path already turns an event list into timed output via `replayWithTiming`; a recording simply supplies its `events`. Legacy `owner-name.jsonl` stays supported. The web asks the worker `GET /recordings/:owner/:name` (200 or 404) to decide whether to show "Watch recorded resurrection".

### Committed recording (REQ-D2.5)
Produced by one real live run, then copied from `REPLAY_DIR` into `fixtures/replays/`. It requires Docker and an LLM, so it is scheduled as its own late task and may be reported blocked.

### Styling (REQ-D3)
Tailwind plus a small number of hand-written keyframes in `globals.css`. Fog is two large blurred radial-gradient layers translated with a 60s linear keyframe. The moon and graveyard silhouettes are an inline SVG background. Zombie and tombstone art are inline SVG animated with CSS transforms. A single `@media (prefers-reduced-motion: reduce)` block sets `animation: none` on all decorative classes, which keeps the final state visible. Colours are defined as CSS variables in one palette; the task verifies each text/background pair with a small contrast check against 4.5:1 / 3:1.

### Narrative (REQ-D5)
Raise `maxTokens` for narrative calls to 1024 in both providers (3-5 sentences needs roughly 150-300 tokens, so this leaves headroom). The prompt gets an explicit "3 to 5 sentences" rule replacing any current length rule. Providers log a warning on a length stop.

## Testing strategy
- Property tests (fast-check): `parseRecording(serializeRecording(r))` equals `r`; arbitrary junk input yields `null` and never throws; recording file name is never outside `REPLAY_DIR` for any valid repo.
- Worker unit tests with a temp dir: resurrected status writes a file; other statuses write nothing; write errors do not fail the job.
- Web: component tests where a test setup exists, otherwise covered by `next build` and pure formatter tests (before/after string).
- Contrast and reduced-motion checks: a Vitest test that parses palette tokens and asserts ratios; a CSS test asserting every animation class is disabled in the reduced-motion block.
- No test calls a real LLM or network (`LLM_PROVIDER=none`).
