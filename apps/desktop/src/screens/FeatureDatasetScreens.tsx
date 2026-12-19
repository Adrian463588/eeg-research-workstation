import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { useToast } from '../components/ToastProvider';
import {
  ActionButton,
  ChartSkeleton,
  ExportArtifactPanel,
  InfoTooltip,
  SkeletonBlock,
  TableSkeleton,
  VirtualizedDataTable,
  type VirtualColumn,
} from '../components/UiControls';
import { VasPssModal } from '../components/WorkstationModals';
import { EmptyState, JobProgress, PanelCard, QCNotice, SessionHeader } from '../components/WorkstationPrimitives';
import {
  buildDatasetSnapshot,
  cancelJob,
  clearParticipantTarget,
  computePsd,
  importParticipantLabels,
  inspectFeatureParquet,
  inspectLabelFile,
  isTauriRuntime,
  listParticipantTargets,
  startFeatureExtractionJob,
  trackJobProgress,
  upsertSubjectLabel,
} from '../lib/ipc';
import type { PsdCacheMap, ReportJobStateFn } from '../lib/workspaceCache';
import type {
  DatasetSnapshotOutcome,
  FeatureExtractionOutcome,
  FeatureSummaryRow,
  LabelFileInspection,
  LabelImportResult,
  OperationStatus,
  ParticipantTargetRow,
  RecordingSession,
  RouteId,
  StudySubjectRow,
  WelchPsdPayload,
} from '../types/eeg';
import type { AssistantContextSeed } from '../types/eeg';

const BAND_COLORS: Record<string, string> = {
  delta: '#7DC8F0',
  theta: '#B89BFA',
  alpha: '#45B692',
  beta: '#F2C579',
  gamma: '#E5484D',
};

const PsdChart = memo(function PsdChart({ psd, relative }: { psd: WelchPsdPayload; relative: boolean }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const { low, high, values, peak, line, ticks, xScale, yScale } = useMemo(() => {
    const freqs = psd.freqs_hz;
    const lo = psd.fmin_applied_hz;
    const hi = psd.fmax_applied_hz;
    const vals = relative
      ? psd.mean_psd_uv2_hz.map((value) => (100 * value) / psd.total_power_uv2)
      : psd.mean_psd_uv2_hz;
    const pk = Math.max(...vals) || 1;
    const xFn = (hz: number) => 52 + ((hz - lo) / (hi - lo || 1)) * 518;
    const yFn = (power: number) => 170 - (power / pk) * 144;
    const path = freqs
      .map((hz, index) => `${index ? 'L' : 'M'}${xFn(hz).toFixed(2)},${yFn(vals[index]).toFixed(2)}`)
      .join(' ');
    const tk = [lo, ...[4, 8, 13, 30].filter((hz) => hz > lo + 1 && hz < hi - 1), hi];
    return { low: lo, high: hi, values: vals, peak: pk, line: path, ticks: tk, xScale: xFn, yScale: yFn };
  }, [psd, relative]);

  const hoveredHz = hoverIdx !== null ? psd.freqs_hz[hoverIdx] : null;
  const hoveredVal = hoverIdx !== null ? values[hoverIdx] : null;

  return (
    <div className="space-y-2">
      <svg
        viewBox="0 0 600 214"
        className="h-auto w-full rounded-lg bg-[var(--bg-canvas)]"
        role="img"
        aria-label={`Welch PSD spectrum from ${low} to ${high} Hz in ${relative ? 'percent per Hz' : 'microvolts squared per Hz'}`}
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || psd.freqs_hz.length === 0) return;
          const svgX = ((e.clientX - rect.left) / rect.width) * 600;
          const clampedHz = low + ((svgX - 52) / 518) * (high - low);
          let bestIdx = 0;
          let bestDist = Infinity;
          for (let i = 0; i < psd.freqs_hz.length; i++) {
            const dist = Math.abs(psd.freqs_hz[i] - clampedHz);
            if (dist < bestDist) {
              bestDist = dist;
              bestIdx = i;
            }
          }
          setHoverIdx(bestIdx);
        }}
      >
        {Object.entries(psd.band_ranges_hz).map(([name, [start, end]]) => (
          <rect
            key={name}
            x={xScale(start)}
            y="26"
            width={Math.max(0, xScale(end) - xScale(start))}
            height="144"
            fill={BAND_COLORS[name]}
            fillOpacity="0.13"
          />
        ))}
        {[0, peak / 2, peak].map((value) => (
          <g key={value} fill="var(--text-secondary)" fontSize="10">
            <line x1="52" x2="570" y1={yScale(value)} y2={yScale(value)} stroke="var(--border-default)" />
            <text x="46" y={yScale(value) + 3} textAnchor="end">
              {Number(value.toPrecision(2))}
            </text>
          </g>
        ))}
        <path d={line} fill="none" stroke="#7DC8F0" strokeWidth="2" />
        {hoveredHz !== null && hoveredVal !== null && (
          <g>
            <line x1={xScale(hoveredHz)} x2={xScale(hoveredHz)} y1="26" y2="170" stroke="var(--accent-primary)" strokeDasharray="3 2" />
            <circle cx={xScale(hoveredHz)} cy={yScale(hoveredVal)} r="4" fill="var(--text-primary)" stroke="var(--accent-primary)" strokeWidth="1.5" />
          </g>
        )}
        {ticks.map((hz) => (
          <text key={hz} x={xScale(hz)} y="188" textAnchor="middle" fill="var(--text-secondary)" fontSize="10">
            {Number(hz.toFixed(2))}
          </text>
        ))}
        <text x="311" y="204" textAnchor="middle" fill="var(--text-secondary)" fontSize="10">
          Frequency (Hz)
        </text>
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <span>
          {hoveredHz !== null && hoveredVal !== null
            ? `Cursor: ${hoveredHz.toFixed(2)} Hz -> ${hoveredVal.toFixed(4)} ${relative ? '%/Hz' : 'µV²/Hz'}`
            : 'Move pointer across spectrum to read exact frequency power.'}
        </span>
        <span className="flex flex-wrap gap-2">
          {Object.keys(psd.band_ranges_hz).map((band) => (
            <span key={band} className="inline-flex items-center gap-1 capitalize">
              <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: BAND_COLORS[band] ?? '#A5A8B1' }} />
              {band}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
});

