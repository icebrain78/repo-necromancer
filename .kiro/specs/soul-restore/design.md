# Soul Restore – Design

## Architecture overview

```
apps/web
  app/
    autopsy/
      page.tsx                   ← extended: pass KiroPackInput to RestoreSoulButton
  app/
    api/
      soul-restore/
        route.ts                 ← POST: build pack, return JSON { files: KiroPack, zip: base64 }
  components/
    RestoreSoulButton.tsx        ← "use client"; opens/closes preview panel
    KiroPackPreview.tsx          ← "use client"; indented file tree + download button

packages/core
  src/
    types.ts                     ← extended: KiroPackInput, KiroPack, KiroFile
    soul-restore/
      build-product-steering.ts  ← buildProductSteering(input): KiroFile
      build-tech-steering.ts     ← buildTechSteering(input): KiroFile
      build-structure-steering.ts← buildStructureSteering(input): KiroFile
      build-resurrection-spec.ts ← buildResurrectionSpec(input): { req, design, tasks }
      build-test-hook.ts         ← buildTestHook(input): KiroFile
      build-kiro-pack.ts         ← buildKiroPack(input): KiroPack (pure orchestrator)
      zip-pack.ts                ← zipPack(pack: KiroPack): Promise<Uint8Array>
      sanitize-path.ts           ← sanitizePath(p): string (strips .., enforces .kiro/ prefix)
  llm/
    index.ts                     ← extended: polishProductSummary(...)
    anthropic-provider.ts        ← extended: polishProductSummary
    local-provider.ts            ← extended: polishProductSummary
    none-provider.ts             ← extended: polishProductSummary returns input unchanged
  tests/
    soul-restore/
      build-kiro-pack.test.ts    ← fast-check property tests
      zip-pack.test.ts           ← zip structure property tests
      build-product-steering.test.ts
      build-resurrection-spec.test.ts
      build-test-hook.test.ts
      sanitize-path.test.ts
```

---

## Data flow

```
User clicks "Restore Soul" button on /autopsy?repo=owner/name
        │
        ▼
RestoreSoulButton (client)
  POST /api/soul-restore  { autopsyReport, repoInput }
        │
        ▼
route.ts (server)
  1. Validate request body (autopsyReport is AutopsyReport, repoInput fields present)
  2. Fetch (all cached, revalidate: 3600):
       a. github.ts: fetchFileContent(owner, name, 'README.md') → string | null
       b. github.ts: fetchFileContent(owner, name, 'package.json') → string (already in autopsy)
       c. github.ts: fetchDirListing(owner, name, '') → top-level tree entries (new overload)
  3. Parse inputs → KiroPackInput
  4. buildKiroPack(input)                 → KiroPack (pure, no I/O)
  5. polishProductSummary(...)            → string (LLM optional, never blocks full pack)
  6. Inject polished summary into product.md
  7. zipPack(pack)                        → Uint8Array
  8. Return { files: pack, zip: base64(zip) }
        │
        ▼
RestoreSoulButton receives { files, zip }
  → renders KiroPackPreview (file tree)
  → "Download .kiro pack" triggers Blob download from base64
```

---

## Shared types (`packages/core/src/types.ts` additions)

```ts
export interface KiroFile {
  path: string;   // relative, e.g. ".kiro/steering/product.md"
  content: string;
}

export type KiroPack = Map<string, string>;  // path → content

export interface RepoTree {
  topLevelDirs: string[];   // e.g. ["src", "test", "lib", "scripts"]
  topLevelFiles: string[];  // e.g. ["package.json", "README.md", ".nvmrc"]
}

export interface KiroPackInput {
  owner: string;
  name: string;
  report: AutopsyReport;
  packageJson: {
    name?: string;
    description?: string;
    keywords?: string[];
    type?: 'module' | 'commonjs';
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    engines?: Record<string, string>;
  };
  readme: string | null;         // raw text; null when absent
  tree: RepoTree;
  currentNodeMajor: number | null;
  targetNodeLts: string;         // e.g. "22" — resolved by caller via resolveLtsAlias
  packageManager: 'npm' | 'yarn' | 'pnpm' | 'unknown';
  generatedAt: string;           // ISO 8601 — injected by caller
}
```

---

## Builder designs

### `sanitize-path.ts`

```ts
sanitizePath(p: string): string
```

