import type { KeyboardEvent } from 'react';
import { AlertCircle, CheckCircle2, Lock } from 'lucide-react';
import type { BatchWizardStep } from './batchTypes';

export interface StepIndicatorState {
  step: BatchWizardStep;
  title: string;
  shortLabel: string;
  status: 'complete' | 'warning' | 'current' | 'available' | 'locked';
  badgeText?: string;
}

export function BatchStepper({
  steps,
  activeStep,
  onSelectStep,
  disabled,
}: {
  steps: StepIndicatorState[];
  activeStep: BatchWizardStep;
  onSelectStep: (step: BatchWizardStep) => void;
  disabled?: boolean;
}) {
  function handleKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const delta = e.key === 'ArrowRight' ? 1 : -1;
    for (let offset = 1; offset <= steps.length; offset += 1) {
      const candidate = steps[(index + delta * offset + steps.length) % steps.length];
      if (candidate.status !== 'locked' && !disabled) {
        onSelectStep(candidate.step);
        document.getElementById(`batch-step-tab-${candidate.step}`)?.focus();
        break;
      }
    }
  }

  return (
    <nav
      aria-label="Batch import steps"
      className="sticky top-0 z-[var(--z-sticky)] -mx-1 border-b border-[var(--border-default)] bg-[var(--bg-canvas)]/95 px-1 py-2.5 backdrop-blur-xs"
    >
      <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
        {steps.map((item, index) => {
          const isCurrent = item.step === activeStep;
          const isLocked = item.status === 'locked';
          const isInteractive = !isLocked && !disabled;

          const toneClass = isCurrent
            ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--text-primary)]'
            : item.status === 'complete'
              ? 'border-[var(--status-success)]/45 bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--status-success)] hover:bg-[var(--status-success-bg)]'
              : item.status === 'warning'
                ? 'border-[var(--status-warning)]/50 bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--status-warning)] hover:bg-[var(--status-warning-bg)]'
                : isLocked
                  ? 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-muted)] opacity-65'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-raised)] hover:text-[var(--text-primary)]';

          return (
            <li key={item.step} className="min-w-0">
              <button
                id={`batch-step-tab-${item.step}`}
                type="button"
                aria-current={isCurrent ? 'step' : undefined}
                disabled={!isInteractive}
                onClick={() => onSelectStep(item.step)}
                onKeyDown={(e) => handleKeyDown(e, index)}
                className={`ws-btn flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left disabled:cursor-not-allowed ${toneClass}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={`tnum flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                      isCurrent
                        ? 'bg-[var(--accent-cta)] text-white'
                        : item.status === 'complete'
                          ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                          : item.status === 'warning'
                            ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                            : 'bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {item.status === 'complete' && !isCurrent ? (
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : item.status === 'warning' && !isCurrent ? (
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : isLocked ? (
                      <Lock className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      item.step
                    )}
                  </span>
                  <span className="truncate text-[12px] font-medium">{item.shortLabel}</span>
                </span>
                {item.badgeText && (
                  <span
                    className={`tnum shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      item.status === 'warning'
                        ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                        : item.status === 'complete'
                          ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                          : 'bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {item.badgeText}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
