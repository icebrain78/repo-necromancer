# Soul Restore – Requirements

## Overview

From an existing `AutopsyReport` plus the dead repo's `package.json`, README and file tree, generate a Kiro context pack (`.kiro/`) for the dead repository so that development can continue in Kiro: steering documents (product, tech, structure), a resurrection spec (requirements, design, tasks with one task per autopsy finding), and a test-on-save hook. A "Restore Soul" button on the autopsy page previews the pack as a file tree and offers a zip download.

Generation is split into pure deterministic builders in `packages/core` (templates filled from structured data) plus an optional LLM pass that only rewrites the product summary paragraph.

---

## Requirements

### REQ-S1 Context pack contents

**REQ-S1.1** `packages/core` exposes a pure function `buildKiroPack(input: KiroPackInput): KiroPack` where `KiroPack` is a map of output file paths (all under `.kiro/`) to file contents. The pack contains exactly:

```
.kiro/steering/product.md
.kiro/steering/tech.md
.kiro/steering/structure.md
.kiro/specs/resurrection/requirements.md
.kiro/specs/resurrection/design.md
.kiro/specs/resurrection/tasks.md
.kiro/hooks/test-on-save.json
```

**REQ-S1.2** Every steering file starts with frontmatter containing `inclusion: always`. The frontmatter is valid YAML of the form:

```
---
inclusion: always
---
```

**REQ-S1.3** All steering content is derived from real repo data (package.json fields, README text, file tree, autopsy findings). The builders never invent project names, dependencies, scripts, directory names, version numbers or dates. When a data point is missing, the template renders an explicit placeholder sentence such as `TODO: no README found — describe the product here.` rather than fabricated content.

### REQ-S2 Steering documents

**REQ-S2.1** `product.md` describes what the repo does, based on: the repo name, the README's first heading and first paragraph (truncated to 400 chars), `package.json` `description`, and keywords. It includes a `summary` paragraph that is the single LLM-rewritable section (REQ-S5).

**REQ-S2.2** `tech.md` describes the repo's stack: current Node version (from `.nvmrc`/`engines` as reported in the autopsy), the target Node LTS (resolved via the existing `resolveLtsAlias`, i.e. the newest active LTS), the package manager inferred from the lockfile found at autopsy time, and the dependency list (name + declared range) from `package.json`.

**REQ-S2.3** `structure.md` describes the repo layout and conventions, derived from the file tree: top-level directories with a short generated description (e.g. `src/ — source code`, `test/ — tests`), plus conventions inferred from real signals only (test framework from `devDependencies`, module style ESM/CJS from `package.json` `type`, TypeScript presence from `devDependencies`).

**REQ-S2.4** `tech.md` and `structure.md` never call the LLM; only the `product.md` summary paragraph does (REQ-S5.1).

### REQ-S3 Resurrection spec

**REQ-S3.1** `requirements.md` contains one `REQ-R{n}` requirement block per autopsy finding, ordered fatal first, then serious, then minor, with stable ordering (alphabetical by finding `id` within the same severity). Each requirement states the finding's `evidence` verbatim and an acceptance criterion derived from the finding's `fixHint`, such as `npm test passes on Node 22` for the runtime/EOL finding, `npm install completes with zero deprecated dependencies` for the deprecated-deps finding, and `a lockfile exists at the repo root` for the missing-lockfile finding.

**REQ-S3.2** `design.md` contains one section per requirement with a short deterministic remediation plan built from the finding's `fixHint` and category (no invented details), plus a shared "Sandbox and verification" section describing how fixes are verified (install, build, test on the target Node LTS inside the worker sandbox).

**REQ-S3.3** `tasks.md` contains one checkbox task per requirement, in the same order, each with the acceptance criterion from REQ-S3.1 as its completion condition. The file uses the same checkbox format as this project's own specs (`- [ ] n. ...`).

**REQ-S3.4** The mapping from findings to requirements/tasks is complete: every finding with severity `fatal` or `serious` must produce a task; `minor` findings also produce tasks (one task per finding, all severities). A finding with an unknown `id` still produces a generic task from its `title`, `evidence` and `fixHint` — the mapping must not drop findings.

