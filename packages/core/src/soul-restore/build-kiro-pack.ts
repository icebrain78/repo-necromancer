/**
 * Pure pack orchestrator: collects all builder outputs into a `KiroPack`
 * and validates every path (REQ-S1.1, REQ-S6.1, REQ-S6.2).
 *
 * No I/O, no clock reads, no LLM calls. Identical input → byte-identical
 * output. The LLM polish pass lives in the route handler which injects the
 * polished summary into `product.md` after calling this function.
 */

import type { KiroPack, KiroPackInput } from '../types.js';
import { buildProductSteering, PRODUCT_STEERING_PATH } from './build-product-steering.js';
import { buildTechSteering, TECH_STEERING_PATH } from './build-tech-steering.js';
import { buildStructureSteering, STRUCTURE_STEERING_PATH } from './build-structure-steering.js';
import {
  buildResurrectionSpec,
  RESURRECTION_REQUIREMENTS_PATH,
  RESURRECTION_DESIGN_PATH,
  RESURRECTION_TASKS_PATH,
} from './build-resurrection-spec.js';
import { buildTestHook, TEST_HOOK_PATH } from './build-test-hook.js';
import { sanitizePath } from './sanitize-path.js';

/**
 * The exact set of paths every pack must contain (REQ-S1.1).
 * Ordering is deterministic (alphabetical) for assertion purposes.
 */
export const REQUIRED_PACK_PATHS: readonly string[] = [
  '.kiro/hooks/test-on-save.json',
  '.kiro/specs/resurrection/design.md',
  '.kiro/specs/resurrection/requirements.md',
  '.kiro/specs/resurrection/tasks.md',
  '.kiro/steering/product.md',
  '.kiro/steering/structure.md',
  '.kiro/steering/tech.md',
] as const;

/**
 * Builds a complete `.kiro/` context pack for the target repository.
 *
 * Pure and deterministic: same `input` → byte-identical `KiroPack`.
 * Every builder result path is validated through `sanitizePath` before
 * insertion so no untrusted repo data can escape the `.kiro/` root
 * (REQ-S6.2).
 *
 * Throws if the resulting map does not contain exactly the seven required
 * paths from REQ-S1.1.
 */
export function buildKiroPack(input: KiroPackInput): KiroPack {
  const pack: KiroPack = new Map<string, string>();

  // Collect all builder outputs into a flat array of KiroFile objects.
  const { requirements, design, tasks } = buildResurrectionSpec(input);

  const files = [
    buildProductSteering(input),
    buildTechSteering(input),
    buildStructureSteering(input),
    requirements,
    design,
    tasks,
    buildTestHook(input),
  ];

  // Validate and insert each file.
  for (const file of files) {
    const safePath = sanitizePath(file.path);
    pack.set(safePath, file.content);
  }

  // Assert the pack contains exactly the required seven paths (REQ-S1.1).
  const actualPaths = [...pack.keys()].sort();
  const expectedPaths = [...REQUIRED_PACK_PATHS].sort();

  if (actualPaths.length !== expectedPaths.length) {
    throw new Error(
      `buildKiroPack: expected ${expectedPaths.length} files but got ${actualPaths.length}.\n` +
        `Expected: ${expectedPaths.join(', ')}\n` +
        `Got: ${actualPaths.join(', ')}`,
    );
  }

  for (let i = 0; i < expectedPaths.length; i++) {
    if (actualPaths[i] !== expectedPaths[i]) {
      throw new Error(
        `buildKiroPack: unexpected output paths.\n` +
          `Expected: ${expectedPaths.join(', ')}\n` +
          `Got: ${actualPaths.join(', ')}`,
      );
    }
  }

  return pack;
}

// Constant path exports for callers that need them (e.g. route handler patching).
export {
  PRODUCT_STEERING_PATH,
  TECH_STEERING_PATH,
  STRUCTURE_STEERING_PATH,
  RESURRECTION_REQUIREMENTS_PATH,
  RESURRECTION_DESIGN_PATH,
  RESURRECTION_TASKS_PATH,
  TEST_HOOK_PATH,
};
