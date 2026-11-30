/** HTTP server: POST /start, GET /events/:jobId (SSE), GET /result/:jobId, GET /recordings/:owner/:name. */

import { randomUUID } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { generateFixDiff, setLlmUsageListener } from '@repo-necromancer/core/llm';
import type { AutopsyReport, ResurrectionEvent } from '@repo-necromancer/core/types';
import { DockerSandboxRunner } from './docker/sandbox-runner.js';
import { readEvents } from './event-log.js';
import { GitPatchApplier } from './git/patch-applier.js';
import { GitRepoCloner } from './git/repo-cloner.js';
import { runJob } from './job-runner.js';
import { loadReplayEvents, replayJob, resolveReplayDir } from './replay.js';
import { loadRecording } from './replay-recording.js';
import type { JobDeps } from './stages/types.js';
import { LIMIT_MESSAGES, type UsageCounter } from './usage-counter.js';
import { isValidRepo, JobValidationError } from './validate-repo.js';

const MAX_BODY_BYTES = 1_000_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ServerOpts {
  workDir: string;
  /** `REPLAY_MODE=1`: serve recorded logs when one exists for the repo. */
  replayMode: boolean;
  /** Directory with real `<owner>__<name>.json` recordings. */
  replayDir?: string;
  /** Replay time budget; defaults to core's 90 s. */
  replayMaxMs?: number;
  /** Max concurrent live jobs (rate limit); default 2. */
  maxLiveJobs?: number;
  deps: JobDeps;
  /** Daily cost guards; when omitted no daily limits apply. */
  usage?: UsageCounter;
}

interface Job {
  repo: string;
  jobDir: string;
  events: ResurrectionEvent[];
  listeners: Set<(event: ResurrectionEvent | null) => void>;
  done: boolean;
}

/**
 * Production collaborators. With `usage`, every billed LLM request is counted
 * and the fix loop gets no diff (so it stops) once the daily budget is spent.
 */
export function defaultDeps(usage?: UsageCounter): JobDeps {
  if (usage !== undefined) {
    setLlmUsageListener((u) => usage.recordLlmCall(u));
  }
  return {
    cloner: new GitRepoCloner(),
    sandbox: new DockerSandboxRunner(),
    patcher: new GitPatchApplier(),
    generateFixDiff:
      usage === undefined
        ? generateFixDiff
        : async (context) => {
            if (!usage.canCallLlm()) {
              console.warn('[worker] daily LLM call limit reached; skipping fix request');
              return '';
            }
            return generateFixDiff(context);
          },
  };
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new JobValidationError('Request body too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function isAutopsyReport(value: unknown): value is AutopsyReport {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return Array.isArray(v['findings']) && typeof v['owner'] === 'string' && typeof v['name'] === 'string';
}

/** The last `result`-stage event that carries a result payload. */
export function findResult(events: ResurrectionEvent[]): Record<string, unknown> | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e?.stage === 'result' && e.data !== undefined) {
      const result = e.data['result'];
      if (typeof result === 'object' && result !== null) return result as Record<string, unknown>;
    }
  }
  return null;
}

