# Implementation Plan: Resurrect

## Overview

Build the Resurrect feature: a worker (`apps/worker`) that clones a dead repo, runs a baseline build in a Docker sandbox, applies deterministic fixes, runs an LLM fix loop (max 5 iterations), emits progress via SSE, and renders the result on `/resurrect?repo=...` with a live stage timeline and before/after panel. Replay mode streams recorded event logs for demos.

## Task Dependency Graph

1->2,3; 2+3->4; 4->5; 5->6; 6->7; 7->8; 8->9; 1->9; 9->10; 10->11; all->12

## Tasks

- [x] 1. Extend shared types with Resurrect types
  - Depends on: soul-restore task 1 (KiroPack type)
  - Add `TestCounts`, `TestRunResult`, `FixKind`, `Fix`, `ResurrectionStatus`, `ResurrectionResult`, `ResurrectionStage`, `ResurrectionEvent` to `packages/core/src/types.ts` (see design.md for shapes)
  - Add `RepoCloner`, `SandboxRunner`, `PatchApplier`, `SandboxOpts` interfaces to `packages/core/src/types.ts`
  - Export all new types from the `packages/core` package entry point
  - Create `packages/core/src/resurrect/` directory with an `index.ts` barrel that re-exports all resurrect utilities as they are created in subsequent tasks

- [x] 2. Test output parsers (core)
  - Depends on: 1
  - Create `packages/core/src/resurrect/parse-mocha.ts` with `parseMocha(output: string): TestCounts | null` matching `(\d+) passing` and `(\d+) failing` lines
  - Create `packages/core/src/resurrect/parse-tap.ts` with `parseTap(output: string): TestCounts | null` matching TAP `# tests` / `# fail` summary lines or counting `not ok` lines against `1..N`
  - Create `packages/core/src/resurrect/parse-ava.ts` with `parseAva(output: string): TestCounts | null` matching `(\d+) tests? passed` and `(\d+) tests? failed`
  - Create `packages/core/src/resurrect/parse-test-output.ts` with `parseTestOutput(output: string): TestCounts | null` trying mocha → tap → ava in order, returning first non-null
  - Create `packages/core/tests/resurrect/parse-test-output.test.ts` with:
    - Unit tests for each parser against representative sample strings for `juampi92/auto-updater` (mocha format), `kevva/brightness-cli` (ava/tap), and a no-match case
    - fast-check property test: for any string, `parseTestOutput` returns null or a `TestCounts` with non-negative integer `pass` and `fail`

- [x] 3. Deterministic fix planner and secret filter (core)
  - Depends on: 1
  - Create `packages/core/src/resurrect/curated-map.ts` with `DEPRECATED_PKG_MAP: Record<string, string>` initial entries: `node-sass→sass`, `request→node-fetch`, `crypt→bcrypt-ts`, `uuid` (for versions <4→`uuid`)
  - Create `packages/core/src/resurrect/deterministic-fixes.ts` with `planDeterministicFixes(report: AutopsyReport, pkgJson: Record<string, unknown>): Fix[]` returning an ordered array of `Fix` descriptors for the four fix steps from design.md (engines/.nvmrc, broken test script, curated swaps, major bumps)
  - Create `packages/core/src/resurrect/secret-filter.ts` with `filterSecrets(files: Record<string, string>): Record<string, string>` dropping files whose names match `.env*`/`*token*`/`*secret*`/`*key*` and redacting body lines containing base64-ish strings ≥ 40 chars
  - Create `packages/core/src/resurrect/status-from-runs.ts` with `computeStatus(baseline: TestRunResult, final: TestRunResult): ResurrectionStatus` using the rules in design.md
  - Create `packages/core/tests/resurrect/deterministic-fixes.test.ts` with:
    - Unit tests: no findings → engines + nvmrc fix only; `deprecated-deps` finding with `node-sass` → includes curated swap; broken test script finding → includes script repair
    - fast-check property test: output is an array of `Fix`s each with non-empty `description` and `filesTouched`
  - Create `packages/core/tests/resurrect/secret-filter.test.ts` with:
    - Unit tests: `.env` file is dropped; file with long base64 line is redacted; clean file passes through unchanged
    - fast-check property test: output never contains a key matching the blocked patterns
  - Create `packages/core/tests/resurrect/status-from-runs.test.ts` with:
    - Property test: when `final.exitCode === 0` output is always `resurrected`; when both counts null and exit non-zero output is `reburied`; when fail count strictly decreased output is `partially` or `resurrected`

