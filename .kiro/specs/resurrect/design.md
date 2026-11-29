# Resurrect – Design

## Architecture overview

```
apps/worker
  src/
    index.ts                      ← HTTP server: POST /start, GET /events/:jobId (SSE)
    job-runner.ts                 ← orchestrates stages, emits events
    stages/
      clone-stage.ts              ← git clone --depth 1 into WORK_DIR/<jobId>
      baseline-stage.ts           ← docker run + npm install && npm test
      upgrade-stage.ts            ← deterministic fixes, re-run after each
      fix-loop-stage.ts           ← LLM diff loop, max 5 iterations
      result-stage.ts             ← assemble ResurrectionResult, zip pack
    docker/
      sandbox-runner.ts           ← real SandboxRunner: docker run with limits
      docker-runner-opts.ts       ← CPU/mem/timeout/mount constants
    git/
      repo-cloner.ts              ← real RepoCloner: git clone --depth 1
      patch-applier.ts            ← real PatchApplier: git apply --check then apply
    event-log.ts                  ← append-only per-job log in WORK_DIR/<jobId>/events.jsonl
    replay.ts                     ← REPLAY_MODE=1: stream recorded logs with delays

apps/web
  app/
    resurrect/
      page.tsx                    ← RSC shell; passes repo param to client component
    api/
      resurrect/
        start/
          route.ts                ← POST: validate repo, POST to worker, return jobId
        stream/
          route.ts                ← GET: proxy worker SSE to browser
        result/
          route.ts                ← GET: return final ResurrectionResult from worker
  components/
    ResurrectPage.tsx             ← "use client"; owns SSE connection and all UI state
    StageTimeline.tsx             ← five-stage progress bar with graveyard animations
    MessageLog.tsx                ← scrolling live event messages
    BeforeAfterPanel.tsx          ← test counts, status badge, fixes list, diff viewer,
                                     .kiro pack download

packages/core
  src/
    types.ts                      ← extended: ResurrectionEvent, ResurrectionResult,
                                     TestRunResult, Fix, SandboxRunner, RepoCloner,
                                     PatchApplier interfaces
    resurrect/
      parse-test-output.ts        ← parseTestOutput(stdout): TestCounts | null
      parse-mocha.ts              ← parseMocha(stdout): TestCounts | null
      parse-tap.ts                ← parseTap(stdout): TestCounts | null
      parse-ava.ts                ← parseAva(stdout): TestCounts | null
      deterministic-fixes.ts      ← planDeterministicFixes(report, pkgJson): Fix[]
      curated-map.ts              ← DEPRECATED_PKG_MAP constant
      status-from-runs.ts         ← computeStatus(before, after): ResurrectionStatus
      replay-timing.ts            ← replayWithTiming(events, emit): AsyncIterator
      secret-filter.ts            ← filterSecrets(files): files (strips .env, tokens)
  llm/
    index.ts                      ← extended: generateFixDiff(context): Promise<string>
    anthropic-provider.ts         ← extended: generateFixDiff with cached system prompt
    local-provider.ts             ← extended: generateFixDiff
    none-provider.ts              ← extended: generateFixDiff returns "" (no-op)
  tests/
    resurrect/
      parse-test-output.test.ts   ← property + unit tests
      deterministic-fixes.test.ts ← property tests
      status-from-runs.test.ts    ← property tests
      replay-timing.test.ts       ← unit tests
      secret-filter.test.ts       ← property tests

fixtures/
  replays/
    juampi92-auto-updater.jsonl
    kevva-brightness-cli.jsonl
    tslide-tslide.jsonl
```

---

## Data flow

