import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ExternalLink,
  FolderKanban,
  HelpCircle,
  History,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { HELP_TOPICS } from '../lib/onboarding';
import { getUserManualInfo, isTauriRuntime, openUserManual } from '../lib/ipc';
import type {
  DerivedWorkflowState,
  HelpTopicId,
  OnboardingGoal,
  RouteId,
  SpotlightStepSpec,
  UserManualInfo,
} from '../types/eeg';
import { ActionButton } from './UiControls';
import { ModalFrame } from './WorkstationModals';

export function FieldRequirementBadge({
  kind,
}: {
  kind: 'required' | 'optional' | 'review' | 'blocked';
}) {
  const styles = {
    required: 'border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]',
    optional: 'border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-muted)]',
    review: 'border-[var(--status-warning)]/45 bg-[var(--status-warning-bg)] text-[var(--status-warning)]',
    blocked: 'border-[var(--status-error)]/45 bg-[var(--status-error-bg)] text-[var(--status-error)]',
  }[kind];
  const label = {
    required: 'Required',
    optional: 'Optional',
    review: 'Review Required',
    blocked: 'Blocked',
  }[kind];
  return (
    <span
      className={`ml-1.5 inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${styles}`}
    >
      {label}
    </span>
  );
}

export function WelcomeGoalSelector({
  selectedGoal,
  onSelectGoal,
  onDismiss,
}: {
  selectedGoal: OnboardingGoal | null;
  onSelectGoal: (goal: OnboardingGoal) => void;
  onDismiss: () => void;
}) {
  const goals: Array<{
    id: OnboardingGoal;
    title: string;
    detail: string;
    icon: typeof Activity;
  }> = [
    {
      id: 'single',
      title: 'Process a Single EEG Recording',
      detail: 'Import one EDF/BDF/FIF/CSV recording, inspect channels, clean, and extract PSD/features.',
      icon: Activity,
    },
    {
      id: 'batch',
      title: 'Process Multiple Participants',
      detail: 'Scan a study folder, ZIP, or RAR archive in Batch EEG and continue in Research Workbench.',
      icon: FolderKanban,
    },
    {
      id: 'continue',
      title: 'Continue Previous Research',
      detail: 'Reopen a saved Batch output, local recording, or linked Research Workspace in 1 click.',
      icon: History,
    },
  ];

  return (
    <section
      aria-label="Choose research workflow"
      className="ws-panel-enter rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[14px] font-semibold text-[var(--text-primary)]">
            Choose your workflow (optional)
          </p>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Highlights relevant next actions offline without restricting any sidebar tools.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ActionButton variant="ghost" size="sm" onClick={onDismiss}>
            Maybe Later
          </ActionButton>
          <button
            type="button"
            aria-label="Close workflow selector"
            onClick={onDismiss}
            className="ws-btn flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {goals.map((g) => {
          const Icon = g.icon;
          const active = selectedGoal === g.id;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => onSelectGoal(g.id)}
              aria-pressed={active}
              className={`ws-btn flex min-h-11 flex-col items-start rounded-lg border p-3 text-left ${
                active
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <Icon
                  className={`h-4 w-4 ${active ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'}`}
                  aria-hidden="true"
                />
                <span className="text-[13px] font-semibold text-[var(--text-primary)]">{g.title}</span>
              </div>
              <span className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">{g.detail}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function DockableTaskChecklist({
  workflowState,
  collapsed,
  onToggleCollapsed,
  onNavigateStep,
  onOpenHelp,
}: {
  workflowState: DerivedWorkflowState;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onNavigateStep: (route: RouteId, tab?: string) => void;
  onOpenHelp: () => void;
}) {
  const doneCount = workflowState.checklist.filter((item) => item.done).length;
  const totalCount = workflowState.checklist.length;
  const heading = workflowState.mode === 'batch' ? 'Batch Research Checklist' : 'Single Recording Checklist';

  return (
    <section
      aria-label={heading}
      className="mb-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            aria-expanded={!collapsed}
            onClick={onToggleCollapsed}
            className="ws-btn inline-flex min-h-9 items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <span>{heading}</span>
            <span className="tnum rounded-full bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--status-success)]">
              {doneCount}/{totalCount}
            </span>
            {collapsed ? (
              <ChevronDown className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
            )}
          </button>

          {workflowState.recommendedAction && (
            <span className="text-[12px] text-[var(--text-secondary)]">
              Next:{' '}
              <button
                type="button"
                onClick={() =>
                  workflowState.recommendedAction &&
                  onNavigateStep(workflowState.recommendedAction.route, workflowState.recommendedAction.tab)
                }
                className="font-semibold text-[var(--text-primary)] underline decoration-[var(--accent-primary)] underline-offset-4 hover:text-[var(--accent-primary)]"
              >
                {workflowState.recommendedAction.label}
              </button>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenHelp}
          className="ws-btn inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-raised)] hover:text-[var(--text-primary)]"
        >
          <BookOpen className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
          <span>Workflow Guide</span>
        </button>
      </div>

      {!collapsed && (
        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[var(--border-default)] pt-3 sm:grid-cols-5">
          {workflowState.checklist.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => item.route && onNavigateStep(item.route, item.tab)}
              title={item.blockedReason ?? item.label}
              className={`ws-btn flex min-h-11 items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] ${
                item.done
                  ? 'border-[var(--status-success)]/35 bg-[var(--status-success-bg)]/80 text-[var(--text-primary)] hover:bg-[var(--status-success-bg)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.done ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
              ) : (
                <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              )}
              <span className="min-w-0 leading-snug">{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function AnchoredSpotlightPopover({
  step,
  onBack,
  onDismissStep,
  onMaybeLater,
}: {
  step: SpotlightStepSpec | null;
  onBack?: () => void;
  onDismissStep: (stepId: string) => void;
  onMaybeLater: () => void;
}) {
  const titleId = useId();
  const descId = useId();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 80, left: 24 });

  useEffect(() => {
    if (!step) {
      setTargetRect(null);
      return;
    }

    let cancelled = false;
    let observer: ResizeObserver | null = null;
    let mutationObserver: MutationObserver | null = null;
    let observedTarget: HTMLElement | null = null;
    let observedPopover: HTMLElement | null = null;
    let popoverRafScheduled = false;
    let rafId = 0;

    function scheduleMeasure() {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => findAndMeasure(false));
    }

    const findAndMeasure = (ensureVisible: boolean) => {
      if (cancelled) return;
      const el = document.querySelector<HTMLElement>(`[data-onboarding-target="${step.targetId}"]`);
      if (!el) {
        observedTarget = null;
        setTargetRect(null);
        return;
      }

      if ((el !== observedTarget || (popoverRef.current && popoverRef.current !== observedPopover)) && typeof ResizeObserver !== 'undefined') {
        observer?.disconnect();
        observer = new ResizeObserver(scheduleMeasure);
        observer.observe(el);
        observer.observe(document.body);
        if (popoverRef.current) {
          observer.observe(popoverRef.current);
          observedPopover = popoverRef.current;
        }
      }
      observedTarget = el;

      // Open collapsed <details> ancestors automatically so target is reachable
      let parentDetails = el.closest('details');
      while (parentDetails) {
        if (!parentDetails.open) parentDetails.open = true;
        parentDetails = parentDetails.parentElement?.closest('details') ?? null;
      }

      if (el.closest('[hidden]') || getComputedStyle(el).display === 'none') {
        setTargetRect(null);
        return;
      }

      if (ensureVisible && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setTargetRect(null);
        return;
      }

      setTargetRect({
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      });

      const vw = Math.max(window.innerWidth || 1280, 320);
      const vh = Math.max(window.innerHeight || 720, 320);
      const popW = Math.min(340, vw - 24);
      const measuredPopH = popoverRef.current?.offsetHeight ?? 0;
      const popH = measuredPopH || 280;

      const preferBelow = rect.bottom + 12 + popH <= vh - 12;
      const rawTop = preferBelow ? rect.bottom + 12 : rect.top - popH - 12;
      const clampedTop = Math.max(12, Math.min(rawTop, vh - popH - 12));
      const rawLeft = rect.left;
      const clampedLeft = Math.max(12, Math.min(rawLeft, vw - popW - 12));

      setCoords({ top: clampedTop, left: clampedLeft });

      // Once the portal mounts <aside ref={popoverRef}>, measure its real offsetHeight immediately
      if (!measuredPopH && !popoverRafScheduled) {
        popoverRafScheduled = true;
        scheduleMeasure();
      }
    };

    findAndMeasure(true);

    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('scroll', scheduleMeasure, true);
    if (typeof MutationObserver !== 'undefined' && document.body) {
      mutationObserver = new MutationObserver(() => {
        const currentEl = document.querySelector<HTMLElement>(
          `[data-onboarding-target="${step.targetId}"]`,
        );
        if (!observedTarget || !observedTarget.isConnected || currentEl !== observedTarget) {
          scheduleMeasure();
        }
      });
      mutationObserver.observe(document.body, { childList: true, subtree: true });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onDismissStep(step.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
      window.removeEventListener('keydown', onKeyDown);
      observer?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [step, onDismissStep]);

  if (!step || !targetRect || typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed z-[var(--z-scrim)] rounded-lg border-2 border-[var(--accent-primary)] shadow-[0_0_0_2px_rgba(229,72,77,0.35)]"
        style={{
          top: Math.max(2, targetRect.top - 4),
          left: Math.max(2, targetRect.left - 4),
          width: targetRect.width + 8,
          height: targetRect.height + 8,
        }}
      />
      <aside
        ref={popoverRef}
        role="region"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="ws-panel-enter fixed z-[var(--z-spotlight)] w-[340px] max-w-[calc(100vw-24px)] rounded-xl border border-[var(--accent-primary)] bg-[var(--bg-surface)] p-4 text-[var(--text-primary)] shadow-2xl"
        style={{
          top: coords.top,
          left: coords.left,
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--status-error)]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              Step {step.stepNumber} of {step.totalSteps}
            </span>
          </div>
          <button
            type="button"
            aria-label="Close guide popover"
            onClick={() => onDismissStep(step.id)}
            className="ws-btn flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <h3 id={titleId} className="mt-1.5 text-[14px] font-semibold text-[var(--text-primary)]">
          {step.title}
        </h3>
        <p id={descId} className="mt-1 text-[12px] leading-relaxed text-[var(--text-secondary)]">
          {step.description}
        </p>
        {step.nextPreview && (
          <p className="mt-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
            {step.nextPreview}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2.5">
          <div className="flex items-center gap-1.5">
            {onBack && step.prevStepId && (
              <ActionButton variant="secondary" size="sm" onClick={onBack}>
                Back
              </ActionButton>
            )}
            <ActionButton variant="ghost" size="sm" onClick={onMaybeLater}>
              Maybe Later
            </ActionButton>
          </div>
          <span className="text-[11px] text-[var(--text-muted)]">Esc to dismiss</span>
        </div>
      </aside>
    </>,
    document.body,
  );
}

export function OfflineHelpHub({
  open,
  initialTopic,
  selectedGoal,
  onSelectGoal,
  onChangeTopic,
  onNavigateRoute,
  onRestartGuidance,
  onClose,
}: {
  open: boolean;
  initialTopic: HelpTopicId;
  selectedGoal: OnboardingGoal | null;
  onSelectGoal: (goal: OnboardingGoal) => void;
  onChangeTopic: (topic: HelpTopicId) => void;
  onNavigateRoute?: (route: RouteId) => void;
  onRestartGuidance: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [manualInfo, setManualInfo] = useState<UserManualInfo | null>(null);
  const [manualStatus, setManualStatus] = useState('');
  const [openingPdf, setOpeningPdf] = useState(false);

  useEffect(() => {
    if (!open || !isTauriRuntime()) return;
    let active = true;
    void getUserManualInfo()
      .then((info) => {
        if (active) setManualInfo(info);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open]);

  const filteredTopics = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return HELP_TOPICS;
    return HELP_TOPICS.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.steps.some((s) => s.toLowerCase().includes(q)) ||
        t.notes.some((n) => n.toLowerCase().includes(q)),
    );
  }, [query]);

  const activeTopic =
    filteredTopics.find((t) => t.id === initialTopic) ?? filteredTopics[0] ?? HELP_TOPICS[0];

  if (!open) return null;

  async function handleOpenPdf() {
    if (openingPdf) return;
    if (!isTauriRuntime()) {
      setManualStatus('Bundled PDF User Manual is located at docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf inside the desktop distribution.');
      return;
    }
    setOpeningPdf(true);
    setManualStatus('');
    try {
      const res = await openUserManual();
      setManualStatus(`Opened offline PDF User Manual (v${res.version}): ${res.path}`);
    } catch (err) {
      setManualStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setOpeningPdf(false);
    }
  }

  const TOPIC_ROUTE: Record<HelpTopicId, { route: RouteId; label: string }> = {
    single: { route: 'import', label: 'Go to Import EEG' },
    batch: { route: 'batch', label: 'Go to Batch EEG' },
    research: { route: 'research', label: 'Go to Research Workbench' },
    timeline: { route: 'research', label: 'Go to Research Workbench' },
    stats_ml: { route: 'statistics', label: 'Go to Statistics & EDA' },
    troubleshooting: { route: 'settings', label: 'Go to Settings' },
  };
  const topicDest = TOPIC_ROUTE[activeTopic.id];

  return (
    <ModalFrame title="Help Center & User Manual" onClose={onClose} maxWidthClass="max-w-4xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-[var(--text-primary)]">
              Task-oriented offline guide · Version {manualInfo?.version ?? '0.9.2'}
            </p>
            <p className="text-[12px] text-[var(--text-secondary)]">
              {manualInfo?.exists
                ? `PDF User Manual ready (${(manualInfo.size_bytes / 1024).toFixed(0)} KiB)`
                : 'Step-by-step research workflows and PDF User Manual.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton
              variant="primary"
              size="sm"
              loading={openingPdf}
              loadingLabel="Opening PDF..."
              icon={<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => { void handleOpenPdf(); }}
            >
              Open PDF User Manual
            </ActionButton>
            <ActionButton
              variant="secondary"
              size="sm"
              icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => {
                onRestartGuidance();
                setManualStatus('Contextual onboarding guidance restarted.');
              }}
            >
              Restart Guidance
            </ActionButton>
          </div>
        </div>

        {manualStatus && (
          <p role="status" className="break-all rounded-lg border border-[var(--status-success)]/35 bg-[var(--status-success-bg)] px-3 py-2 text-[12px] text-[var(--status-success)]">
            {manualStatus}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative min-w-60 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              aria-label="Search offline help topics"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search help topics (e.g., BDF, Time Frame, QC, ONNX)..."
              className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] pr-3 pl-8 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </div>

          <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
            <span>Goal:</span>
            <select
              aria-label="Active workflow goal"
              value={selectedGoal ?? ''}
              onChange={(e) => {
                const v = e.target.value as OnboardingGoal | '';
                if (v) onSelectGoal(v);
              }}
              className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 text-[12px] text-[var(--text-primary)]"
            >
              <option value="">Any workflow</option>
              <option value="single">Single EEG Recording</option>
              <option value="batch">Batch Multi-Participant</option>
              <option value="continue">Continue Previous Research</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-[260px_minmax(0,1fr)]">
          <nav aria-label="Help topics" className="space-y-1">
            {filteredTopics.map((topic) => (
              <button
                key={topic.id}
                type="button"
                aria-pressed={activeTopic.id === topic.id}
                onClick={() => onChangeTopic(topic.id)}
                className={`ws-btn flex min-h-10 w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-[13px] font-medium ${
                  activeTopic.id === topic.id
                    ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <HelpCircle
                  className={`h-3.5 w-3.5 shrink-0 ${
                    activeTopic.id === topic.id ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                  }`}
                  aria-hidden="true"
                />
                <span className="leading-snug">{topic.title}</span>
              </button>
            ))}
          </nav>

          <article className="space-y-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">{activeTopic.title}</h3>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{activeTopic.summary}</p>
              </div>
              {onNavigateRoute && topicDest && (
                <ActionButton
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigateRoute(topicDest.route)}
                >
                  {topicDest.label}
                </ActionButton>
              )}
            </div>
            <ol className="list-decimal space-y-2 pl-5 text-[13px] leading-relaxed text-[var(--text-primary)]">
              {activeTopic.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            {activeTopic.notes.length > 0 && (
              <div className="space-y-1 border-t border-[var(--border-default)] pt-2.5 text-[12px] text-[var(--status-warning)]">
                {activeTopic.notes.map((note) => (
                  <p key={note}>Note: {note}</p>
                ))}
              </div>
            )}
          </article>
        </div>
      </div>
    </ModalFrame>
  );
}
