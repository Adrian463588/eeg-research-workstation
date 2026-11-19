import { useEffect, useId, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { EventMarkerItem } from '../types/eeg';

function ModalFrame(props: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        props.onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [props]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <dialog
        open
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative m-0 w-full max-w-md rounded-xl border border-[#434754] bg-[#17191E] p-5 text-[#F5F5F6] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#30333C] pb-3">
          <h2 id={titleId} className="text-[16px] font-semibold text-[#F5F5F6]">
            {props.title}
          </h2>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={props.onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#30333C] bg-[#202229] text-[#A5A8B1] hover:text-[#F5F5F6]"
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
      <p className="text-[13px] text-[#A5A8B1]">{props.description}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={props.onCancel}
          className="min-h-10 rounded-lg border border-[#30333C] bg-[#202229] px-4 text-[13px] font-medium text-[#F5F5F6] hover:bg-[#272A34]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={props.onConfirm}
          className="min-h-10 rounded-lg bg-[#E5484D] px-4 text-[13px] font-semibold text-white hover:bg-[#F25F63]"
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

  if (!props.open) return null;

  return (
    <ModalFrame title="Add Protocol Annotation Marker" onClose={props.onClose}>
      <div className="space-y-3 text-[12px]">
        <div>
          <label htmlFor="ann-type" className="block font-medium text-[#A5A8B1]">
            Event Type
          </label>
          <select
            id="ann-type"
            value={label}
            onChange={(e) => setLabel(e.target.value as EventMarkerItem['label'])}
            className="mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
          >
            <option value="Baseline">Baseline</option>
            <option value="Task">Task</option>
            <option value="Eye blink">Eye blink</option>
            <option value="Recovery">Recovery</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="ann-onset" className="block font-medium text-[#A5A8B1]">
              Onset (s)
            </label>
            <input
              id="ann-onset"
              type="number"
              step="0.5"
              value={onsetS}
              onChange={(e) => setOnsetS(e.target.value)}
              className="tnum mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
            />
          </div>
          <div>
            <label htmlFor="ann-duration" className="block font-medium text-[#A5A8B1]">
              Duration (s)
            </label>
            <input
              id="ann-duration"
              type="number"
              step="0.5"
              value={durationS}
              onChange={(e) => setDurationS(e.target.value)}
              className="tnum mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
            />
          </div>
        </div>
      </div>

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={props.onClose}
          className="min-h-10 rounded-lg border border-[#30333C] bg-[#202229] px-4 text-[13px] font-medium text-[#F5F5F6]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => props.onSave(label, Number(onsetS) || 0, Number(durationS) || 1)}
          className="min-h-10 rounded-lg bg-[#E5484D] px-4 text-[13px] font-semibold text-white hover:bg-[#F25F63]"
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
  if (!props.open) return null;

  return (
    <ModalFrame title="Link VAS / PSS Questionnaire Thresholds" onClose={props.onClose}>
      <div className="space-y-3 text-[12px]">
        <p className="text-[#A5A8B1]">
          Adjust Perceived Stress Scale (PSS) cutoff grouping protocol epochs per participant_id.
        </p>
        <div>
          <label htmlFor="pss-cutoff" className="block font-medium text-[#A5A8B1]">
            PSS High-Stress Cutoff (&gt;=)
          </label>
          <input
            id="pss-cutoff"
            type="number"
            min={1}
            max={40}
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            className="tnum mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
          />
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={props.onClose}
          className="min-h-10 rounded-lg border border-[#30333C] bg-[#202229] px-4 text-[13px] font-medium text-[#F5F5F6]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => props.onApply(Math.max(1, Number(threshold) || 14))}
          className="min-h-10 rounded-lg bg-[#E5484D] px-4 text-[13px] font-semibold text-white hover:bg-[#F25F63]"
        >
          Apply PSS Threshold
        </button>
      </div>
    </ModalFrame>
  );
}

export function ReportExportModal(props: {
  open: boolean;
  onClose: () => void;
  onConfirm: (studyTitle: string) => void;
}) {
  const [studyTitle, setStudyTitle] = useState('Offline EEG Cognitive Stress Benchmark');
  if (!props.open) return null;

  return (
    <ModalFrame title="Export Research Report Bundle" onClose={props.onClose}>
      <div className="space-y-3 text-[12px]">
        <div>
          <label htmlFor="report-study-title" className="block font-medium text-[#A5A8B1]">
            Study Title (Embedded in PDF, CSV & Parquet)
          </label>
          <input
            id="report-study-title"
            value={studyTitle}
            onChange={(e) => setStudyTitle(e.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
          />
        </div>
        <p className="rounded-lg border border-[#E0AF5A]/40 bg-[#2E2618] p-2.5 text-[11px] text-[#E0AF5A]">
          Mandatory research-only non-diagnostic disclaimer and SHA-256 provenance digests are embedded automatically.
        </p>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={props.onClose}
          className="min-h-10 rounded-lg border border-[#30333C] bg-[#202229] px-4 text-[13px] font-medium text-[#F5F5F6]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => props.onConfirm(studyTitle)}
          className="min-h-10 rounded-lg bg-[#E5484D] px-4 text-[13px] font-semibold text-white hover:bg-[#F25F63]"
        >
          Confirm Export
        </button>
      </div>
    </ModalFrame>
  );
}
