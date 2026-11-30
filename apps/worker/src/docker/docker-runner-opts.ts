/** Sandbox limits (design.md § "Docker sandbox constraints"). */

export const SANDBOX_IMAGE = 'node:22-slim';
export const SANDBOX_MEMORY_MB = 1024;
export const SANDBOX_CPUS = 2;
export const SANDBOX_TIMEOUT_MS = 300_000;
export const SANDBOX_PIDS_LIMIT = 512;
/** Mount point of the job's repo dir inside the container. */
export const SANDBOX_MOUNT_PATH = '/work';
/** Command for baseline and every re-run. */
export const INSTALL_AND_TEST_COMMAND = 'npm install && npm test';
/** Number of trailing output lines kept in `TestRunResult.outputTail`. */
export const OUTPUT_TAIL_LINES = 200;
/** Upper bound of captured output held in memory per run. */
export const MAX_CAPTURE_BYTES = 4 * 1024 * 1024;
