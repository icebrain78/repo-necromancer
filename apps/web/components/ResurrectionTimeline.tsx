/**
 * ResurrectionTimeline - three stages: dig (clone), heartbeat (baseline, upgrade,
 * fix loop) and rising (result). The active stage animates; done stages are marked.
 * Keyframes live in globals.css so the single reduced-motion block covers them.
 */

import type { ResurrectionStage } from '@repo-necromancer/core/types';
import { groupStages, type StageState, type TimelineStage } from '@repo-necromancer/core/ui/timeline';

interface ResurrectionTimelineProps {
  stages: Record<ResurrectionStage, StageState>;
}

const NODES: ReadonlyArray<{ stage: TimelineStage; label: string; emoji: string; anim: string }> = [
  { stage: 'dig', label: 'Dig', emoji: '⛏', anim: 'rn-digging' },
  { stage: 'heartbeat', label: 'Heartbeat', emoji: '💓', anim: 'rn-heartbeat' },
  { stage: 'rising', label: 'Rising', emoji: '🧟', anim: 'rn-zombie-rise' },
];

const STATE_LABEL: Record<StageState, string> = {
  pending: 'pending',
  active: 'in progress',
  done: 'done',
  failed: 'failed',
};

export function ResurrectionTimeline({ stages }: ResurrectionTimelineProps) {
  const grouped = groupStages(stages);
  return (
    <ol aria-label="Resurrection stages" className="flex flex-wrap gap-3">
      {NODES.map((n) => {
        const state = grouped[n.stage];
        const emoji = n.stage === 'rising' && state === 'failed' ? '🪦' : n.emoji;
        const border =
          state === 'done'
            ? 'border-green-400 text-green-300'
            : state === 'failed'
              ? 'border-red-400 text-red-300'
              : state === 'active'
                ? 'border-purple-300 text-purple-200'
                : 'border-stone-500 text-stone-300';
        return (
          <li
            key={n.stage}
            data-stage={n.stage}
            data-state={state}
            className={`flex flex-col items-center gap-2 rounded border bg-stone-900 px-5 py-3 min-w-28 ${border}`}
          >
            <span
              aria-hidden="true"
              className={`text-3xl inline-block ${state === 'active' ? n.anim : ''}`}
            >
              {emoji}
            </span>
            <span className="text-sm font-medium">{n.label}</span>
            <span className="text-xs">
              {state === 'done' && <span aria-hidden="true">✓ </span>}
              {STATE_LABEL[state]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
