/**
 * Builds the `.kiro/steering/product.md` steering file (REQ-S2.1).
 *
 * Pure and deterministic: every rendered value comes from the
 * `KiroPackInput` (package.json fields, README text, repo name). When the
 * relevant data is absent the builder renders an explicit TODO placeholder
 * rather than invented content (REQ-S1.3). No LLM, no I/O.
 */

import type { KiroFile, KiroPackInput } from '../types.js';
import { inlineText, multiLineText } from './md-escape.js';

/** Maximum length of the README excerpt (characters). */
const EXCERPT_LIMIT = 400;

export const PRODUCT_STEERING_PATH = '.kiro/steering/product.md';

/** YAML frontmatter required on every steering file (REQ-S1.2). */
export const STEERING_FRONTMATTER = '---\ninclusion: always\n---';

/** Placeholder used when no product description source exists at all. */
export const PRODUCT_TODO =
  'TODO: no README or description found — describe the product here.';

/**
 * Extracts a plain-text excerpt from a README: the first heading and the
 * first paragraph that follows it (or the first paragraph when the README
 * starts without a heading). Markdown heading markers and bullet markers
 * are stripped. Returns `null` when the README is unusable.
 */
export function readmeExcerpt(readme: string | null): string | null {
  if (readme === null) return null;

  const lines = multiLineText(readme).split('\n');
  let heading: string | null = null;
  const paragraphLines: string[] = [];
  let inParagraph = false;
  let seenHeading = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line === '') {
      if (inParagraph) break; // paragraph ended
      continue;
    }
    if (line.startsWith('#')) {
      if (seenHeading) break; // second heading: nothing more to collect
      heading = line.replace(/^#+\s*/, '').trim();
      seenHeading = true;
      continue;
    }
    const clean = line.replace(/^[-*+>]\s+/, '').trim();
    if (clean !== '') {
      paragraphLines.push(clean);
      inParagraph = true;
    }
  }

  if (heading === null && paragraphLines.length === 0) return null;

  const parts: string[] = [];
  if (heading !== null && heading !== '') parts.push(heading);
  if (paragraphLines.length > 0) parts.push(paragraphLines.join(' '));
  if (parts.length === 0) return null;

  const text = inlineText(parts.join(' — '));
  if (text === '') return null;

  return text.length > EXCERPT_LIMIT
    ? `${text.slice(0, EXCERPT_LIMIT - 1)}…`
    : text;
}

/**
 * Deterministic product summary paragraph (REQ-S2.1 / REQ-S5.1).
 * This is the single LLM-rewritable section of the pack; the caller may
 * replace it with a polished version.
 */
export function buildRawSummary(input: KiroPackInput): string {
  const repoName = inlineText(input.packageJson.name ?? input.name);
  const description = inlineText(input.packageJson.description ?? '');
  const keywords = (input.packageJson.keywords ?? [])
    .map((k) => inlineText(k))
    .filter((k) => k !== '');
  const excerpt = readmeExcerpt(input.readme);

  const sentences: string[] = [];
  if (description !== '') sentences.push(`${repoName} — ${description}.`);
  if (excerpt !== null) sentences.push(`According to the README: "${excerpt}".`);
  if (keywords.length > 0) sentences.push(`Keywords: ${keywords.join(', ')}.`);

  if (sentences.length === 0) return PRODUCT_TODO;
  return sentences.join(' ');
}

/**
 * Builds the product steering file for the dead repository.
 * Pure: same input → byte-identical output (REQ-S6.1).
 */
export function buildProductSteering(input: KiroPackInput): KiroFile {
  const repoName = inlineText(input.packageJson.name ?? input.name);
  const description = inlineText(input.packageJson.description ?? '');
  const keywords = (input.packageJson.keywords ?? [])
    .map((k) => inlineText(k))
    .filter((k) => k !== '');
  const excerpt = readmeExcerpt(input.readme);
  const rawSummary = buildRawSummary(input);
  const owner = inlineText(input.owner);
  const name = inlineText(input.name);
  const descriptionLine =
    description !== '' ? description : 'TODO: no description found in package.json.';

  const content = `${STEERING_FRONTMATTER}

# Product: ${repoName}

## Summary

${rawSummary}

## Description

${descriptionLine}

## README excerpt

${
  excerpt !== null
    ? excerpt
    : 'TODO: no README found — describe the product here.'
}

## Repository

- GitHub: https://github.com/${owner}/${name}
- Keywords: ${keywords.length > 0 ? keywords.join(', ') : '(none)'}
`;

  return { path: PRODUCT_STEERING_PATH, content };
}
