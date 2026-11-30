# Demo Polish – Requirements

## Overview

Three days remain before the Kiroween 2026 deadline. This spec closes the gaps between the existing features (graveyard, autopsy, soul-restore, resurrect) and a judge-ready demo: a connected flow, a recorded resurrection that plays without Docker or an LLM, a Halloween look, a landing page, a complete coroner narrative and a README. Tasks are ordered by demo value.

Product rule: numbers shown in the UI or docs must come from measured data (parsed `TestCounts`, recorded runs). Nothing is fabricated; strings like "19 passing / 2 failing -> 21 passing" in this spec are format examples only.

---

## Requirements

### REQ-D1 End-to-end flow

**REQ-D1.1** The autopsy page's `ResurrectButton` is an enabled link/button labelled "Resurrect". It navigates to `/resurrect?repo={owner}/{name}` (URL-encoded) and carries the page's `AutopsyReport` to that page so the job can start with it (for example via `sessionStorage` keyed by repo, or a POST body from the autopsy page).

**REQ-D1.2** `/resurrect` starts the job with that `AutopsyReport` in the request body. If the report is missing (direct visit), the page fetches or rebuilds it before starting, or shows an error state; it never starts a job with an empty report.

**REQ-D1.3** Graveyard tombstones with status `Dead` continue to link to `/autopsy?repo={owner}/{name}` (REQ-A1.1 of autopsy is unchanged and covered by a regression test).

### REQ-D2 Replay recording

**REQ-D2.1** When a live job finishes with status `resurrected`, the worker writes `REPLAY_DIR/<owner>__<name>.json` containing `{ repo, recordedAt, events, result }`: the full ordered event log and the final result JSON. Jobs with any other status write nothing. Write failures are logged and never fail the job.

**REQ-D2.2** The write is atomic (temp file + rename) and the file name is built only from a validated repo (`assertValidRepo`), so no path traversal is possible.

**REQ-D2.3** The worker exposes whether a recording exists for a repo. The web resurrect page shows a "Watch recorded resurrection" option when one exists, and plays it through the existing replay path with original timing. Playback needs no Docker, network or LLM.

**REQ-D2.4** The worker reads both the new `.json` recordings and the existing `.jsonl` fixtures, so current demo fixtures keep working. Malformed files are treated as "no recording".

**REQ-D2.5** A real recording for `juampi92/auto-updater` is committed under `fixtures/replays/`. If a live run is impossible in the time available, the task is reported as blocked rather than committing a synthesized file labelled as a recording.

### REQ-D3 Halloween UI

All effects use CSS or Canvas only. No WebGL or heavy 3D.

**REQ-D3.1** Global background: a moonlit graveyard (moon, silhouettes, gradient) and a slow drifting fog layer behind content.

**REQ-D3.2** `TombstoneCard` is tombstone-shaped (rounded arch top, engraved text style).

**REQ-D3.3** The autopsy page is styled as a coroner's report: paper-like header block, case number derived from the repo, "Cause of death" field, findings as numbered entries.

**REQ-D3.4** The resurrection view shows a timeline of three stages: dig (clone/analyze), heartbeat (build/test/fix loop), rising (result). The active stage animates; completed stages are marked.

**REQ-D3.5** When status is `resurrected`, a zombie-rising animation plays and the before/after test counts are shown in the form "N passing / M failing -> K passing", built from the parsed `TestCounts`. When counts are null, the UI shows "unknown".

**REQ-D3.6** On failure, a "reburied" animation plays (tombstone sinks, soil covers it) with the failure reason.

**REQ-D3.7** `prefers-reduced-motion: reduce` disables fog drift, zombie-rising, heartbeat pulse and reburied motion. Final states are shown statically and all information remains available.

**REQ-D3.8** Text and interactive elements meet WCAG AA contrast (4.5:1 normal text, 3:1 large text and UI components) against the themed backgrounds. Animations are decorative (`aria-hidden`) and status changes are announced through an `aria-live` region.

### REQ-D4 Landing page

**REQ-D4.1** `/` shows a one-line pitch, the repo URL input (existing `GraveyardInput` behaviour) and three one-click demo graves: `juampi92/auto-updater`, `lambtron/medium-cli`, `tslide/tslide`.

**REQ-D4.2** Clicking a demo grave navigates to its autopsy page without further input.

### REQ-D5 Coroner narrative

**REQ-D5.1** The narrative request uses a `max_tokens` large enough that a 3-5 sentence narrative is never truncated, in both the Anthropic and local providers.

**REQ-D5.2** `NARRATIVE_SYSTEM_PROMPT` instructs the model to write 3 to 5 sentences. The system prompt remains the first, cached block, and `cache_creation_input_tokens` / `cache_read_input_tokens` logging is unchanged.

**REQ-D5.3** If the provider reports a length stop (`stop_reason === 'max_tokens'` or `finish_reason === 'length'`), the provider logs a warning. The result is still returned.

### REQ-D6 README

**REQ-D6.1** `README.md` at the repo root contains: what it is, screenshot placeholders (`docs/screenshots/*.png` with alt text), how to run web + worker + Docker, an environment variable table, and a "How Kiro was used" section.

**REQ-D6.2** The Kiro section lists every spec under `.kiro/specs/`, the hooks in `.kiro/hooks/`, the steering files in `.kiro/steering/`, the Kiro CLI pipeline used by Soul Restore and the property-based tests (Vitest + fast-check). Entries are generated from the actual directory contents, not recalled from memory.

**REQ-D6.3** The README contains no performance or accuracy numbers that were not measured.

### REQ-D7 Verification

**REQ-D7.1** Each task is complete only when the core Vitest suite, `tsc --noEmit` for the touched packages, and `next build` for `apps/web` all pass.
