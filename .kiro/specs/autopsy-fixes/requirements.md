# Autopsy Fixes – Requirements

## Overview

Bugs found by running the app against real repositories (lambtron/medium-cli, tslide/tslide). This spec fixes the Node.js version extraction, the cause-of-death ranking, the consistency of the runtime finding, and adds Kiro agent hooks for continuous verification during development.

---

## Requirements

### REQ-B1 extractNodeVersion parsing (bug 1)

**REQ-B1.1** `extractNodeVersion` must parse `engines.node` values with whitespace after the operator, e.g. `">= 0.11.x"`, `">= 16"`, `"~ 4"`. Today the operator-stripping regex only handles `>=16` without the space, so `">= 0.11.x"` yields `null` and the tombstone shows "Node.js version could not be determined".

**REQ-B1.2** `x` wildcards must be resolved to their numeric base: `"0.11.x"` → major `0`, minor `11`; `"4.x"` → major `4`; `"*"` must remain unresolvable (unknown), because `engines.node: "*"` genuinely does not constrain the runtime. `"x"` alone (no digits) must also remain unknown.

**REQ-B1.3** When a wildcard-bearing range like `">= 0.11.x"` resolves, the extracted version is the numeric base of the first comparator operand: `0.11` → major version `0`, minor `11`. The function returns the major version `"0"`. Node.js 0.x is ancient, and the resulting EOL check must treat Node 0 as EOL.

**REQ-B1.4** `majorVersion === 0` must flow through the EOL path, not the "unknown" path: `buildRuntimeFinding` currently treats `majorVersion === 0` as unknown (bug 3 overlaps); a resolved Node 0 (e.g. from `">= 0.11.x"` on lambtron/medium-cli) must produce the fatal `node-eol` finding, since every 0.x release is long past EOL.

**REQ-B1.5** The documented behaviour from REQ-5.2 (graveyard) still holds for normal ranges: `">=16.0.0 <18"` → `16`, `"lts/gallium"` resolved via `resolveLtsAlias` → `16`, `.nvmrc` first-line parsing unchanged.

**REQ-B1.6** The endoflife.date API has no entry for Node 0.x; the EOL client therefore returns an error for major 0. The runtime analysis must special-case major 0 as EOL regardless of the API response, so that `">= 0.11.x"` repos get a fatal `node-eol` finding with evidence citing the Node 0.x EOL (2016-04-30, end of Node 0.12 maintenance; any 0.x predates all LTS lines).

### REQ-B2 pickCauseOfDeath ranking (bug 2)

**REQ-B2.1** `pickCauseOfDeath` must rank findings by **severity first**: all `fatal` findings outrank all `serious` findings, which outrank all `minor` findings. Only within the same severity does category priority apply. Today a minor `known-vulns` (LOW) finding wins over a serious `deprecated-deps` finding because category priority is checked before severity.

**REQ-B2.2** Within a severity tier, category priority order is: `archived-repo` > `node-eol` > `known-vulns` (matching that severity's own sub-order: CRITICAL/HIGH before MODERATE before LOW) > `deprecated-deps` > `outdated-majors` > hygiene findings (`missing-lockfile` > `dead-ci` > `missing-test-script`) > `node-version-unknown`. This preserves the relative category ordering from REQ-A4.1 but applies it per tier, not globally.

**REQ-B2.3** Among equal severity and category, the finding with the alphabetically first `id` wins. The result is always a member of the input array; `null` only for empty input.

**REQ-B2.4** The observed failure case must be fixed: with findings `{ deprecated-deps: serious, known-vulns: minor (2 LOW) }`, the cause of death must be `deprecated-deps`, not `known-vulns`.

### REQ-B3 Runtime finding consistency (bug 3)

**REQ-B3.1** When `majorVersion` cannot be determined from the repo (no `engines`, no `.nvmrc`, unparseable values, or `"*"`), the autopsy must always emit the minor `node-version-unknown` finding. Today the early return `majorVersion === null && eolDate === null → []` swallows the case: tslide/tslide has no resolvable version and no EOL date, so no runtime finding appears at all.

**REQ-B3.2** The `node-version-unknown` finding keeps its current shape: `id: "node-version-unknown"`, `category: "runtime"`, `severity: "minor"`, title "Node.js version could not be determined", evidence mentioning engines/`.nvmrc`/`.node-version`, and a fix hint suggesting `engines` or `.nvmrc`.

**REQ-B3.3** A resolved major version with a future EOL date (healthy runtime) still produces no finding; a resolved major version with a past EOL date still produces the fatal `node-eol` finding. Only the null-version path changes.

### REQ-B4 Kiro agent hooks (bug 4)

**REQ-B4.1** A `PostFileSave` hook matching `packages/core/**/*.ts` runs TypeScript typecheck and the vitest suite for `packages/core`. A failing check surfaces the failure to the agent so the next message sees it.

**REQ-B4.2** A `PostFileSave` hook matching `apps/web/**/*.ts`, `apps/web/**/*.tsx`, `next.config.*`, `tailwind.config.*`, or `postcss.config.*` runs `pnpm --filter ./apps/web exec next build` so UI changes are verified by a production build.

**REQ-B4.3** A hook on change of `.kiro/specs/**/tasks.md` updates the `README.md` "Status" section with completed spec tasks (task counts per spec, checked-off status), so the README status reflects real progress.

**REQ-B4.4** All hook files use the documented Kiro v2 hook file format: JSON at `.kiro/hooks/<id>.json` with `version`, `hooks[]` of `{ name, trigger, matcher, action: { type: "command", command } }`. Command hooks receive session context on stdin; exit 0 is success.

### REQ-B5 Non-functional

**REQ-B5.1** All changes to `packages/core` are pure-function changes covered by unit and fast-check property tests, including the new whitespace/wildcard engine parsing and the severity-first ranking.

**REQ-B5.2** The real-repo regressions are covered by regression tests using the reported cases: `engines.node: ">= 0.11.x"` → major 0 → EOL fatal finding (medium-cli case); no version info → `node-version-unknown` finding (tslide case); minor-vulns-over-serious-deps ranking inversion.

**REQ-B5.3** No UI text or docs claim measured numbers that were not measured; the EOL date for Node 0.x cited in evidence is the known public one.
