# Autopsy Fixes – Design

## Overview

Four targeted fixes: (1) operator-whitespace and `x`-wildcard parsing in `extract-node-version.ts`, (2) severity-first ranking in `pick-cause-of-death.ts`, (3) unconditional `node-version-unknown` emission in `build-runtime-finding.ts`, and (4) three Kiro hook files. No new modules; no new types. All changes are in `packages/core` except the hooks, which go in `.kiro/hooks/`.

---

## Fix 1 – `extractNodeVersion` whitespace + wildcard handling

### File: `packages/core/src/extract-node-version.ts`

The `parseMajor` helper currently strips operators with `/^[v^~>=<!]+/` before reading the leading digit. This fails when there is a space between the operator and the version number (e.g. `">= 0.11.x"`), and it doesn't handle `x` wildcards.

**New `parseMajor` behaviour (after the `lts/` guard):**

```
1. Remove operator prefix: /^[v^~>=<!]+\s*/ (add \s* to consume the space)
2. After stripping, if the token is exactly "*", "x", or "" → return null (unbounded)
3. Extract first integer group: /^(\d+)/
4. If no integer match → return null
5. Return the matched integer as a string
```

The only change to `extractNodeVersion` itself is to trim the first line of `.nvmrc` *and* each individual range token of a space-separated multi-comparator value; otherwise the existing priority logic (engines first, nvmrc second) is unchanged.

### Special case: major version 0 is EOL

`extractNodeVersion` returns `"0"` for `">= 0.11.x"`. The caller (`autopsy/page.tsx`) converts this to `majorVersion: 0` via `parseInt`. The current `buildRuntimeFinding` exits early when `majorVersion === 0` treating it as unknown (bug 3 overlap). Fix is in `build-runtime-finding.ts` (Fix 3 below): `0` must pass through the EOL path, not the unknown path.

For the EOL API call: `fetchEolDate(0)` will fail or return an error because endoflife.date has no `/api/nodejs/0.json` endpoint. The autopsy page already handles `fetchEolDate` failures by passing `eolDate: null` to `buildRuntimeFinding`. We special-case `majorVersion === 0` in `buildRuntimeFinding`: when `majorVersion === 0`, always emit the fatal `node-eol` finding regardless of `eolDate`, using the hardcoded evidence date `2016-04-30` (the end of Node 0.12 maintenance, the last 0.x release).

```ts
// build-runtime-finding.ts — special case for 0.x
if (majorVersion === 0) {
  return [{
    id: 'node-eol',
    category: 'runtime',
    severity: 'fatal',
    title: 'Node.js 0.x is end-of-life',
    evidence: 'Node.js 0.x reached end-of-life on 2016-04-30 (end of 0.12 maintenance).',
    fixHint: 'Upgrade to an LTS release of Node.js (Node.js 20 or 22 as of 2025).',
  }];
}
```

### Property test updates (`extract-node-version.test.ts`)

New fast-check arbitraries:

| Input | Expected output |
|---|---|
| `">= 0.11.x"` | `"0"` |
| `">= 16"` | `"16"` |
| `"~ 4"` | `"4"` |
| `"*"` | `null` |
| `"x"` | `null` |
| `"4.x"` | `"4"` |
| `" >= 14 < 16"` | `"14"` |
| Existing cases unchanged | unchanged |

Property: for any string of the form `op SPACE digits rest`, `parseMajor` returns the numeric string of `digits`.

---

## Fix 2 – `pickCauseOfDeath` severity-first ranking

### File: `packages/core/src/autopsy/pick-cause-of-death.ts`

**Current comparator logic:**
1. Compare priority slot → take lower slot index (bad: slots cross severities)
2. If same slot → compare severity rank
3. If same severity → alphabetical id

**New comparator logic (severity-first):**
1. Compare `SEVERITY_RANK[finding.severity]` — take the lower value (fatal=0 beats serious=1 beats minor=2)
2. If same severity → compare priority slot within that severity tier (use same `PRIORITY_SLOTS` array)
3. If same slot → alphabetical `id`

This ensures the minor `known-vulns (LOW)` finding can never beat a serious or fatal finding, regardless of category.

The `PRIORITY_SLOTS` array and `slotOf` helper are unchanged — they still provide within-severity ordering.

```ts
// New comparator in pickCauseOfDeath
return findings.reduce((best, current) => {
  const sevBest    = SEVERITY_RANK[best.severity]    ?? 3;
  const sevCurrent = SEVERITY_RANK[current.severity] ?? 3;

  // 1. Severity first
  if (sevCurrent !== sevBest) {
    return sevCurrent < sevBest ? current : best;
  }

  // 2. Within same severity: category priority
  const slotBest    = slotOf(best);
  const slotCurrent = slotOf(current);
  if (slotCurrent !== slotBest) {
    return slotCurrent < slotBest ? current : best;
  }

  // 3. Tie-break: alphabetical id
  return current.id < best.id ? current : best;
});
```

### Property test updates (`pick-cause-of-death.test.ts`)

Add regression test: `[{ id: 'deprecated-deps', severity: 'serious', ... }, { id: 'known-vulns', severity: 'minor', ... }]` → result must be `deprecated-deps`.

Add property: for any array where the highest severity tier has exactly one finding, that finding is always the result.

