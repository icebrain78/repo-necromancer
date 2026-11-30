/** Shared helpers for the /api/resurrect/* proxy routes. */

const REPO_RE = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidRepo(repo: unknown): repo is string {
  return typeof repo === 'string' && REPO_RE.test(repo) && !repo.split('/').some((p) => p === '.' || p === '..');
}

export function isValidJobId(jobId: unknown): jobId is string {
  return typeof jobId === 'string' && UUID_RE.test(jobId);
}

export function workerUrl(): string {
  return (process.env['WORKER_URL'] ?? 'http://localhost:4000').replace(/\/+$/, '');
}
