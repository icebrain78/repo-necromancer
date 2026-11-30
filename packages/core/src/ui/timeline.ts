/** Collapse the five worker stages into the three demo stages: dig, heartbeat, rising. */

import type { ResurrectionStage } from '../types.js';

export type StageState = 'pending' | 'active' | 'done' | 'failed';
export type TimelineStage = 'dig' | 'heartbeat' | 'rising';

export function groupStages(
  stages: Record<ResurrectionStage, StageState>,
): Record<TimelineStage, StageState> {
  const mid = [stages.baseline, stages.upgrade, stages['fix-loop']];
  let heartbeat: StageState;
  if (mid.includes('failed')) heartbeat = 'failed';
  else if (mid.every((s) => s === 'done')) heartbeat = 'done';
  else if (mid.every((s) => s === 'pending')) heartbeat = 'pending';
  else heartbeat = 'active';
  return { dig: stages.clone, heartbeat, rising: stages.result };
}
