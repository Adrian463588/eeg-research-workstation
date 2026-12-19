import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Loader2, X } from 'lucide-react';
import type { EventMarkerItem } from '../types/eeg';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ModalFrame(props: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidthClass?: string;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(props.onClose);
  onCloseRef.current = props.onClose;

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const dialogEl = dialogRef.current;

    if (dialogEl) {
      const focusables = Array.from(dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      const preferred = focusables.find((el) => el.tagName !== 'BUTTON' || el.getAttribute('aria-label') !== 'Close dialog') ?? focusables[0];
      preferred?.focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogEl) {
        const focusables = Array.from(dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => !el.closest('[hidden]') && getComputedStyle(el).display !== 'none',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (previousFocus && typeof previousFocus.focus === 'function') {
        previousFocus.focus();
      }
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-black/75 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current();
      }}
    >
      <dialog
        ref={dialogRef}
        open
        aria-modal="true"
        aria-labelledby={titleId}
        className={`ws-modal-enter relative m-0 max-h-[90vh] w-full overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 text-[var(--text-primary)] shadow-2xl ${props.maxWidthClass ?? 'max-w-md'}`}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
          <h2 id={titleId} className="text-[16px] font-semibold text-[var(--text-primary)]">
            {props.title}
          </h2>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => onCloseRef.current()}
            className="ws-btn flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-4">{props.children}</div>
      </dialog>
    </div>
  );
}

export function ConfirmationDialog(props: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!props.open) return null;
  return (
    <ModalFrame title={props.title} onClose={props.onCancel}>
      <p className="text-[13px] text-[var(--text-secondary)]">{props.description}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={props.onCancel}
          className="ws-btn min-h-10 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-4 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={props.onConfirm}
          className="ws-btn min-h-10 rounded-lg bg-[var(--accent-cta)] px-4 text-[13px] font-semibold text-white hover:bg-[var(--accent-cta-hover)] active:bg-[var(--accent-cta-active)]"
        >
          {props.confirmLabel}
        </button>
      </div>
    </ModalFrame>
  );
}

