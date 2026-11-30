import { describe, it, expect } from 'vitest';
import { DEMO_GRAVES, demoAutopsyHref } from '../src/demo-graves.js';

// Same pattern as apps/web/lib/worker-proxy.ts and apps/worker/src/validate-repo.ts.
const REPO_RE = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;

describe('DEMO_GRAVES', () => {
  it('lists the three demo repos', () => {
    expect([...DEMO_GRAVES]).toEqual(['juampi92/auto-updater', 'lambtron/medium-cli', 'tslide/tslide']);
  });

  it('every demo repo passes the repo-name validation regex', () => {
    for (const repo of DEMO_GRAVES) {
      expect(REPO_RE.test(repo)).toBe(true);
      expect(repo.split('/').some((p) => p === '.' || p === '..')).toBe(false);
    }
  });

  it('links to the autopsy page', () => {
    expect(demoAutopsyHref('tslide/tslide')).toBe('/autopsy?repo=tslide/tslide');
  });
});
