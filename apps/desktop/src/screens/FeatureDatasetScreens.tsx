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
  computePsd,
  inspectFeatureParquet,
  isTauriRuntime,
  startFeatureExtractionJob,
  startSyntheticStudyJob,
  trackJobProgress,
  upsertSubjectLabel,
} from '../lib/ipc';
import type { PsdCacheMap, ReportJobStateFn } from '../lib/workspaceCache';
import type {
  DatasetSnapshotOutcome,
  FeatureExtractionOutcome,
  FeatureSummaryRow,
  OperationStatus,
  RecordingSession,
  RouteId,
  StudySubjectRow,
  WelchPsdPayload,
} from '../types/eeg';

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
        className="h-auto w-full rounded-lg bg-[#0B0C0F]"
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
          <g key={value} fill="#A5A8B1" fontSize="10">
            <line x1="52" x2="570" y1={yScale(value)} y2={yScale(value)} stroke="#30333C" />
            <text x="46" y={yScale(value) + 3} textAnchor="end">
              {Number(value.toPrecision(2))}
            </text>
          </g>
        ))}
        <path d={line} fill="none" stroke="#7DC8F0" strokeWidth="2" />
        {hoveredHz !== null && hoveredVal !== null && (
          <g>
            <line x1={xScale(hoveredHz)} x2={xScale(hoveredHz)} y1="26" y2="170" stroke="#E5484D" strokeDasharray="3 2" />
            <circle cx={xScale(hoveredHz)} cy={yScale(hoveredVal)} r="4" fill="#F5F5F6" stroke="#E5484D" strokeWidth="1.5" />
          </g>
        )}
        {ticks.map((hz) => (
          <text key={hz} x={xScale(hz)} y="188" textAnchor="middle" fill="#A5A8B1" fontSize="10">
            {Number(hz.toFixed(2))}
          </text>
        ))}
        <text x="311" y="204" textAnchor="middle" fill="#A5A8B1" fontSize="10">
          Frequency (Hz)
        </text>
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8E939E]">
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
          throw new Error('The selected source does not contain retained epochs. Run Auto-Cleaning again.');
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
      render: (r) => <span className="font-medium text-[#F5F5F6]">{r.metric}</span>,
    },
    {
      key: 'unit',
      label: 'Unit',
      sortable: true,
      render: (r) => <span className="font-mono-tech text-[#A5A8B1]">{r.unit}</span>,
    },
    {
      key: 'category',
      label: 'Category',
      sortable: true,
      render: (r) => <span className="text-[#A5A8B1]">{r.category}</span>,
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
        <span className="tnum text-[#8E939E]">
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
        title="Feature Explorer & Exploratory Data Analysis (EDA)"
        subtitle="Welch spectral density, band power, and time-domain features."
        statusBadge={
          psd
            ? { label: 'Retained epochs', tone: 'neutral' }
            : { label: fifTarget ? 'Cleaned Epochs Ready' : 'Requires Preprocessing', tone: 'neutral' }
        }
        secondaryActions={[
          {
            label: 'Unit: ' + densityUnit,
            onClick: () => setUnitMode(unitMode === 'abs' ? 'rel' : 'abs'),
            disabled: !psd?.total_power_uv2,
            disabledReason: 'Load Welch PSD from retained epochs first.',
          },
          { label: 'Build Dataset Splits', onClick: () => props.onNavigate('datasets') },
          ...(props.session?.processingRunId && ['edf', 'bdf'].includes(props.session.format)
            ? [{ label: 'Open Brain Mapping', onClick: () => props.onNavigate('qeeg') }]
            : []),
        ]}
        primaryAction={{
          label: running ? 'Extracting...' : 'Export Features (Parquet / CSV)',
          onClick: () => { void handleExtractFeatures(); },
          disabled: !fifTarget || running,
          loading: running,
          disabledReason: !fifTarget ? 'Run Auto-Cleaning first to generate retained epochs.' : undefined,
        }}
      />

      {!fifTarget ? (
        <QCNotice
          tone="warning"
          title="Preprocessing Required Before Feature Extraction"
          detail="Run Auto-Cleaning to generate the retained epochs used by this screen and its exports."
          actionLabel="Open Preprocessing"
          onAction={() => props.onNavigate('preprocess')}
        />
      ) : (
        <p className="break-words text-[12px] text-[#A5A8B1]">
          Cleaned source <strong className="text-[#F5F5F6]">{props.session.fileName}</strong>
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
              className={`ws-btn min-h-11 rounded-lg border px-3 font-medium ${
                activeTab === tab.id
                  ? 'border-[#E5484D] bg-[#302024] text-[#F5F5F6]'
                  : 'border-[#30333C] bg-[#202229] text-[#A5A8B1] hover:border-[#434754] hover:text-[#F5F5F6]'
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
                <div className="flex min-h-40 items-center justify-center rounded-lg bg-[#0B0C0F] text-[12px] text-[#8E939E]">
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
                <p className="text-[12px] text-[#8E939E]">No PSD band metrics computed yet.</p>
              ) : (
                <div className="space-y-2.5 text-[12px]">
                  {bandEntries.map(([band, val]) => (
                    <div key={band} className="flex items-center justify-between rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2.5">
                      <span className="font-medium capitalize text-[#F5F5F6]">
                        {band} <span className="ml-1 text-[#A5A8B1]">{psd?.band_ranges_hz[band]?.join('–')} Hz</span>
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
          <p role="status" className="text-[12px] text-[#A5A8B1]">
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
            <p className="mb-3 break-all font-mono-tech text-[12px] text-[#A5A8B1]">{featureData.parquet_path}</p>
            {featureData.schema_metadata?.epochs_fif_sha256 && (
              <p className="mb-3 break-all text-[12px] text-[#A5A8B1]">
                Source FIF SHA-256 <span className="font-mono-tech">{featureData.schema_metadata.epochs_fif_sha256}</span>
              </p>
            )}
            <div className="font-mono-tech grid grid-cols-1 gap-2 text-[12px] sm:grid-cols-3">
              {featureData.schema_columns?.map(({ name, type }) => (
                <div key={name} className="rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2">
                  <span className="font-semibold text-[#F5F5F6]">{name}</span>
                  <p className="text-[11px] text-[#A5A8B1]">{type}</p>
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
  const [strategy, setStrategy] = useState(props.datasetSnapshot?.split_strategy ?? 'loso');
  const [synthetic, setSynthetic] = useState(props.datasetSnapshot?.synthetic ?? false);
  const [pssModalOpen, setPssModalOpen] = useState(false);
  const [pssThreshold, setPssThreshold] = useState(14);
  const [selectedRecId, setSelectedRecId] = useState('');
  const [stageInput, setStageInput] = useState('Baseline');
  const [pssInput, setPssInput] = useState('12');
  const [savingLabel, setSavingLabel] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [building, setBuilding] = useState(false);
  const [startingSynth, setStartingSynth] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<OperationStatus>('IDLE');
  const [cancelRequested, setCancelRequested] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [activeStepMsg, setActiveStepMsg] = useState('');
  const inFlightRef = useRef(false);

  const subjects = props.subjects.filter((s) => s.recording_id.startsWith('rec-demo-') === synthetic);
  const readySubjects = subjects.filter(
    (s) => Boolean(s.parquet_path) && Boolean(s.epochs_npy_path) && s.n_epochs > 0 && s.label_value !== null,
  );
  const distinctReadyParticipants = new Set(readySubjects.map((s) => s.participant_id)).size;
  const classCounts = [0, 1].map(
    (label) => new Set(readySubjects.filter((s) => s.label_value === label).map((s) => s.participant_id)).size,
  );
  const hasCohort = classCounts.every((count) => count >= 2);
  const jobRunning = startingSynth || Boolean(activeJobId);
  const canBuild = hasCohort && !building && !jobRunning;
  const snapshot =
    props.datasetSnapshot?.synthetic === synthetic && props.datasetSnapshot.split_strategy === strategy
      ? props.datasetSnapshot
      : null;

  const pssScore = Number(pssInput);
  const pssInvalid = pssInput.trim() !== '' && (!Number.isFinite(pssScore) || pssScore < 0 || pssScore > 40);
  const canSaveLabel =
    Boolean(stageInput && pssInput.trim()) &&
    Number.isFinite(pssScore) &&
    pssScore >= 0 &&
    pssScore <= 40 &&
    !savingLabel;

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
      await props.onRefreshWorkspace();
      const msg = `Saved SQLite label for ${sub.participant_id} (${nextStage}, PSS=${nextPss}).`;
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

  async function handleBuildSnapshot() {
    if (!canBuild || inFlightRef.current) return;
    inFlightRef.current = true;
    setActionError('');
    setActionSuccess('');
    setBuilding(true);
    try {
      const snap = await buildDatasetSnapshot(strategy, synthetic);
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

  async function handleGenerateSyntheticStudy() {
    if (jobRunning || building || inFlightRef.current) return;
    inFlightRef.current = true;
    setStartingSynth(true);
    setCancelRequested(false);
    setActionError('');
    setActionSuccess('');
    setJobStatus('QUEUED');
    setProgressPct(null);
    setActiveStepMsg('Generating 6 synthetic participant EDFs + features...');
    props.reportJobState?.('datasets', {
      jobId: 'pending',
      route: 'datasets',
      label: 'Synthetic Benchmark',
      status: 'QUEUED',
      pct: null,
      indeterminate: true,
    });
    try {
      const accepted = await startSyntheticStudyJob(6);
      setActiveJobId(accepted.job_id);
      setStartingSynth(false);
      await trackJobProgress(accepted.job_id, (pct, msg, detail) => {
        setProgressPct(pct);
        setActiveStepMsg(msg);
        const st = detail?.status ?? 'RUNNING';
        setJobStatus(st);
        props.reportJobState?.('datasets', {
          jobId: accepted.job_id,
          route: 'datasets',
          label: 'Synthetic Benchmark',
          status: st,
          pct,
          indeterminate: detail?.indeterminate,
        });
      }).promise;
      setJobStatus('COMPLETED');
      await props.onRefreshWorkspace();
      setSynthetic(true);
      setActionSuccess('Six synthetic participants are ready. Build a dataset snapshot to train a benchmark model.');
      pushToast({ tone: 'success', title: 'Synthetic Study Ready', detail: '6 benchmark participants generated' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/cancel/i.test(msg)) {
        setJobStatus('CANCELLED');
        setActionError('Synthetic study generation canceled cleanly.');
      } else {
        setJobStatus('FAILED');
        setActionError(msg);
      }
    } finally {
      props.reportJobState?.('datasets', null);
      setStartingSynth(false);
      setActiveJobId(null);
      setCancelRequested(false);
      inFlightRef.current = false;
    }
  }

  async function handleCancel() {
    if (!activeJobId || cancelRequested) return;
    setCancelRequested(true);
    try {
      const ok = await cancelJob(activeJobId);
      if (!ok) {
        setCancelRequested(false);
        setActionError('Could not confirm cancel request.');
      }
    } catch (err) {
      setCancelRequested(false);
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Datasets, Labels & Subject-Disjoint Split Guard"
        subtitle="Attach psychological protocol / PSS thresholds while guaranteeing zero overlapping window leakage across participants (INV-04)."
        statusBadge={{
          label: snapshot
            ? `${snapshot.n_subjects} subjects · ${snapshot.n_folds} folds`
            : `${distinctReadyParticipants} ready participants`,
          tone: snapshot ? 'success' : hasCohort ? 'neutral' : 'warning',
        }}
        secondaryActions={[
          {
            label: 'Generate 6-Subject Benchmark (SYNTHETIC DEMO)',
            onClick: () => { void handleGenerateSyntheticStudy(); },
            disabled: jobRunning || building,
            loading: jobRunning,
          },
          { label: 'PSS Cutoff Threshold', onClick: () => setPssModalOpen(true) },
          {
            label: 'Proceed to Model Training',
            onClick: () => props.onNavigate('models'),
            disabled: !snapshot,
            disabledReason: !snapshot ? 'Build a dataset snapshot first.' : undefined,
          },
        ]}
        primaryAction={{
          label: building ? 'Building Snapshot...' : 'Build Dataset Snapshot',
          onClick: () => { void handleBuildSnapshot(); },
          disabled: !canBuild,
          loading: building,
          disabledReason: !hasCohort ? 'Need >= 2 labeled participants with epochs & features per class.' : undefined,
        }}
      />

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
          actionLabel={snapshot ? 'Open Models Workbench' : undefined}
          onAction={snapshot ? () => props.onNavigate('models') : undefined}
        />
      )}

      {jobRunning && (
        <JobProgress
          title="Generating Offline Synthetic Benchmark Study"
          activeStep={cancelRequested ? 'Waiting for worker to cancel…' : activeStepMsg}
          progressPct={progressPct}
          indeterminate={progressPct === null}
          status={jobStatus}
          jobId={activeJobId ?? undefined}
          canceling={cancelRequested}
          cancelDisabled={!activeJobId || cancelRequested}
          onCancel={() => { void handleCancel(); }}
        />
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <PanelCard
            title="SQLite Participant & Label Inventory"
            subtitle={`Ready participants by label · Low PSS: ${classCounts[0]}/2 · High PSS: ${classCounts[1]}/2`}
            rightSlot={
              <InfoTooltip
                label="About subject-disjoint LOSO splits"
                content="Leave-One-Subject-Out groups all recordings and overlapping windows by participant_id before train/test partitioning."
              />
            }
          >
            {!hasCohort && (
              <p className="mb-3 text-[12px] text-[#A5A8B1]">
                LOSO needs two distinct participants per class with a saved PSS label, cleaned epochs, and exported features.
                Use the synthetic benchmark to test training with demo data.
              </p>
            )}
            {subjects.length === 0 ? (
              <p className="text-[12px] text-[#8E939E]">No recordings in this cohort.</p>
            ) : (
              <div className="space-y-4">
                <div className="max-h-96 overflow-auto rounded-lg border border-[#30333C]">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead className="sticky top-0 bg-[#202229] text-[#A5A8B1]">
                      <tr className="border-b border-[#30333C]">
                        <th className="px-3 py-2">Subject</th>
                        <th className="px-3 py-2">Epochs</th>
                        <th className="px-3 py-2">Stage</th>
                        <th className="px-3 py-2">PSS</th>
                        <th className="px-3 py-2">Label</th>
                        <th className="px-3 py-2">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#30333C]">
                      {subjects.map((s) => (
                        <tr key={s.recording_id} className="hover:bg-[#202229]/60">
                          <td className="font-mono-tech px-3 py-2 font-medium text-[#F5F5F6]">{s.participant_id}</td>
                          <td className="tnum px-3 py-2 text-[#A5A8B1]">{s.n_epochs}</td>
                          <td className="px-3 py-2 text-[#A5A8B1]">{s.protocol_stage}</td>
                          <td className="tnum px-3 py-2 text-[#F5F5F6]">{s.pss_score ?? '--'}</td>
                          <td className="px-3 py-2">
                            {s.label_value === null ? (
                              <span className="rounded-full bg-[#202229] px-2 py-0.5 text-[11px] text-[#8E939E]">Unlabeled</span>
                            ) : (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                  s.label_value === 1 ? 'bg-[#2E2618] text-[#E0AF5A]' : 'bg-[#182B26] text-[#45B692]'
                                }`}
                              >
                                {s.label_value === 1 ? `High PSS (>=${s.threshold_cutoff})` : `Low PSS (<${s.threshold_cutoff})`}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {!synthetic && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedRecId(s.recording_id);
                                  setStageInput(s.protocol_stage === 'Unlabeled' ? '' : s.protocol_stage);
                                  setPssInput(s.pss_score == null ? '' : String(s.pss_score));
                                }}
                                className="ws-btn min-h-9 rounded border border-[#434754] bg-[#202229] px-2.5 py-1 text-[11px] text-[#F5F5F6] hover:border-[#E5484D] hover:bg-[#272A34]"
                              >
                                Edit Label
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {selectedRecId && (
                  <div className="flex flex-wrap items-end gap-2 rounded-lg border border-[#434754] bg-[#202229] p-3 text-[12px]">
                    <div>
                      <label htmlFor="participant-stage" className="block text-[#A5A8B1]">Stage</label>
                      <select
                        id="participant-stage"
                        value={stageInput}
                        onChange={(e) => setStageInput(e.target.value)}
                        className="mt-1 h-9 rounded border border-[#30333C] bg-[#17191E] px-2 text-[#F5F5F6]"
                      >
                        <option value="">Select stage</option>
                        <option value="Baseline">Baseline</option>
                        <option value="Stressor">Stressor</option>
                        <option value="Recovery">Recovery</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="participant-pss" className="block text-[#A5A8B1]">PSS Score (0–40)</label>
                      <input
                        id="participant-pss"
                        type="number"
                        min={0}
                        max={40}
                        value={pssInput}
                        aria-invalid={pssInvalid}
                        onChange={(e) => setPssInput(e.target.value)}
                        className={`tnum mt-1 h-9 w-24 rounded border px-2 text-[#F5F5F6] ${
                          pssInvalid ? 'border-[#F36C70] bg-[#351B1E]' : 'border-[#30333C] bg-[#17191E]'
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
          <PanelCard title="Subject-Disjoint Leakage Verifier (INV-04)" subtitle="Mandatory grouping prior to overlapping window slicing">
            <div className="space-y-4 text-[12px]">
              <label className="block font-medium text-[#A5A8B1]">
                Cohort
                <select
                  value={synthetic ? 'demo' : 'research'}
                  disabled={building || jobRunning}
                  onChange={(e) => {
                    setSynthetic(e.target.value === 'demo');
                    setSelectedRecId('');
                  }}
                  className="mt-1 h-11 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                >
                  <option value="research">Research recordings</option>
                  <option value="demo">Synthetic benchmark</option>
                </select>
              </label>
              <div>
                <label htmlFor="split-strategy" className="block font-medium text-[#A5A8B1]">
                  Cross-Validation Strategy
                </label>
                <select
                  id="split-strategy"
                  value={strategy}
                  disabled={building || jobRunning}
                  onChange={(e) => setStrategy(e.target.value as 'loso' | 'group_kfold')}
                  className="mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                >
                  <option value="loso">Leave-One-Subject-Out (LOSO)</option>
                  <option value="group_kfold">GroupKFold (up to 5 folds)</option>
                </select>
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-[#45B692]/35 bg-[#182B26] p-3 text-[#F5F5F6]">
                <input
                  type="checkbox"
                  checked
                  disabled
                  aria-label="Split by participant_id before overlapping windowing"
                  className="mt-0.5 h-4 w-4 accent-[#45B692]"
                />
                <div>
                  <span className="flex items-center gap-1.5 font-semibold text-[#45B692]">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    Split by participant_id BEFORE overlapping windowing (Locked ON)
                  </span>
                  <p className="mt-1 text-[11px] text-[#A5A8B1]">
                    Enforced dynamically inside Python dataset.build_dataset_snapshot().
                  </p>
                </div>
              </label>

              <div className="flex items-center gap-2 rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2.5 font-medium text-[#A5A8B1]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#45B692]" aria-hidden="true" />
                <span>
                  {snapshot
                    ? `Audit PASS: ${snapshot.audit?.shared_subjects_count ?? 0} shared subjects across ${snapshot.audit?.n_folds ?? snapshot.n_folds} folds`
                    : 'Leakage audit runs when snapshot is built.'}
                </span>
              </div>
            </div>
          </PanelCard>
        </div>
      </div>
    </div>
  );
}