---

## Fix 3 – `buildRuntimeFinding` always emits unknown finding

### File: `packages/core/src/autopsy/build-runtime-finding.ts`

**Current early return (bugged):**
```ts
if (majorVersion === null && eolDate === null) {
  return [];   // ← swallows the "unknown" case for repos like tslide
}
```

**New logic:**

```
if majorVersion === 0:                   → special-case Node 0.x EOL fatal finding (see Fix 1)
if majorVersion is null:                 → always emit node-version-unknown minor finding
  (eolDate being null or not doesn't matter — we have no version)
if eolDate is null:                      → cannot check EOL, nothing to report (version known, API down)
if new Date(eolDate) <= new Date():      → emit node-eol fatal finding
else:                                    → healthy runtime, return []
```

The `node-version-unknown` finding is emitted whenever `majorVersion === null`, regardless of whether `eolDate` is also null. This matches the user's expectation: "we looked but couldn't tell".

```ts
export function buildRuntimeFinding(
  majorVersion: number | null,
  eolDate: string | null,
): AutopsyFinding[] {
  // Special case: Node 0.x is always EOL; endoflife.date has no entry for it
  if (majorVersion === 0) {
    return [{ id: 'node-eol', category: 'runtime', severity: 'fatal',
      title: 'Node.js 0.x is end-of-life',
      evidence: 'Node.js 0.x reached end-of-life on 2016-04-30 (end of 0.12 maintenance).',
      fixHint: 'Upgrade to an LTS release of Node.js (Node.js 20 or 22 as of 2025).' }];
  }

  // Version could not be extracted from engines, .nvmrc, or .node-version
  if (majorVersion === null) {
    return [{ id: 'node-version-unknown', category: 'runtime', severity: 'minor',
      title: 'Node.js version could not be determined',
      evidence: 'No engines field, .nvmrc, or .node-version file was found in this repository.',
      fixHint: 'Add an "engines" field to package.json (e.g. "node": ">=20") or add a .nvmrc file.' }];
  }

  // Version known but EOL data unavailable → no finding (API was down)
  if (eolDate === null) return [];

  const eol = new Date(eolDate);
  const now = new Date();
  if (eol <= now) {
    return [{ id: 'node-eol', category: 'runtime', severity: 'fatal',
      title: `Node.js ${majorVersion} is end-of-life`,
      evidence: `Node.js ${majorVersion} reached end-of-life on ${eolDate}.`,
      fixHint: 'Upgrade to an LTS release of Node.js (Node.js 20 or 22 as of 2025).' }];
  }

  return [];
}
```

### Property test updates (`build-runtime-finding.test.ts`)

| Scenario | Expected |
|---|---|
| `majorVersion: null, eolDate: null` | `[{ id: 'node-version-unknown' }]` (was `[]`) |
| `majorVersion: null, eolDate: "2020-01-01"` | `[{ id: 'node-version-unknown' }]` |
| `majorVersion: 0, eolDate: null` | `[{ id: 'node-eol', severity: 'fatal' }]` |
| `majorVersion: 0, eolDate: "2099-01-01"` | `[{ id: 'node-eol', severity: 'fatal' }]` (0 always EOL) |
| `majorVersion: 18, eolDate: past` | `[{ id: 'node-eol', severity: 'fatal' }]` |
| `majorVersion: 18, eolDate: future` | `[]` |
| `majorVersion: 18, eolDate: null` | `[]` |

---

## Fix 4 – Kiro agent hooks

Three JSON files in `.kiro/hooks/` using v2 format: `version: "v1"`, `hooks[]` with `trigger`, `matcher`, and `action.type: "command"`.

### `core-typecheck.json`

- Trigger: `PostFileSave`
- Matcher: `packages/core/.*\.ts$`
- Command: `cd /mnt/external/work/repo-necromancer && pnpm --filter ./packages/core exec tsc --noEmit && pnpm --filter ./packages/core run test`

### `web-build.json`

- Trigger: `PostFileSave`
- Matcher: `apps/web/.*\.(ts|tsx)$|next\.config\.|tailwind\.config\.|postcss\.config\.`
- Command: `cd /mnt/external/work/repo-necromancer && pnpm --filter ./apps/web exec next build`

### `spec-status.json`

- Trigger: `PostFileSave`
- Matcher: `\.kiro/specs/.*/tasks\.md$`
- Action type: `agent`
- Prompt: "A spec tasks.md file was just saved. Count the completed (checked) and total tasks for every spec under .kiro/specs/, then update the 'Status' section of README.md with a table showing spec name, completed tasks, and total tasks. Use only the checkbox state (- [x] vs - [ ]) in each tasks.md to determine completion."

---

## Regression test coverage

| Failing case | Location | Test |
|---|---|---|
| `">= 0.11.x"` → major 0 → EOL fatal | `extract-node-version.test.ts` + `build-runtime-finding.test.ts` | regression unit test |
| `"*"` → null | `extract-node-version.test.ts` | regression unit test |
| tslide: no version → `node-version-unknown` emitted | `build-runtime-finding.test.ts` | regression unit test |
| minor vulns over serious deps | `pick-cause-of-death.test.ts` | regression unit test |

All existing tests must continue to pass; no behaviour changes outside the documented fixes.