```
User clicks "Resurrect" on /autopsy?repo=owner/name
        │
        ▼
apps/web POST /api/resurrect/start { repo, autopsyReport }
  → validates repo param
  → POSTs to worker: POST /start { repo, autopsyReport }
  → returns { jobId }
        │
        ▼ redirect
/resurrect?repo=owner/name  (ResurrectPage.tsx)
  → opens EventSource /api/resurrect/stream?repo=...
  → web route proxies worker GET /events/<jobId>
        │
        ▼ events
worker job-runner.ts
  stage 1: clone-stage   → emit clone events
  stage 2: baseline-stage → emit baseline events + TestRunResult
  stage 3: upgrade-stage  → emit upgrade events, one per deterministic fix
  stage 4: fix-loop-stage → emit fix-loop events (up to 5 iterations)
  stage 5: result-stage   → emit result event (ResurrectionResult)
        │
        ▼
ResurrectPage.tsx renders StageTimeline + MessageLog → BeforeAfterPanel
```

---

## Key types (addition to `packages/core/src/types.ts`)

```ts
export interface TestCounts {
  pass: number;
  fail: number;
}

export interface TestRunResult {
  exitCode: number;
  durationMs: number;
  counts: TestCounts | null;      // null = unparsed
  outputTail: string;             // last 200 lines of stdout+stderr
}

export type FixKind = 'deterministic' | 'llm';

export interface Fix {
  kind: FixKind;
  description: string;
  filesTouched: string[];
  diff: string;                   // unified diff of this fix alone
}

export type ResurrectionStatus = 'resurrected' | 'partially' | 'reburied';

export interface ResurrectionResult {
  repo: string;
  status: ResurrectionStatus;
  stopReason: string;
  baseline: TestRunResult;
  final: TestRunResult;
  fixes: Fix[];
  diff: string;                   // cumulative diff (baseline → final)
  kiroPack: KiroPack;             // generated by buildKiroPack
  nodeVersion: string;
  npmVersion: string;
}

export type ResurrectionStage =
  | 'clone' | 'baseline' | 'upgrade' | 'fix-loop' | 'result';

export interface ResurrectionEvent {
  jobId: string;
  repo: string;
  stage: ResurrectionStage;
  message: string;
  timestamp: string;              // ISO 8601 UTC
  data?: Record<string, unknown>; // e.g. TestRunResult, Fix, token counts
}

// Interfaces for DI / fakes in tests
export interface RepoCloner {
  clone(repo: string, destDir: string): Promise<void>;
}
export interface SandboxRunner {
  run(opts: SandboxOpts): Promise<TestRunResult>;
}
export interface PatchApplier {
  check(repoDir: string, diff: string): Promise<boolean>;
  apply(repoDir: string, diff: string): Promise<void>;
}
export interface SandboxOpts {
  repoDir: string;
  command: string;
  memoryMb: number;
  cpus: number;
  timeoutMs: number;
}
```

---

## Docker sandbox constraints

| Parameter | Value |
|---|---|
| Image | `node:22-slim` |
| Memory | `1g` (--memory and --memory-swap both `1g`) |
| CPUs | `2` |
| Timeout | `300 000 ms` (5 min) |
| Network mode | `bridge` (npm registry accessible); no host network |
| Mounts | read-write bind of `<WORK_DIR>/<jobId>` only |
| User | container default (no `--privileged`) |

Command inside container: `sh -c 'npm install && npm test'`. stdout/stderr piped to the host. Container is force-removed (`--rm`) after exit or timeout.

---

## Test output parsing

Parsers are tried in order: mocha → tap → ava. First non-null result wins.

| Framework | Pattern |
|---|---|
| mocha | `(\d+) passing` and optionally `(\d+) failing` on separate lines |
| tap | `# tests (\d+)` and `# fail (\d+)` or `1..N` with `not ok` count |
| ava | `(\d+) tests? passed` and `(\d+) tests? failed` |

When no pattern matches, `counts` is `null`; the raw tail is preserved for the LLM.

---

## Deterministic fix plan

`planDeterministicFixes(report, pkgJson)` returns an ordered array of `Fix` descriptors (not yet applied). The job runner applies them one at a time.

