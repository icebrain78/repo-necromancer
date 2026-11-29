# Implementation Plan: Autopsy Fixes

## Overview

Four targeted fixes for bugs found against real repos. All changes are in `packages/core` (pure functions) except the Kiro hooks, which live in `.kiro/hooks/`. No new modules; no new types. Each task carries a verification step; tasks that touch `apps/web` indirectly (via shared types in `packages/core`) include a `next build` check.

## Task Dependency Graph

1->2->3; 4 independent

## Tasks

- [x] 1. Fix `extractNodeVersion` to handle operator whitespace and `x` wildcards
  - Depends on: none
  - In `packages/core/src/extract-node-version.ts`, update `parseMajor` to consume optional whitespace after the operator prefix: change `/^[v^~>=<!]+/` to `/^[v^~>=<!]+\s*/`
  - After stripping the operator+space, treat the result as unknown when it is exactly `"*"`, `"x"`, or `""` (return `null`); `"4.x"` strips the `.x` suffix and returns `"4"`; a leading integer is still extracted by the existing `/^(\d+)/` match
  - Add or update tests in `packages/core/tests/extract-node-version.test.ts`:
    - Regression unit test: `extractNodeVersion(">= 0.11.x", undefined)` → `"0"`
    - Regression unit test: `extractNodeVersion(">= 16", undefined)` → `"16"`
    - Regression unit test: `extractNodeVersion("~ 4", undefined)` → `"4"`
    - Regression unit test: `extractNodeVersion("*", undefined)` → `null`
    - Regression unit test: `extractNodeVersion("x", undefined)` → `null`
    - Regression unit test: `extractNodeVersion("4.x", undefined)` → `"4"`
    - Property test: `fc.string().map(op => op + ' ' + digits)` where `digits` is a numeric string → result equals the numeric string
    - All existing tests must continue to pass
  - Verification: `pnpm --filter ./packages/core run test` passes; `pnpm --filter ./packages/core exec tsc --noEmit` passes; `pnpm --filter ./apps/web exec next build` passes

- [x] 2. Fix `buildRuntimeFinding` to always emit `node-version-unknown` and handle Node 0.x as EOL
  - Depends on: 1
  - In `packages/core/src/autopsy/build-runtime-finding.ts`:
    - Remove the early-return `if (majorVersion === null && eolDate === null) return []`
    - Add a guard at the top: `if (majorVersion === 0) return [node-eol fatal finding with hardcoded evidence "Node.js 0.x reached end-of-life on 2016-04-30 (end of 0.12 maintenance)."]`
    - Change the existing `if (majorVersion === null || majorVersion === 0)` guard to `if (majorVersion === null)` (the `=== 0` arm is now handled above)
    - The resulting logic order: `0` → EOL fatal; `null` → version-unknown minor; `eolDate null` → `[]`; past EOL → EOL fatal; future EOL → `[]`
  - Add or update tests in `packages/core/tests/autopsy/build-runtime-finding.test.ts`:
    - Regression unit test: `buildRuntimeFinding(null, null)` → `[{ id: 'node-version-unknown', severity: 'minor' }]` (was `[]`)
    - Regression unit test: `buildRuntimeFinding(null, "2020-01-01")` → `[{ id: 'node-version-unknown', severity: 'minor' }]`
    - Regression unit test: `buildRuntimeFinding(0, null)` → `[{ id: 'node-eol', severity: 'fatal' }]`
    - Regression unit test: `buildRuntimeFinding(0, "2099-01-01")` → `[{ id: 'node-eol', severity: 'fatal' }]` (0 is always EOL)
    - Existing positive-major tests unchanged
  - Verification: `pnpm --filter ./packages/core run test` passes; `pnpm --filter ./packages/core exec tsc --noEmit` passes; `pnpm --filter ./apps/web exec next build` passes

- [x] 3. Fix `pickCauseOfDeath` to rank by severity first, then category priority, then id
  - Depends on: 2
  - In `packages/core/src/autopsy/pick-cause-of-death.ts`, rewrite the comparator in the `reduce` call:
    - Step 1: compare `SEVERITY_RANK[finding.severity]` — lower value wins (fatal=0, serious=1, minor=2)
    - Step 2 (same severity only): compare `slotOf(finding)` — lower slot index wins
    - Step 3 (same slot): alphabetical `finding.id`
    - The `PRIORITY_SLOTS` array and `slotOf` helper are unchanged
  - Add or update tests in `packages/core/tests/autopsy/pick-cause-of-death.test.ts`:
    - Regression unit test: `[{ id: 'deprecated-deps', severity: 'serious' }, { id: 'known-vulns', severity: 'minor' }]` → result is `deprecated-deps`
    - Property test: for any array where the highest-severity tier has exactly one finding, that finding is the result
    - Property test: result is always a member of the input array (existing; must still pass)
    - Property test: empty input → null (existing; must still pass)
  - Verification: `pnpm --filter ./packages/core run test` passes; `pnpm --filter ./packages/core exec tsc --noEmit` passes; `pnpm --filter ./apps/web exec next build` passes

- [x] 4. Add Kiro agent hooks for core typecheck, web build, and spec-status README update
  - Depends on: none
  - Create `.kiro/hooks/core-typecheck.json`:
    - `version: "v1"`, one hook entry with `trigger: "PostFileSave"`, `matcher: "packages/core/.*\\.ts$"`, `action.type: "command"`, command: `cd /mnt/external/work/repo-necromancer && pnpm --filter ./packages/core exec tsc --noEmit && pnpm --filter ./packages/core run test`
  - Create `.kiro/hooks/web-build.json`:
    - `version: "v1"`, one hook entry with `trigger: "PostFileSave"`, `matcher: "apps/web/.*\\.(ts|tsx)$|next\\.config\\.|tailwind\\.config\\.|postcss\\.config\\."`, `action.type: "command"`, command: `cd /mnt/external/work/repo-necromancer && pnpm --filter ./apps/web exec next build`
  - Create `.kiro/hooks/spec-status.json`:
    - `version: "v1"`, one hook entry with `trigger: "PostFileSave"`, `matcher: "\\.kiro/specs/.*/tasks\\.md$"`, `action.type: "agent"`, prompt: "A spec tasks.md file was just saved. Count the completed (checked) and total tasks for every spec under .kiro/specs/, then update the 'Status' section of README.md with a table showing spec name, completed tasks, and total tasks. Use only the checkbox state (- [x] vs - [ ]) in each tasks.md to determine completion."
  - Verify JSON is well-formed: `python3 -c "import json; [json.load(open(f)) for f in ['.kiro/hooks/core-typecheck.json', '.kiro/hooks/web-build.json', '.kiro/hooks/spec-status.json']]"` passes
  - Verification: `pnpm --filter ./apps/web exec next build` passes (no web files changed, build must already be green)
