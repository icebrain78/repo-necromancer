/**
 * Real `SandboxRunner`: runs the command in a throwaway `node:22-slim`
 * container with CPU/memory/time limits and only the repo dir mounted.
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { parseTestOutput } from '@repo-necromancer/core/resurrect';
import type { SandboxOpts, SandboxRunner, TestRunResult } from '@repo-necromancer/core/types';
import {
  MAX_CAPTURE_BYTES,
  OUTPUT_TAIL_LINES,
  SANDBOX_IMAGE,
  SANDBOX_MOUNT_PATH,
  SANDBOX_PIDS_LIMIT,
} from './docker-runner-opts.js';

export class DockerUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DockerUnavailableError';
  }
}

export function lastLines(text: string, n: number): string {
  const lines = text.split('\n');
  return lines.slice(Math.max(0, lines.length - n)).join('\n');
}

/** Builds the `docker run` argument list. Exported for inspection in tests. */
export function buildDockerArgs(opts: SandboxOpts, containerName: string): string[] {
  const args = [
    'run',
    '--rm',
    '--name',
    containerName,
    '--memory',
    `${opts.memoryMb}m`,
    '--memory-swap',
    `${opts.memoryMb}m`,
    '--cpus',
    String(opts.cpus),
    '--pids-limit',
    String(SANDBOX_PIDS_LIMIT),
    '--security-opt',
    'no-new-privileges',
    '--network',
    'bridge',
    '-v',
    `${path.resolve(opts.repoDir)}:${SANDBOX_MOUNT_PATH}:rw`,
    '-w',
    SANDBOX_MOUNT_PATH,
  ];
  // Run as the host user so files written to the bind mount stay removable by
  // the worker; npm needs a writable HOME/cache then.
  if (typeof process.getuid === 'function' && typeof process.getgid === 'function') {
    args.push('--user', `${process.getuid()}:${process.getgid()}`);
    args.push('-e', 'HOME=/tmp', '-e', 'npm_config_cache=/tmp/.npm');
  }
  args.push(SANDBOX_IMAGE, 'sh', '-c', opts.command);
  return args;
}

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

export class DockerSandboxRunner implements SandboxRunner {
  run(opts: SandboxOpts): Promise<TestRunResult> {
    const containerName = `necro-${Date.now().toString(36)}-${randomSuffix()}`;
    const args = buildDockerArgs(opts, containerName);

    return new Promise<TestRunResult>((resolve, reject) => {
      const started = Date.now();
      const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      const chunks: Buffer[] = [];
      let captured = 0;
      let timedOut = false;

      const collect = (chunk: Buffer): void => {
        chunks.push(chunk);
        captured += chunk.length;
        // Keep the most recent output only.
        while (captured > MAX_CAPTURE_BYTES && chunks.length > 1) {
          captured -= chunks.shift()!.length;
        }
      };
      child.stdout.on('data', collect);
      child.stderr.on('data', collect);

      const killContainer = (): void => {
        const killer = spawn('docker', ['kill', containerName], { stdio: 'ignore' });
        killer.on('error', () => undefined);
      };

      const timer = setTimeout(() => {
        timedOut = true;
        killContainer();
        child.kill('SIGKILL');
      }, opts.timeoutMs);

      child.on('error', (err) => {
        clearTimeout(timer);
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          reject(new DockerUnavailableError('Docker is not installed or not on PATH.'));
        } else {
          reject(err);
        }
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        const output = Buffer.concat(chunks).toString('utf8');
        if (
          !timedOut &&
          code === 125 &&
          /cannot connect to the docker daemon|is the docker daemon running/i.test(output)
        ) {
          reject(new DockerUnavailableError('Docker daemon is not reachable.'));
          return;
        }
        const durationMs = Date.now() - started;
        const note = timedOut ? `\n[sandbox] timed out after ${opts.timeoutMs} ms\n` : '';
        resolve({
          exitCode: timedOut ? 124 : (code ?? 1),
          durationMs,
          counts: parseTestOutput(output),
          outputTail: lastLines(output + note, OUTPUT_TAIL_LINES),
        });
      });
    });
  }
}
