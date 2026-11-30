# Repo Necromancer

Resurrect abandoned GitHub repositories: diagnose why they died, bring the build back to green, and restore their soul as Kiro context (steering, specs, hooks).

Built for Kiroween 2026 (Resurrection category) with Kiro.

## What it does

1. **Graveyard**: enter a GitHub URL. Each repo becomes a tombstone (last commit, language, build status).
2. **Autopsy**: static analysis of `package.json`, runtime EOL, npm deprecations and OSV vulnerabilities produces a "cause of death" report with a coroner's narrative.
3. **Soul Restore**: generates `.kiro/steering` (product, tech, structure), a resurrection spec (requirements, design, tasks) and a test hook for the dead repo, downloadable as a zip.
4. **Resurrect**: in a Docker sandbox the worker runs the baseline build and tests, applies deterministic dependency fixes, then asks the LLM for patches and retries up to 5 times. The event stream drives the dig, heartbeat and zombie-rising animations. A failed run is "reburied".

Scope: Node.js repositories.

## Screenshots

![Graveyard with tombstones](docs/screenshots/graveyard.png)
![Autopsy page styled as a coroner's report](docs/screenshots/autopsy.png)
![Resurrection timeline and zombie rising](docs/screenshots/resurrect.png)

The image files are placeholders and are not committed yet.

## Running it

Requirements: Node.js 22, pnpm 9 or newer, Docker (live resurrections only).

```bash
pnpm install

# Worker (HTTP on :4000)
pnpm --filter @repo-necromancer/worker start

# Web (Next.js on :3000), in a second terminal
WORKER_URL=http://localhost:4000 pnpm --filter ./apps/web dev
```

### Docker

The worker runs each build in a throwaway `node:22-slim` container through the local Docker CLI, so the Docker daemon must be running on the worker host. Pull the image once with `docker pull node:22-slim`. The work directory (`WORK_DIR`) must be outside this checkout; the worker refuses to start otherwise.

### Replay mode (no Docker, no LLM)

Replay uses only real recordings: `fixtures/replays/<owner>__<name>.json`, written by the worker after a live `resurrected` job. Nothing is synthesized. Start the worker with `REPLAY_MODE=1` to serve a recording whenever one exists for the requested repo.

On the resurrect page, "Watch recorded resurrection" appears only when a recording exists. The replay view shows "Recorded live run on <recordedAt>" with the node and npm versions from that run. If a repo has no recording, the page says so and offers only a live run. Currently `juampi92/auto-updater` is the only recorded repo.

The worker rejects files marked `synthesized`. The synthesized event logs for `tslide/tslide`, `kevva/brightness-cli` and `juampi92/auto-updater` are test-only data in `apps/worker/tests/fixtures/*.jsonl`. They are never replayed and their outcomes were not observed.

### Verify

```bash
pnpm -r test
pnpm -r typecheck
pnpm --filter ./apps/web exec next build
```

## Environment variables

| Variable | Used by | Purpose | Default |
|---|---|---|---|
| `GITHUB_TOKEN` | web | Bearer token for GitHub REST calls (raises rate limits) | unset (anonymous) |
| `WORKER_URL` | web | Base URL of the worker | `http://localhost:4000` |
| `PORT` | worker | Worker HTTP port | `4000` |
| `REPLAY_MODE` | worker | `1` serves recordings when one exists | off |
| `REPLAY_DIR` | worker | Directory for recordings (read and written) | `fixtures/replays` |
| `WORK_DIR` | worker | Job work directory, must be outside the checkout | `<os tmpdir>/repo-necromancer-work` |
| `LIVE_RUNS_PER_DAY` | worker | Max live resurrections per UTC day (counters in `WORK_DIR/usage.json`) | `5` |
| `LLM_CALLS_PER_DAY` | worker | Max billed LLM requests per UTC day | `25` |
| `MAX_FIX_ITERATIONS` | worker | Max LLM patch attempts per job | `3` |
| `LLM_PROVIDER` | core | `anthropic`, `local` or `none` | `none` |
| `ANTHROPIC_API_KEY` | core | Claude API key (`anthropic` provider) | unset |
| `ANTHROPIC_MODEL` | core | Claude model name | `claude-3-5-haiku-20241022` |
| `LOCAL_LLM_BASE_URL` | core | OpenAI-compatible endpoint, e.g. Ollama (`local` provider) | unset |
| `LOCAL_LLM_MODEL` | core | Model name for the local endpoint | `llama3` |

Keys are read from the environment only. Secrets found in scanned repos are filtered before any LLM call.

## How Kiro was used

The project was built spec-first. Each feature has a spec in `.kiro/specs/<feature>/` (requirements, design, tasks) and was implemented task by task with the Kiro CLI; commits reference the spec task.

### Specs

- `autopsy`
- `autopsy-fixes`
- `demo-polish`
- `graveyard`
- `resurrect`
- `soul-restore`

### Hooks (`.kiro/hooks/`)

- `core-typecheck.json`: on saving a file in `packages/core`, runs `tsc --noEmit` and the core tests.
- `spec-status.json`: on saving a spec `tasks.md`, updates the Status table below.
- `web-build.json`: on saving web sources or config, runs `next build` for `apps/web`.

### Steering (`.kiro/steering/`)

- `product.md`
- `structure.md`
- `tech.md`

### Soul Restore pipeline

Soul Restore turns an autopsy report into a `.kiro/` pack. Pure, deterministic generators in `packages/core/src/soul-restore` build the three steering files, the `resurrection` spec and a `test-on-save` hook, and `build-kiro-pack` validates every output path. The route handler then asks the LLM to polish the product summary and falls back to the unpolished text on failure. The pack is returned as a zip.

### Property-based tests

Tests use Vitest and fast-check. Generators, parsers and formatters in `packages/core` (autopsy builders, Kiro pack builders, recording round-trip, test-output parsing, before/after formatter, palette contrast) have property tests under `packages/core/tests/`. A separate test checks the reduced-motion CSS block. No test calls a real LLM, Docker or the network.

## Status

| Spec | Completed | Total |
|---|---|---|
| autopsy | 10 | 10 |
| autopsy-fixes | 4 | 4 |
| demo-polish | 6 | 6 |
| graveyard | 13 | 13 |
| resurrect | 12 | 12 |
| soul-restore | 12 | 12 |
