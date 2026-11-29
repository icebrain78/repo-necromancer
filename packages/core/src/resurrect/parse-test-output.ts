/**
 * Test-output parsing dispatcher (Resurrect task 2).
 *
 * Tries the framework parsers in a fixed order — mocha → tap → ava —
 * and returns the first non-null `TestCounts`. When no parser
 * recognises the output, returns null (unknown counts); the raw
 * output tail is kept for the LLM fix loop (REQ-R2.2).
 */

import type { TestCounts } from '../types.js';
import { parseMocha } from './parse-mocha.js';
import { parseTap } from './parse-tap.js';
import { parseAva } from './parse-ava.js';

/**
 * Parses pass/fail counts from test-runner output, trying
 * mocha, then tap, then ava. Returns null when nothing matches.
 */
export function parseTestOutput(output: string): TestCounts | null {
  return (
    parseMocha(output) ??
    parseTap(output) ??
    parseAva(output) ??
    null
  );
}
