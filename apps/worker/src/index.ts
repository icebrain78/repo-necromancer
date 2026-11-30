/** Worker entry point: starts the HTTP server. */

import { createServer, defaultDeps } from './server.js';
import { resolveWorkDir } from './work-dir.js';

const port = Number.parseInt(process.env['PORT'] ?? '4000', 10);
const replayMode = process.env['REPLAY_MODE'] === '1';
const replayDir = process.env['REPLAY_DIR'];

const server = createServer({
  workDir: resolveWorkDir(),
  replayMode,
  ...(replayDir !== undefined && replayDir !== '' ? { replayDir } : {}),
  deps: defaultDeps(),
});

server.listen(port, () => {
  console.log(`[worker] listening on :${port} (replay mode: ${replayMode ? 'on' : 'off'})`);
});