- [x] 4. Replay timing and event log (core)
  - Depends on: 1
  - Create `packages/core/src/resurrect/replay-timing.ts` with `replayWithTiming(events: ResurrectionEvent[], emit: (e: ResurrectionEvent) => void, maxDurationMs?: number): Promise<void>` that emits events spaced by their recorded timestamp deltas, scaled so total duration ≤ `maxDurationMs` (default 90 000 ms)
  - Create `packages/core/tests/resurrect/replay-timing.test.ts` with:
    - Unit test: 3-event log with 10 s gaps → all 3 events emitted in ≤ 90 s (mocked timers)
    - Unit test: single-event log → emitted immediately
    - Property test: total wall time is always ≤ maxDurationMs + 50 ms (tolerance); all input events are emitted exactly once in input order

- [x] 5. LLM fix-diff extension (core + llm)
  - Depends on: autopsy task 5 (LLM provider module), 1
  - Add `generateFixDiff(context: FixDiffContext): Promise<string>` to `packages/core/llm/types.ts` where `FixDiffContext` contains `failingOutput`, `relevantFiles`, `findings`, `history` (prior diffs)
  - Implement `generateFixDiff` in `none-provider.ts` returning `""` (no-op)
  - Implement `generateFixDiff` in `anthropic-provider.ts`: system prompt block + `autopsyFindings` block each with `cache_control: { type: "ephemeral" }`; log `cache_creation_input_tokens` and `cache_read_input_tokens`; return the LLM's diff text
  - Implement `generateFixDiff` in `local-provider.ts`: OpenAI-compatible chat completion at `LOCAL_LLM_BASE_URL`
  - Update `packages/core/llm/index.ts` to export `generateFixDiff` with provider dispatch and fallback to empty string on error
  - Create `packages/core/tests/llm/generate-fix-diff.test.ts` with `LLM_PROVIDER=none`: output equals `""`; all network mocked; no other provider is called

- [x] 6. Worker job runner and stages (`apps/worker`)
  - Depends on: 2, 3, 4, 5
  - Scaffold `apps/worker/` as a TypeScript Node.js package (add to pnpm workspace, `tsconfig.json` strict mode, Vitest config)
  - Create `apps/worker/src/docker/sandbox-runner.ts` implementing `SandboxRunner` with the Docker limits from design.md (`node:22-slim`, memory `1g`, cpus `2`, timeout `300 000 ms`, bind mount of work dir only, `--rm`)
  - Create `apps/worker/src/git/repo-cloner.ts` implementing `RepoCloner` with `git clone --depth 1 https://github.com/<repo> <destDir>`
  - Create `apps/worker/src/git/patch-applier.ts` implementing `PatchApplier` (`git apply --check` then `git apply`)
  - Create `apps/worker/src/event-log.ts` with `appendEvent(jobDir: string, event: ResurrectionEvent): Promise<void>` and `readEvents(jobDir: string): Promise<ResurrectionEvent[]>` (newline-delimited JSON)
  - Create `apps/worker/src/stages/clone-stage.ts`, `baseline-stage.ts`, `upgrade-stage.ts`, `fix-loop-stage.ts`, `result-stage.ts` each accepting injected `RepoCloner`/`SandboxRunner`/`PatchApplier` and an `emit` callback
  - Create `apps/worker/src/job-runner.ts` with `runJob(opts: JobOpts, deps: JobDeps): AsyncIterable<ResurrectionEvent>` orchestrating the five stages in order, cleaning up the work dir on completion

