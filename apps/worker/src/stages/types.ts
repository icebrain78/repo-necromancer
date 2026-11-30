import type {
  AutopsyReport,
  PatchApplier,
  RepoCloner,
  ResurrectionEvent,
  ResurrectionStage,
  SandboxRunner,
} from '@repo-necromancer/core/types';
import type { FixDiffContext } from '@repo-necromancer/core/llm';

/** Event-stage `data.state` values used by the UI timeline. */
export type StageState = 'start' | 'progress' | 'done' | 'failed';

export type EmitFn = (
  stage: ResurrectionStage,
  message: string,
  data?: Record<string, unknown>,
) => void;

/** Injected collaborators; fakes in tests, real implementations in production. */
export interface JobDeps {
  cloner: RepoCloner;
  sandbox: SandboxRunner;
  patcher: PatchApplier;
  /** Defaults to `generateFixDiff` from `@repo-necromancer/core/llm`. */
  generateFixDiff: (context: FixDiffContext) => Promise<string>;
  /** Clock; defaults to `new Date()`. */
  now?: () => Date;
}

export interface JobOpts {
  jobId: string;
  /** `owner/name` */
  repo: string;
  autopsyReport: AutopsyReport;
  /** Root work dir (`WORK_DIR`); the job uses `<workDir>/<jobId>`. */
  workDir: string;
  /** Where `resurrected` recordings are written; defaults to `REPLAY_DIR` / `fixtures/replays`. */
  replayDir?: string;
}

export interface JobContext {
  jobId: string;
  repo: string;
  report: AutopsyReport;
  /** `<workDir>/<jobId>`; holds `events.jsonl` and the repo checkout. */
  jobDir: string;
  /** `<jobDir>/repo`; the only directory mounted into the sandbox. */
  repoDir: string;
}

export type { ResurrectionEvent };
