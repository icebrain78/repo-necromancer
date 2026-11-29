# Resurrect – Requirements

## Overview

The Resurrect feature takes a `repo` (`owner/name`) and its `AutopsyReport` and tries to bring the dead repo's build back to green inside a Docker sandbox, using a worker service (`apps/worker`) that clones the repo, runs a baseline install/test, applies deterministic fixes, then runs an LLM-driven fix loop (max 5 iterations). The outcome is one of three statuses (`resurrected` | `partially` | `reburied`), with before/after test counts, the accumulated git diff, and the generated `.kiro` pack from Soul Restore. Progress is streamed to `apps/web` as Server-Sent Events and rendered on `/resurrect?repo=...` with a live stage timeline. A replay mode streams a recorded event log so the demo works without Docker or network.

---

## Requirements

### REQ-R1 Job input and work directory

**REQ-R1.1** The worker exposes a job runner that accepts `{ repo: string, autopsyReport: AutopsyReport }` where `repo` matches `^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$`. Malformed input is rejected with a validation error before any clone happens.

**REQ-R1.2** The repo is cloned with `git clone --depth 1` into a fresh temp directory under `WORK_DIR` (env, defaults to the worker host's data disk path). The work dir is never inside the repository checkout of repo-necromancer itself, and each job gets a unique subdirectory (job id) that is cleaned up when the job ends.

**REQ-R1.3** If the clone fails, the job ends immediately with status `reburied` and a clone-failure event; no further stages run.

### REQ-R2 Baseline run in Docker

**REQ-R2.1** The baseline runs in a throwaway `node:22-slim` container with: memory limit `1g` (or `--memory-swap` equal, no swap), CPU limit 2, a hard timeout of 5 minutes, no host mounts except the job's work dir, and network restricted to the npm registry (and GitHub for the clone, which happens on the host before the container starts).

**REQ-R2.2** The baseline command inside the container is `npm install && npm test`. Its stdout/stderr is captured. The run produces a `TestRunResult` with: exit code, duration, and pass/fail counts parsed from the output. Parsers exist for mocha, tap, and ava summary lines; when no summary is recognized, counts are `null` (unknown), and the raw tail (last 200 lines) is kept for the fix loop.

**REQ-R2.3** When the baseline already passes (exit 0 and no failing tests), the job skips the fix stages and reports `resurrected` with zero changes needed, before/after counts equal, and the diff empty.

### REQ-R3 Deterministic upgrade step

**REQ-R3.1** Before any LLM call, the worker applies deterministic fixes in a fixed order, re-running the baseline after each one, stopping at the first one that produces green:

1. add `engines.node` and `.nvmrc` targeting Node 22 LTS;
2. replace deprecated packages from a small curated map (a constant in `packages/core`, e.g. `request`→`undici`-based notes / advisory only, `node-sass`→`sass`, left-pad-style dead packages), editing `package.json`;
3. bump outdated majors one at a time (the smallest set that clears the failing test output when feasible), guided by the AutopsyReport's `outdated-majors` findings.

**REQ-R3.2** Each deterministic fix is recorded as a `Fix` (kind `deterministic`, description, files touched) in the job result, and each re-run is recorded as a `TestRunResult`. Deterministic fixes never call the LLM.

**REQ-R3.3** If test-script/target-dir findings exist in the AutopsyReport (e.g. `tslide`'s test script pointing at a missing directory), the deterministic step also repairs obviously broken `scripts.test` values before the first re-run (point at the existing test dir/file when unambiguous).

### REQ-R4 LLM fix loop

**REQ-R4.1** When deterministic fixes are exhausted and the build is still red, the worker enters a fix loop of at most 5 iterations. Each iteration sends to the LLM provider (via `packages/core/llm`): the failing test output tail, the relevant file contents (files named in the errors, plus `package.json`, capped at N files/bytes), and the AutopsyReport's findings; and asks for a unified diff. `LLM_PROVIDER` selects the provider; tests use `none`/fakes.

**REQ-R4.2** The anthropic provider's request for the fix loop uses a stable system prompt with `cache_control: { type: "ephemeral" }` placed before the per-iteration content, and the worker logs `cache_creation_input_tokens` and `cache_read_input_tokens` for every call. No secrets from the cloned repo are sent to the LLM (no `.env`, no token files; a denylist filter runs on gathered file contents).

**REQ-R4.3** A returned diff is applied only if `git apply --check` passes; otherwise the iteration is recorded as a failed apply (no partial application), the LLM is told about the failure in the next iteration's context, and the loop continues. Each applied diff is a `Fix` of kind `llm`.

**REQ-R4.4** The loop stops when: the run is green; the LLM returns no diff / declines; or two consecutive iterations produce no change in the failing-test signature (no progress). The stop reason is recorded.

### REQ-R5 Result and status

**REQ-R5.1** The final `ResurrectionResult` contains: status (`resurrected` | `partially` | `reburied`), before/after test counts (pass/fail, nullable when unparsable), the full git diff of the work dir vs the clone, the list of `Fix`es applied, the stop reason, the final `TestRunResult`, and the `.kiro` pack generated by calling Soul Restore's `buildKiroPack` on the (post-fix) repo inputs.

**REQ-R5.2** Status rules: `resurrected` when the final run is green; `partially` when failing counts decreased but the run is not green; `reburied` when no improvement was achieved (or the job failed early). Statuses are computed from measured counts only; the UI never displays a number that was not parsed from real output.

**REQ-R5.3** The result also exposes the final `package.json`, `node`/`npm` versions used, and the generated `.kiro` pack for download alongside the diff (zip from `zipPack`).

### REQ-R6 Progress events and SSE

**REQ-R6.1** The worker emits `ResurrectionEvent`s: `{ jobId, repo, stage, message, timestamp (ISO 8601 UTC), data? }`. Stages are a fixed ordered set: `clone`, `baseline`, `upgrade`, `fix-loop`, `result`. The web app exposes `GET /api/resurrect/stream?repo=...` as Server-Sent Events, relaying live events for the matching job.

**REQ-R6.2** Events are persisted per job (append-only log). A `GET /api/resurrect/result?repo=...` endpoint returns the final result. The event log enables replay (REQ-R8) and reconnection.

**REQ-R6.3** When the LLM provider is used, per-iteration token usage (including cache token counts) is attached to the fix-loop events' `data`.

### REQ-R7 Resurrect UI

**REQ-R7.1** `/resurrect?repo=owner/name` (reached via the enabled Resurrect button on the autopsy page) shows: a live stage timeline (the five stages with per-stage status: pending/active/done/failed, animated in the graveyard theme: digging → heartbeat → zombie-rising), a streaming message log, and after completion the final before/after panel (test counts, status, fixes applied, diff viewer, `.kiro` pack download).

**REQ-R7.2** The page works from the SSE stream only (no polling). On completion the before/after panel renders from the result event. Failure renders a "reburied" state with the stop reason.

**REQ-R7.3** The Resurrect button on the autopsy page is enabled and POSTs to `/api/resurrect/start` (creating a job for that repo), then navigates to `/resurrect?repo=...`.

### REQ-R8 Replay mode

**REQ-R8.1** The worker supports `REPLAY_MODE=1`: when a recorded event log exists for a repo (under `fixtures/` or the data dir), the SSE stream replays it with realistic timing (events emitted with their recorded delays, capped so a full demo takes ≤ 90 seconds). No Docker, clone, or LLM calls happen in replay mode.

**REQ-R8.2** Recorded logs exist for the three demo targets: `juampi92/auto-updater`, `kevva/brightness-cli`, `tslide/tslide` (REQ-R9). The replay mode is what the demo video uses.

### REQ-R9 Demo targets

**REQ-R9.1** The feature must demonstrably work against the three recorded targets:
- `juampi92/auto-updater` — baseline 19 passing / 2 failing on Node 22; expected to end `resurrected` or `partially` via the upgrade + fix loop.
- `kevva/brightness-cli` — wildcard `xo`/`ava` devDependencies that now fail lint on modern npm; expected deterministic-fix territory.
- `tslide/tslide` — test script points to a missing directory; expected green after the script repair in REQ-R3.3.

**REQ-R9.2** The before/after numbers shown for these repos come from actual recorded runs, never estimates.

### REQ-R10 Testing posture

**REQ-R10.1** Pure logic (test output parsers, curated map, deterministic fix planners, status computation, event log replay timing) lives in `packages/core` with fast-check property tests. Docker-dependent parts (clone, container run, git apply) sit behind interfaces (`RepoCloner`, `SandboxRunner`, `PatchApplier`) with fake implementations in tests; the real implementations live in `apps/worker`.

**REQ-R10.2** No test requires Docker, network, or an LLM. `LLM_PROVIDER=none` (or a fake provider) is the default in all tests.
