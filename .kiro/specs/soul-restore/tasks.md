# Implementation Plan: Soul Restore

## Overview

Generate a Kiro context pack (steering, resurrection spec, test-on-save hook) from an AutopsyReport plus repo inputs (package.json, README, file tree), with pure deterministic builders in `packages/core`, an optional LLM polish pass, and a UI preview + zip download on the autopsy page.

## Task Dependency Graph

1->2,3,4,5; 2+3+4->6; 6->7; 8->9; 7+9->10; all->11; 11->12

## Tasks

- [x] 1. Extend shared types with KiroPack types
  - Depends on: autopsy task 10 (AutopsyReport type)
  - Add `KiroFile`, `KiroPack`, `RepoTree`, `KiroPackInput` to `packages/core/src/types.ts` (see design.md for shapes)
  - Export all new types from the `packages/core` package entry point
  - Create `packages/core/src/soul-restore/sanitize-path.ts` with `sanitizePath(p): string` stripping `..` segments and enforcing the `.kiro/` prefix; throws `SanitizationError` on escape attempts
  - Create `packages/core/tests/soul-restore/sanitize-path.test.ts` with fast-check property tests: for any input string, output starts with `.kiro/` and contains no `..` segment

- [x] 2. Steering builders (core)
  - Depends on: 1
  - Create `packages/core/src/soul-restore/build-product-steering.ts` with `buildProductSteering(input): KiroFile` returning path `.kiro/steering/product.md` with `---\ninclusion: always\n---` frontmatter and the deterministic `rawSummary` (README excerpt ≤ 400 chars, description, keywords; TODO placeholder when all absent)
  - Create `packages/core/src/soul-restore/build-tech-steering.ts` with `buildTechSteering(input): KiroFile` — current/target Node, package manager, module style, TypeScript presence, dependency table; no LLM
  - Create `packages/core/src/soul-restore/build-structure-steering.ts` with `buildStructureSteering(input): KiroFile` — top-level dirs with label map, top-level files, conventions from real devDependencies signals; no LLM
  - Create `packages/core/tests/soul-restore/build-product-steering.test.ts`, `build-tech-steering.test.ts`, `build-structure-steering.test.ts` — property tests: valid frontmatter on every output; content strings derived from input only; missing data renders TODO placeholders, never invented content

- [x] 3. Resurrection spec builder (core)
  - Depends on: 1
  - Create `packages/core/src/soul-restore/build-resurrection-spec.ts` with `buildResurrectionSpec(input): { requirements, design, tasks }` — one REQ-R{n} per finding, fatal→serious→minor, alphabetical id within severity; acceptance-criterion mapping table from design.md; one `- [ ]` checkbox task per finding with criterion, evidence, fixHint
  - Create `packages/core/tests/soul-restore/build-resurrection-spec.test.ts` with fast-check property tests: every fatal/serious finding maps to exactly one task; every finding (any severity) appears in requirements; unknown finding ids still generate a task from title/evidence/fixHint; tasks ordered fatal first; tasks.md uses the checkbox format

- [x] 4. Test-on-save hook builder (core)
  - Depends on: 1
  - Create `packages/core/src/soul-restore/build-test-hook.ts` with `buildTestHook(input): KiroFile` producing `.kiro/hooks/test-on-save.json` matching the existing hook schema (version v1, hooks[] with name/trigger/description/matcher/action.command/timeout); command from `scripts.test` when real, else `npm test` fallback; matcher derived from TypeScript presence
  - Create `packages/core/tests/soul-restore/build-test-hook.test.ts` — unit tests for real command, npm placeholder fallback, TS vs JS matcher; property test: output always parses as JSON with the required schema fields

- [x] 5. LLM polish pass (core)
  - Depends on: autopsy task 5 (LLM provider module)
  - Extend `packages/core/llm` with `polishProductSummary(rawSummary, repoName, description): Promise<string>` in `none-provider.ts` (returns input unchanged), `anthropic-provider.ts` (cached system prompt with `cache_control: { type: "ephemeral" }`, logs `cache_creation_input_tokens` and `cache_read_input_tokens`), `local-provider.ts`, and `index.ts` (env dispatch, fallback to `rawSummary` on any error)
  - Create `packages/core/tests/llm/polish-product-summary.test.ts` with `LLM_PROVIDER=none`: output equals input; all network mocked; no provider makes a call in tests

