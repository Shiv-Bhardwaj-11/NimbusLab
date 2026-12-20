import { ArrowLeft, ArrowRight, Sparkles } from 'lucide-react';
import { motion } from 'motion/react';
import { BUTTON_INTERACTION, useSpotlightPointer } from '../styles/motion';
import { STAGE_META, STAGE_ORDER, type FlowStageId } from './TopFlowRibbon';

export interface StageHandoffFooterProps {
  currentStage: FlowStageId;
  onNavigateStage: (stage: FlowStageId) => void;
  contextHint?: string;
}

const DEFAULT_HINTS: Record<FlowStageId, string> = {
  workload:
    'Wire plain-English sizing, specs & ABES quota guardrails into the Placement Router Hub.',
  observatory:
    'Inspect 3D host blades, 1.5x CPU overcommit headroom, and 24-slot heatmaps.',
  fleet:
    'Orchestrate VM power states, live cross-host flights, and hysteresis auto-scaling.',
  economics:
    'Pack active VMs onto fewer hosts for standby savings or audit RUNNING interval billing.',
};

export function StageHandoffFooter({
  currentStage,
  onNavigateStage,
  contextHint,
}: StageHandoffFooterProps) {
  const spotlight = useSpotlightPointer<HTMLElement>({ maxTiltDeg: 0 });
  const currentIdx = STAGE_ORDER.indexOf(currentStage);
  const prevStage = currentIdx > 0 ? STAGE_ORDER[currentIdx - 1] : null;
  const nextStage =
    currentIdx < STAGE_ORDER.length - 1 ? STAGE_ORDER[currentIdx + 1] : null;

  const hintText = contextHint?.trim() || DEFAULT_HINTS[currentStage];

  return (
    <footer
      ref={spotlight.ref}
      onMouseMove={spotlight.handleMouseMove}
      onMouseLeave={spotlight.handleMouseLeave}
      className="nimbus-spotlight-card scroll-mb-28 flex flex-col items-stretch justify-between gap-3 rounded-2xl px-4 py-3.5 sm:flex-row sm:items-center"
    >
      <motion.button
        {...(prevStage ? BUTTON_INTERACTION : {})}
        type="button"
        disabled={!prevStage}
        onClick={() => prevStage && onNavigateStage(prevStage)}
        data-testid="stage-prev-btn"
        className="relative z-10 inline-flex items-center justify-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-elevated)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
        <span>
          {prevStage
            ? `Back to ${STAGE_META[prevStage].step}. ${STAGE_META[prevStage].title}`
            : 'Start of Flow'}
        </span>
      </motion.button>

      <div className="relative z-10 flex min-w-0 flex-1 flex-col items-center justify-center gap-1.5 text-center">
        <div className="flex items-center gap-1.5">
          {STAGE_ORDER.map((stageId, idx) => {
            const active = stageId === currentStage;
            const passed = idx < currentIdx;
            return (
              <button
                key={stageId}
                type="button"
                onClick={() => onNavigateStage(stageId)}
                aria-label={`Jump to Stage ${STAGE_META[stageId].step}: ${STAGE_META[stageId].title}`}
                className={`h-1.5 rounded-full transition-all ${
                  active
                    ? 'w-7 bg-[var(--accent-primary)]'
                    : passed
                      ? 'w-2.5 bg-[var(--status-ok)]'
                      : 'w-2 bg-[var(--border-default)] hover:bg-[var(--text-muted)]'
                }`}
              />
            );
          })}
        </div>
        <p
          data-testid="stage-context-hint"
          className="flex max-w-xl items-center justify-center gap-1.5 truncate text-xs text-[var(--text-secondary)]"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent-cyan)]" />
          <span className="truncate">{hintText}</span>
        </p>
      </div>

      <motion.button
        {...(nextStage ? BUTTON_INTERACTION : {})}
        type="button"
        disabled={!nextStage}
        onClick={() => nextStage && onNavigateStage(nextStage)}
        data-testid="stage-next-btn"
        className="relative z-10 inline-flex items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] px-4 py-2 text-xs font-semibold text-[var(--cta-text)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)]"
      >
        <span>
          {nextStage
            ? `Continue to ${STAGE_META[nextStage].step}. ${STAGE_META[nextStage].title}`
            : 'End of 4-Chapter Flow'}
        </span>
        <ArrowRight className="h-3.5 w-3.5 shrink-0" />
      </motion.button>
    </footer>
  );
}