export function FeatureExplorerScreen(props: {
  session: RecordingSession | null;
  featureOutcome: FeatureExtractionOutcome | null;
  cachedPsd?: PsdCacheMap;
  onCachePsd?: (fifPath: string, data: WelchPsdPayload) => void;
  activeTab?: 'psd' | 'time' | 'schema';
  onChangeTab?: (tab: 'psd' | 'time' | 'schema') => void;
  unitMode?: 'abs' | 'rel';
  onChangeUnitMode?: (mode: 'abs' | 'rel') => void;
  reportJobState?: ReportJobStateFn;
  onFeaturesComplete: (out: FeatureExtractionOutcome, runId: string) => void;
  onInterpretResults?: (ctxSeed: AssistantContextSeed) => void;
  onNavigate: (route: RouteId) => void;
}) {
  const { pushToast } = useToast();
  const [localTab, setLocalTab] = useState<'psd' | 'time' | 'schema'>('psd');
  const [localUnitMode, setLocalUnitMode] = useState<'abs' | 'rel'>('abs');
  const activeTab = props.activeTab ?? localTab;
  const setActiveTab = props.onChangeTab ?? setLocalTab;
  const unitMode = props.unitMode ?? localUnitMode;
  const setUnitMode = props.onChangeUnitMode ?? setLocalUnitMode;

  const runId = props.session?.processingRunId;
  const fifTarget = runId ? props.session?.epochsFifPath : undefined;
  const recordingId = props.session?.recordingId;
  const parquetPath = props.session?.parquetPath;

  const [psd, setPsd] = useState<WelchPsdPayload | null>(fifTarget ? props.cachedPsd?.[fifTarget] ?? null : null);
  const [psdLoading, setPsdLoading] = useState(false);
  const [psdError, setPsdError] = useState('');
  const [savedFeatures, setSavedFeatures] = useState<FeatureExtractionOutcome | null>(null);
  const [readingParquet, setReadingParquet] = useState(false);
  const [readError, setReadError] = useState('');
  const [featError, setFeatError] = useState('');
  const [exportNotice, setExportNotice] = useState('');
  const [starting, setStarting] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<OperationStatus>('IDLE');
  const [cancelRequested, setCancelRequested] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [activeStepMsg, setActiveStepMsg] = useState('');
  const [psdRetry, setPsdRetry] = useState(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    let active = true;
    setPsdError('');
    if (!fifTarget || !isTauriRuntime()) {
      setPsd(null);
      setPsdLoading(false);
      return;
    }
    const cached = props.cachedPsd?.[fifTarget];
    if (cached && psdRetry === 0) {
      setPsd(cached);
      setPsdLoading(false);
      return;
    }
    setPsd(null);
    setPsdLoading(true);
    computePsd(fifTarget, 45)
      .then((res) => {
        if (res.signal_source !== 'retained_epochs' || !res.n_epochs) {
          throw new Error('The selected source does not contain retained epochs. Run Clean EEG again.');
        }
        if (active) {
          setPsd(res);
          props.onCachePsd?.(fifTarget, res);
        }
      })
      .catch((err) => {
        if (active) setPsdError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setPsdLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fifTarget, psdRetry]);

  useEffect(() => {
    setSavedFeatures(null);
    setReadError('');
    if (!recordingId || !runId || !parquetPath || props.featureOutcome?.parquet_path === parquetPath || !isTauriRuntime()) {
      setReadingParquet(false);
      return;
    }
    let active = true;
    setReadingParquet(true);
    inspectFeatureParquet(recordingId, runId)
      .then((result) => {
        if (active && result.parquet_path !== parquetPath) {
          throw new Error('The saved export changed. Reopen the recording to load it.');
        }
        if (active) setSavedFeatures(result);
      })
      .catch((err) => {
        if (active) setReadError(String(err));
      })
      .finally(() => {
        if (active) setReadingParquet(false);
      });
    return () => {
      active = false;
    };
  }, [recordingId, runId, parquetPath, props.featureOutcome]);

  if (!props.session) {
    return <EmptyState onGoImport={() => props.onNavigate('import')} />;
  }

  const running = starting || Boolean(activeJobId);

  async function handleExtractFeatures() {
    if (!props.session?.epochsFifPath || !props.session.processingRunId || running || inFlightRef.current) return;
    inFlightRef.current = true;
    setStarting(true);
    setCancelRequested(false);
    setFeatError('');
    setExportNotice('');
    setJobStatus('QUEUED');
    setProgressPct(null);
    setActiveStepMsg('Launching Parquet/CSV feature extractor...');
    props.reportJobState?.('features', {
      jobId: 'pending',
      route: 'features',
      label: 'Feature Extraction',
      status: 'QUEUED',
      pct: null,
      indeterminate: true,
    });
    try {
      const accepted = await startFeatureExtractionJob({
        epochsFif: props.session.epochsFifPath,
        recordingId: props.session.recordingId,
        participantId: props.session.participantId,
        processingRunId: props.session.processingRunId,
      });
      setActiveJobId(accepted.job_id);
      setStarting(false);
      const outcome = await trackJobProgress(accepted.job_id, (pct, msg, detail) => {
        setProgressPct(pct);
        setActiveStepMsg(msg);
        const st = detail?.status ?? 'RUNNING';
        setJobStatus(st);
        props.reportJobState?.('features', {
          jobId: accepted.job_id,
          route: 'features',
          label: 'Feature Extraction',
          status: st,
          pct,
          indeterminate: detail?.indeterminate,
        });
      }).promise;
      const res = outcome.result as unknown as FeatureExtractionOutcome;
      setJobStatus('COMPLETED');
      props.onFeaturesComplete(res, props.session.processingRunId);
      const msg = `Extracted ${res.n_rows} channel-epoch feature rows to ${res.parquet_path}${res.csv_path ? ` (+ ${res.csv_path})` : ''}.`;
      setExportNotice(msg);
      pushToast({ tone: 'success', title: 'Feature Parquet & CSV Exported', detail: `${res.n_rows} rows saved` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/cancel/i.test(msg)) {
        setJobStatus('CANCELLED');
        setFeatError('Feature extraction job canceled safely.');
      } else {
        setJobStatus('FAILED');
        setFeatError(msg);
      }
    } finally {
      props.reportJobState?.('features', null);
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
      const accepted = await cancelJob(activeJobId);
      if (!accepted) {
        setCancelRequested(false);
        setFeatError('Could not confirm cancel request; waiting for worker.');
      }
    } catch (err) {
      setCancelRequested(false);
      setFeatError(err instanceof Error ? err.message : String(err));
    }
  }

  const featureData =
    props.featureOutcome?.parquet_path === parquetPath
      ? props.featureOutcome
      : savedFeatures?.parquet_path === parquetPath
        ? savedFeatures
        : null;
  const summaryRows = featureData?.summary_rows ?? [];
  const visibleFeatures =
    activeTab === 'time' ? summaryRows.filter((r) => r.category === 'Time-Domain') : summaryRows;
  const relative = unitMode === 'rel' && Boolean(psd?.total_power_uv2);
  const densityUnit = relative ? '%/Hz' : 'µV²/Hz';
  const bandUnit = relative ? '%' : 'µV²';
  const bandEntries = psd ? Object.entries((relative ? psd.band_summary_rel_pct : psd.band_summary_uv2) ?? {}) : [];

  const featureColumns: VirtualColumn<FeatureSummaryRow & Record<string, unknown>>[] = [
    {
      key: 'metric',
      label: 'Feature',
      sortable: true,
      render: (r) => <span className="font-medium text-[var(--text-primary)]">{r.metric}</span>,
    },
    {
      key: 'unit',
      label: 'Unit',
      sortable: true,
      render: (r) => <span className="font-mono-tech text-[var(--text-secondary)]">{r.unit}</span>,
    },
    {
      key: 'category',
      label: 'Category',
      sortable: true,
      render: (r) => <span className="text-[var(--text-secondary)]">{r.category}</span>,
    },
    {
      key: 'median',
      label: 'Median',
      sortable: true,
      align: 'right',
      sortValue: (r) => r.median,
      render: (r) => <span className="tnum font-mono-tech text-[#7DC8F0]">{r.median}</span>,
    },
    {
      key: 'range',
      label: 'Range (Min .. Max)',
      sortable: false,
      align: 'right',
      render: (r) => (
        <span className="tnum text-[var(--text-muted)]">
          {r.min_val} .. {r.max_val}
        </span>
      ),
    },
  ];

  const subTabs: Array<{ id: 'psd' | 'time' | 'schema'; label: string }> = [
    { id: 'psd', label: 'Spectral PSD & Bands' },
    { id: 'time', label: 'Time-Domain Stats' },
    { id: 'schema', label: 'Parquet Schema' },
  ];

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Feature Explorer"
        subtitle="Welch PSD spectrum, integrated band power, and epoch-level features."
        statusBadge={
          psd
            ? { label: `Passband ${psd.fmin_applied_hz}–${psd.fmax_applied_hz} Hz`, tone: 'neutral' }
            : { label: fifTarget ? 'Cleaned data ready' : 'Requires preprocessing', tone: 'neutral' }
        }
        secondaryActions={[
          {
            label: 'Unit: ' + densityUnit,
            onClick: () => setUnitMode(unitMode === 'abs' ? 'rel' : 'abs'),
            disabled: !psd?.total_power_uv2,
            disabledReason: 'Load Welch PSD from retained epochs first.',
          },
          { label: 'Datasets & Labels', onClick: () => props.onNavigate('datasets') },
          ...(props.session?.processingRunId && ['edf', 'bdf'].includes(props.session.format)
            ? [{ label: 'Brain Mapping', onClick: () => props.onNavigate('qeeg') }]
            : []),
          ...(props.onInterpretResults
            ? [
                {
                  label: 'Interpret results',
                  onClick: () =>
                    props.onInterpretResults?.({
                      scopeKey: `features:${props.session?.recordingId ?? 'workspace'}`,
                      recordingId: props.session?.recordingId,
                      participantId: props.session?.participantId,
                      analysisKind: 'features_psd',
                      label: `${props.session?.participantId ?? 'Recording'} Spectral & Feature Summary`,
                      autoPrompt: 'Summarize the PSD band power distribution and extracted EEG features using verified evidence.',
                      qeegSummary: psd
                        ? {
                            band_summary_uv2: psd.band_summary_uv2,
                            band_summary_rel_pct: psd.band_summary_rel_pct,
                            n_channels_mapped: psd.n_channels,
                            passband_hz: [psd.fmin_applied_hz, psd.fmax_applied_hz],
                          }
                        : undefined,
                      featureSummary: props.featureOutcome
                        ? {
                            n_rows: props.featureOutcome.n_rows,
                            summary_rows: props.featureOutcome.summary_rows,
                          }
                        : undefined,
                      nonce: Date.now(),
                    }),
                  disabled: !psd?.total_power_uv2 && !props.featureOutcome,
                  disabledReason: 'Compute PSD or extract features first.',
                },
              ]
            : []),
        ]}
        primaryAction={{
          label: running ? 'Exporting...' : 'Export Features',
          onClick: () => { void handleExtractFeatures(); },
          disabled: !fifTarget || running,
          loading: running,
          disabledReason: !fifTarget ? 'Run Clean EEG first to generate retained epochs.' : undefined,
        }}
      />

      {!fifTarget ? (
        <QCNotice
          tone="warning"
          title="Preprocessing Required Before Feature Extraction"
          detail="Run Clean EEG to generate the retained epochs used by this screen and its exports."
          actionLabel="Open Preprocessing"
          onAction={() => props.onNavigate('preprocess')}
        />
      ) : (
        <p className="break-words text-[12px] text-[var(--text-secondary)]">
          Cleaned source <strong className="text-[var(--text-primary)]">{props.session.fileName}</strong>
          {psd && ` · ${psd.n_epochs} retained epochs · ${psd.n_channels} EEG channels`}
          {' · Run '}
          <span className="font-mono-tech">{runId}</span>
        </p>
      )}

      {psdError && activeTab === 'psd' && (
        <QCNotice
          tone="error"
          title="Welch PSD Failed"
          detail={psdError}
          actionLabel="Retry PSD"
          onAction={() => setPsdRetry((r) => r + 1)}
        />
      )}
      {readError && <QCNotice tone="error" title="Parquet Read Failed" detail={readError} />}
      {featError && (
        <QCNotice
          tone={jobStatus === 'CANCELLED' ? 'warning' : 'error'}
          title={jobStatus === 'CANCELLED' ? 'Feature Extraction Canceled' : 'Feature Extraction Failed'}
          detail={featError}
          actionLabel={!running && fifTarget ? 'Retry Extraction' : undefined}
          onAction={!running && fifTarget ? () => { void handleExtractFeatures(); } : undefined}
        />
      )}
      {exportNotice && <QCNotice tone="success" title="Feature Parquet & CSV Exported" detail={exportNotice} />}
      {featureData && (
        <ExportArtifactPanel
          title="Feature Output Files"
          paths={[
            { label: 'Apache Parquet', path: featureData.parquet_path },
            ...(featureData.csv_path ? [{ label: 'CSV Summary', path: featureData.csv_path }] : []),
          ]}
        />
      )}

      {running && (
        <JobProgress
          title="Extracting Spectral & Time-Domain Features"
          activeStep={cancelRequested ? 'Waiting for worker to cancel…' : activeStepMsg || 'Computing Welch PSD & Hjorth matrix'}
          progressPct={progressPct}
          indeterminate={progressPct === null}
          status={jobStatus}
          jobId={activeJobId ?? undefined}
          canceling={cancelRequested}
          cancelDisabled={!activeJobId || cancelRequested}
          onCancel={() => { void handleCancel(); }}
        />
      )}

      {fifTarget && (
        <div
          role="group"
          aria-label="Feature views"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
            const idx = subTabs.findIndex((t) => t.id === activeTab);
            const next = e.key === 'ArrowRight' ? (idx + 1) % subTabs.length : (idx - 1 + subTabs.length) % subTabs.length;
            setActiveTab(subTabs[next].id);
          }}
          className="flex flex-wrap items-center gap-2 text-[12px]"
        >
          {subTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-pressed={activeTab === tab.id}
              className={`ws-btn min-h-10 rounded-lg border px-3 font-medium ${
                activeTab === tab.id
                  ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {fifTarget && activeTab === 'psd' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <PanelCard
              title="Welch PSD Spectrum"
              subtitle={psd ? `${psd.fmin_applied_hz}–${psd.fmax_applied_hz} Hz · ${psd.n_channels} EEG channels · ${densityUnit}` : undefined}
              rightSlot={
                <InfoTooltip
                  label="About Welch PSD"
                  content="Welch Power Spectral Density is computed strictly across retained clean epochs below Nyquist frequency."
                />
              }
            >
              {psd ? (
                <PsdChart psd={psd} relative={relative} />
              ) : psdLoading ? (
                <ChartSkeleton heightClass="h-56" />
              ) : (
                <div className="flex min-h-40 items-center justify-center rounded-lg bg-[var(--bg-canvas)] text-[12px] text-[var(--text-muted)]">
                  {psdError ? 'Spectrum unavailable.' : 'Waiting to compute Welch PSD…'}
                </div>
              )}
            </PanelCard>
          </div>

          <div className="lg:col-span-5">
            <PanelCard
              title="Frequency Band Power"
              subtitle={relative ? 'Share of integrated mean spectrum (%)' : 'Integrated over the displayed band edges (µV²)'}
            >
              {psdLoading && bandEntries.length === 0 ? (
                <div className="space-y-2.5">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <SkeletonBlock key={i} className="h-10 w-full" />
                  ))}
                </div>
              ) : bandEntries.length === 0 ? (
                <p className="text-[12px] text-[var(--text-muted)]">No PSD band metrics computed yet.</p>
              ) : (
                <div className="space-y-2.5 text-[12px]">
                  {bandEntries.map(([band, val]) => (
                    <div key={band} className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 py-2.5">
                      <span className="font-medium capitalize text-[var(--text-primary)]">
                        {band} <span className="ml-1 text-[var(--text-secondary)]">{psd?.band_ranges_hz[band]?.join('–')} Hz</span>
                      </span>
                      <span className="tnum font-mono-tech text-[#7DC8F0]">
                        {val.toFixed(3)} {bandUnit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </PanelCard>
          </div>
        </div>
      )}

      {fifTarget && !featureData && !readError && activeTab !== 'psd' && (
        readingParquet ? (
          <TableSkeleton rows={5} />
        ) : (
          <p role="status" className="text-[12px] text-[var(--text-secondary)]">
            {parquetPath ? 'Reading saved Parquet…' : 'Export features to compute the time-domain summary and Parquet schema for this run.'}
          </p>
        )
      )}

      {fifTarget &&
        featureData &&
        (activeTab === 'schema' ? (
          <PanelCard
            title="Exported Parquet Schema"
            subtitle={`${featureData.n_rows} channel × epoch rows · ${featureData.schema_columns?.length ?? 0} columns`}
          >
            <p className="mb-3 break-all font-mono-tech text-[12px] text-[var(--text-secondary)]">{featureData.parquet_path}</p>
            {featureData.schema_metadata?.epochs_fif_sha256 && (
              <p className="mb-3 break-all text-[12px] text-[var(--text-secondary)]">
                Source FIF SHA-256 <span className="font-mono-tech">{featureData.schema_metadata.epochs_fif_sha256}</span>
              </p>
            )}
            <div className="font-mono-tech grid grid-cols-1 gap-2 text-[12px] sm:grid-cols-3">
              {featureData.schema_columns?.map(({ name, type }) => (
                <div key={name} className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 py-2">
                  <span className="font-semibold text-[var(--text-primary)]">{name}</span>
                  <p className="text-[11px] text-[var(--text-secondary)]">{type}</p>
                </div>
              ))}
            </div>
          </PanelCard>
        ) : (
          <PanelCard
            title={activeTab === 'time' ? 'Time-Domain Summary' : 'EEG Feature Summary'}
            subtitle={`Across ${featureData.n_rows} channel × epoch rows from the cleaned recording.`}
            rightSlot={
              <InfoTooltip
                label="About EEG features"
                content="Hjorth Activity, Mobility, and Complexity plus band powers and Frontal Alpha Asymmetry (FAA) are computed per channel-epoch. HRV/SDNN is omitted when ECG is absent."
              />
            }
          >
            <VirtualizedDataTable
              label={activeTab === 'time' ? 'Time-domain feature table' : 'EEG feature summary table'}
              rows={visibleFeatures as Array<FeatureSummaryRow & Record<string, unknown>>}
              columns={featureColumns}
              rowKey={(r) => r.column}
              searchPlaceholder="Filter feature name or category..."
              emptyTitle="No finite values are available for these features."
            />
          </PanelCard>
        ))}
    </div>
  );
}

export function DatasetsLabelsScreen(props: {
  subjects: StudySubjectRow[];
  datasetSnapshot: DatasetSnapshotOutcome | null;
  reportJobState?: ReportJobStateFn;
  onRefreshWorkspace: () => Promise<void>;
  onDatasetBuilt: (snap: DatasetSnapshotOutcome) => void;
  onNavigate: (route: RouteId) => void;
}) {
  const { pushToast } = useToast();
  const [strategy, setStrategy] = useState<'loso' | 'group_kfold' | 'stratified_group_kfold'>(
    props.datasetSnapshot?.split_strategy ?? 'loso',
  );
  const [targetName, setTargetName] = useState<string>(props.datasetSnapshot?.target ?? '');
  const [taskType, setTaskType] = useState<'binary' | 'multiclass' | 'regression'>(
    props.datasetSnapshot?.task_type ?? 'binary',
  );
  const [customTargets, setCustomTargets] = useState<ParticipantTargetRow[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [labelFilePath, setLabelFilePath] = useState('');
  const [labelInspect, setLabelInspect] = useState<LabelFileInspection | null>(null);
  const [inspectingLabels, setInspectingLabels] = useState(false);
  const [importingLabels, setImportingLabels] = useState(false);
  const [participantCol, setParticipantCol] = useState('');
  const [targetCol, setTargetCol] = useState('');
  const [importTaskType, setImportTaskType] = useState<'binary' | 'multiclass' | 'regression'>('binary');
  const [importCutoff, setImportCutoff] = useState('');
  const [importAudit, setImportAudit] = useState<LabelImportResult | null>(null);

  const [pssModalOpen, setPssModalOpen] = useState(false);
  const [pssThreshold, setPssThreshold] = useState(14);
  const [selectedRecId, setSelectedRecId] = useState('');
  const [stageInput, setStageInput] = useState('Baseline');
  const [pssInput, setPssInput] = useState('12');
  const [savingLabel, setSavingLabel] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [building, setBuilding] = useState(false);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    listParticipantTargets()
      .then((rows) => {
        if (Array.isArray(rows)) setCustomTargets(rows);
      })
      .catch(() => undefined);
  }, [props.subjects.length]);

  const targetNames = useMemo(
    () => Array.from(new Set(customTargets.map((t) => t.target_name))),
    [customTargets],
  );

  const customByRec = useMemo(() => {
    const map = new Map<string, ParticipantTargetRow>();
    if (!targetName) return map;
    for (const row of customTargets) {
      if (row.target_name === targetName) map.set(row.recording_id, row);
    }
    return map;
  }, [customTargets, targetName]);

  const subjects = props.subjects;
  const readySubjects = subjects.filter((s) => {
    const hasSignals = Boolean(s.parquet_path) && Boolean(s.epochs_npy_path) && s.n_epochs > 0;
    if (!hasSignals) return false;
    if (targetName) {
      const t = customByRec.get(s.recording_id);
      return Boolean(t && (t.numeric_value !== null || t.class_label !== null));
    }
    return s.label_value !== null;
  });
  const distinctReadyParticipants = new Set(readySubjects.map((s) => s.participant_id)).size;

  const classCounts = [0, 1].map(
    (label) => new Set(readySubjects.filter((s) => s.label_value === label).map((s) => s.participant_id)).size,
  );
  const distinctCustomClasses = new Set(
    readySubjects.map((s) => customByRec.get(s.recording_id)?.class_label ?? customByRec.get(s.recording_id)?.raw_value),
  ).size;
  const hasCohort = targetName
    ? distinctReadyParticipants >= 2 && (taskType === 'regression' || distinctCustomClasses >= 2)
    : classCounts.every((count) => count >= 2);
  const canBuild = hasCohort && !building;
  const snapshot = props.datasetSnapshot?.split_strategy === strategy ? props.datasetSnapshot : null;

  const pssScore = Number(pssInput);
  const pssInvalid = pssInput.trim() !== '' && (!Number.isFinite(pssScore) || pssScore < 0 || pssScore > 40);
  const canSaveLabel =
    Boolean(stageInput && pssInput.trim()) &&
    Number.isFinite(pssScore) &&
    pssScore >= 0 &&
    pssScore <= 40 &&
    !savingLabel;

  async function refreshAll() {
    await props.onRefreshWorkspace();
    if (isTauriRuntime()) {
      const rows = await listParticipantTargets();
      if (Array.isArray(rows)) setCustomTargets(rows);
    }
  }

  async function handleSaveLabel(sub: StudySubjectRow, nextStage: string, nextPss: number) {
    if (inFlightRef.current || savingLabel) return;
    inFlightRef.current = true;
    setSavingLabel(true);
    setActionError('');
    setActionSuccess('');
    try {
      await upsertSubjectLabel({
        participantId: sub.participant_id,
        recordingId: sub.recording_id,
        protocolStage: nextStage,
        pssScore: nextPss,
        pssThreshold,
      });
      await refreshAll();
      const msg = `Saved label for ${sub.participant_id} (${nextStage}, PSS=${nextPss}).`;
      setActionSuccess(msg);
      setSelectedRecId('');
      pushToast({ tone: 'success', title: 'Label Saved', detail: `${sub.participant_id} · PSS ${nextPss}` });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingLabel(false);
      inFlightRef.current = false;
    }
  }

  async function handleInspectLabels() {
    if (!labelFilePath.trim() || inspectingLabels) return;
    setInspectingLabels(true);
    setActionError('');
    try {
      const info = await inspectLabelFile(labelFilePath.trim());
      setLabelInspect(info);
      const cols = info.columns ?? [];
      if (cols.length > 0) {
        setParticipantCol(cols.find((c) => /participant|subject|id/i.test(c)) ?? cols[0]);
        setTargetCol(cols.find((c) => !/participant|subject|session|recording/i.test(c)) ?? cols[Math.min(1, cols.length - 1)]);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setInspectingLabels(false);
    }
  }

  async function handleImportLabels() {
    if (!labelFilePath.trim() || !participantCol || !targetCol || importingLabels) return;
    setImportingLabels(true);
    setActionError('');
    setActionSuccess('');
    try {
      const cutoffVal = importCutoff.trim() !== '' && Number.isFinite(Number(importCutoff)) ? Number(importCutoff) : undefined;
      const res = await importParticipantLabels({
        labelPath: labelFilePath.trim(),
        participantCol,
        targetCol,
        taskType: importTaskType,
        thresholdCutoff: cutoffVal,
      });
      setImportAudit(res);
      setTargetName(res.target_name || targetCol);
      setTaskType(res.task_type || importTaskType);
      await refreshAll();
      setActionSuccess(
        `Label audit complete: ${res.audit.matched_count} matched, ${res.audit.unmatched_recording_count} unmatched recordings, ${res.audit.duplicate_count} duplicates.`,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setImportingLabels(false);
    }
  }

  async function handleClearCustomTarget(recordingId: string) {
    if (!targetName) return;
    try {
      await clearParticipantTarget(recordingId, targetName);
      await refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleBuildSnapshot() {
    if (!canBuild || inFlightRef.current) return;
    inFlightRef.current = true;
    setActionError('');
    setActionSuccess('');
    setBuilding(true);
    try {
      const snap = await buildDatasetSnapshot(strategy, targetName || undefined, taskType);
      props.onDatasetBuilt(snap);
      const msg = `Built dataset snapshot SHA-256 ${snap.dataset_sha256.slice(0, 12)}... (${snap.n_subjects} subjects, ${snap.n_folds} folds, shared_subjects=${snap.audit.shared_subjects_count}).`;
      setActionSuccess(msg);
      pushToast({ tone: 'success', title: 'Dataset Snapshot Built', detail: `${snap.n_subjects} subjects · 0 leakage` });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBuilding(false);
      inFlightRef.current = false;
    }
  }

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Datasets & Labels"
        subtitle="Attach research targets from CSV/Excel or inline entries while grouping cross-validation folds by participant."
        statusBadge={{
          label: snapshot
            ? `${snapshot.n_subjects} participants · ${snapshot.n_folds} folds`
            : `${distinctReadyParticipants} ready participants`,
          tone: snapshot ? 'success' : hasCohort ? 'neutral' : 'warning',
        }}
        secondaryActions={[
          { label: 'Import labels', onClick: () => setImportOpen((v) => !v) },
          { label: 'PSS Threshold', onClick: () => setPssModalOpen(true) },
          {
            label: 'Train model',
            onClick: () => props.onNavigate('models'),
            disabled: !snapshot,
            disabledReason: !snapshot ? 'Prepare a dataset first.' : undefined,
          },
        ]}
        primaryAction={{
          label: building ? 'Preparing...' : 'Prepare dataset',
          onClick: () => { void handleBuildSnapshot(); },
          disabled: !canBuild,
          loading: building,
          disabledReason: !hasCohort ? 'Need >= 2 labeled participants with epochs & features.' : undefined,
        }}
      />

      <p className="text-[12px] text-[var(--text-secondary)]">
        QEEG Brain Mapping and Statistics &amp; EDA remain usable even without target labels.
      </p>

      {importOpen && (
        <section aria-label="Import external labels" className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3 text-[12px]">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[240px] flex-1">
              <label htmlFor="label-file-path" className="block font-medium text-[var(--text-secondary)]">
                Label spreadsheet path (.csv or .xlsx)
              </label>
              <input
                id="label-file-path"
                type="text"
                value={labelFilePath}
                onChange={(e) => setLabelFilePath(e.target.value)}
                placeholder="D:\Study\participant_labels.xlsx"
                className="mt-1 h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[var(--text-primary)]"
              />
            </div>
            <ActionButton variant="secondary" size="sm" loading={inspectingLabels} onClick={() => { void handleInspectLabels(); }}>
              Inspect Columns
            </ActionButton>
          </div>

          {labelInspect && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 items-end">
              <div>
                <label htmlFor="label-part-col" className="block text-[var(--text-secondary)]">Participant ID column</label>
                <select
                  id="label-part-col"
                  value={participantCol}
                  onChange={(e) => setParticipantCol(e.target.value)}
                  className="mt-1 h-9 w-full rounded border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2 text-[var(--text-primary)]"
                >
                  {labelInspect.columns.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="label-target-col" className="block text-[var(--text-secondary)]">Target column</label>
                <select
                  id="label-target-col"
                  value={targetCol}
                  onChange={(e) => setTargetCol(e.target.value)}
                  className="mt-1 h-9 w-full rounded border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2 text-[var(--text-primary)]"
                >
                  {labelInspect.columns.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="label-task-type" className="block text-[var(--text-secondary)]">Task type</label>
                <select
                  id="label-task-type"
                  value={importTaskType}
                  onChange={(e) => setImportTaskType(e.target.value as 'binary' | 'multiclass' | 'regression')}
                  className="mt-1 h-9 w-full rounded border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2 text-[var(--text-primary)]"
                >
                  <option value="binary">Binary classification</option>
                  <option value="multiclass">Multiclass condition</option>
                  <option value="regression">Continuous regression score</option>
                </select>
              </div>
              <div className="flex items-end gap-2">
                {importTaskType === 'binary' && (
                  <div>
                    <label htmlFor="label-cutoff" className="block text-[var(--text-secondary)]">Cutoff (optional)</label>
                    <input
                      id="label-cutoff"
                      type="number"
                      step="any"
                      value={importCutoff}
                      onChange={(e) => setImportCutoff(e.target.value)}
                      placeholder="Auto"
                      className="mt-1 h-9 w-24 rounded border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2 text-[var(--text-primary)]"
                    />
                  </div>
                )}
                <ActionButton variant="primary" size="sm" loading={importingLabels} onClick={() => { void handleImportLabels(); }}>
                  Import &amp; Audit Labels
                </ActionButton>
              </div>
            </div>
          )}

          {importAudit && (
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-[12px] space-y-1">
              <p className="font-semibold text-[var(--text-primary)]">
                Audit: {importAudit.audit.matched_count} matched · {importAudit.audit.unmatched_recording_count} unmatched recordings ·{' '}
                {importAudit.audit.unmatched_label_count} unmatched rows · {importAudit.audit.duplicate_count} duplicate ·{' '}
                {importAudit.audit.missing_value_count} missing
              </p>
              <p className="font-mono-tech text-[11px] text-[var(--text-secondary)]">Audit CSV: {importAudit.audit_csv_path}</p>
            </div>
          )}
        </section>
      )}

      <VasPssModal
        open={pssModalOpen}
        initialThreshold={pssThreshold}
        onClose={() => setPssModalOpen(false)}
        onApply={(next) => {
          setPssThreshold(next);
          setPssModalOpen(false);
        }}
      />

      {actionError && <QCNotice tone="error" title="Dataset Operation Failed" detail={actionError} />}
      {actionSuccess && (
        <QCNotice
          tone="success"
          title="Dataset Provenance Updated"
          detail={actionSuccess}
          actionLabel={snapshot ? 'Open Model Training' : undefined}
          onAction={snapshot ? () => props.onNavigate('models') : undefined}
        />
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <PanelCard
            title="Participant & Label Inventory"
            subtitle={`Ready participants by label · Low PSS: ${classCounts[0]}/2 · High PSS: ${classCounts[1]}/2`}
            rightSlot={
              <InfoTooltip
                label="About participant-grouped splits"
                content="Leave-One-Subject-Out groups all recordings and overlapping windows by participant_id before train/test partitioning."
              />
            }
          >
            {!hasCohort && (
              <p className="mb-3 text-[12px] text-[var(--text-secondary)]">
                Supervised training requires at least two distinct participants per class with a saved label, cleaned epochs, and extracted features. Unlabeled recordings remain usable for QEEG and EDA.
              </p>
            )}
            {subjects.length === 0 ? (
              <p className="text-[12px] text-[var(--text-muted)]">No imported recordings available yet.</p>
            ) : (
              <div className="space-y-4">
                <div className="max-h-96 overflow-auto rounded-lg border border-[var(--border-default)]">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead className="sticky top-0 bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]">
                      <tr className="border-b border-[var(--border-default)]">
                        <th className="px-3 py-2">Subject</th>
                        <th className="px-3 py-2">Epochs</th>
                        <th className="px-3 py-2">Stage</th>
                        <th className="px-3 py-2">{targetName ? `Target (${targetName})` : 'PSS'}</th>
                        <th className="px-3 py-2">Label</th>
                        <th className="px-3 py-2">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {subjects.map((s) => {
                        const customRow = targetName ? customByRec.get(s.recording_id) : undefined;
                        return (
                          <tr key={s.recording_id} className="hover:bg-[var(--bg-surface-raised)]/60">
                            <td className="font-mono-tech px-3 py-2 font-medium text-[var(--text-primary)]">{s.participant_id}</td>
                            <td className="tnum px-3 py-2 text-[var(--text-secondary)]">{s.n_epochs}</td>
                            <td className="px-3 py-2 text-[var(--text-secondary)]">{s.protocol_stage}</td>
                            <td className="tnum px-3 py-2 text-[var(--text-primary)]">
                              {targetName
                                ? (customRow?.raw_value ?? (customRow?.numeric_value != null ? String(customRow.numeric_value) : '--'))
                                : (s.pss_score ?? '--')}
                            </td>
                            <td className="px-3 py-2">
                              {targetName ? (
                                !customRow ? (
                                  <span className="rounded-full bg-[var(--bg-surface-raised)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">Unlabeled</span>
                                ) : (
                                  <span className="rounded-full bg-[var(--status-success-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-success)]">
                                    {customRow.task_type === 'regression'
                                      ? `Value ${customRow.numeric_value ?? customRow.raw_value}`
                                      : (customRow.class_label ?? customRow.raw_value)}
                                  </span>
                                )
                              ) : s.label_value === null ? (
                                <span className="rounded-full bg-[var(--bg-surface-raised)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">Unlabeled</span>
                              ) : (
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                    s.label_value === 1 ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]' : 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                                  }`}
                                >
                                  {s.label_value === 1 ? `High PSS (>=${s.threshold_cutoff})` : `Low PSS (<${s.threshold_cutoff})`}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedRecId(s.recording_id);
                                    setStageInput(s.protocol_stage === 'Unlabeled' ? '' : s.protocol_stage);
                                    setPssInput(s.pss_score == null ? '' : String(s.pss_score));
                                  }}
                                  className="ws-btn min-h-9 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)]"
                                >
                                  Edit Label
                                </button>
                                {targetName && customRow && (
                                  <button
                                    type="button"
                                    onClick={() => void handleClearCustomTarget(s.recording_id)}
                                    aria-label={`Clear ${targetName} target for ${s.participant_id}`}
                                    className="ws-btn min-h-9 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
                                  >
                                    Clear
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {selectedRecId && (
                  <div className="flex flex-wrap items-end gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] p-3 text-[12px]">
                    <div>
                      <label htmlFor="participant-stage" className="block text-[var(--text-secondary)]">Stage</label>
                      <select
                        id="participant-stage"
                        value={stageInput}
                        onChange={(e) => setStageInput(e.target.value)}
                        className="mt-1 h-9 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-[var(--text-primary)]"
                      >
                        <option value="">Select stage</option>
                        <option value="Baseline">Baseline</option>
                        <option value="Stressor">Stressor</option>
                        <option value="Recovery">Recovery</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="participant-pss" className="block text-[var(--text-secondary)]">PSS Score (0–40)</label>
                      <input
                        id="participant-pss"
                        type="number"
                        min={0}
                        max={40}
                        value={pssInput}
                        aria-invalid={pssInvalid}
                        onChange={(e) => setPssInput(e.target.value)}
                        className={`tnum mt-1 h-9 w-24 rounded border px-2 text-[var(--text-primary)] ${
                          pssInvalid ? 'border-[var(--status-error)] bg-[var(--status-error-bg)]' : 'border-[var(--border-default)] bg-[var(--bg-surface)]'
                        }`}
                      />
                    </div>
                    <ActionButton
                      variant="primary"
                      size="sm"
                      loading={savingLabel}
                      loadingLabel="Saving..."
                      disabled={!canSaveLabel}
                      onClick={() => {
                        const target = props.subjects.find((x) => x.recording_id === selectedRecId);
                        if (target && canSaveLabel) void handleSaveLabel(target, stageInput, pssScore);
                      }}
                    >
                      Save Label
                    </ActionButton>
                    <ActionButton
                      variant="secondary"
                      size="sm"
                      disabled={savingLabel}
                      onClick={() => setSelectedRecId('')}
                    >
                      Cancel
                    </ActionButton>
                  </div>
                )}
              </div>
            )}
          </PanelCard>
        </div>

        <div className="lg:col-span-5">
          <PanelCard title="Validation method" subtitle="Group folds by participant before windowing">
            <div className="space-y-4 text-[12px]">
              {targetNames.length > 0 && (
                <div>
                  <label htmlFor="active-target-select" className="block font-medium text-[var(--text-secondary)]">
                    Target variable
                  </label>
                  <select
                    id="active-target-select"
                    value={targetName}
                    onChange={(e) => {
                      const next = e.target.value;
                      setTargetName(next);
                      const sample = customTargets.find((t) => t.target_name === next);
                      setTaskType(sample?.task_type ?? 'binary');
                    }}
                    className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[var(--text-primary)]"
                  >
                    <option value="">Built-in PSS Threshold (Binary)</option>
                    {targetNames.map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="split-strategy" className="block font-medium text-[var(--text-secondary)]">
                  Cross-validation strategy
                </label>
                <select
                  id="split-strategy"
                  value={strategy}
                  disabled={building}
                  onChange={(e) => setStrategy(e.target.value as 'loso' | 'group_kfold' | 'stratified_group_kfold')}
                  className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[var(--text-primary)]"
                >
                  <option value="loso">Leave-One-Subject-Out (LOSO)</option>
                  <option value="group_kfold">GroupKFold (up to 5 folds)</option>
                  <option value="stratified_group_kfold" disabled={taskType === 'regression'}>StratifiedGroupKFold (Classification)</option>
                </select>
              </div>

              <details className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3">
                <summary className="flex cursor-pointer items-center gap-2 font-medium text-[var(--status-success)]">
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {snapshot
                      ? `Details: Participant-disjoint (${snapshot.audit?.shared_subjects_count ?? 0} overlap across ${snapshot.audit?.n_folds ?? snapshot.n_folds} folds)`
                      : 'Details: Split by participant before windowing (Locked ON)'}
                  </span>
                </summary>
                <label className="mt-2.5 flex items-start gap-2.5 text-[11px] text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked
                    disabled
                    aria-label="Split by participant_id before overlapping windowing"
                    className="mt-0.5 h-4 w-4 accent-[var(--status-success)]"
                  />
                  <span>
                    <Lock className="mr-1 inline h-3 w-3" aria-hidden="true" />
                    All overlapping epochs from a participant stay in the same fold so train and test sets remain disjoint.
                  </span>
                </label>
              </details>
            </div>
          </PanelCard>
        </div>
      </div>
    </div>
  );
}
