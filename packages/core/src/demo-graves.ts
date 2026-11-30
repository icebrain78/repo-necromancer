/** Fixed demo repos offered as one-click graves on the landing page (REQ-D4.1). */

export const DEMO_GRAVES: readonly string[] = [
  'juampi92/auto-updater',
  'lambtron/medium-cli',
  'tslide/tslide',
];

/** Autopsy page URL for a demo repo (REQ-D4.2). */
export function demoAutopsyHref(repo: string): string {
  return `/autopsy?repo=${repo}`;
}
