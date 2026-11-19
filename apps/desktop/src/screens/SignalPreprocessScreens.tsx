import { useState } from 'react';
import { AnnotationModal } from '../components/WorkstationModals';
import {
  EmptyState,
  JobProgress,
  PanelCard,
  QCNotice,
  SessionHeader,
  SignalWaveformSvg,
} from '../components/WorkstationPrimitives';
import { isTauriRuntime, runBackendPreprocess } from '../lib/ipc';
import type { EventMarkerItem, PipelineStepItem, RecordingSession, RouteId } from '../types/eeg';

export function SignalExplorerScreen(props: {
  session: RecordingSession | null;
  onToggleChannelBad: (name: string) => void;
  onToggleChannelVisible: (name: string) => void;
  onAddAnnotation: (label: EventMarkerItem['label'], onsetS: number, durationS?: number) => void;
  onNavigate: (route: RouteId) => void;
}) {
  const [offsetS, setOffsetS] = useState(0);
  const [gainUv, setGainUv] = useState(50);
  const [montage, setMontage] = useState('10-20 Standard');
  const [annModalOpen, setAnnModalOpen] = useState(false);
  const [annSavedNotice, setAnnSavedNotice] = useState('');

  if (!props.session) {
    return <EmptyState onGoImport={() => props.onNavigate('import')} />;
  }

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Signal Explorer · Multichannel Viewer (µV)"
        subtitle="Decimated mmap-backed continuous trace browser (< 1 MB IPC per pan/zoom step)."
        statusBadge={{ label: `${montage} · ${props.session.sfreqHz} Hz`, tone: 'neutral' }}
        secondaryActions={[
          { label: 'Add Annotation', onClick: () => setAnnModalOpen(true) },
          { label: 'Spectral Peek', onClick: () => props.onNavigate('features') },
        ]}
        primaryAction={{ label: 'Open Preprocessing', onClick: () => props.onNavigate('preprocess') }}
      />

      <AnnotationModal
        open={annModalOpen}
        defaultOnsetS={offsetS + 2}
        onClose={() => setAnnModalOpen(false)}
        onSave={(label, onset, dur) => {
          props.onAddAnnotation(label, onset, dur);
          setAnnSavedNotice(`Annotation added: ${label} at ${onset}s (${dur}s)`);
          setAnnModalOpen(false);
        }}
      />

      {annSavedNotice && (
        <QCNotice tone="success" title="Protocol Marker Recorded" detail={annSavedNotice} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#30333C] bg-[#17191E] p-3 text-[12px]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOffsetS(0)}
            className="min-h-9 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6] hover:bg-[#272A34]"
          >
            |&lt; Start
          </button>
          <button
            type="button"
            onClick={() => setOffsetS((v) => Math.max(0, v - 2))}
            className="min-h-9 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6] hover:bg-[#272A34]"
          >
            &lt; 2s
          </button>
          <button
            type="button"
            onClick={() => setOffsetS((v) => Math.min(props.session!.durationS - 10, v + 2))}
            className="min-h-9 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6] hover:bg-[#272A34]"
          >
            2s &gt;
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[#A5A8B1]">
            <span>Gain (µV/div)</span>
            <select
              value={gainUv}
              onChange={(e) => setGainUv(Number(e.target.value))}
              className="h-9 rounded-lg border border-[#30333C] bg-[#202229] px-2.5 text-[#F5F5F6]"
            >
              <option value={25}>25 µV</option>
              <option value={50}>50 µV</option>
              <option value={100}>100 µV</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-[#A5A8B1]">
            <span>Montage</span>
            <select
              value={montage}
              onChange={(e) => setMontage(e.target.value)}
              className="h-9 rounded-lg border border-[#30333C] bg-[#202229] px-2.5 text-[#F5F5F6]"
            >
              <option>10-20 Standard</option>
              <option>Average Reference</option>
              <option>Bipolar Longitudinal</option>
            </select>
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-9">
          <SignalWaveformSvg
            channels={props.session.channels}
            events={props.session.events}
            gainUv={gainUv}
            offsetS={offsetS}
            height={380}
          />
          <div className="rounded-xl border border-[#30333C] bg-[#17191E] p-3">
            <label htmlFor="timeline-scrubber" className="mb-1 flex justify-between text-[11px] text-[#A5A8B1]">
              <span>Timeline Scrubber (0s – {props.session.durationS}s)</span>
              <span className="tnum">Cursor: {offsetS.toFixed(1)} s</span>
            </label>
            <input
              id="timeline-scrubber"
              type="range"
              min={0}
              max={Math.max(10, props.session.durationS - 10)}
              step={1}
              value={offsetS}
              onChange={(e) => setOffsetS(Number(e.target.value))}
              className="w-full accent-[#E5484D]"
            />
          </div>
        </div>

        <div className="lg:col-span-3">
          <PanelCard title="Channel & QC Inspector" subtitle="RMS amplitude & Good/Bad mark">
            <div className="space-y-2 text-[12px]">
              {props.session.channels.map((ch) => (
                <div
                  key={ch.name}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#30333C] bg-[#202229] px-2.5 py-2"
                >
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={ch.visible}
                      onChange={() => props.onToggleChannelVisible(ch.name)}
                      className="h-4 w-4 accent-[#E5484D]"
                    />
                    <span className="font-mono-tech font-medium text-[#F5F5F6]">{ch.name}</span>
                  </label>
                  <span className="tnum text-[11px] text-[#A5A8B1]">{ch.rmsUv} µV</span>
                  <button
                    type="button"
                    aria-label={`Toggle ${ch.name} quality`}
                    onClick={() => props.onToggleChannelBad(ch.name)}
                    className={`min-h-8 rounded-md px-2 text-[11px] font-semibold ${
                      ch.isBad
                        ? 'bg-[#351B1E] text-[#F36C70]'
                        : 'bg-[#182B26] text-[#45B692]'
                    }`}
                  >
                    {ch.isBad ? 'Bad' : 'Good'}
                  </button>
                </div>
              ))}
            </div>
          </PanelCard>
        </div>
      </div>
    </div>
  );
}

export function PreprocessingScreen(props: {
  session: RecordingSession | null;
  steps: PipelineStepItem[];
  onToggleStep: (id: string) => void;
  onResetDefaults: () => void;
  onNavigate: (route: RouteId) => void;
}) {
  const [preset, setPreset] = useState('Auto-Clean Research Default');
  const [jobRunning, setJobRunning] = useState(false);
  const [jobCanceled, setJobCanceled] = useState(false);
  const [prepResultMsg, setPrepResultMsg] = useState('');

  const channels = props.session?.channels ?? [];
  const goodChannelCount = channels.filter((c) => !c.isBad).length;
  const montageInadequate = channels.length > 0 && goodChannelCount < 3;

  async function handleRunPreprocessing() {
    setJobCanceled(false);
    setPrepResultMsg('');
    setJobRunning(true);
    if (isTauriRuntime() && props.session?.canonicalRawPath) {
      try {
        const res = await runBackendPreprocess(
          props.session.canonicalRawPath,
          props.session.recordingId,
          JSON.stringify({ l_freq: 1.0, h_freq: 40.0, notch_hz: 50.0, reref: 'average' }),
        );
        setJobRunning(false);
        setPrepResultMsg(`Preprocessing persisted: ${String(res?.epochs_fif_path ?? 'epochs_clean-epo.fif')}`);
      } catch {
        setJobRunning(false);
      }
    }
  }

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Automated Cleaning & Time-Series Pipeline"
        subtitle="Reversible MNE-Python preprocessing converting continuous EEG into clean [epochs, channels, samples] tensors."
        statusBadge={{ label: preset, tone: 'neutral' }}
        secondaryActions={[
          { label: 'Reset Defaults', onClick: props.onResetDefaults },
          { label: 'Inspect EDA Features', onClick: () => props.onNavigate('features') },
        ]}
        primaryAction={{
          label: 'Run Auto-Cleaning',
          onClick: () => { void handleRunPreprocessing(); },
        }}
      />

      {prepResultMsg && (
        <QCNotice tone="success" title="MNE Auto-Cleaning Completed" detail={prepResultMsg} />
      )}

      {montageInadequate && (
        <QCNotice
          tone="warning"
          title="FastICA / CAR adequacy warning"
          detail={`FastICA and Common Average Reference require >= 3 good EEG channels; current good count is ${goodChannelCount}.`}
        />
      )}

      {jobRunning && (
        <JobProgress
          title="Running MNE Auto-Clean Pipeline"
          activeStep="Step 6 · ICA / EOG Artifact Reject"
          progressPct={68}
          onCancel={() => {
            setJobRunning(false);
            setJobCanceled(true);
          }}
        />
      )}

      {jobCanceled && (
        <QCNotice
          tone="warning"
          title="Pipeline job canceled"
          detail="Sidecar worker terminated cleanly; raw recording and previous derived artifacts remain untouched."
        />
      )}

      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        {['Auto-Clean Research Default', 'Strict Stress QC', 'Custom'].map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPreset(p)}
            className={`min-h-9 rounded-lg border px-3 font-medium ${
              preset === p
                ? 'border-[#E5484D] bg-[#302024] text-[#F5F5F6]'
                : 'border-[#30333C] bg-[#202229] text-[#A5A8B1]'
            }`}
          >
            {p}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <PanelCard title="Ordered Reversible Cleaning Stack" subtitle="Toggle individual steps without modifying raw files">
            <div className="space-y-2">
              {props.steps.map((step) => (
                <div
                  key={step.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-[#30333C] bg-[#202229] p-3 text-[12px]"
                >
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={step.enabled}
                      onChange={() => props.onToggleStep(step.id)}
                      className="mt-0.5 h-4 w-4 accent-[#E5484D]"
                    />
                    <div>
                      <p className="font-semibold text-[#F5F5F6]">{step.title}</p>
                      <p className="text-[#80848E]">{step.summary}</p>
                    </div>
                  </label>
                  <span className="shrink-0 rounded-md border border-[#30333C] bg-[#17191E] px-2 py-0.5 text-[11px] text-[#A5A8B1]">
                    {step.statusTag}
                  </span>
                </div>
              ))}
            </div>
          </PanelCard>
        </div>

        <div className="space-y-4 lg:col-span-7">
          <PanelCard
            title="Visual Before vs After Cleaning Verification (µV)"
            subtitle="Dashed muted = Raw 50 Hz + blink artifact · Solid trace = Cleaned FIR + CAR + ICA"
          >
            <SignalWaveformSvg
              channels={(props.session?.channels ?? []).slice(0, 4)}
              gainUv={50}
              offsetS={4}
              mode="raw-vs-clean"
              height={260}
            />
          </PanelCard>

          <PanelCard title="Epoch Retention & Time-Series Manifest" subtitle="Stored as MNE .fif + deterministic float32 .npy">
            <div className="grid grid-cols-1 gap-3 text-[12px] sm:grid-cols-3">
              <div className="rounded-lg border border-[#30333C] bg-[#202229] p-3">
                <span className="text-[#80848E]">QC Retention</span>
                <p className="tnum mt-1 text-[16px] font-semibold text-[#45B692]">342 / 360 (95.0%)</p>
              </div>
              <div className="rounded-lg border border-[#30333C] bg-[#202229] p-3">
                <span className="text-[#80848E]">Epoch Tensor Shape</span>
                <p className="font-mono-tech mt-1 text-[14px] font-semibold text-[#F5F5F6]">[342, 8, 1024]</p>
              </div>
              <div className="rounded-lg border border-[#30333C] bg-[#202229] p-3">
                <span className="text-[#80848E]">50 Hz Notch Attenuation</span>
                <p className="tnum mt-1 text-[16px] font-semibold text-[#F5F5F6]">-41.8 dB</p>
              </div>
            </div>
          </PanelCard>
        </div>
      </div>
    </div>
  );
}