Normalises the path, strips any `..` segments, and prepends `.kiro/` if the path does not already start with it. Throws `SanitizationError` if the result would escape `.kiro/`. Used by `buildKiroPack` after each builder returns a path.

---

### `build-product-steering.ts`

```ts
buildProductSteering(input: KiroPackInput): KiroFile
```

**Path**: `.kiro/steering/product.md`

**Algorithm**:
1. Extract: `repoName = input.packageJson.name ?? input.name`; `description = input.packageJson.description ?? ''`; `keywords = input.packageJson.keywords ?? []`
2. README excerpt: strip markdown headers and bullet markers from first heading + first paragraph of `input.readme` (up to 400 chars). When `input.readme` is null, the excerpt is `null`.
3. Build a deterministic `rawSummary` paragraph:
   - If `description` non-empty: `"{repoName} — {description}."`
   - If README excerpt available, append: ` According to the README: "{excerpt}".`
   - If `keywords` non-empty, append: ` Keywords: {keywords.join(', ')}.`
   - If all sources are null/empty: `"TODO: no README or description found — describe the product here."`
4. The `rawSummary` is returned as-is from `buildProductSteering`; the caller (route handler) replaces it with the LLM-polished version.

**Output** (frontmatter + markdown body):

```
---
inclusion: always
---

# Product: {repoName}

## Summary

{rawSummary}

## Repository

- GitHub: https://github.com/{owner}/{name}
- Keywords: {keywords.join(', ') || '(none)'}
```

---

### `build-tech-steering.ts`

```ts
buildTechSteering(input: KiroPackInput): KiroFile
```

**Path**: `.kiro/steering/tech.md`

**Algorithm**:
- `currentNode`: from `input.currentNodeMajor` (e.g. `"14"`); `"unknown"` when null.
- `targetNode`: `input.targetNodeLts` (always provided by caller).
- `packageManager`: `input.packageManager`.
- `moduleStyle`: `input.packageJson.type === 'module' ? 'ESM' : 'CJS'` (default CJS).
- `hasTypeScript`: `'typescript' in (input.packageJson.devDependencies ?? {})`.
- Dep table: sorted alphabetical rows from `dependencies` + `devDependencies`.

**Output**:

```
---
inclusion: always
---

# Tech: {repoName}

## Runtime

- Current Node.js: {currentNode}
- Target Node.js (LTS): {targetNode}
- Package manager: {packageManager}
- Module style: {moduleStyle}
- TypeScript: {yes|no}

## Dependencies

| Package | Declared range | Type |
|---------|----------------|------|
| {name}  | {range}        | dep/devDep |
...
```

No LLM. No network calls.

---

### `build-structure-steering.ts`

```ts
buildStructureSteering(input: KiroPackInput): KiroFile
```

**Path**: `.kiro/steering/structure.md`

**Algorithm**:
- Enumerate `input.tree.topLevelDirs` and assign short labels via a lookup map (e.g. `src` → `source code`, `test`/`tests`/`__tests__` → `tests`, `lib` → `compiled output or library code`, `scripts` → `build/utility scripts`, `docs` → `documentation`; anything unknown → `—`).
- Conventions derived from real signals:
  - Test framework: search `devDependencies` for `jest`, `mocha`, `vitest`, `tap`, `ava` (first match wins, `unknown` otherwise).
  - Module style: `type` field.
  - TypeScript: presence of `typescript` in devDeps.
  - Linter: presence of `eslint` or `tslint` in devDeps.

**Output**:

```
---
inclusion: always
---

# Structure: {repoName}

## Layout

| Path | Description |
|------|-------------|
| {dir}/ | {label} |
...

## Top-level files

{topLevelFiles.join(', ')}

## Conventions

- Module style: {ESM|CJS}
- Language: {TypeScript|JavaScript}
- Test framework: {framework|unknown}
- Linter: {eslint|tslint|none}
```

---

### `build-resurrection-spec.ts`

```ts
buildResurrectionSpec(input: KiroPackInput): {
  requirements: KiroFile;
  design: KiroFile;
  tasks: KiroFile;
}
```

**Ordering**: Sort `input.report.findings` by (a) severity order `fatal > serious > minor`, (b) alphabetical `id` within the same severity.

**Acceptance criterion mapping** (pure, deterministic):

