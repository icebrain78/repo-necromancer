/** Input validation shared by the job runner, cloner and HTTP layer. */

export const REPO_RE = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
export const JOB_ID_RE = /^[a-zA-Z0-9-]{1,64}$/;

export class JobValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JobValidationError';
  }
}

/** True for `owner/name` where neither segment is `.` or `..`. */
export function isValidRepo(repo: string): boolean {
  if (!REPO_RE.test(repo)) return false;
  return repo.split('/').every((seg) => seg !== '.' && seg !== '..');
}

export function assertValidRepo(repo: string): void {
  if (!isValidRepo(repo)) {
    throw new JobValidationError(`Invalid repo "${repo}": expected owner/name.`);
  }
}

export function assertValidJobId(jobId: string): void {
  if (!JOB_ID_RE.test(jobId)) {
    throw new JobValidationError('Invalid job id.');
  }
}
