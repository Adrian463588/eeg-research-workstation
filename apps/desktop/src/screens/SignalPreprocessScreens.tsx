import { useEffect, useRef, useState } from 'react';
import { useToast } from '../components/ToastProvider';
import {
  ActionButton,
  ChartSkeleton,
  ExportArtifactPanel,
  InfoTooltip,
} from '../components/UiControls';
import { AnnotationModal } from '../components/WorkstationModals';
import {
  EmptyState,
  JobProgress,
  PanelCard,
  QCNotice,
  SessionHeader,
  SignalWaveformSvg,
} from '../components/WorkstationPrimitives';
import {
  cancelJob,
  exportCleanEeg,
  isTauriRuntime,
  readSignalWindow,
  startPreprocessingJob,
  trackJobProgress,
} from '../lib/ipc';
import type { ReportJobStateFn, SignalViewCache } from '../lib/workspaceCache';
import type {
  AssistantContextSeed,
  EventMarkerItem,
  OperationStatus,
  PipelineStepItem,
  PreprocessingOutcome,
  RecordingSession,
  RouteId,
  WaveformWindowPayload,
} from '../types/eeg';

export function SignalExplorerScreen(props: {
  session: RecordingSession | null;
  signalView?: SignalViewCache;
  onChangeSignalView?: (next: SignalViewCache) => void;
  onToggleChannelBad: (name: string) => void;
  onToggleChannelVisible: (name: string) => void;
  onAddAnnotation: (label: EventMarkerItem['label'], onsetS: number, durationS?: number) => void;
  onInterpretResults?: (ctxSeed: AssistantContextSeed) => void;
  onNavigate: (route: RouteId) => void;
}) {
  const { pushToast } = useToast();
  const [localOffsetS, setLocalOffsetS] = useState(props.signalView?.offsetS ?? 0);
  const [localGainUv, setLocalGainUv] = useState(props.signalView?.gainUv ?? 50);
  const [localMontage, setLocalMontage] = useState(props.signalView?.montage ?? 'As recorded');
  const [localWindowS, setLocalWindowS] = useState(props.signalView?.windowDurationS ?? 10);

  const offsetS = props.signalView ? props.signalView.offsetS : localOffsetS;
  const gainUv = props.signalView ? props.signalView.gainUv : localGainUv;
  const montage = props.signalView ? props.signalView.montage : localMontage;
  const windowDurationS = props.signalView ? props.signalView.windowDurationS : localWindowS;

  const updateView = (patch: Partial<SignalViewCache>) => {
    const next: SignalViewCache = {
      offsetS: patch.offsetS ?? offsetS,
      gainUv: patch.gainUv ?? gainUv,
      montage: patch.montage ?? montage,
      windowDurationS: patch.windowDurationS ?? windowDurationS,
    };
    if (props.onChangeSignalView) {
      props.onChangeSignalView(next);
    } else {
      setLocalOffsetS(next.offsetS);
      setLocalGainUv(next.gainUv);
      setLocalMontage(next.montage);
      setLocalWindowS(next.windowDurationS);
    }
  };

  const [annModalOpen, setAnnModalOpen] = useState(false);
  const [annSavedNotice, setAnnSavedNotice] = useState('');
  const [windowData, setWindowData] = useState<WaveformWindowPayload | null>(null);
  const [windowErr, setWindowErr] = useState('');
  const [loadingWindow, setLoadingWindow] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [highlightedChannel, setHighlightedChannel] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const maxOffset = Math.max(0, (props.session?.durationS ?? 0) - windowDurationS);

  const badNamesKey = (props.session?.channels ?? [])
    .filter((c) => c.isBad)
    .map((c) => c.name)
    .join(',');

  useEffect(() => {
    let active = true;
    const canon = props.session?.canonicalRawPath;
    if (!canon || !isTauriRuntime()) {
      setWindowData(null);
      setLoadingWindow(false);
      return;
    }
    setWindowErr('');
    setLoadingWindow(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await readSignalWindow({
          fifPath: canon,
          startS: Math.min(offsetS, maxOffset),
          durationS: windowDurationS,
          montage,
          badChannels: badNamesKey ? badNamesKey.split(',') : [],
        });
        if (active) setWindowData(result);
      } catch (err) {
        if (active) setWindowErr(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) setLoadingWindow(false);
      }
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [props.session?.canonicalRawPath, offsetS, maxOffset, windowDurationS, montage, badNamesKey, retryCount]);

  useEffect(() => {
    const gainSteps = [25, 50, 100, 200];
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
      if (annModalOpen) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        updateView({ offsetS: Math.max(0, offsetS - 2) });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        updateView({ offsetS: Math.min(maxOffset, offsetS + 2) });
      } else if (e.key === 'Home') {
        e.preventDefault();
        updateView({ offsetS: 0 });
      } else if (e.key === 'End') {
        e.preventDefault();
        updateView({ offsetS: maxOffset });
      } else if (e.key === '+' || e.key === '=') {
        const idx = gainSteps.indexOf(gainUv);
        if (idx > 0) updateView({ gainUv: gainSteps[idx - 1] });
      } else if (e.key === '-') {
        const idx = gainSteps.indexOf(gainUv);
        if (idx >= 0 && idx + 1 < gainSteps.length) updateView({ gainUv: gainSteps[idx + 1] });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offsetS, maxOffset, gainUv, windowDurationS, montage, annModalOpen]);

  if (!props.session) {
    return <EmptyState onGoImport={() => props.onNavigate('import')} />;
  }

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Signal Explorer"
        subtitle={`${props.session.fileName} · Continuous waveform (µV)`}
        statusBadge={{ label: `${windowData?.montage ?? montage} · ${props.session.sfreqHz} Hz`, tone: 'neutral' }}
        secondaryActions={[
          { label: inspectorOpen ? 'Hide channels' : 'Show channels', onClick: () => setInspectorOpen((v) => !v) },
          { label: 'Add Annotation', onClick: () => setAnnModalOpen(true) },
          { label: 'Spectrum', onClick: () => props.onNavigate('features') },
          ...(props.session.processingRunId ? [{ label: 'Brain Mapping', onClick: () => props.onNavigate('qeeg') }] : []),
          ...(props.onInterpretResults
            ? [
                {
                  label: 'Interpret results',
                  onClick: () =>
                    props.session &&
                    props.onInterpretResults?.({
                      scopeKey: `raw:${props.session.recordingId}:${offsetS}-${offsetS + windowDurationS}`,
                      recordingId: props.session.recordingId,
                      participantId: props.session.participantId,
                      stage: 'raw',
                      windowSeconds: [offsetS, Math.min(props.session.durationS, offsetS + windowDurationS)],
                      analysisKind: 'raw signal quality artifacts reference',
                      label: `${props.session.fileName} (Raw ${offsetS.toFixed(1)}–${Math.min(props.session.durationS, offsetS + windowDurationS).toFixed(1)}s)`,
                      autoPrompt: 'Check raw signal quality, artifacts, reference, and descriptive spectral caveats.',
                      nonce: Date.now(),
                    }),
                },
              ]
            : []),
        ]}
        primaryAction={{ label: 'Preprocessing', onClick: () => props.onNavigate('preprocess') }}
      />

      <AnnotationModal
        open={annModalOpen}
        defaultOnsetS={offsetS + 2}
        onClose={() => setAnnModalOpen(false)}
        onSave={(label, onset, dur) => {
          props.onAddAnnotation(label, onset, dur);
          const msg = `Annotation saved: ${label} at ${onset}s (${dur}s)`;
          setAnnSavedNotice(msg);
          pushToast({ tone: 'success', title: 'Annotation saved', detail: `${label} at ${onset}s` });
          setAnnModalOpen(false);
        }}
      />

      {annSavedNotice && (
        <QCNotice tone="success" title="Protocol Marker Recorded" detail={annSavedNotice} />
      )}
      {windowErr && (
        <QCNotice
          tone="error"
          title="Signal Read Failed"
          detail={windowErr}
          actionLabel="Retry Window"
          onAction={() => setRetryCount((c) => c + 1)}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-[12px]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={offsetS <= 0}
            onClick={() => updateView({ offsetS: 0 })}
            className="ws-btn min-h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            |&lt; Start
          </button>
          <button
            type="button"
            disabled={offsetS <= 0}
            onClick={() => updateView({ offsetS: Math.max(0, offsetS - 2) })}
            className="ws-btn min-h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            &lt; 2s
          </button>
          <button
            type="button"
            disabled={offsetS >= maxOffset}
            onClick={() => updateView({ offsetS: Math.min(maxOffset, offsetS + 2) })}
            className="ws-btn min-h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            2s &gt;
          </button>
          <button
            type="button"
            disabled={offsetS >= maxOffset}
            onClick={() => updateView({ offsetS: maxOffset })}
            className="ws-btn min-h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            End &gt;|
          </button>
          <InfoTooltip
            label="Keyboard navigation shortcuts"
            content="Use Left/Right arrows to pan ±2 s, Home/End to jump to start or end, and +/- to scale gain."
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[var(--text-secondary)]">
            <span>Window</span>
            <select
              aria-label="Window duration"
              value={windowDurationS}
              onChange={(e) => updateView({ windowDurationS: Number(e.target.value) })}
              className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 text-[var(--text-primary)]"
            >
              <option value={5}>5 s</option>
              <option value={10}>10 s</option>
              <option value={20}>20 s</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-[var(--text-secondary)]">
            <span>Gain (µV/div)</span>
            <select
              value={gainUv}
              onChange={(e) => updateView({ gainUv: Number(e.target.value) })}
              className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 text-[var(--text-primary)]"
            >
              <option value={25}>25 µV</option>
              <option value={50}>50 µV</option>
              <option value={100}>100 µV</option>
              <option value={200}>200 µV</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-[var(--text-secondary)]">
            <span>Montage</span>
            <select
              value={montage}
              onChange={(e) => updateView({ montage: e.target.value })}
              className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 text-[var(--text-primary)]"
            >
              <option>As recorded</option>
              <option>Average Reference</option>
              <option>Bipolar Longitudinal</option>
            </select>
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className={inspectorOpen ? 'space-y-3 lg:col-span-9' : 'space-y-3 lg:col-span-12'}>
          {loadingWindow && !windowData ? (
            <ChartSkeleton heightClass="h-96" />
          ) : (
            <div className="relative">
              {loadingWindow && (
                <span className="absolute top-3 right-3 z-10 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface-raised)]/95 px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                  Updating window…
                </span>
              )}
              <SignalWaveformSvg
                channels={props.session.channels}
                traces={windowData?.traces}
                events={props.session.events}
                gainUv={gainUv}
                offsetS={windowData?.start_s ?? 0}
                windowDurationS={windowData ? windowData.end_s - windowData.start_s : windowDurationS}
                height={380}
                highlightedChannel={highlightedChannel}
                emptyMessage={loadingWindow ? 'Reading waveform…' : 'No waveform available.'}
              />
            </div>
          )}
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
            <label htmlFor="timeline-scrubber" className="mb-1 flex justify-between text-[11px] text-[var(--text-secondary)]">
              <span>Timeline Scrubber (0s – {props.session.durationS.toFixed(1)}s)</span>
              <span className="tnum">Cursor: {offsetS.toFixed(1)} s{loadingWindow ? ' · Loading…' : ''}</span>
            </label>
            <input
              id="timeline-scrubber"
              type="range"
              min={0}
              max={maxOffset}
              step="any"
              value={Math.min(offsetS, maxOffset)}
              onChange={(e) => updateView({ offsetS: Number(e.target.value) })}
              className="h-11 w-full accent-[var(--accent-primary)]"
            />
          </div>
        </div>

        {inspectorOpen && (
          <div className="lg:col-span-3">
            <PanelCard title="Channel & QC" subtitle="RMS & quality flag">
              <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1 text-[12px]">
                {props.session.channels.map((ch) => {
                  const live = windowData?.traces.find((t) => t.channel === ch.name);
                  return (
                    <div
                      key={ch.name}
                      onMouseEnter={() => setHighlightedChannel(ch.name)}
                      onMouseLeave={() => setHighlightedChannel(null)}
                      className={`ws-btn flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                        highlightedChannel === ch.name
                          ? 'border-[var(--accent-primary)] bg-[var(--bg-hover)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)]'
                      }`}
                    >
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={ch.visible}
                          onChange={() => props.onToggleChannelVisible(ch.name)}
                          className="h-4 w-4 accent-[var(--accent-primary)]"
                        />
                        <span className="font-mono-tech font-medium text-[var(--text-primary)]">{ch.name}</span>
                      </label>
                      <span className="tnum text-[11px] text-[var(--text-secondary)]">
                        {live ? `${live.rms_uv.toFixed(1)} µV` : '-- µV'}
                      </span>
                      <button
                        type="button"
                        aria-pressed={ch.isBad}
                        onClick={() => {
                          props.onToggleChannelBad(ch.name);
                          pushToast({
                            tone: ch.isBad ? 'info' : 'warning',
                            title: `${ch.name} marked ${ch.isBad ? 'Good' : 'Bad'}`,
                            detail: 'Updated in channel quality state.',
                          });
                        }}
                        className={`ws-btn min-h-8 rounded-md border px-2 text-[11px] font-semibold ${
                          ch.isBad
                            ? 'border-[var(--status-error)]/45 bg-[var(--status-error-bg)] text-[var(--status-error)]'
                            : 'border-[var(--status-success)]/40 bg-[var(--status-success-bg)] text-[var(--status-success)]'
                        }`}
                      >
                        {ch.isBad ? 'Flagged' : 'Good'}
                        <span className="sr-only"> · Toggle {ch.name} quality</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </PanelCard>
          </div>
        )}
      </div>
    </div>
  );
}

const STEP_TOOLTIPS: Record<string, string> = {
  qc: 'Scans flatline channels (< 0.1 or 0.5 uV), extreme amplitude clipping, and non-finite NaN/Inf samples.',
  interp: 'Spherical spline interpolation runs only when valid 3D sensor montage coordinates exist.',
  notch: 'Removes 50 Hz mains interference via zero-phase notch filtering.',
  bandpass: 'FIR zero-phase Hamming filter between 1.0 Hz and 40.0 Hz.',
  car: 'Common Average Reference across valid EEG channels when derivations allow it.',
  ica: 'FastICA removes ocular artifacts when a usable EOG channel is recorded.',
  epoch: 'Segments continuous signal into 2.0 s overlapping windows [epochs, channels, samples].',
};

export function PreprocessingScreen(props: {
  session: RecordingSession | null;
  steps: PipelineStepItem[];
  prepOutcome: PreprocessingOutcome | null;
  reportJobState?: ReportJobStateFn;
  onToggleStep: (id: string) => void;
  onResetDefaults: () => void;
  onPreprocessComplete: (out: PreprocessingOutcome) => void;
  onInterpretResults?: (ctxSeed: AssistantContextSeed) => void;
  onNavigate: (route: RouteId) => void;
}) {
  const { pushToast } = useToast();
  const [preset, setPreset] = useState('Auto-Clean Research Default');
  const [filterPreset, setFilterPreset] = useState<'standard_40' | 'gamma_45' | 'broadband_50'>('standard_40');
  const [starting, setStarting] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<OperationStatus>('IDLE');
  const [cancelRequested, setCancelRequested] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [activeStepMsg, setActiveStepMsg] = useState('');
  const [jobCanceled, setJobCanceled] = useState(false);
  const [prepError, setPrepError] = useState('');
  const [savingClean, setSavingClean] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');
  const [savedZipPath, setSavedZipPath] = useState('');
  const [saveError, setSaveError] = useState('');
  const inFlightRef = useRef(false);

  if (!props.session) {
    return <EmptyState onGoImport={() => props.onNavigate('import')} />;
  }

  const channels = props.session.channels;
  const badChannels = channels.filter((c) => c.isBad).map((c) => c.name);
  const stepOn = (id: string) => Boolean(props.steps.find((s) => s.id === id)?.enabled);
  const isStrict = preset === 'Strict Stress QC';
  const clipUv = isStrict ? 250 : 500;
  const flatlineUv = isStrict ? 0.5 : 0.1;
  const running = starting || Boolean(activeJobId);

  async function handleRunPreprocessing() {
    if (!props.session || running || savingClean || inFlightRef.current) return;
    if (!props.session.canonicalRawPath) {
      setPrepError('Active recording lacks canonical_raw.fif on disk.');
      return;
    }

    inFlightRef.current = true;
    setStarting(true);
    setJobCanceled(false);
    setPrepError('');
    setSaveNotice('');
    setSavedZipPath('');
    setSaveError('');
    setJobStatus('QUEUED');
    setProgressPct(null);
    setActiveStepMsg('Queuing background MNE worker...');
    props.reportJobState?.('preprocess', {
      jobId: 'pending',
      route: 'preprocess',
      label: 'Preprocessing',
      status: 'QUEUED',
      pct: null,
      indeterminate: true,
    });

    const lFreq = filterPreset === 'broadband_50' ? 0.5 : 1.0;
    const hFreq = filterPreset === 'gamma_45' ? 45.0 : filterPreset === 'broadband_50' ? 50.0 : 40.0;

    const config = {
      l_freq: lFreq,
      h_freq: hFreq,
      filter_preset: filterPreset,
      bandpass_enabled: stepOn('bandpass'),
      notch_hz: 50.0,
      notch_enabled: stepOn('notch'),
      reref: stepOn('car') ? 'average' : 'none',
      use_qc: stepOn('qc'),
      use_interp: stepOn('interp'),
      use_ica: stepOn('ica'),
      use_epoch: stepOn('epoch'),
      bad_channels: badChannels,
      clip_uv: clipUv,
      flatline_uv: flatlineUv,
      epoch_duration_s: 2.0,
      epoch_overlap: 0.5,
    };

    try {
      const accepted = await startPreprocessingJob({
        rawFif: props.session.canonicalRawPath,
        recordingId: props.session.recordingId,
        configJson: JSON.stringify(config),
      });
      setActiveJobId(accepted.job_id);
      setStarting(false);
      const tracker = trackJobProgress(accepted.job_id, (pct, msg, detail) => {
        setProgressPct(pct);
        setActiveStepMsg(msg);
        const st = detail?.status ?? 'RUNNING';
        setJobStatus(st);
        props.reportJobState?.('preprocess', {
          jobId: accepted.job_id,
          route: 'preprocess',
          label: 'Preprocessing',
          status: st,
          pct,
          indeterminate: detail?.indeterminate,
        });
      });
      const outcome = await tracker.promise;
      const result = outcome.result as unknown as PreprocessingOutcome;
      setJobStatus('COMPLETED');
      props.onPreprocessComplete(result);
      setPrepError('');
      pushToast({
        tone: 'success',
        title: 'MNE Auto-Cleaning Completed',
        detail: `${result.n_retained_epochs}/${result.n_total_epochs} epochs retained`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/cancel/i.test(msg)) {
        setJobStatus('CANCELLED');
        setJobCanceled(true);
      } else {
        setJobStatus('FAILED');
        setPrepError(msg);
      }
    } finally {
      props.reportJobState?.('preprocess', null);
      setStarting(false);
      setActiveJobId(null);
      setCancelRequested(false);
      inFlightRef.current = false;
    }
  }

  async function handleCancel() {
    if (!activeJobId || cancelRequested) return;
    setCancelRequested(true);
    try {
      if (!(await cancelJob(activeJobId))) {
        throw new Error('Could not request cancellation. Waiting for the worker status.');
      }
    } catch (err) {
      setCancelRequested(false);
      setPrepError(err instanceof Error ? err.message : String(err));
    }
  }

  const out = props.prepOutcome;
  const prep = out?.manifest;
  const canSaveClean = Boolean(props.session.processingRunId && out?.qc_summary.qc_passed && prep?.config?.use_qc);

  async function handleSaveClean() {
    const session = props.session;
    if (!session?.processingRunId || !canSaveClean || savingClean || running || inFlightRef.current) return;
    inFlightRef.current = true;
    setSavingClean(true);
    setSaveError('');
    setSaveNotice('');
    try {
      const result = await exportCleanEeg(session.recordingId, session.processingRunId);
      if (result) {
        setSaveNotice(`Saved ${result.epochs} epochs × ${result.channels} EEG channels to ${result.path}.`);
        setSavedZipPath(result.path);
        pushToast({
          tone: 'success',
          title: 'Clean EEG ZIP Saved',
          detail: `${result.epochs} epochs exported`,
        });
      }
    } catch (err) {
      setSaveError(String(err));
    } finally {
      setSavingClean(false);
      inFlightRef.current = false;
    }
  }

  const scalePeak = Math.max(0, ...[out?.before_window, out?.after_window].flatMap((frame) =>
    frame?.traces.flatMap((trace) => [...trace.min_uv, ...trace.max_uv].map(Math.abs)) ?? [],
  ));
  const gainUv = Math.max(50, Math.ceil(scalePeak / (0.95 * 25)) * 25);

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Preprocessing"
        subtitle="Clean recordings, reject noisy segments, and compare before vs. after traces."
        statusBadge={{
          label: running ? 'Cleaning in Progress' : out ? 'Saved Preprocessing Result' : preset,
          tone: !running && out ? 'success' : 'neutral',
        }}
        secondaryActions={[
          {
            label: 'Reset Defaults',
            onClick: () => {
              props.onResetDefaults();
              setPreset('Auto-Clean Research Default');
            },
            disabled: running,
          },
          {
            label: 'Inspect EDA Features',
            onClick: () => props.onNavigate('features'),
            disabled: !props.session.epochsFifPath || running,
            disabledReason: !props.session.epochsFifPath ? 'Run Clean EEG first to produce epochs.' : undefined,
          },
          ...(['edf', 'bdf'].includes(props.session.format) ? [{
            label: 'Open Brain Mapping',
            onClick: () => props.onNavigate('qeeg'),
            disabled: !props.session.processingRunId || running,
            disabledReason: !props.session.processingRunId ? 'Run Clean EEG first to produce clean EEG.' : undefined,
          }] : []),
          ...(props.onInterpretResults
            ? [
                {
                  label: 'Interpret results',
                  onClick: () =>
                    props.session &&
                    props.onInterpretResults?.({
                      scopeKey: `cleaned:${props.session.recordingId}:${props.session.processingRunId ?? 'pending'}`,
                      recordingId: props.session.recordingId,
                      participantId: props.session.participantId,
                      stage: 'cleaned',
                      analysisKind: 'cleaned signal comparison qc preprocessing passband',
                      label: `${props.session.fileName} (Cleaned · ${filterPreset})`,
                      autoPrompt: 'Compare signal quality before and after preprocessing, artifact rejection, and filter limits.',
                      nonce: Date.now(),
                    }),
                  disabled: !props.session.processingRunId || running,
                  disabledReason: !props.session.processingRunId ? 'Run Clean EEG first before interpreting cleaned EEG.' : undefined,
                },
              ]
            : []),
        ]}
        primaryAction={{
          label: running ? 'Cleaning...' : 'Clean EEG',
          onClick: () => { void handleRunPreprocessing(); },
          disabled: running || savingClean,
          loading: running,
        }}
      />

      {prepError && (
        <QCNotice
          tone="error"
          title="Preprocessing Error"
          detail={prepError}
          actionLabel={!running ? 'Retry Clean EEG' : undefined}
          onAction={!running ? () => { void handleRunPreprocessing(); } : undefined}
        />
      )}
      {!running && out && (
        <QCNotice
          tone="success"
          title={prepError || jobCanceled ? 'Last Saved Cleaning Result' : 'EEG Cleaning Completed'}
          detail={`Retained ${out.n_retained_epochs} of ${out.n_total_epochs} epochs. ${out.ica_applied ? 'ICA applied.' : out.ica_skipped_reason ?? 'ICA skipped.'}`}
          actionLabel="Inspect Features"
          onAction={() => props.onNavigate('features')}
        />
      )}
      {saveError && <QCNotice tone="error" title="Clean EEG Export Failed" detail={saveError} />}
      {saveNotice && <QCNotice tone="success" title="Clean EEG Package Saved" detail={saveNotice} />}
      {savedZipPath && (
        <ExportArtifactPanel
          title="Clean EEG Export Package"
          paths={[{ label: 'Clean EEG ZIP', path: savedZipPath }]}
        />
      )}
      {!running && prep?.reference_reason && (
        <QCNotice
          tone="warning"
          title="EEG Reference"
          detail={prep.reference_reason}
        />
      )}

      {running && (
        <JobProgress
          title="Cleaning EEG Data"
          activeStep={cancelRequested ? 'Waiting for the worker to cancel…' : activeStepMsg}
          progressPct={progressPct}
          indeterminate={progressPct === null}
          status={jobStatus}
          jobId={activeJobId ?? undefined}
          canceling={cancelRequested}
          onCancel={() => { void handleCancel(); }}
          cancelDisabled={!activeJobId || cancelRequested}
        />
      )}

      {jobCanceled && (
        <QCNotice
          tone="warning"
          title="Pipeline job canceled"
          detail="The worker confirmed cancellation. You can run Clean EEG again."
          actionLabel={!running ? 'Retry Cleaning' : undefined}
          onAction={!running ? () => { void handleRunPreprocessing(); } : undefined}
        />
      )}

      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        {['Auto-Clean Research Default', 'Strict Stress QC', 'Custom'].map((p) => (
          <button
            key={p}
            type="button"
            disabled={running}
            aria-pressed={preset === p}
            onClick={() => {
              setPreset(p);
              if (p !== 'Custom') props.onResetDefaults();
            }}
            className={`ws-btn min-h-9 rounded-lg border px-3 font-medium ${
              preset === p
                ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--text-primary)]'
                : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {p}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-[12px]">
        <span className="font-medium text-[var(--text-primary)]">Filter Bandwidth:</span>
        {[
          { id: 'standard_40', label: 'Standard (1.0–40.0 Hz)' },
          { id: 'gamma_45', label: 'Gamma-Compatible (1.0–45.0 Hz)' },
          { id: 'broadband_50', label: 'Broadband (0.5–50.0 Hz)' },
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            disabled={running}
            aria-pressed={filterPreset === f.id}
            onClick={() => setFilterPreset(f.id as 'standard_40' | 'gamma_45' | 'broadband_50')}
            className={`ws-btn min-h-8 rounded-md border px-2.5 font-medium ${
              filterPreset === f.id
                ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--text-primary)]'
                : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-12">
          <details className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <summary className="cursor-pointer text-[14px] font-semibold text-[var(--text-primary)]">
              Advanced cleaning parameters ({props.steps.filter((s) => s.enabled).length}/{props.steps.length} enabled)
            </summary>
            <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
              {props.steps.map((step) => (
                <div
                  key={step.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3 text-[12px]"
                >
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={step.enabled}
                      disabled={running}
                      onChange={() => {
                        setPreset('Custom');
                        props.onToggleStep(step.id);
                      }}
                      className="mt-0.5 h-4 w-4 accent-[var(--accent-primary)]"
                    />
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">{step.title}</p>
                      <p className="text-[var(--text-muted)]">
                        {step.id === 'qc'
                          ? `Flatline < ${flatlineUv} µV · Raw amplitude limit ±${clipUv} µV`
                          : step.summary}
                      </p>
                    </div>
                  </label>
                  <div className="flex shrink-0 items-center gap-1">
                    {STEP_TOOLTIPS[step.id] && (
                      <InfoTooltip label={`About ${step.title}`} content={STEP_TOOLTIPS[step.id]} />
                    )}
                    <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                      {step.statusTag}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </details>
        </div>

        <div className="space-y-4 lg:col-span-12">
          <PanelCard
            title="Before vs. After Cleaning (µV)"
            subtitle={
              running && out
                ? 'Showing previous saved result while new run executes in background'
                : 'Min–max envelope · Dashed recorded EEG · Solid processed EEG'
            }
          >
            <SignalWaveformSvg
              channels={props.session.channels.slice(0, 4)}
              traces={out?.after_window?.traces}
              compareTraces={out?.before_window?.traces}
              gainUv={gainUv}
              offsetS={0}
              windowDurationS={out?.after_window?.end_s ?? 10}
              mode="raw-vs-clean"
              height={260}
              emptyMessage="Click Clean EEG to compute real before-vs-after signal envelopes."
            />
          </PanelCard>

          <PanelCard
            title="Epoch Retention & Time-Series Manifest"
            subtitle="Export a ZIP with QC-retained EEG epochs, NumPy data, and the run manifest."
            rightSlot={
              <ActionButton
                variant="secondary"
                size="sm"
                loading={savingClean}
                loadingLabel="Saving…"
                onClick={() => { void handleSaveClean(); }}
                disabled={!canSaveClean || running || savingClean}
                disabledReason="Complete Clean EEG with Auto QC enabled first."
              >
                Save Clean EEG Package
              </ActionButton>
            }
          >
            {out ? (
              <div className="grid grid-cols-1 gap-3 text-[12px] sm:grid-cols-3">
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3">
                  <span className="text-[var(--text-muted)]">QC Retention</span>
                  <p className="tnum mt-1 text-[16px] font-semibold text-[var(--status-success)]">
                    {out.n_retained_epochs} / {out.n_total_epochs} ({out.retention_pct}%)
                  </p>
                </div>
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3">
                  <span className="text-[var(--text-muted)]">Epoch Tensor Shape</span>
                  <p className="font-mono-tech mt-1 text-[14px] font-semibold text-[var(--text-primary)]">
                    [{out.epochs_shape.join(', ')}]
                  </p>
                </div>
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3">
                  <span className="text-[var(--text-muted)]">Notch-only Power Change</span>
                  <p className="tnum mt-1 text-[16px] font-semibold text-[var(--text-primary)]">
                    {out.notch_attenuation_db === null ? 'Unavailable' : `${out.notch_attenuation_db.toFixed(1)} dB`}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-[12px] text-[var(--text-muted)]">
                {props.session.epochsFifPath
                  ? 'Saved epochs are available. Click Clean EEG to refresh the preview and measured settings.'
                  : 'Click Clean EEG to create the epoch tensor.'}
              </p>
            )}
            {prep && (
              <p className="mt-3 text-[12px] text-[var(--text-secondary)]">
                Nominal passband {prep.effective_passband_hz.join('–')} Hz · {prep.reference_applied === 'average' ? 'Average reference' : 'Recorded reference'}
                {prep.interp_reason && ` · ${prep.interp_reason}`}
              </p>
            )}
            <p className="mt-3 text-[12px] text-[var(--text-secondary)]">
              {canSaveClean
                ? 'The export omits flagged and non-EEG channels. Residual artifacts can remain.'
                : 'Run Clean EEG with Auto QC enabled to save the package.'}
            </p>
          </PanelCard>
        </div>
      </div>
    </div>
  );
}