| `finding.id` | Acceptance criterion template |
|---|---|
| `node-eol` | `npm install && npm test pass on Node {targetNodeLts}` |
| `deprecated-deps` | `npm install completes with zero deprecated dependency warnings` |
| `outdated-majors` | `all production dependencies are within one major of their latest published version` |
| `known-vulns` | `npm audit reports zero critical or high severity vulnerabilities` |
| `missing-lockfile` | `a lockfile (package-lock.json, yarn.lock, or pnpm-lock.yaml) exists at the repo root` |
| `missing-test-script` | `package.json contains a test script that exits 0` |
| `dead-ci` | `a CI workflow file exists under .github/workflows/` |
| `archived-repo` | `repository has been unarchived on GitHub` |
| `node-version-unknown` | `Node.js version is declared in .nvmrc or package.json engines field` |
| _(unknown id)_ | `{finding.fixHint}` |

**requirements.md** structure:

```
# Resurrection – Requirements

## Overview

Address the {N} finding(s) identified in the autopsy report for {owner}/{name}.
Findings are ordered by severity (fatal first).

## Requirements

### REQ-R1 {finding.title}

**Severity**: {severity}
**Evidence**: {finding.evidence}
**Acceptance criterion**: {mapped criterion}

### REQ-R2 ...
```

**design.md** structure:

```
# Resurrection – Design

## Overview

Each section below gives a remediation plan for one autopsy finding.

## REQ-R1: {finding.title}

**Category**: {finding.category}
**Fix hint**: {finding.fixHint}

{deterministic 2-sentence plan from fixHint and category}

## Sandbox and verification

All fixes are applied and verified inside the worker sandbox (Docker, no host mounts):
1. `npm install` (or the detected package manager)
2. `npm run build` if a build script exists
3. `npm test`

Failure exits the sandbox loop and feeds the log to the Resurrect step.
```

**tasks.md** structure:

```
# Resurrection – Tasks

## Overview

One task per autopsy finding. Tasks are ordered fatal first.

## Tasks

- [ ] 1. {finding.title}
  - Acceptance criterion: {mapped criterion}
  - Evidence: {finding.evidence}
  - Hint: {finding.fixHint}

- [ ] 2. ...
```

---

### `build-test-hook.ts`

```ts
buildTestHook(input: KiroPackInput): KiroFile
```

**Path**: `.kiro/hooks/test-on-save.json`

Derives the test command from `input.packageJson.scripts?.test`:
- If the value is present and not equal to `"echo \"Error: no test specified\" && exit 1"`, use it as `command`.
- Otherwise, `command` is `"npm test"` and a `_note` field (stripped before writing JSON) is used to track the placeholder.

The generated hook JSON matches the actual schema used by `.kiro/hooks/*.json` in this repo (`version`, `hooks[]` with `name`, `trigger`, `description`, `matcher`, `action.type`, `action.command`, `action.timeout`):

```json
{
  "version": "v1",
  "hooks": [
    {
      "name": "test-on-save",
      "trigger": "PostFileSave",
      "description": "Run the repo test suite after saving a source file",
      "matcher": ".*\\.(js|ts|jsx|tsx|mjs|cjs)$",
      "action": {
        "type": "command",
        "command": "npm test",
        "timeout": 120
      }
    }
  ]
}
```

The `action.command` is substituted with the value from `scripts.test` when it is a real command (not the npm placeholder). The `matcher` is derived from detected language signals (TypeScript → includes `.ts`; pure JS → JS extensions only).

---

### `build-kiro-pack.ts`

```ts
buildKiroPack(input: KiroPackInput): KiroPack
```

Pure orchestrator: calls the five builders above, collects all `KiroFile` values, runs each `path` through `sanitizePath`, and returns the `Map<string, string>`. Throws if the resulting map does not contain exactly the seven required paths from REQ-S1.1. No I/O.

---

### `zip-pack.ts`

```ts
zipPack(pack: KiroPack): Promise<Uint8Array>
```

Uses the `fflate` library (already a viable zero-native-dep option for browser and Node alike). Iterates the pack map and adds each file at its relative path (strip the leading `./` if present). Never adds absolute paths or `..` segments (enforced by sanitizePath upstream). Returns the zip as a `Uint8Array`.

If `fflate` is not already in the project, it is added as a dependency of `packages/core` with an exact version.

---