### REQ-S4 Test-on-save hook

**REQ-S4.1** The pack includes `.kiro/hooks/test-on-save.json` with a valid hook configuration that runs the repo's test command on file save. The hook command is derived from `package.json` `scripts.test` when present and not the npm placeholder; otherwise it falls back to `npm test` and the hook config notes the placeholder. The JSON matches the shape of the existing hook files in this repo's `.kiro/hooks/`.

### REQ-S5 LLM polish pass (optional)

**REQ-S5.1** `packages/core/llm` gains `polishProductSummary(rawSummary: string, repoName: string, description: string): Promise<string>` using the existing provider interface and `LLM_PROVIDER` selection (`none` | `local` | `anthropic`). The LLM may only rewrite the product `summary` paragraph; it receives `rawSummary`, `repoName` and `description`, never secrets or file contents beyond the README excerpt. With `LLM_PROVIDER=none` (the default and the test configuration) the deterministic `rawSummary` is returned unchanged and no network call is made.

**REQ-S5.2** On any LLM failure the original deterministic summary is used; the pack always builds.

**REQ-S5.3** The Anthropic provider sends the stable system prompt first with `cache_control: { type: "ephemeral" }` and logs `cache_creation_input_tokens` and `cache_read_input_tokens` per call, consistent with the autopsy feature.

### REQ-S6 Determinism and safety

**REQ-S6.1** `buildKiroPack` is pure: given the same input it produces byte-identical output; `generatedAt`-style timestamps are injected by the caller, not read from the clock inside the builders.

**REQ-S6.2** Every output path is validated to start with `.kiro/` and to contain no `..` segments; inputs derived from the repo (file tree entries, package names, finding strings) are treated as untrusted data when interpolated into markdown, so a malicious repo cannot escape the pack or inject file paths.

**REQ-S6.3** No content from the scanned repo's files other than the README excerpt, `package.json` fields and file tree is embedded in LLM prompts (REQ-S5.1); no secrets ever reach the LLM.

### REQ-S7 Property-based tests

**REQ-S7.1** fast-check property tests for `buildKiroPack` assert, for arbitrary generated inputs: (a) every steering file's output starts with valid `---\ninclusion: always\n---` frontmatter; (b) every fatal or serious finding in the input maps to exactly one task in `tasks.md`; (c) every output path starts with `.kiro/` and contains no `..`; (d) the set of output paths is exactly the seven files from REQ-S1.1.

**REQ-S7.2** Property tests for the zip builder assert: the zip contains exactly the pack's files under the same relative paths, and zip entries never escape the archive root (no absolute paths, no `..`).

**REQ-S7.3** All tests mock every network call; `LLM_PROVIDER=none` in all tests.

### REQ-S8 UI

**REQ-S8.1** The autopsy page shows a "Restore Soul" button (client component) that opens a pack preview panel without leaving the page. The preview fetches or receives the pack file tree (paths grouped under `steering/`, `specs/resurrection/`, `hooks/`) and renders it as an indented tree in the dark graveyard theme.

**REQ-S8.2** The preview panel includes a "Download .kiro pack (zip)" button that downloads a zip of the generated pack named `{owner}-{name}-kiro-pack.zip` (client-side Blob download, same pattern as the autopsy report download).

**REQ-S8.3** Pack generation happens in a server context (route handler or server action) that reuses the autopsy report plus freshly fetched repo inputs (package.json, README, tree via existing `github.ts` clients, cached with `revalidate: 3600`); the client never builds the pack itself.

**REQ-S8.4** While the LLM polish pass runs, the UI works entirely from the deterministic pack; the polished summary is a progressive enhancement. The UI degrades gracefully when pack generation or the LLM fails (error state, no unhandled crash).

**REQ-S8.5** The "Restore Soul" flow is demo-replayable: for cached/demo repos the pack can be generated from cached autopsy data without live GitHub calls.

### REQ-S9 Non-functional

**REQ-S9.1** TypeScript strict mode; no `any` in `packages/core`.

**REQ-S9.2** The web app must pass `next build` after the feature is added.

**REQ-S9.3** All user-facing text and generated pack content is in English.
