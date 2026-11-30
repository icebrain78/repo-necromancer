/**
 * Daily cost guards: live runs and LLM calls per UTC day, persisted as JSON
 * under WORK_DIR so limits survive worker restarts. Counters reset at UTC midnight.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const DEFAULT_LIVE_RUNS_PER_DAY = 5;
export const DEFAULT_LLM_CALLS_PER_DAY = 25;
export const USAGE_FILE = 'usage.json';

export interface DailyUsage {
  /** UTC day, `YYYY-MM-DD`. */
  date: string;
  runs: number;
  llmCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
}

export interface UsageLimits {
  liveRunsPerDay: number;
  llmCallsPerDay: number;
}

export type LimitHit = 'live-runs' | 'llm-calls';

export interface UsageCounterOpts {
  /** Directory that holds `usage.json`. */
  workDir: string;
  limits: UsageLimits;
  /** Clock; defaults to `new Date()`. */
  now?: () => Date;
  /** Receives the one-line summary of a finished day; defaults to console.log. */
  log?: (line: string) => void;
}

/** Positive integer from an env value; falls back to `def` when unset or invalid. */
export function parsePositiveInt(raw: string | undefined, def: number): number {
  if (raw === undefined || raw.trim() === '') return def;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : def;
}

export function limitsFromEnv(env: NodeJS.ProcessEnv = process.env): UsageLimits {
  return {
    liveRunsPerDay: parsePositiveInt(env['LIVE_RUNS_PER_DAY'], DEFAULT_LIVE_RUNS_PER_DAY),
    llmCallsPerDay: parsePositiveInt(env['LLM_CALLS_PER_DAY'], DEFAULT_LLM_CALLS_PER_DAY),
  };
}

export function formatUsageSummary(u: DailyUsage): string {
  return (
    `[usage] ${u.date} runs=${u.runs} llm_calls=${u.llmCalls}` +
    ` input_tokens=${u.inputTokens} output_tokens=${u.outputTokens}` +
    ` cache_creation_input_tokens=${u.cacheCreationTokens} cache_read_input_tokens=${u.cacheReadTokens}`
  );
}

function emptyUsage(date: string): DailyUsage {
  return { date, runs: 0, llmCalls: 0, inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
}

export class UsageCounter {
  private readonly file: string;
  private readonly now: () => Date;
  private readonly log: (line: string) => void;
  private current: DailyUsage;

  constructor(private readonly opts: UsageCounterOpts) {
    this.file = path.join(opts.workDir, USAGE_FILE);
    this.now = opts.now ?? (() => new Date());
    this.log = opts.log ?? ((line) => console.log(line));
    this.current = this.load();
    this.rollover();
  }

  private today(): string {
    return this.now().toISOString().slice(0, 10);
  }

  private load(): DailyUsage {
    try {
      const raw: unknown = JSON.parse(readFileSync(this.file, 'utf8'));
      if (typeof raw === 'object' && raw !== null) {
        const r = raw as Record<string, unknown>;
        if (typeof r['date'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r['date'])) {
          return {
            date: r['date'],
            runs: num(r['runs']),
            llmCalls: num(r['llmCalls']),
            inputTokens: num(r['inputTokens']),
            outputTokens: num(r['outputTokens']),
            cacheCreationTokens: num(r['cacheCreationTokens']),
            cacheReadTokens: num(r['cacheReadTokens']),
          };
        }
      }
    } catch {
      // Missing or corrupt file: start fresh.
    }
    return emptyUsage(this.today());
  }

  private save(): void {
    mkdirSync(this.opts.workDir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.current));
    renameSync(tmp, this.file);
  }

  /** Starts a new day when the UTC date changed, logging the finished day. */
  private rollover(): void {
    const today = this.today();
    if (this.current.date === today) return;
    if (this.current.date < today) {
      const u = this.current;
      if (u.runs > 0 || u.llmCalls > 0) this.log(formatUsageSummary(u));
      this.current = emptyUsage(today);
      this.save();
    }
    // A date in the future (clock moved back) keeps counting under that date.
  }

  /** Current counters (after any day rollover). */
  snapshot(): DailyUsage {
    this.rollover();
    return { ...this.current };
  }

  /** Which limit is exhausted for starting a live run, or null. */
  checkLive(): LimitHit | null {
    const u = this.snapshot();
    if (u.runs >= this.opts.limits.liveRunsPerDay) return 'live-runs';
    if (u.llmCalls >= this.opts.limits.llmCallsPerDay) return 'llm-calls';
    return null;
  }

  /** True while another LLM call fits in today's budget. */
  canCallLlm(): boolean {
    return this.snapshot().llmCalls < this.opts.limits.llmCallsPerDay;
  }

  recordRun(): void {
    this.rollover();
    this.current.runs += 1;
    this.save();
  }

  /** Records one billed LLM request with its token counts. */
  recordLlmCall(tokens: {
    inputTokens?: number;
    outputTokens?: number;
    cacheCreationInputTokens?: number;
    cacheReadInputTokens?: number;
  } = {}): void {
    this.rollover();
    const c = this.current;
    c.llmCalls += 1;
    c.inputTokens += num(tokens.inputTokens);
    c.outputTokens += num(tokens.outputTokens);
    c.cacheCreationTokens += num(tokens.cacheCreationInputTokens);
    c.cacheReadTokens += num(tokens.cacheReadInputTokens);
    this.save();
  }
}

export const LIMIT_MESSAGES: Record<LimitHit, string> = {
  'live-runs':
    'The necromancer is spent for today: the daily quota of live resurrections is used up. The dead will stir again after midnight UTC. Watch a recorded resurrection instead.',
  'llm-calls':
    "The spirits have whispered all they can today: the daily LLM budget is exhausted. They will speak again after midnight UTC. Watch a recorded resurrection instead.",
};