### LLM extension: `polishProductSummary`

```ts
// packages/core/llm/index.ts
polishProductSummary(
  rawSummary: string,
  repoName: string,
  description: string
): Promise<string>
```

Dispatches to the active provider. Prompt to the LLM:

- System (cached, `cache_control: ephemeral`): *"You are a technical writer helping document a GitHub repository. Rewrite the following product summary paragraph to be clear and engaging. Keep it to 2–4 sentences. Use only the information provided; do not invent features, version numbers, or facts."*
- User: `rawSummary + "\nRepository: " + repoName + "\nDescription: " + description`

The `none` provider returns `rawSummary` unchanged. On any failure the caller falls back to `rawSummary`.

---

## Route handler (`apps/web/app/api/soul-restore/route.ts`)

```ts
POST /api/soul-restore
Request body: {
  autopsyReport: AutopsyReport,
  owner: string,
  name: string
}
Response: {
  files: Record<string, string>,   // KiroPack serialised
  zip: string                      // base64-encoded zip
}
```

Steps:
1. Validate body; return 400 on malformed input.
2. Fetch `README.md` and top-level file tree from `github.ts` (cached).
3. Parse `packageJson` from `autopsyReport` inputs or re-fetch if absent.
4. Determine `packageManager` from lockfile signals in findings (`missing-lockfile` finding absence + hygiene signals stored in report — or default to `npm`).
5. Resolve `targetNodeLts` from the existing `resolveLtsAlias` table (pick the latest active LTS).
6. Construct `KiroPackInput`; call `buildKiroPack`.
7. Call `polishProductSummary`; patch `product.md` in the pack with the returned string (replace the `rawSummary` marker).
8. Call `zipPack`; base64-encode.
9. Return JSON.

---

## UI components

### `RestoreSoulButton.tsx` ("use client")

Renders a `<button>` labelled "Restore Soul 🕯️" in the dark graveyard theme. On click:
1. Shows a loading spinner ("Summoning context…").
2. POSTs to `/api/soul-restore` with the serialised `AutopsyReport` received as a prop.
3. On success, sets local state `{ files, zip }` and renders `<KiroPackPreview>`.
4. On error, shows an inline error message ("Soul escaped — try again").
5. `aria-label="Restore Soul: generate Kiro context pack for this repository"`.

### `KiroPackPreview.tsx` ("use client")

Receives `files: Record<string, string>` and `zip: string` (base64). Renders:
- An indented file tree grouped under three headings: `steering/`, `specs/resurrection/`, `hooks/`.
- Each file name is a `<button>` that expands an inline code preview of the file content (capped at 20 lines; "Show more" for the rest).
- A "Download .kiro pack (zip)" `<a>` element with `download="{owner}-{name}-kiro-pack.zip"` created from a `Blob` of the decoded zip bytes.

---

## Error handling summary

| Scenario | Behaviour |
|---|---|
| Malformed POST body | 400 response; `RestoreSoulButton` shows inline error |
| GitHub fetch fails (README / tree) | `readme: null`, `tree: { topLevelDirs: [], topLevelFiles: [] }`; pack builds with TODO placeholders |
| `buildKiroPack` throws | 500; client shows error |
| LLM failure | `rawSummary` used unchanged; pack still returns |
| Zip failure | 500; client shows error |
| Client download fails | Standard browser Blob / anchor error; no special handling needed |

---

## Existing hooks schema reference

The `.kiro/hooks/` JSON files in this repo (e.g. `web-build.json`, `core-typecheck.json`) define the canonical hook shape. `build-test-hook.ts` reads and matches that schema rather than inventing a new one. The spec author has verified the existing files at spec-creation time.

---

## Caching strategy

Consistent with graveyard and autopsy: all `fetch` calls in the route handler use `{ next: { revalidate: 3600 } }`. Pack generation itself is pure and needs no caching. Demo repos reuse cached autopsy data already in the Next.js fetch cache.

---

## Dark theme tokens (same as graveyard and autopsy)

| Token | Usage |
|---|---|
| `bg-stone-950` | Panel background |
| `bg-stone-800` | File tree rows, code preview |
| `border-stone-700` | Panel border |
| `text-stone-100` | File names |
| `text-stone-300` | Code preview text |
| `text-stone-400` | Heading labels |
| `text-purple-400` | "Restore Soul" button accent |
