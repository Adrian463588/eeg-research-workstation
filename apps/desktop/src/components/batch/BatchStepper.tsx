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
      className="sticky top-0 z-[var(--z-sticky)] -mx-1 border-b border-[#30333C] bg-[#0B0C0F]/95 px-1 py-2.5 backdrop-blur-xs"
    >
      <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
        {steps.map((item, index) => {
          const isCurrent = item.step === activeStep;
          const isLocked = item.status === 'locked';
          const isInteractive = !isLocked && !disabled;

          const toneClass = isCurrent
            ? 'border-[#E5484D] bg-[#302024] text-[#F5F5F6]'
            : item.status === 'complete'
              ? 'border-[#45B692]/45 bg-[#17191E] text-[#F5F5F6] hover:border-[#45B692] hover:bg-[#1E2B26]'
              : item.status === 'warning'
                ? 'border-[#E0AF5A]/50 bg-[#17191E] text-[#F5F5F6] hover:border-[#E0AF5A] hover:bg-[#2E2618]/50'
                : isLocked
                  ? 'border-[#252730] bg-[#111216] text-[#8E939E] opacity-65'
                  : 'border-[#30333C] bg-[#17191E] text-[#A5A8B1] hover:border-[#62687A] hover:bg-[#202229] hover:text-[#F5F5F6]';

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
                        ? 'bg-[#C63338] text-white'
                        : item.status === 'complete'
                          ? 'bg-[#182B26] text-[#45B692]'
                          : item.status === 'warning'
                            ? 'bg-[#2E2618] text-[#E0AF5A]'
                            : 'bg-[#202229] text-[#A5A8B1]'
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
                        ? 'bg-[#2E2618] text-[#E0AF5A]'
                        : item.status === 'complete'
                          ? 'bg-[#182B26] text-[#45B692]'
                          : 'bg-[#202229] text-[#A5A8B1]'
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
