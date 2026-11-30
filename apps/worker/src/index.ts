/** Worker entry point: starts the HTTP server. */

import { createServer, defaultDeps } from './server.js';
import { limitsFromEnv, UsageCounter } from './usage-counter.js';
import { resolveWorkDir } from './work-dir.js';

const port = Number.parseInt(process.env['PORT'] ?? '4000', 10);
const replayMode = process.env['REPLAY_MODE'] === '1';
const replayDir = process.env['REPLAY_DIR'];

const workDir = resolveWorkDir();
const usage = new UsageCounter({ workDir, limits: limitsFromEnv() });

const server = createServer({
  workDir,
  replayMode,
  ...(replayDir !== undefined && replayDir !== '' ? { replayDir } : {}),
  deps: defaultDeps(usage),
  usage,
});

// Rolls the counters over (and logs the daily summary) even when the worker is idle at UTC midnight.
setInterval(() => usage.snapshot(), 60_000).unref();

server.listen(port, () => {
  console.log(`[worker] listening on :${port} (replay mode: ${replayMode ? 'on' : 'off'})`);
});
