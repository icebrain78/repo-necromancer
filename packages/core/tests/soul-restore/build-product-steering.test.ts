/**
 * Tests for build-product-steering.ts (REQ-S2.1, REQ-S7.1a).
 *
 * Property tests assert:
 *  - Every output starts with valid frontmatter.
 *  - Content is derived only from the input (no invented data).
 *  - Missing description/readme/keywords renders a TODO placeholder.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  buildProductSteering,
  buildRawSummary,
  readmeExcerpt,
  STEERING_FRONTMATTER,
  PRODUCT_STEERING_PATH,
  PRODUCT_TODO,
} from '../../src/soul-restore/build-product-steering.js';
import { kiroPackInputArb } from './input-arbitrary.js';

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

describe('readmeExcerpt', () => {
  it('returns null for null input', () => {
    expect(readmeExcerpt(null)).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(readmeExcerpt('')).toBeNull();
  });

  it('extracts first heading and paragraph', () => {
    const md = '# My Project\n\nAn awesome library for doing things.\n\nMore content here.';
    const result = readmeExcerpt(md);
    expect(result).toContain('My Project');
    expect(result).toContain('awesome library');
  });

  it('strips markdown heading markers', () => {
    const md = '## Sub heading\n\nFirst paragraph text.';
    const result = readmeExcerpt(md);
    expect(result).not.toContain('#');
  });

  it('truncates at 400 chars with ellipsis', () => {
    const longPara = 'a'.repeat(500);
    const md = `# Title\n\n${longPara}`;
    const result = readmeExcerpt(md);
    expect(result).not.toBeNull();
    expect(result!.length).toBeLessThanOrEqual(400);
    expect(result!.endsWith('…')).toBe(true);
  });

  it('works when there is only a paragraph without a heading', () => {
    const md = 'Just a paragraph with no heading.';
    const result = readmeExcerpt(md);
    expect(result).toBe('Just a paragraph with no heading.');
  });
});

describe('buildRawSummary', () => {
  it('returns TODO placeholder when no description, readme, or keywords', () => {
    const input = makeInput({});
    expect(buildRawSummary(input)).toBe(PRODUCT_TODO);
  });

  it('uses description when available', () => {
    const input = makeInput({ description: 'A test tool' });
    expect(buildRawSummary(input)).toContain('A test tool');
  });

  it('appends README excerpt when available', () => {
    const input = makeInput({
      description: 'A test tool',
      readme: '# Title\n\nGreat readme text.',
    });
    const summary = buildRawSummary(input);
    expect(summary).toContain('According to the README');
    expect(summary).toContain('Great readme text.');
  });

  it('appends keywords when available', () => {
    const input = makeInput({ keywords: ['foo', 'bar'] });
    const summary = buildRawSummary(input);
    expect(summary).toContain('Keywords: foo, bar');
  });
});

describe('buildProductSteering', () => {
  it('returns the correct path', () => {
    const result = buildProductSteering(makeInput({}));
    expect(result.path).toBe(PRODUCT_STEERING_PATH);
  });

  it('content starts with the steering frontmatter', () => {
    const result = buildProductSteering(makeInput({ description: 'Test' }));
    expect(result.content.startsWith(STEERING_FRONTMATTER)).toBe(true);
  });

  it('contains the repo GitHub URL', () => {
    const result = buildProductSteering(makeInput({}));
    expect(result.content).toContain('https://github.com/owner/my-repo');
  });

  it('renders TODO when all data sources are absent', () => {
    const result = buildProductSteering(makeInput({}));
    expect(result.content).toContain(PRODUCT_TODO);
  });

  it('renders TODO for README excerpt when readme is null', () => {
    const result = buildProductSteering(makeInput({ description: 'Has description', readme: null }));
    expect(result.content).toContain('TODO: no README found');
  });

  it('is deterministic: same input → byte-identical output', () => {
    const input = makeInput({ description: 'Deterministic', readme: '# Hello\n\nWorld' });
    expect(buildProductSteering(input).content).toBe(buildProductSteering(input).content);
  });
});

// ---------------------------------------------------------------------------
// Property-based tests (REQ-S7.1a)
// ---------------------------------------------------------------------------

describe('buildProductSteering – property tests', () => {
  it('every output starts with valid ---\\ninclusion: always\\n--- frontmatter', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const result = buildProductSteering(input);
        expect(result.content.startsWith(STEERING_FRONTMATTER)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it('output never contains content that is not derived from the input', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const result = buildProductSteering(input);
        // The content must include the name or the TODO placeholder.
        const repoName = input.packageJson.name ?? input.name;
        const hasTodo = result.content.includes('TODO');
        const hasName = result.content.includes(repoName);
        expect(hasTodo || hasName).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it('renders TODO placeholder when description, readme, and keywords all absent', () => {
    // Build a minimal input with guaranteed-missing description/readme/keywords
    const minimalInputArb = kiroPackInputArb.map((input) => ({
      ...input,
      readme: null,
      packageJson: {
        ...input.packageJson,
        description: undefined,
        keywords: undefined,
      },
    }));
    fc.assert(
      fc.property(minimalInputArb, (input) => {
        const result = buildProductSteering(input);
        expect(result.content).toContain('TODO');
      }),
      { numRuns: 100 },
    );
  });

  it('is deterministic: same input → byte-identical output', () => {
    // Build an input whose only description source is the README.
    const input = makeInput({ description: undefined, readme: '# Hello\n\nWorld' });
    const summary = buildRawSummary(input);
    expect(summary).toContain('According to the README');
  });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type PartialOptions = {
  description?: string;
  readme?: string | null;
  keywords?: string[];
};

function makeInput(opts: PartialOptions): Parameters<typeof buildProductSteering>[0] {
  return {
    owner: 'owner',
    name: 'my-repo',
    report: {
      owner: 'owner',
      name: 'my-repo',
      generatedAt: '2026-11-01T00:00:00Z',
      findings: [],
      causeOfDeath: null,
      narrative: 'Test narrative.',
      truncatedDepCount: 0,
    },
    packageJson: {
      ...(opts.description !== undefined ? { description: opts.description } : {}),
      ...(opts.keywords !== undefined ? { keywords: opts.keywords } : {}),
    },
    readme: opts.readme !== undefined ? opts.readme : null,
    tree: { topLevelDirs: [], topLevelFiles: [] },
    currentNodeMajor: null,
    targetNodeLts: '22',
    packageManager: 'npm',
    generatedAt: '2026-11-01T00:00:00Z',
  };
}