- [x] 7. Worker HTTP server and replay (`apps/worker`)
  - Depends on: 6
  - Create `apps/worker/src/replay.ts` using `replayWithTiming` from core: reads `fixtures/replays/<owner>-<name>.jsonl`, emits events; falls back to live run when no file found
  - Create `apps/worker/src/index.ts`: HTTP server (Node `http` or `fastify`) with:
    - `POST /start { repo, autopsyReport }` → validate, allocate jobId (uuid), start job in background, return `{ jobId }`
    - `GET /events/:jobId` → SSE stream from event log (live tail or replay based on `REPLAY_MODE`)
    - `GET /result/:jobId` → return final `ResurrectionResult` from event log (the last `result`-stage event's data)
  - Validate `repo` param against `^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$` on every endpoint; 400 otherwise
  - Create three JSONL replay fixtures under `fixtures/replays/`: `juampi92-auto-updater.jsonl`, `kevva-brightness-cli.jsonl`, `tslide-tslide.jsonl` (synthesized; SUPERSEDED: moved to `apps/worker/tests/fixtures/`, test-only, never replayed. Only real `<owner>__<name>.json` recordings are served)

- [x] 8. Web API routes and proxy (`apps/web`)
  - Depends on: 7
  - Create `apps/web/app/api/resurrect/start/route.ts` POST handler: validate repo, forward to `WORKER_URL/start`, return `{ jobId }`
  - Create `apps/web/app/api/resurrect/stream/route.ts` GET handler: open SSE stream to `WORKER_URL/events/<jobId>`, pipe to response with `Content-Type: text/event-stream`, close on worker disconnect
  - Create `apps/web/app/api/resurrect/result/route.ts` GET handler: fetch `WORKER_URL/result/<jobId>`, return JSON
  - Add `WORKER_URL` to `apps/web/.env.example` with a default of `http://localhost:4000`

- [x] 9. Resurrect UI components and page (`apps/web`)
  - Depends on: 1 (types), 8
  - Create `apps/web/app/resurrect/page.tsx` RSC shell: validate `?repo` param, render `<ResurrectPage repo={repo} />`
  - Create `apps/web/components/ResurrectPage.tsx` ("use client"): open `EventSource` to `/api/resurrect/stream?repo=...` on mount; dispatch events to stage and message state; on `result` stage event, store `ResurrectionResult`; render `<StageTimeline>`, `<MessageLog>`, and `<BeforeAfterPanel>` when complete
  - Create `apps/web/components/StageTimeline.tsx`: five `StageNode` components (clone, baseline, upgrade, fix-loop, result) each with pending/active/done/failed state; CSS keyframe animations: digging (clone), heartbeat (baseline), gear-spin (upgrade), zombie-rising (fix-loop), resurrection-flash / tombstone-slam (result green/red)
  - Create `apps/web/components/MessageLog.tsx`: auto-scrolling list of event messages with stage badge and timestamp
  - Create `apps/web/components/BeforeAfterPanel.tsx`: before/after test count table (pass/fail or "unknown"), status badge (`resurrected` green / `partially` amber / `reburied` red), collapsible fixes list, `<pre>` diff viewer (syntax-highlighted with CSS only), `.kiro` pack download button (zip via `zipPack` on the client or pre-built by worker)
  - Update `apps/web/components/ResurrectButton.tsx`: enable the button, POST to `/api/resurrect/start`, then `router.push('/resurrect?repo=...')` on success

- [x] 10. Integration tests with fake implementations
  - Depends on: 6, 7, 9
  - Create `packages/core/tests/resurrect/job-runner-integration.test.ts` using fake implementations of `RepoCloner`, `SandboxRunner`, `PatchApplier`:
    - Fake `SandboxRunner`: first call returns exit 1 with mocha-format output "2 passing, 1 failing"; second call returns exit 0 "3 passing"
    - Assert: events include `clone`, `baseline`, `upgrade`, `result` stages; final status is `resurrected`; `fix.kind === 'deterministic'` for the upgrade fix
  - Create a second integration test where fake `SandboxRunner` always returns exit 1 with identical failing output: assert loop stops after 5 LLM iterations (with `none` provider producing `""`) with `reburied` status and stop reason `no progress`
  - Create `packages/core/tests/resurrect/replay-integration.test.ts`: build a 5-event log, call `replayWithTiming` with `maxDurationMs = 500`, assert all 5 events emitted in correct order within 550 ms (fake timers)
  - All tests: `LLM_PROVIDER=none`; no Docker; no network

- [x] 11. Build and typecheck verification
  - Depends on: all
  - Run `pnpm --filter ./packages/core exec tsc --noEmit` and the full Vitest suite for `packages/core` (all network mocked, `LLM_PROVIDER=none`)
  - Run `pnpm --filter ./apps/worker exec tsc --noEmit`
  - Run `pnpm --filter ./apps/web exec next build`
  - Fix any strict-mode or lint failures introduced by the feature

- [x] 12. Commit and update spec status
  - Depends on: 11
  - Commit with message referencing the spec: `resurrect: tasks 1-N - sandbox fix loop and SSE stream`
  - Mark tasks complete in this file as each lands (imperative commit messages referencing the spec task)

## Notes

- All pure logic (parsers, fix planner, status computation, replay timing, secret filter) lives in `packages/core` and is covered by fast-check property tests
- Docker-dependent and network-dependent code lives behind the `SandboxRunner`, `RepoCloner`, `PatchApplier` interfaces; fakes are injected in every test
- `LLM_PROVIDER=none` returns `""` from `generateFixDiff`, causing the fix loop to exit on "no progress" after iteration 1; this is the correct test-mode behavior
- The three JSONL fixtures in `fixtures/replays/` are initially synthesized from expected outcomes; they are replaced with real recordings after the first successful live run against each demo target
- Replay mode must work without Docker, network, or LLM — it is what the demo video uses
- No `any` in `packages/core`; strict TypeScript everywhere; `next build` must pass
- Status numbers shown in the UI always come from parsed `TestCounts`; when `counts` is null the UI shows "unknown" rather than a fabricated number
