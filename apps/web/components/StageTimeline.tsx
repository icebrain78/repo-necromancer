/** StageTimeline - five-stage progress row with a CSS animation per stage. */

import type { ResurrectionStage } from '@repo-necromancer/core/types';

export type StageState = 'pending' | 'active' | 'done' | 'failed';

interface StageTimelineProps {
  stages: Record<ResurrectionStage, StageState>;
}

const NODES: ReadonlyArray<{ stage: ResurrectionStage; label: string; emoji: string; anim: string }> = [
  { stage: 'clone', label: 'Dig up', emoji: '⛏️', anim: 'rn-digging' },
  { stage: 'baseline', label: 'Pulse check', emoji: '💓', anim: 'rn-heartbeat' },
  { stage: 'upgrade', label: 'Upgrade', emoji: '⚙️', anim: 'rn-gear-spin' },
  { stage: 'fix-loop', label: 'Raise the dead', emoji: '🧟', anim: 'rn-zombie-rising' },
  { stage: 'result', label: 'Verdict', emoji: '🪦', anim: 'rn-resurrection-flash' },
];

const STATE_LABEL: Record<StageState, string> = {
  pending: 'pending',
  active: 'in progress',
  done: 'done',
  failed: 'failed',
};

function StageNode({
  label,
  emoji,
  anim,
  stage,
  state,
}: {
  label: string;
  emoji: string;
  anim: string;
  stage: ResurrectionStage;
  state: StageState;
}) {
  let animClass = '';
  let emojiShown = emoji;
  if (state === 'active') animClass = anim;
  if (stage === 'result' && state === 'done') animClass = 'rn-resurrection-flash';
  if (stage === 'result' && state === 'failed') {
    animClass = 'rn-tombstone-slam';
    emojiShown = '🪦';
  }
  if (stage === 'result' && state === 'done') emojiShown = '🧟';

  const border =
    state === 'done'
      ? 'border-green-500 text-green-300'
      : state === 'failed'
        ? 'border-red-500 text-red-300'
        : state === 'active'
          ? 'border-purple-400 text-purple-200'
          : 'border-stone-700 text-stone-500';

  return (
    <li
      data-stage={stage}
      data-state={state}
      className={`flex flex-col items-center gap-2 rounded border px-4 py-3 min-w-28 ${border}`}
    >
      <span aria-hidden="true" className={`text-3xl inline-block ${animClass}`}>
        {emojiShown}
      </span>
      <span className="text-sm font-medium">{label}</span>
      <span className="text-xs">{STATE_LABEL[state]}</span>
    </li>
  );
}

export function StageTimeline({ stages }: StageTimelineProps) {
  return (
    <>
      <style>{`
        @keyframes rn-digging { 0%,100% { transform: translateY(0) rotate(-15deg); } 50% { transform: translateY(6px) rotate(15deg); } }
        @keyframes rn-heartbeat { 0%,100% { transform: scale(1); } 15% { transform: scale(1.3); } 30% { transform: scale(1); } 45% { transform: scale(1.2); } }
        @keyframes rn-gear-spin { to { transform: rotate(360deg); } }
        @keyframes rn-zombie-rising { 0% { transform: translateY(14px); opacity: .3; } 70% { transform: translateY(-4px); opacity: 1; } 100% { transform: translateY(0); opacity: 1; } }
        @keyframes rn-resurrection-flash { 0%,100% { filter: drop-shadow(0 0 0 #22c55e); } 50% { filter: drop-shadow(0 0 12px #22c55e); } }
        @keyframes rn-tombstone-slam { 0% { transform: translateY(-24px); } 60% { transform: translateY(2px); } 100% { transform: translateY(0); } }
        .rn-digging { animation: rn-digging 0.8s ease-in-out infinite; }
        .rn-heartbeat { animation: rn-heartbeat 1.2s ease-in-out infinite; }
        .rn-gear-spin { animation: rn-gear-spin 2s linear infinite; }
        .rn-zombie-rising { animation: rn-zombie-rising 1.6s ease-out infinite; }
        .rn-resurrection-flash { animation: rn-resurrection-flash 1.4s ease-in-out infinite; }
        .rn-tombstone-slam { animation: rn-tombstone-slam 0.5s ease-in 1; }
        @media (prefers-reduced-motion: reduce) {
          .rn-digging, .rn-heartbeat, .rn-gear-spin, .rn-zombie-rising, .rn-resurrection-flash, .rn-tombstone-slam { animation: none; }
        }
      `}</style>
      <ol aria-label="Resurrection stages" className="flex flex-wrap gap-3">
        {NODES.map((n) => (
          <StageNode key={n.stage} {...n} state={stages[n.stage]} />
        ))}
      </ol>
    </>
  );
}