export function createServer(opts: ServerOpts): http.Server {
  const jobs = new Map<string, Job>();
  const maxLive = opts.maxLiveJobs ?? 2;
  let liveRunning = 0;

  const publish = (job: Job, event: ResurrectionEvent): void => {
    job.events.push(event);
    for (const l of job.listeners) l(event);
  };
  const finish = (job: Job): void => {
    job.done = true;
    for (const l of job.listeners) l(null);
    job.listeners.clear();
  };

  /** Resolves a job from memory, or from a persisted event log after restart. */
  async function lookup(jobId: string): Promise<Job | null> {
    const known = jobs.get(jobId);
    if (known) return known;
    const jobDir = path.join(opts.workDir, jobId);
    const events = await readEvents(jobDir);
    if (events.length === 0) return null;
    const last = events[events.length - 1];
    return {
      repo: events[0]?.repo ?? '',
      jobDir,
      events,
      listeners: new Set(),
      done: last?.stage === 'result' && last.data?.['result'] !== undefined,
    };
  }

  async function handleStart(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let body: unknown;
    try {
      body = JSON.parse(await readBody(req));
    } catch (err) {
      if (err instanceof JobValidationError) return sendJson(res, 413, { error: err.message });
      return sendJson(res, 400, { error: 'Body must be valid JSON.' });
    }
    const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
    const repo = b['repo'];
    if (typeof repo !== 'string' || !isValidRepo(repo)) {
      return sendJson(res, 400, { error: 'Invalid repo: expected owner/name.' });
    }
    // `replay: true` explicitly plays the stored recording; it needs no report.
    const wantsReplay = b['replay'] === true;
    const report = b['autopsyReport'];
    if (!wantsReplay && !isAutopsyReport(report)) {
      return sendJson(res, 400, { error: 'Invalid autopsyReport.' });
    }

    const recorded =
      opts.replayMode || wantsReplay ? await loadReplayEvents(repo, opts.replayDir) : null;
    if (wantsReplay && recorded === null) {
      return sendJson(res, 404, { error: 'No recording for this repository.' });
    }
    if (recorded === null && opts.usage !== undefined) {
      const hit = opts.usage.checkLive();
      if (hit !== null) {
        return sendJson(res, 429, { error: LIMIT_MESSAGES[hit], code: 'daily-limit', limit: hit });
      }
    }
    if (recorded === null && liveRunning >= maxLive) {
      return sendJson(res, 429, { error: 'Too many live resurrections in progress. Try again shortly.' });
    }

    const jobId = randomUUID();
    const jobDir = path.join(opts.workDir, jobId);
    const job: Job = { repo, jobDir, events: [], listeners: new Set(), done: false };
    jobs.set(jobId, job);

    if (recorded !== null) {
      void replayJob(
        recorded,
        jobId,
        (e) => publish(job, e),
        opts.replayMaxMs,
      )
        .catch((err: unknown) => console.error('[worker] replay failed:', err instanceof Error ? err.message : err))
        .finally(() => finish(job));
    } else {
      liveRunning++;
      opts.usage?.recordRun();
      void (async () => {
        try {
          for await (const event of runJob(
            {
              jobId,
              repo,
              autopsyReport: report as AutopsyReport,
              workDir: opts.workDir,
              ...(opts.replayDir !== undefined ? { replayDir: opts.replayDir } : {}),
            },
            opts.deps,
          )) {
            publish(job, event);
          }
        } catch (err) {
          console.error('[worker] job failed:', err instanceof Error ? err.message : err);
        } finally {
          liveRunning--;
          finish(job);
        }
      })();
    }
    sendJson(res, 202, { jobId });
  }

  async function handleEvents(
    jobId: string,
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const job = await lookup(jobId);
    if (!job) return sendJson(res, 404, { error: 'Unknown job.' });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    const write = (e: ResurrectionEvent): void => {
      res.write(`data: ${JSON.stringify(e)}\n\n`);
    };
    let sent = 0;
    const drain = (): void => {
      while (sent < job.events.length) write(job.events[sent++]!);
    };
    drain();
    if (job.done) return void res.end();

    const listener = (event: ResurrectionEvent | null): void => {
      if (event === null) {
        drain();
        res.end();
        return;
      }
      drain();
    };
    job.listeners.add(listener);
    req.on('close', () => job.listeners.delete(listener));
  }

  async function handleResult(jobId: string, res: http.ServerResponse): Promise<void> {
    const job = await lookup(jobId);
    if (!job) return sendJson(res, 404, { error: 'Unknown job.' });
    const result = findResult(job.events);
    if (result === null) return sendJson(res, 202, { status: 'running' });
    sendJson(res, 200, result);
  }

  async function handleRecording(repo: string, res: http.ServerResponse): Promise<void> {
    const rec = await loadRecording(opts.replayDir ?? resolveReplayDir(), repo);
    if (rec === null) return sendJson(res, 404, { error: 'No recording.' });
    const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' && v !== 'unknown' ? v : null);
    sendJson(res, 200, {
      repo,
      recorded: true,
      recordedAt: rec.recordedAt,
      nodeVersion: str(rec.result['nodeVersion']),
      npmVersion: str(rec.result['npmVersion']),
    });
  }

  return http.createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const repoParam = url.searchParams.get('repo');
        if (repoParam !== null && !isValidRepo(repoParam)) {
          return sendJson(res, 400, { error: 'Invalid repo: expected owner/name.' });
        }
        const method = req.method ?? 'GET';
        if (method === 'POST' && url.pathname === '/start') return await handleStart(req, res);
        const rec = /^\/recordings\/([^/]+)\/([^/]+)$/.exec(url.pathname);
        if (method === 'GET' && rec) {
          const repo = `${rec[1] ?? ''}/${rec[2] ?? ''}`;
          if (!isValidRepo(repo)) return sendJson(res, 400, { error: 'Invalid repo: expected owner/name.' });
          return await handleRecording(repo, res);
        }
        const m = /^\/(events|result)\/([^/]+)$/.exec(url.pathname);
        if (method === 'GET' && m) {
          const jobId = m[2] ?? '';
          if (!UUID_RE.test(jobId)) return sendJson(res, 400, { error: 'Invalid job id.' });
          if (m[1] === 'events') return await handleEvents(jobId, req, res);
          return await handleResult(jobId, res);
        }
        sendJson(res, 404, { error: 'Not found.' });
      } catch (err) {
        console.error('[worker] request failed:', err instanceof Error ? err.message : err);
        if (!res.headersSent) sendJson(res, 500, { error: 'Internal error.' });
        else res.end();
      }
    })();
  });
}