- [ ] 6. Pack orchestrator and zip (core)
  - Depends on: 2, 3, 4, 5
  - Create `packages/core/src/soul-restore/build-kiro-pack.ts` with `buildKiroPack(input): KiroPack` — pure orchestrator calling all five builders, running every path through `sanitizePath`, asserting exactly the seven required paths from REQ-S1.1
  - Add `fflate` as an exact-version dependency of `packages/core`
  - Create `packages/core/src/soul-restore/zip-pack.ts` with `zipPack(pack): Promise<Uint8Array>`
  - Create `packages/core/tests/soul-restore/build-kiro-pack.test.ts` with fast-check property tests: output contains exactly the seven paths; every steering file starts with `---\ninclusion: always\n---`; every fatal/serious input finding maps to a task in the generated `tasks.md`; every path starts with `.kiro/` and contains no `..`; identical inputs produce byte-identical outputs (no clock reads inside)
  - Create `packages/core/tests/soul-restore/zip-pack.test.ts` — unzip round-trip: entries equal pack paths/contents; no absolute or `..` entry paths

- [ ] 7. Soul-restore route handler (web)
  - Depends on: 6
  - Create `apps/web/app/api/soul-restore/route.ts` POST handler: validate body (AutopsyReport, owner, name); fetch README and top-level tree via `github.ts` (revalidate 3600); resolve target Node LTS via existing `resolveLtsAlias`; build `KiroPackInput`; call `buildKiroPack`; call `polishProductSummary` and patch `product.md`; `zipPack`; return `{ files, zip: base64 }`
  - Extend `apps/web/lib/github.ts` with a tree/contents listing helper for the repo root
  - Handle all failure modes from the design error table (400 malformed, degraded inputs on GitHub failure, LLM fallback)

- [ ] 8. Restore Soul UI components (web)
  - Depends on: 1 (types only; parallel with 2-7)
  - Create `apps/web/components/RestoreSoulButton.tsx` ("use client"): "Restore Soul" button, loading state "Summoning context…", POSTs report to `/api/soul-restore`, renders `KiroPackPreview` on success, inline error "Soul escaped — try again" on failure, descriptive `aria-label`
  - Create `apps/web/components/KiroPackPreview.tsx` ("use client"): indented file tree grouped under `steering/`, `specs/resurrection/`, `hooks/`; expandable code preview per file (capped 20 lines); "Download .kiro pack (zip)" anchor built from a decoded base64 Blob with `download="{owner}-{name}-kiro-pack.zip"`

- [ ] 9. Wire into autopsy page (web)
  - Depends on: 8
  - Update `apps/web/app/autopsy/page.tsx`: pass the serialised `AutopsyReport` to `RestoreSoulButton`; place it after the findings sections, before the disabled Resurrect button
  - Verify the dark graveyard theme tokens and accessibility (semantic headings, `aria-label` on the download anchor) carry over

- [ ] 10. Integration test with fixture data
  - Depends on: 7, 9
  - Create `packages/core/tests/soul-restore/soul-restore-integration.test.ts`: use the Dead repo fixture from the autopsy feature; mock all network; `LLM_PROVIDER=none`; assert the pack contains all seven files, `tasks.md` includes one task per finding (including `node-eol` with acceptance criterion "npm install && npm test pass on Node 22"-style wording), and the zip round-trips
  - Add a route-handler level test (mocked fetch) asserting `/api/soul-restore` returns 200 with `{ files, zip }` and that a README-fetch failure still yields a valid pack with TODO placeholders

- [ ] 11. Build and typecheck verification
  - Depends on: all
  - Run `pnpm --filter ./packages/core exec tsc --noEmit` and the full vitest suite for `packages/core` (all network mocked, `LLM_PROVIDER=none`)
  - Run `pnpm --filter ./apps/web exec next build` and confirm it passes
  - Fix any strict-mode or lint failures introduced by the feature

- [ ] 12. Commit and update spec status
  - Depends on: 11
  - Commit with message referencing the spec: `soul-restore: tasks 1-N - Kiro context pack generation`
  - Mark tasks complete in this file as each lands (imperative commit messages referencing the spec task, per structure conventions)

## Notes

- `buildKiroPack` and all builders are pure; timestamps injected by the caller; identical input → byte-identical pack
- All LLM interaction limited to the `product.md` summary paragraph; `LLM_PROVIDER=none` is the default and the only provider used in tests
- fast-check property invariants: valid frontmatter always, fatal/serious→task mapping always, no path outside `.kiro/`
- Zip built with `fflate` (zero native deps, works in Node and browser)
- No `any` in `packages/core`; strict TypeScript everywhere; `next build` must pass
- Demo replay: pack generation for cached repos works from cached autopsy data; live GitHub calls all use `revalidate: 3600`