| Step | Trigger | Action |
|---|---|---|
| 1. engines/.nvmrc | always | add `engines.node: ">=22"` and write `.nvmrc` with `22` |
| 2. broken test script | test-script finding in report | rewrite `scripts.test` to point at the nearest `test/` or `__tests__/` dir |
| 3. curated package swap | `deprecated-deps` finding, dep in `DEPRECATED_PKG_MAP` | replace package name in `package.json` dependencies/devDependencies |
| 4. major version bumps | `outdated-majors` finding | bump to latest major found in finding's `fixHint` |

`DEPRECATED_PKG_MAP` is a constant in `packages/core/src/resurrect/curated-map.ts`. Initial entries: `node-sass→sass`, `request→node-fetch`, `crypt→bcrypt-ts`, `uuid@<4→uuid`.

---

## LLM fix loop

```
context = {
  systemPrompt (stable, cached),  // role, task description, diff format instructions
  autopsyFindings,                 // from AutopsyReport — stable across iterations (cached)
  failingOutput,                   // current test tail
  relevantFiles,                   // package.json + files named in errors, filtered
  history,                         // diffs from prior iterations (for context)
}
```

Anthropic: `systemPrompt` block + `autopsyFindings` block both carry `cache_control: { type: "ephemeral" }`. Per-call, log `cache_creation_input_tokens` and `cache_read_input_tokens`.

Secret filter: before passing file contents to the LLM, `filterSecrets` removes lines from files matching `.env*`, `*token*`, `*secret*`, `*key*` filename patterns; body lines containing base64-ish strings ≥ 40 chars are redacted.

---

## Status computation

```
computeStatus(baseline: TestRunResult, final: TestRunResult): ResurrectionStatus
```

| Condition | Status |
|---|---|
| `final.exitCode === 0` | `resurrected` |
| counts parseable and `final.counts.fail < baseline.counts.fail` | `partially` |
| otherwise | `reburied` |

When counts are null: `exitCode === 0` → `resurrected`; `exitCode !== 0` → `reburied`.

---

## SSE stream protocol

Each SSE event is `data: <JSON>\n\n`. JSON is a `ResurrectionEvent`. The final event has `stage: "result"` and `data.result: ResurrectionResult`. The web SSE proxy forwards the stream verbatim and closes when the source closes.

---

## Replay mode

`REPLAY_MODE=1` on the worker. `replay.ts` reads `fixtures/replays/<owner>-<name>.jsonl` and emits events spaced by their recorded `timestamp` deltas, with a global time-scale factor so the full replay completes in ≤ 90 seconds. If no recorded log exists for the requested repo, the worker falls back to a live run (or errors if Docker is unavailable).

---

## UI stages and animations

| Stage | Animation |
|---|---|
| `clone` | shovel digging (CSS keyframes) |
| `baseline` | heartbeat pulse |
| `upgrade` | gear spin + pulse |
| `fix-loop` | zombie-rising (transform + opacity) |
| `result` (green) | resurrection flash |
| `result` (red) | tombstone slam + "Reburied" label |

Animations are CSS/Canvas only, no 3D libraries.

---

## Error handling

| Error | Behavior |
|---|---|
| Clone failure | emit `clone` event with error, status `reburied`, stop |
| Docker not available | emit `baseline` event with error, status `reburied`, stop |
| Container timeout | emit event with timeout message, count as one failed iteration |
| LLM provider error | log error, treat iteration as no-diff; loop exits on `no progress` |
| `git apply --check` fails | record failed-apply, include reason in next LLM context |
| Malformed repo param | 400 before any work starts |

---

## Demo targets summary

| Repo | Expected baseline | Expected final | Key fix path |
|---|---|---|---|
| `juampi92/auto-updater` | 19 passing / 2 failing | resurrected or partially | upgrade + ≤2 LLM iterations |
| `kevva/brightness-cli` | lint fails (xo/ava wildcard) | resurrected | curated map + npm pin |
| `tslide/tslide` | test script missing dir | resurrected | broken-test-script repair |

Final numbers come from the recorded run; the UI always shows what was measured.