export function AnnotationModal(props: {
  open: boolean;
  defaultOnsetS: number;
  onClose: () => void;
  onSave: (label: EventMarkerItem['label'], onsetS: number, durationS: number) => void;
}) {
  const [label, setLabel] = useState<EventMarkerItem['label']>('Task');
  const [onsetS, setOnsetS] = useState(String(props.defaultOnsetS));
  const [durationS, setDurationS] = useState('2.0');

  useEffect(() => {
    if (props.open) {
      setLabel('Task');
      setOnsetS(String(props.defaultOnsetS));
      setDurationS('2.0');
    }
  }, [props.open, props.defaultOnsetS]);

  if (!props.open) return null;

  const onsetNum = Number(onsetS);
  const durationNum = Number(durationS);
  const onsetError =
    !onsetS.trim() || !Number.isFinite(onsetNum) || onsetNum < 0
      ? 'Onset must be 0 or greater.'
      : '';
  const durationError =
    !durationS.trim() || !Number.isFinite(durationNum) || durationNum <= 0
      ? 'Duration must be greater than 0 s.'
      : '';
  const invalid = Boolean(onsetError || durationError);

  return (
    <ModalFrame title="Add Protocol Annotation Marker" onClose={props.onClose}>
      <div className="space-y-3 text-[12px]">
        <div>
          <label htmlFor="ann-type" className="block font-medium text-[var(--text-secondary)]">
            Event Type
          </label>
          <select
            id="ann-type"
            value={label}
            onChange={(e) => setLabel(e.target.value as EventMarkerItem['label'])}
            className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[var(--text-primary)]"
          >
            <option value="Baseline">Baseline</option>
            <option value="Task">Task</option>
            <option value="Eye blink">Eye blink</option>
            <option value="Recovery">Recovery</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="ann-onset" className="block font-medium text-[var(--text-secondary)]">
              Onset (s)
            </label>
            <input
              id="ann-onset"
              type="number"
              step="0.5"
              value={onsetS}
              aria-invalid={Boolean(onsetError)}
              aria-describedby={onsetError ? 'ann-onset-err' : undefined}
              onChange={(e) => setOnsetS(e.target.value)}
              className={`tnum mt-1 h-10 w-full rounded-lg border px-3 text-[var(--text-primary)] ${
                onsetError ? 'border-[var(--status-error)] bg-[var(--status-error-bg)]' : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)]'
              }`}
            />
            {onsetError && (
              <p id="ann-onset-err" className="mt-1 text-[11px] text-[var(--status-error)]">
                {onsetError}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="ann-duration" className="block font-medium text-[var(--text-secondary)]">
              Duration (s)
            </label>
            <input
              id="ann-duration"
              type="number"
              step="0.5"
              value={durationS}
              aria-invalid={Boolean(durationError)}
              aria-describedby={durationError ? 'ann-duration-err' : undefined}
              onChange={(e) => setDurationS(e.target.value)}
              className={`tnum mt-1 h-10 w-full rounded-lg border px-3 text-[var(--text-primary)] ${
                durationError ? 'border-[var(--status-error)] bg-[var(--status-error-bg)]' : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)]'
              }`}
            />
            {durationError && (
              <p id="ann-duration-err" className="mt-1 text-[11px] text-[var(--status-error)]">
                {durationError}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={props.onClose}
          className="ws-btn min-h-10 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-4 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={invalid}
          onClick={() => {
            if (!invalid) props.onSave(label, onsetNum, durationNum);
          }}
          className="ws-btn min-h-10 rounded-lg bg-[var(--accent-cta)] px-4 text-[13px] font-semibold text-white hover:bg-[var(--accent-cta-hover)] active:bg-[var(--accent-cta-active)] disabled:cursor-not-allowed disabled:bg-[var(--accent-subtle)] disabled:text-[var(--text-muted)]"
        >
          Save Annotation
        </button>
      </div>
    </ModalFrame>
  );
}

export function VasPssModal(props: {
  open: boolean;
  initialThreshold: number;
  onClose: () => void;
  onApply: (pssThreshold: number) => void;
}) {
  const [threshold, setThreshold] = useState(String(props.initialThreshold));

  useEffect(() => {
    if (props.open) {
      setThreshold(String(props.initialThreshold));
    }
  }, [props.open, props.initialThreshold]);

  if (!props.open) return null;

  const num = Number(threshold);
  const thresholdError =
    !threshold.trim() || !Number.isInteger(num) || num < 1 || num > 40
      ? 'Enter a whole PSS cutoff between 1 and 40.'
      : '';

  return (
    <ModalFrame title="Link VAS / PSS Questionnaire Thresholds" onClose={props.onClose}>
      <div className="space-y-3 text-[12px]">
        <p className="text-[var(--text-secondary)]">
          Adjust Perceived Stress Scale (PSS) cutoff grouping protocol epochs per participant_id.
        </p>
        <div>
          <label htmlFor="pss-cutoff" className="block font-medium text-[var(--text-secondary)]">
            PSS High-Stress Cutoff (&gt;=)
          </label>
          <input
            id="pss-cutoff"
            type="number"
            min={1}
            max={40}
            value={threshold}
            aria-invalid={Boolean(thresholdError)}
            aria-describedby={thresholdError ? 'pss-cutoff-err' : undefined}
            onChange={(e) => setThreshold(e.target.value)}
            className={`tnum mt-1 h-10 w-full rounded-lg border px-3 text-[var(--text-primary)] ${
              thresholdError ? 'border-[var(--status-error)] bg-[var(--status-error-bg)]' : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)]'
            }`}
          />
          {thresholdError && (
            <p id="pss-cutoff-err" className="mt-1 text-[11px] text-[var(--status-error)]">
              {thresholdError}
            </p>
          )}
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={props.onClose}
          className="ws-btn min-h-10 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-4 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={Boolean(thresholdError)}
          onClick={() => {
            if (!thresholdError) props.onApply(num);
          }}
          className="ws-btn min-h-10 rounded-lg bg-[var(--accent-cta)] px-4 text-[13px] font-semibold text-white hover:bg-[var(--accent-cta-hover)] active:bg-[var(--accent-cta-active)] disabled:cursor-not-allowed disabled:bg-[var(--accent-subtle)] disabled:text-[var(--text-muted)]"
        >
          Apply PSS Threshold
        </button>
      </div>
    </ModalFrame>
  );
}

export function ReportExportModal(props: {
  open: boolean;
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (studyTitle: string) => void;
}) {
  const [studyTitle, setStudyTitle] = useState('Offline EEG Cognitive Stress Benchmark');

  useEffect(() => {
    if (props.open) {
      setStudyTitle('Offline EEG Cognitive Stress Benchmark');
    }
  }, [props.open]);

  if (!props.open) return null;

  const titleError = !studyTitle.trim() ? 'Study title is required for provenance headers.' : '';

  return (
    <ModalFrame title="Export Research Report Bundle" onClose={props.onClose}>
      <div className="space-y-3 text-[12px]">
        <div>
          <label htmlFor="report-study-title" className="block font-medium text-[var(--text-secondary)]">
            Study Title (Embedded in PDF, CSV & Parquet)
          </label>
          <input
            id="report-study-title"
            value={studyTitle}
            aria-invalid={Boolean(titleError)}
            aria-describedby={titleError ? 'report-title-err' : undefined}
            onChange={(e) => setStudyTitle(e.target.value)}
            className={`mt-1 h-10 w-full rounded-lg border px-3 text-[var(--text-primary)] ${
              titleError ? 'border-[var(--status-error)] bg-[var(--status-error-bg)]' : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)]'
            }`}
          />
          {titleError && (
            <p id="report-title-err" className="mt-1 text-[11px] text-[var(--status-error)]">
              {titleError}
            </p>
          )}
        </div>
        <p className="rounded-lg border border-[var(--status-warning)]/40 bg-[var(--status-warning-bg)] p-2.5 text-[11px] text-[var(--status-warning)]">
          Mandatory research-only non-diagnostic disclaimer and SHA-256 provenance digests are embedded automatically.
        </p>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          disabled={props.submitting}
          onClick={props.onClose}
          className="ws-btn min-h-10 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-4 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={Boolean(titleError) || props.submitting}
          aria-busy={props.submitting || undefined}
          onClick={() => {
            if (!titleError && !props.submitting) props.onConfirm(studyTitle.trim());
          }}
          className="ws-btn inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[var(--accent-cta)] px-4 text-[13px] font-semibold text-white hover:bg-[var(--accent-cta-hover)] active:bg-[var(--accent-cta-active)] disabled:cursor-not-allowed disabled:bg-[var(--accent-subtle)] disabled:text-[var(--text-muted)]"
        >
          {props.submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          <span>{props.submitting ? 'Exporting...' : 'Confirm Export'}</span>
        </button>
      </div>
    </ModalFrame>
  );
}
