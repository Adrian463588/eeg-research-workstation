import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { RESEARCH_DISCLAIMER } from '../data/fixtures';
import { useToast } from '../components/ToastProvider';
import {
  ActionButton,
  ChartSkeleton,
  ExportArtifactPanel,
  InfoTooltip,
  TableSkeleton,
  VirtualizedDataTable,
  type VirtualColumn,
} from '../components/UiControls';
import {
  cancelJob,
  exportStatisticsReport,
  isTauriRuntime,
  listStatisticsRuns,
  loadStatisticsRun,
  startEdaCorrelationJob,
  startStatisticalTestJob,
  trackJobProgress,
} from '../lib/ipc';
import type { ReportJobStateFn, StatsCacheMap, StatsSessionCache } from '../lib/workspaceCache';
import {
  EmptyState,
  JobProgress,
  MetricCard,
  PanelCard,
  QCNotice,
  SessionHeader,
} from '../components/WorkstationPrimitives';
import type {
  AssistantContextSeed,
  ChannelEdaStat,
  ChannelPairCorr,
  CorrelationOutcome,
  EdaOutcome,
  OperationStatus,
  RecordingSession,
  RouteId,
  StatisticalTestOutcome,
  StatisticsRunSummaryDto,
  StatsReportExportOutcome,
  StudySubjectRow,
} from '../types/eeg';

type StatisticsTab = 'overview' | 'descriptives' | 'correlation' | 'tests' | 'export';

function fmtNum(val: number | null | undefined, digits = 3): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'N/A';
  if (Math.abs(val) > 0 && Math.abs(val) < 1e-3) return val.toExponential(3);
  return val.toFixed(digits);
}

function corrHeatColor(coeff: number | null): string {
  if (coeff === null || !Number.isFinite(coeff)) return 'var(--bg-canvas)';
  const clamped = Math.max(-1, Math.min(1, coeff));
  const alpha = Math.min(0.95, 0.14 + Math.abs(clamped) * 0.81);
  if (clamped >= 0) return `rgba(229, 72, 77, ${alpha.toFixed(2)})`;
  return `rgba(74, 144, 217, ${alpha.toFixed(2)})`;
}

const CorrelationHeatmapGrid = memo(function CorrelationHeatmapGrid({
  correlation,
  corrThreshold,
  selectedPair,
  edaStats,
  onSelectPair,
}: {
  correlation: CorrelationOutcome;
  corrThreshold: number;
  selectedPair: ChannelPairCorr | null;
  edaStats?: ChannelEdaStat[];
  onSelectPair: (pair: ChannelPairCorr) => void;
}) {
  const n = correlation.channels.length;
  const gridRef = useRef<HTMLDivElement | null>(null);

  return (
    <div className="space-y-3">
      <div className="overflow-auto">
        <div
          ref={gridRef}
          className="inline-grid gap-[1px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2"
          style={{
            gridTemplateColumns: `80px repeat(${n}, minmax(16px, 22px))`,
          }}
          onKeyDown={(e) => {
            const btn = (e.target as HTMLElement)?.closest('button[data-cell]');
            if (!btn || !gridRef.current) return;
            const r = Number(btn.getAttribute('data-row'));
            const c = Number(btn.getAttribute('data-col'));
            let nr = r;
            let nc = c;
            if (e.key === 'ArrowRight') nc = Math.min(n - 1, c + 1);
            else if (e.key === 'ArrowLeft') nc = Math.max(0, c - 1);
            else if (e.key === 'ArrowDown') nr = Math.min(n - 1, r + 1);
            else if (e.key === 'ArrowUp') nr = Math.max(0, r - 1);
            else return;
            e.preventDefault();
            const nextBtn = gridRef.current.querySelector<HTMLButtonElement>(
              `button[data-row="${nr}"][data-col="${nc}"]`,
            );
            nextBtn?.focus();
          }}
        >
          <div />
          {correlation.channels.map((ch) => (
            <div
              key={`hdr-${ch}`}
              title={ch}
              className="truncate text-center font-mono-tech text-[9px] text-[var(--text-muted)]"
            >
              {ch.replace('-A1', '').replace('-A2', '').slice(0, 4)}
            </div>
          ))}
          {correlation.channels.map((rowCh, rIdx) => (
            <div key={`row-${rowCh}`} className="contents">
              <div
                title={rowCh}
                className="truncate pr-1.5 text-right font-mono-tech text-[10px] text-[var(--text-secondary)]"
              >
                {rowCh}
              </div>
              {correlation.channels.map((colCh, cIdx) => {
                const val = correlation.matrix[rIdx]?.[cIdx] ?? null;
                const muted = val !== null && rIdx !== cIdx && Math.abs(val) < corrThreshold;
                const isSelected =
                  selectedPair &&
                  ((selectedPair.channel_a === rowCh && selectedPair.channel_b === colCh) ||
                    (selectedPair.channel_a === colCh && selectedPair.channel_b === rowCh));
                return (
                  <button
                    key={`cell-${rIdx}-${cIdx}`}
                    type="button"
                    data-cell="1"
                    data-row={rIdx}
                    data-col={cIdx}
                    aria-label={`${rowCh} vs ${colCh}: ${val !== null ? val.toFixed(4) : 'Unavailable'}`}
                    title={`${rowCh} vs ${colCh}: ${val !== null ? val.toFixed(4) : 'Unavailable'}`}
                    onClick={() => {
                      const pair = correlation.pairs.find(
                        (p) =>
                          (p.channel_a === rowCh && p.channel_b === colCh) ||
                          (p.channel_a === colCh && p.channel_b === rowCh),
                      );
                      onSelectPair(
                        pair ?? {
                          channel_a: rowCh,
                          channel_b: colCh,
                          coefficient: val,
                          n_valid: val === null ? 0 : edaStats?.[rIdx]?.n_valid ?? 0,
                          method: correlation.method,
                          status: val === null ? 'unavailable' : 'ok',
                        },
                      );
                    }}
                    style={{
                      backgroundColor: muted ? 'var(--bg-surface)' : corrHeatColor(val),
                    }}
                    className={`h-4 w-full rounded-[2px] border hover:border-white ${
                      isSelected ? 'border-white ring-1 ring-white' : 'border-transparent'
                    }`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <span>Color scale: Blue = −1.0 · Neutral = 0 · Crimson = +1.0 · Arrow keys navigate cells</span>
        <span>Min |r| threshold dims weaker pairs</span>
      </div>
    </div>
  );
});

export function StatisticsEdaScreen(props: {
  session: RecordingSession | null;
  studySubjects: StudySubjectRow[];
  statsCache?: StatsCacheMap;
  onSaveCache?: (recordingId: string, state: StatsSessionCache) => void;
  reportJobState?: ReportJobStateFn;
  onInterpretResults?: (ctxSeed: AssistantContextSeed) => void;
  onNavigate: (route: RouteId) => void;
}) {
  const { pushToast } = useToast();
  const recId = props.session?.recordingId ?? '';
  const initial = recId ? props.statsCache?.[recId] : undefined;

  const [activeTab, setActiveTab] = useState<StatisticsTab>(initial?.activeTab ?? 'overview');
  const [corrMethod, setCorrMethod] = useState<'pearson' | 'spearman'>(initial?.corrMethod ?? 'pearson');
  const [windowStartS, setWindowStartS] = useState('0');
  const [windowEndS, setWindowEndS] = useState('');
  const [excludeBads, setExcludeBads] = useState(true);
  const [corrThreshold, setCorrThreshold] = useState(0.0);

  const [eda, setEda] = useState<EdaOutcome | null>(initial?.eda ?? null);
  const [correlation, setCorrelation] = useState<CorrelationOutcome | null>(initial?.correlation ?? null);
  const [testResult, setTestResult] = useState<StatisticalTestOutcome | null>(initial?.testResult ?? null);
  const [runId, setRunId] = useState<string>(initial?.runId ?? '');
  const [savedRuns, setSavedRuns] = useState<StatisticsRunSummaryDto[]>([]);
  const [exportResult, setExportResult] = useState<StatsReportExportOutcome | null>(null);

  const [selectedChannel, setSelectedChannel] = useState<string>(initial?.eda?.channel_stats[0]?.channel ?? '');
  const [selectedPair, setSelectedPair] = useState<ChannelPairCorr | null>(initial?.correlation?.pairs[0] ?? null);
  const [channelQuery, setChannelQuery] = useState(initial?.channelQuery ?? '');

  const [testDesign, setTestDesign] = useState('welch_t');
  const [featureName, setFeatureName] = useState('rms_uv');
  const [correctionMethod, setCorrectionMethod] = useState('fdr_bh');
  const [alphaVal, setAlphaVal] = useState('0.05');
  const [refMeanVal, setRefMeanVal] = useState('0');

  const [starting, setStarting] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [activeJobKind, setActiveJobKind] = useState<'eda' | 'test' | null>(null);
  const [jobStatus, setJobStatus] = useState<OperationStatus>('IDLE');
  const [cancelRequested, setCancelRequested] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [progressStage, setProgressStage] = useState('');
  const [exporting, setExporting] = useState(false);
  const [loadingRun, setLoadingRun] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [lastAutoRecId, setLastAutoRecId] = useState(initial?.eda ? recId : '');

  const inFlightRef = useRef(false);

  const badChannelNames = useMemo(
    () => (props.session && excludeBads ? props.session.channels.filter((c) => c.isBad).map((c) => c.name) : []),
    [props.session, excludeBads],
  );

  // Sync from cache when switching active recording
  useEffect(() => {
    if (!recId) return;
    const cached = props.statsCache?.[recId];
    if (cached) {
      setActiveTab(cached.activeTab);
      setCorrMethod(cached.corrMethod);
      setEda(cached.eda);
      setCorrelation(cached.correlation);
      setTestResult(cached.testResult);
      setRunId(cached.runId);
      setChannelQuery(cached.channelQuery);
      setSelectedChannel(cached.eda?.channel_stats[0]?.channel ?? '');
      setSelectedPair(cached.correlation?.pairs[0] ?? null);
      setLastAutoRecId(cached.eda ? recId : '');
    } else {
      setEda(null);
      setCorrelation(null);
      setTestResult(null);
      setRunId('');
      setLastAutoRecId('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recId]);

  const onSaveCache = props.onSaveCache;
  useEffect(() => {
    if (!recId || !onSaveCache) return;
    onSaveCache(recId, {
      runId,
      eda,
      correlation,
      testResult,
      activeTab,
      corrMethod,
      channelQuery,
    });
  }, [recId, runId, eda, correlation, testResult, activeTab, corrMethod, channelQuery, onSaveCache]);

  const startNum = Number(windowStartS);
  const endNum = windowEndS.trim() ? Number(windowEndS) : undefined;
  const windowInvalid =
    !Number.isFinite(startNum) ||
    startNum < 0 ||
    (endNum !== undefined && (!Number.isFinite(endNum) || endNum <= startNum));
  const alphaNum = Number(alphaVal);
  const alphaInvalid = !alphaVal.trim() || !Number.isFinite(alphaNum) || alphaNum <= 0 || alphaNum >= 1;
  const refMeanInvalid = testDesign === 'one_sample_t' && (!refMeanVal.trim() || !Number.isFinite(Number(refMeanVal)));

  async function refreshHistory() {
    if (!isTauriRuntime()) return;
    try {
      const list = await listStatisticsRuns();
      setSavedRuns(Array.isArray(list) ? list : []);
    } catch {
      // Ignore empty DB during standalone test setup
    }
  }

  const jobBusy = starting || Boolean(activeJobId);

  async function handleRunEdaCorrelation(targetRec?: RecordingSession | null) {
    const active = targetRec ?? props.session;
    if (!active || jobBusy || inFlightRef.current || windowInvalid) return;
    inFlightRef.current = true;
    setStarting(true);
    setCancelRequested(false);
    setActiveJobKind('eda');
    setErrorMsg('');
    setNoticeMsg('');
    setExportResult(null);
    setJobStatus('QUEUED');
    setProgressPct(null);
    setProgressStage('Scheduling EDA & correlation job...');
    props.reportJobState?.('statistics', {
      jobId: 'pending',
      route: 'statistics',
      label: 'EDA & Correlation',
      status: 'QUEUED',
      pct: null,
      indeterminate: true,
    });

    try {
      const accepted = await startEdaCorrelationJob({
        recordingId: active.recordingId,
        fifPath: active.canonicalRawPath,
        sha256: active.sha256,
        featureParquet: active.parquetPath,
        method: corrMethod,
        startS: Number.isFinite(startNum) && startNum > 0 ? startNum : 0,
        endS: endNum !== undefined && Number.isFinite(endNum) && endNum > 0 ? endNum : undefined,
        bins: 24,
        badChannels: badChannelNames,
      });
      setActiveJobId(accepted.job_id);
      setStarting(false);
      const tracker = trackJobProgress(accepted.job_id, (pct, stepLabel, detail) => {
        setProgressPct(pct);
        setProgressStage(stepLabel);
        const st = detail?.status ?? 'RUNNING';
        setJobStatus(st);
        props.reportJobState?.('statistics', {
          jobId: accepted.job_id,
          route: 'statistics',
          label: 'EDA & Correlation',
          status: st,
          pct,
          indeterminate: detail?.indeterminate,
        });
      });
      const outcome = await tracker.promise;
      const res = outcome.result as Record<string, unknown> | null;
      if (res?.eda && res?.correlation) {
        const nextEda = res.eda as EdaOutcome;
        const nextCorr = res.correlation as CorrelationOutcome;
        setRunId(String(res.run_id ?? ''));
        setEda(nextEda);
        setCorrelation(nextCorr);
        if (nextEda.channel_stats.length > 0) {
          setSelectedChannel(nextEda.channel_stats[0].channel);
        }
        if (nextCorr.pairs.length > 0) {
          setSelectedPair(nextCorr.pairs[0]);
        }
        setJobStatus('COMPLETED');
        setNoticeMsg(
          `Computed EDA (${nextEda.n_channels} ch) and ${nextCorr.method} correlation (${nextCorr.n_pairs} pairs).`,
        );
        void refreshHistory();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('cancel')) {
        setJobStatus('CANCELLED');
        setNoticeMsg('EDA / Correlation job canceled safely.');
      } else {
        setJobStatus('FAILED');
        setErrorMsg(msg);
      }
    } finally {
      props.reportJobState?.('statistics', null);
      setStarting(false);
      setActiveJobId(null);
      setActiveJobKind(null);
      setCancelRequested(false);
      inFlightRef.current = false;
    }
  }

  useEffect(() => {
    void refreshHistory();
  }, []);

  useEffect(() => {
    const cached = recId ? props.statsCache?.[recId] : undefined;
    if (
      props.session &&
      isTauriRuntime() &&
      !cached?.eda &&
      lastAutoRecId !== props.session.recordingId &&
      !jobBusy &&
      !inFlightRef.current
    ) {
      setLastAutoRecId(props.session.recordingId);
      setTestResult(null);
      void handleRunEdaCorrelation(props.session);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.session?.recordingId]);

  async function handleRunStatisticalTest() {
    if (!props.session || jobBusy || inFlightRef.current || alphaInvalid || refMeanInvalid) return;
    inFlightRef.current = true;
    setStarting(true);
    setCancelRequested(false);
    setActiveJobKind('test');
    setErrorMsg('');
    setNoticeMsg('');
    setJobStatus('QUEUED');
    setProgressPct(null);
    setProgressStage('Running participant-level statistical test...');
    props.reportJobState?.('statistics', {
      jobId: 'pending',
      route: 'statistics',
      label: 'Statistical Test',
      status: 'QUEUED',
      pct: null,
      indeterminate: true,
    });
    try {
      const accepted = await startStatisticalTestJob({
        runId: runId || undefined,
        recordingId: props.session.recordingId,
        sha256: props.session.sha256,
        design: testDesign,
        featureName,
        unit: featureName === 'rms_uv' ? 'µV' : 'a.u.',
        refMean: Number(refMeanVal) || 0,
        correction: correctionMethod,
        alpha: alphaNum,
      });
      setActiveJobId(accepted.job_id);
      setStarting(false);
      const tracker = trackJobProgress(accepted.job_id, (pct, stepLabel, detail) => {
        setProgressPct(pct);
        setProgressStage(stepLabel);
        const st = detail?.status ?? 'RUNNING';
        setJobStatus(st);
        props.reportJobState?.('statistics', {
          jobId: accepted.job_id,
          route: 'statistics',
          label: 'Statistical Test',
          status: st,
          pct,
          indeterminate: detail?.indeterminate,
        });
      });
      const outcome = await tracker.promise;
      const res = outcome.result as Record<string, unknown> | null;
      if (res?.test_result) {
        const tr = res.test_result as StatisticalTestOutcome;
        setRunId(String(res.run_id ?? runId));
        setTestResult(tr);
        setJobStatus(tr.status === 'NOT_ESTIMABLE' ? 'REVIEW_REQUIRED' : 'COMPLETED');
        setNoticeMsg(`Statistical analysis completed with status ${tr.status}.`);
        void refreshHistory();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('cancel')) {
        setJobStatus('CANCELLED');
        setNoticeMsg('Statistical test canceled safely.');
      } else {
        setJobStatus('FAILED');
        setErrorMsg(msg);
      }
    } finally {
      props.reportJobState?.('statistics', null);
      setStarting(false);
      setActiveJobId(null);
      setActiveJobKind(null);
      setCancelRequested(false);
      inFlightRef.current = false;
    }
  }

  async function handleExportReport() {
    if (!props.session || (!eda && !testResult) || exporting || inFlightRef.current) return;
    inFlightRef.current = true;
    setExporting(true);
    setErrorMsg('');
    try {
      const payload = {
        run_id: runId || `stat-${props.session.recordingId}`,
        source_recording_sha256: props.session.sha256,
        feature_name: featureName,
        unit: eda?.unit ?? 'µV',
        metadata: {
          recording_id: props.session.recordingId,
          participant_id: props.session.participantId,
          sfreq_hz: eda?.sfreq_hz ?? props.session.sfreqHz,
          n_channels: eda?.n_channels ?? props.session.channels.length,
          duration_analyzed_s: eda?.duration_analyzed_s ?? props.session.durationS,
        },
        descriptives: eda?.channel_stats ?? [],
        correlation_pairs: correlation?.pairs ?? [],
        statistical_test: testResult ?? {},
        provenance: {
          unit_of_analysis: 'participant_id',
          correlation_method: correlation?.method ?? corrMethod,
          caveat: correlation?.caveat ?? 'Sensor-space correlation is non-causal.',
          disclaimer: RESEARCH_DISCLAIMER,
        },
      };
      const out = await exportStatisticsReport(
        runId || `stat-${props.session.recordingId}`,
        JSON.stringify(payload),
      );
      setExportResult(out);
      setNoticeMsg('Exported CSV, XLSX, PDF, and HTML statistics report bundle.');
      pushToast({ tone: 'success', title: 'Statistics Bundle Exported', detail: 'CSV, XLSX, PDF, and HTML saved' });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
      inFlightRef.current = false;
    }
  }

  async function handleLoadSavedRun(id: string) {
    if (loadingRun || jobBusy || inFlightRef.current) return;
    inFlightRef.current = true;
    setLoadingRun(true);
    setErrorMsg('');
    try {
      const bundle = await loadStatisticsRun(id);
      if (!bundle) return;
      setRunId(bundle.summary.id);
      const parsedEda = JSON.parse(bundle.eda_json || '{}') as Partial<EdaOutcome>;
      const parsedCorr = JSON.parse(bundle.correlation_json || '{}') as Partial<CorrelationOutcome>;
      const parsedTest = JSON.parse(bundle.test_result_json || '{}') as Partial<StatisticalTestOutcome>;
      if (parsedEda.channel_stats) {
        setEda(parsedEda as EdaOutcome);
        if (parsedEda.channel_stats[0]) setSelectedChannel(parsedEda.channel_stats[0].channel);
      }
      if (parsedCorr.matrix) {
        setCorrelation(parsedCorr as CorrelationOutcome);
        if (parsedCorr.pairs?.[0]) setSelectedPair(parsedCorr.pairs[0]);
      }
      if (parsedTest.status) {
        setTestResult(parsedTest as StatisticalTestOutcome);
      }
      setNoticeMsg(`Loaded persisted statistics run ${id}.`);
      pushToast({ tone: 'info', title: 'Loaded Saved Run', detail: id });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingRun(false);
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
        setErrorMsg('Could not confirm cancellation request.');
      }
    } catch (err) {
      setCancelRequested(false);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }

  const activeChannelStat: ChannelEdaStat | null = useMemo(() => {
    if (!eda?.channel_stats.length) return null;
    return eda.channel_stats.find((c) => c.channel === selectedChannel) ?? eda.channel_stats[0];
  }, [eda, selectedChannel]);

  const rankedPairs = useMemo(() => {
    const all = correlation?.pairs ?? [];
    return all
      .filter((p) => p.coefficient !== null && Math.abs(p.coefficient) >= corrThreshold)
      .slice()
      .sort((a, b) => Math.abs(b.coefficient ?? 0) - Math.abs(a.coefficient ?? 0));
  }, [correlation, corrThreshold]);

  if (!props.session) {
    return <EmptyState onGoImport={() => props.onNavigate('import')} />;
  }

  const distinctParticipants = new Set(props.studySubjects.map((s) => s.participant_id)).size;

  const pairColumns: VirtualColumn<ChannelPairCorr & Record<string, unknown>>[] = [
    {
      key: 'pair',
      label: 'Channel Pair',
      sortable: true,
      sortValue: (p) => `${p.channel_a}-${p.channel_b}`,
      render: (p) => <span className="font-mono-tech">{p.channel_a} ↔ {p.channel_b}</span>,
    },
    {
      key: 'coefficient',
      label: 'Coefficient',
      sortable: true,
      sortValue: (p) => Math.abs(p.coefficient ?? 0),
      render: (p) => <span className="font-mono-tech font-semibold text-[var(--status-error)]">{fmtNum(p.coefficient, 4)}</span>,
    },
    {
      key: 'n_valid',
      label: 'Valid Samples',
      sortable: true,
      sortValue: (p) => p.n_valid ?? -1,
      render: (p) => <span className="tnum font-mono-tech text-[var(--text-secondary)]">{p.n_valid ?? '—'}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      render: (p) => <span className="text-[var(--status-success)]">{p.status || '—'}</span>,
    },
  ];

  const edaColumns: VirtualColumn<ChannelEdaStat & Record<string, unknown>>[] = [
    {
      key: 'channel',
      label: 'Channel',
      sortable: true,
      render: (r) => <span className="font-mono-tech font-medium">{r.channel}</span>,
    },
    {
      key: 'mean',
      label: 'Mean',
      sortable: true,
      sortValue: (r) => r.mean ?? 0,
      render: (r) => <span className="font-mono-tech text-[var(--text-secondary)]">{fmtNum(r.mean, 2)}</span>,
    },
    {
      key: 'sd',
      label: 'SD',
      sortable: true,
      sortValue: (r) => r.sd ?? 0,
      render: (r) => <span className="font-mono-tech text-[var(--text-secondary)]">{fmtNum(r.sd, 2)}</span>,
    },
    {
      key: 'median',
      label: 'Median',
      sortable: true,
      sortValue: (r) => r.median ?? 0,
      render: (r) => <span className="font-mono-tech text-[var(--text-secondary)]">{fmtNum(r.median, 2)}</span>,
    },
    {
      key: 'iqr',
      label: 'IQR',
      sortable: true,
      sortValue: (r) => r.iqr ?? 0,
      render: (r) => <span className="font-mono-tech text-[var(--text-secondary)]">{fmtNum(r.iqr, 2)}</span>,
    },
    {
      key: 'minmax',
      label: 'Min / Max',
      sortable: false,
      render: (r) => (
        <span className="font-mono-tech text-[var(--text-secondary)]">
          {fmtNum(r.min, 1)} / {fmtNum(r.max, 1)}
        </span>
      ),
    },
    {
      key: 'missing_count',
      label: 'Missing',
      sortable: true,
      sortValue: (r) => r.missing_count,
      render: (r) => (
        <span className="font-mono-tech text-[var(--status-success)]">
          {r.missing_count} ({fmtNum(r.missing_pct, 1)}%)
        </span>
      ),
    },
  ];

  const subTabs: Array<{ id: StatisticsTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'descriptives', label: 'Descriptive EDA' },
    { id: 'correlation', label: 'Correlation Matrix' },
    { id: 'tests', label: 'Statistical Tests' },
    { id: 'export', label: 'Export & Report' },
  ];

  return (
    <div className="space-y-5">
      <SessionHeader
        title="Statistics & Exploratory Data Analysis"
        subtitle="Channel statistics and correlation use the recorded EEG window. Feature summaries use the saved epoch export."
        statusBadge={
          testResult
            ? {
                label: testResult.status,
                tone: testResult.status === 'ESTIMATED' ? 'success' : 'warning',
              }
            : eda
              ? { label: 'EDA Ready', tone: 'success' }
              : { label: 'Awaiting Analysis', tone: 'neutral' }
        }
        secondaryActions={[
          ...(activeJobId
            ? [{ label: cancelRequested ? 'Canceling…' : 'Cancel Job', onClick: () => { void handleCancel(); }, disabled: cancelRequested }]
            : [
                {
                  label: exporting ? 'Exporting...' : 'Export Report',
                  onClick: () => { void handleExportReport(); },
                  disabled: (!eda && !testResult) || exporting,
                  loading: exporting,
                  disabledReason: !eda && !testResult ? 'Run EDA or statistical test first.' : undefined,
                },
                ...(props.onInterpretResults
                  ? [
                      {
                        label: 'Interpret results',
                        onClick: () =>
                          props.onInterpretResults?.({
                            scopeKey: `stats:${recId || 'cohort'}`,
                            recordingId: recId || undefined,
                            participantId: props.session?.participantId,
                            analysisKind: 'statistics_eda',
                            label: `${props.session?.participantId ?? 'Cohort'} Statistics & EDA`,
                            autoPrompt: 'Summarize the descriptive statistics, test statistic, adjusted p-value, and effect size with verified EV-* citations.',
                            statisticsBundle: testResult ? (testResult as unknown as Record<string, unknown>) : undefined,
                            edaSummary: eda ? { n_channels: eda.n_channels ?? eda.channel_stats?.length } : undefined,
                            nonce: Date.now(),
                          }),
                        disabled: !eda && !testResult,
                        disabledReason: 'Run EDA or statistical test first.',
                      },
                    ]
                  : []),
              ]),
        ]}
        primaryAction={{
          label: jobBusy ? 'Running...' : 'Run EDA & Correlation',
          onClick: () => { void handleRunEdaCorrelation(); },
          disabled: jobBusy || windowInvalid,
          loading: jobBusy,
          disabledReason: windowInvalid ? 'Fix invalid window start/end seconds.' : undefined,
        }}
      />

      <p className="text-[12px] text-[var(--text-secondary)]">
        Research interpretation, not a clinical diagnosis. Exploratory Data Analysis summarizes EEG signals and features across channels and participants.
      </p>

      {jobBusy && (
        <JobProgress
          title={activeJobKind === 'test' ? 'Running Participant-Level Statistical Test' : 'Computing Multichannel EDA & Correlation'}
          activeStep={cancelRequested ? 'Waiting for worker to cancel…' : progressStage || 'Processing statistics job...'}
          progressPct={progressPct}
          indeterminate={progressPct === null}
          status={jobStatus}
          jobId={activeJobId ?? undefined}
          canceling={cancelRequested}
          cancelDisabled={!activeJobId || cancelRequested}
          onCancel={() => { void handleCancel(); }}
        />
      )}

      {errorMsg && (
        <QCNotice
          tone="error"
          title="Statistics Worker Error"
          detail={errorMsg}
          actionLabel={!jobBusy ? 'Retry' : undefined}
          onAction={!jobBusy ? () => { void handleRunEdaCorrelation(); } : undefined}
        />
      )}
      {noticeMsg && (
        <p role="status" className="text-[12px] text-[var(--status-success)]">
          {noticeMsg}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Analyzed Channels"
          value={eda ? String(eda.n_channels) : String(props.session.channels.length)}
          unit="ch"
          sublabel={eda ? `${eda.sfreq_hz} Hz · ${fmtNum(eda.duration_analyzed_s, 1)} s` : `${props.session.sfreqHz} Hz`}
        />
        <MetricCard
          label="Unique Pairs"
          value={correlation ? `${correlation.n_pairs} pairs` : '—'}
          sublabel={correlation ? `${correlation.method === 'spearman' ? 'Spearman' : 'Pearson'} · descriptive only` : 'Run correlation'}
        />
        <MetricCard
          label="Effective N (Subjects)"
          value={testResult ? String(testResult.effective_n) : String(distinctParticipants || 1)}
          unit="subj"
          sublabel={
            testResult
              ? `Raw rows: ${testResult.raw_observation_count} · Zero pseudoreplication`
              : 'Unit: grouped by participant'
          }
          tooltip="Inferential tests aggregate epochs to participant_id so within-subject samples never inflate effective sample size."
        />
        <MetricCard
          label="Hypothesis Test"
          value={testResult ? testResult.status : 'Not Run'}
          accent={testResult?.status === 'ESTIMATED' ? 'success' : testResult?.status === 'NOT_ESTIMABLE' ? 'warning' : 'default'}
          sublabel={
            testResult?.p_adjusted !== null && testResult?.p_adjusted !== undefined
              ? `p_adj=${fmtNum(testResult.p_adjusted, 4)} · ${testResult.effect_size?.name ?? ''}=${fmtNum(testResult.effect_size?.value, 3)}`
              : testResult?.reason ?? 'Configure & run inferential test'
          }
        />
      </div>

      {/* Controls & Subtab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
        <div
          role="group"
          aria-label="Statistics views"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
            const idx = subTabs.findIndex((t) => t.id === activeTab);
            const next = e.key === 'ArrowRight' ? (idx + 1) % subTabs.length : (idx - 1 + subTabs.length) % subTabs.length;
            setActiveTab(subTabs[next].id);
          }}
          className="flex flex-wrap gap-1.5"
        >
          {subTabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveTab(tab.id)}
                className={`ws-btn min-h-9 rounded-lg border px-3 text-[12px] font-medium ${
                  active
                    ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <select
            aria-label="Correlation method"
            value={corrMethod}
            onChange={(e) => setCorrMethod(e.target.value as 'pearson' | 'spearman')}
            className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 text-[var(--text-primary)]"
          >
            <option value="pearson">Pearson r</option>
            <option value="spearman">Spearman rho</option>
          </select>
          <label className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span>Start (s)</span>
            <input
              aria-label="Window start seconds"
              aria-invalid={windowInvalid}
              value={windowStartS}
              onChange={(e) => setWindowStartS(e.target.value)}
              placeholder="0"
              className={`tnum font-mono-tech h-9 w-16 rounded-lg border px-2 text-[var(--text-primary)] ${
                windowInvalid ? 'border-[var(--status-error)] bg-[var(--status-error-bg)]' : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)]'
              }`}
            />
          </label>
          <label className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span>End (s)</span>
            <input
              aria-label="Window end seconds"
              aria-invalid={windowInvalid}
              value={windowEndS}
              onChange={(e) => setWindowEndS(e.target.value)}
              placeholder="Full"
              className={`tnum font-mono-tech h-9 w-16 rounded-lg border px-2 text-[var(--text-primary)] ${
                windowInvalid ? 'border-[var(--status-error)] bg-[var(--status-error-bg)]' : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)]'
              }`}
            />
          </label>
          <label className="flex cursor-pointer items-center gap-1.5 text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={excludeBads}
              onChange={(e) => setExcludeBads(e.target.checked)}
              className="accent-[var(--accent-primary)]"
            />
            Exclude marked channels from correlation
          </label>
        </div>
      </div>

      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <PanelCard
              title="Top Correlated Channel Pairs"
              subtitle={
                correlation
                  ? `${correlation.n_channels}x${correlation.n_channels} = ${correlation.n_pairs} unique pairs (${correlation.method})`
                  : 'Run EDA & correlation to compute real sensor-space coupling'
              }
            >
              <VirtualizedDataTable
                label="Top correlated channel pairs"
                loading={jobBusy && activeJobKind === 'eda' && rankedPairs.length === 0}
                rows={rankedPairs as Array<ChannelPairCorr & Record<string, unknown>>}
                columns={pairColumns}
                rowKey={(p) => `${p.channel_a}-${p.channel_b}`}
                selectedKey={selectedPair ? `${selectedPair.channel_a}-${selectedPair.channel_b}` : undefined}
                onSelectRow={(p) => {
                  setSelectedPair(p);
                  setActiveTab('correlation');
                }}
                searchPlaceholder="Filter channel pairs..."
                emptyTitle="No correlation pairs loaded yet."
                emptyDetail="Run EDA & Correlation to compute channel-pair coupling."
              />
            </PanelCard>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <PanelCard title="Saved Statistics Runs" subtitle="Reload prior reproducible analysis bundles">
              {savedRuns.length > 0 ? (
                <div className="max-h-64 space-y-2 overflow-y-auto">
                  {savedRuns.slice(0, 8).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      disabled={loadingRun || jobBusy}
                      onClick={() => { void handleLoadSavedRun(r.id); }}
                      className="ws-btn flex w-full items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 py-2 text-left text-[12px] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                    >
                      <div className="min-w-0">
                        <p className="font-mono-tech truncate text-[var(--text-primary)]">{r.id}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {r.method} · {r.feature_name}
                        </p>
                      </div>
                      <span className="rounded bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] text-[var(--status-success)]">
                        {r.result_status}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[12px] text-[var(--text-muted)]">No persisted statistics runs yet.</p>
              )}
            </PanelCard>
          </div>
        </div>
      )}

      {activeTab === 'descriptives' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <PanelCard
              title="Multichannel Descriptive EDA"
              subtitle="Exact mean, SD, variance, min/max, median, Q1/Q3, IQR, and missing counts (µV)"
            >
              <VirtualizedDataTable
                label="Channel descriptive EDA"
                loading={jobBusy && activeJobKind === 'eda' && !(eda?.channel_stats.length)}
                rows={(eda?.channel_stats ?? []) as Array<ChannelEdaStat & Record<string, unknown>>}
                columns={edaColumns}
                rowKey={(r) => r.channel}
                selectedKey={activeChannelStat?.channel}
                onSelectRow={(r) => setSelectedChannel(r.channel)}
                searchPlaceholder="Filter channel..."
                emptyTitle="No descriptive EDA computed yet."
                emptyDetail="Run EDA & Correlation to summarize channels."
              />
            </PanelCard>
          </div>

          <div className="lg:col-span-5">
            <PanelCard
              title={activeChannelStat ? `Distribution: ${activeChannelStat.channel}` : 'Channel Distribution'}
              subtitle="Sample amplitude histogram & Tukey boxplot quartiles (µV)"
            >
              {jobBusy && activeJobKind === 'eda' && !activeChannelStat ? (
                <ChartSkeleton heightClass="h-56" />
              ) : activeChannelStat ? (
                <div className="space-y-4">
                  <svg
                    viewBox="0 0 360 150"
                    role="img"
                    aria-label={`Amplitude histogram for channel ${activeChannelStat.channel} in microvolts`}
                    className="h-40 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2"
                  >
                    {(() => {
                      const counts = activeChannelStat.histogram_counts ?? [];
                      const maxC = Math.max(1, ...counts);
                      const bw = counts.length > 0 ? 320 / counts.length : 10;
                      return counts.map((c, idx) => {
                        const h = (c / maxC) * 110;
                        return (
                          <rect
                            key={idx}
                            x={20 + idx * bw}
                            y={125 - h}
                            width={Math.max(2, bw - 2)}
                            height={h}
                            rx={2}
                            fill="var(--accent-primary)"
                            fillOpacity={0.85}
                          />
                        );
                      });
                    })()}
                  </svg>

                  <div className="grid grid-cols-3 gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3 text-[11px]">
                    <div>
                      <span className="text-[var(--text-muted)]">Q1 (25%)</span>
                      <p className="font-mono-tech text-[var(--text-primary)]">{fmtNum(activeChannelStat.q1, 3)} µV</p>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">Median</span>
                      <p className="font-mono-tech text-[var(--status-success)]">{fmtNum(activeChannelStat.median, 3)} µV</p>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">Q3 (75%)</span>
                      <p className="font-mono-tech text-[var(--text-primary)]">{fmtNum(activeChannelStat.q3, 3)} µV</p>
                    </div>
                  </div>

                  {eda?.feature_summary && (
                    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3 text-[11px]">
                      <p className="mb-2 font-semibold text-[var(--text-primary)]">Extracted Feature EDA Summary</p>
                      <div className="max-h-36 space-y-1 overflow-y-auto">
                        {Object.entries(eda.feature_summary).map(([col, vals]) => (
                          <div key={col} className="flex justify-between font-mono-tech">
                            <span className="text-[var(--text-secondary)]">{col}</span>
                            <span className="text-[var(--text-primary)]">
                              mean={fmtNum(vals.mean, 3)} · sd={fmtNum(vals.sd, 3)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[12px] text-[var(--text-muted)]">Select a channel row to inspect its distribution.</p>
              )}
            </PanelCard>
          </div>
        </div>
      )}

      {activeTab === 'correlation' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <PanelCard
              title={`Interactive ${correlation?.n_channels ?? 0}x${correlation?.n_channels ?? 0} Correlation Heatmap`}
              subtitle={
                correlation
                  ? `${correlation.method} matrix · ${correlation.n_pairs} unique pairs · click any cell to inspect`
                  : 'Run EDA & correlation to compute heatmap'
              }
              rightSlot={
                <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                  <span>Min |r|:</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max="1"
                    value={corrThreshold}
                    onChange={(e) => setCorrThreshold(Number(e.target.value) || 0)}
                    className="font-mono-tech h-8 w-16 rounded border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2 text-[var(--text-primary)]"
                  />
                </label>
              }
            >
              {jobBusy && activeJobKind === 'eda' && !correlation ? (
                <ChartSkeleton heightClass="h-80" />
              ) : correlation && correlation.channels.length > 0 ? (
                <CorrelationHeatmapGrid
                  correlation={correlation}
                  corrThreshold={corrThreshold}
                  selectedPair={selectedPair}
                  edaStats={eda?.channel_stats}
                  onSelectPair={setSelectedPair}
                />
              ) : (
                <p className="text-[12px] text-[var(--text-muted)]">Correlation matrix unavailable.</p>
              )}
            </PanelCard>
          </div>

          <div className="lg:col-span-4">
            <PanelCard title="Pair Inspector & Method Guard" subtitle="Descriptive sensor-space coupling">
              {selectedPair ? (
                <div className="space-y-3 text-[12px]">
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3">
                    <span className="text-[var(--text-muted)]">Selected Channel Pair</span>
                    <p className="font-mono-tech mt-1 text-[14px] font-semibold text-[var(--text-primary)]">
                      {selectedPair.channel_a} ↔ {selectedPair.channel_b}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3">
                      <span className="text-[var(--text-muted)]">Coefficient ({selectedPair.method})</span>
                      <p className="font-mono-tech mt-1 text-[16px] font-semibold text-[var(--status-error)]">
                        {fmtNum(selectedPair.coefficient, 4)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3">
                      <span className="text-[var(--text-muted)]">Valid Samples</span>
                      <p className="font-mono-tech mt-1 text-[16px] font-semibold text-[var(--text-primary)]">
                        {selectedPair.n_valid}
                      </p>
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3 text-[11px] text-[var(--text-secondary)]">
                    <p className="font-semibold text-[var(--text-primary)]">Status: {selectedPair.status}</p>
                    <p className="mt-1">{correlation?.p_value_policy}</p>
                    <p className="mt-1 text-[var(--status-warning)]">{correlation?.caveat}</p>
                  </div>
                </div>
              ) : (
                <p className="text-[12px] text-[var(--text-muted)]">Select any heatmap cell to inspect pair metrics.</p>
              )}
            </PanelCard>
          </div>
        </div>
      )}

      {activeTab === 'tests' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <PanelCard
              title="Participant-Level Hypothesis & ANOVA"
              subtitle="Unit of inference fixed strictly at participant_id (no pseudoreplication)."
              rightSlot={
                <InfoTooltip
                  label="About NOT_ESTIMABLE guardrail"
                  content="Single or unlabeled recordings cannot support between-condition inference without pseudoreplication and return NOT_ESTIMABLE honestly."
                />
              }
            >
              <div className="space-y-3 text-[12px]">
                <div>
                  <label htmlFor="stat-design" className="block font-medium text-[var(--text-secondary)]">
                    Statistical Test / ANOVA Design
                  </label>
                  <select
                    id="stat-design"
                    value={testDesign}
                    onChange={(e) => setTestDesign(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[var(--text-primary)]"
                  >
                    <option value="welch_t">Welch Two-Sample t-test</option>
                    <option value="paired_t">Paired-Samples t-test</option>
                    <option value="mann_whitney">Mann-Whitney U Test</option>
                    <option value="wilcoxon">Wilcoxon Signed-Rank Test</option>
                    <option value="one_sample_t">One-Sample t-test (vs Ref)</option>
                    <option value="one_way_anova">One-Way ANOVA + Tukey HSD</option>
                    <option value="welch_anova">Welch One-Way ANOVA</option>
                    <option value="rm_anova">Repeated-Measures ANOVA</option>
                    <option value="mixed_lm">Mixed Linear Model (Random Intercept)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="stat-feature" className="block font-medium text-[var(--text-secondary)]">
                    Target Feature Column (Parquet)
                  </label>
                  <select
                    id="stat-feature"
                    value={featureName}
                    onChange={(e) => setFeatureName(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[var(--text-primary)]"
                  >
                    <option value="rms_uv">rms_uv (RMS Amplitude)</option>
                    <option value="alpha_abs_uv2">alpha_abs_uv2 (Alpha Band Power)</option>
                    <option value="beta_abs_uv2">beta_abs_uv2 (Beta Band Power)</option>
                    <option value="theta_beta_ratio">theta_beta_ratio</option>
                    <option value="frontal_alpha_asymmetry">frontal_alpha_asymmetry (FAA)</option>
                    <option value="hjorth_activity">hjorth_activity</option>
                    <option value="spectral_entropy">spectral_entropy</option>
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="stat-corr" className="block font-medium text-[var(--text-secondary)]">
                      Multiplicity
                    </label>
                    <select
                      id="stat-corr"
                      value={correctionMethod}
                      onChange={(e) => setCorrectionMethod(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2 text-[var(--text-primary)]"
                    >
                      <option value="fdr_bh">FDR (BH)</option>
                      <option value="holm">Holm</option>
                      <option value="bonferroni">Bonferroni</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="stat-alpha" className="block font-medium text-[var(--text-secondary)]">
                      Alpha
                    </label>
                    <input
                      id="stat-alpha"
                      value={alphaVal}
                      aria-invalid={alphaInvalid}
                      aria-describedby={alphaInvalid ? 'stat-alpha-err' : undefined}
                      onChange={(e) => setAlphaVal(e.target.value)}
                      className={`font-mono-tech mt-1 h-10 w-full rounded-lg border px-2 text-[var(--text-primary)] ${
                        alphaInvalid ? 'border-[var(--status-error)] bg-[var(--status-error-bg)]' : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)]'
                      }`}
                    />
                  </div>
                  <div>
                    <label htmlFor="stat-ref" className="block font-medium text-[var(--text-secondary)]">
                      Ref Mean
                    </label>
                    <input
                      id="stat-ref"
                      value={refMeanVal}
                      aria-invalid={refMeanInvalid}
                      onChange={(e) => setRefMeanVal(e.target.value)}
                      className={`font-mono-tech mt-1 h-10 w-full rounded-lg border px-2 text-[var(--text-primary)] ${
                        refMeanInvalid ? 'border-[var(--status-error)] bg-[var(--status-error-bg)]' : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)]'
                      }`}
                    />
                  </div>
                </div>
                {alphaInvalid && (
                  <p id="stat-alpha-err" className="text-[11px] text-[var(--status-error)]">
                    Alpha must be strictly between 0 and 1 (e.g. 0.05).
                  </p>
                )}

                <ActionButton
                  variant="primary"
                  loading={jobBusy && activeJobKind === 'test'}
                  loadingLabel="Running Statistical Test..."
                  onClick={() => { void handleRunStatisticalTest(); }}
                  disabled={jobBusy || alphaInvalid || refMeanInvalid}
                  className="w-full"
                >
                  Run Statistical Test
                </ActionButton>
              </div>
            </PanelCard>
          </div>

          <div className="lg:col-span-7">
            <PanelCard title="Statistical Inference & Assumption Report" subtitle="Verified SciPy / statsmodels outputs">
              {jobBusy && activeJobKind === 'test' ? (
                <TableSkeleton rows={4} />
              ) : testResult ? (
                <div className="space-y-3 text-[12px]">
                  <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3">
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">{testResult.test_name}</p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {testResult.hypothesis ?? testResult.reason ?? ''}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                        testResult.status === 'ESTIMATED'
                          ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                          : 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                      }`}
                    >
                      {testResult.status}
                    </span>
                  </div>

                  {testResult.status === 'ESTIMATED' ? (
                    <>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-2.5">
                          <span className="text-[11px] text-[var(--text-muted)]">Statistic</span>
                          <p className="font-mono-tech text-[var(--text-primary)]">{fmtNum(testResult.statistic, 4)}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-2.5">
                          <span className="text-[11px] text-[var(--text-muted)]">p (raw / adj)</span>
                          <p className="font-mono-tech text-[var(--status-success)]">
                            {fmtNum(testResult.p_raw, 4)} / {fmtNum(testResult.p_adjusted, 4)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-2.5">
                          <span className="text-[11px] text-[var(--text-muted)]">{testResult.effect_size?.name ?? 'Effect'}</span>
                          <p className="font-mono-tech text-[var(--status-error)]">
                            {fmtNum(testResult.effect_size?.value, 4)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-2.5">
                          <span className="text-[11px] text-[var(--text-muted)]">95% CI</span>
                          <p className="font-mono-tech text-[var(--text-primary)]">
                            [{fmtNum(testResult.ci_low, 3)}, {fmtNum(testResult.ci_high, 3)}]
                          </p>
                        </div>
                      </div>

                      {testResult.posthoc.length > 0 && (
                        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3">
                          <p className="mb-2 font-semibold text-[var(--text-primary)]">Post-Hoc Pairwise Comparisons</p>
                          <table className="w-full text-left text-[11px]">
                            <thead className="border-b border-[var(--border-default)] text-[var(--text-muted)]">
                              <tr>
                                <th className="py-1">Comparison</th>
                                <th className="py-1">p_adjusted</th>
                                <th className="py-1">Reject H0</th>
                              </tr>
                            </thead>
                            <tbody>
                              {testResult.posthoc.map((ph, i) => (
                                <tr key={i} className="border-b border-[var(--border-default)]/40">
                                  <td className="font-mono-tech py-1 text-[var(--text-primary)]">
                                    {ph.group_a} vs {ph.group_b}
                                  </td>
                                  <td className="font-mono-tech py-1 text-[var(--text-secondary)]">{fmtNum(ph.p_adjusted, 4)}</td>
                                  <td className="py-1 text-[var(--status-success)]">{ph.reject ? 'Yes' : 'No'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  ) : (
                    <QCNotice
                      tone="warning"
                      title="Inference Guardrail Triggered (NOT_ESTIMABLE)"
                      detail={
                        testResult.reason ??
                        'Assign multi-subject condition labels in Datasets & Labels and extract features before inferential testing.'
                      }
                      actionLabel="Go to Datasets & Labels"
                      onAction={() => props.onNavigate('datasets')}
                    />
                  )}
                </div>
              ) : (
                <p className="text-[12px] text-[var(--text-muted)]">
                  Select a statistical design and click Run Statistical Test. Single unlabeled files are guarded against pseudoreplication.
                </p>
              )}
            </PanelCard>
          </div>
        </div>
      )}

      {activeTab === 'export' && (
        <PanelCard
          title="Export Reproducible Statistical Report Bundle"
          subtitle="Exports CSV, multi-sheet Excel (XLSX), printable PDF, and standalone offline HTML with SHA-256 provenance."
          rightSlot={
            <ActionButton
              variant="primary"
              size="sm"
              loading={exporting}
              loadingLabel="Generating..."
              onClick={() => { void handleExportReport(); }}
              disabled={(!eda && !testResult) || exporting}
              disabledReason={!eda && !testResult ? 'Run EDA or statistical test first.' : undefined}
            >
              Generate CSV / XLSX / PDF / HTML
            </ActionButton>
          }
        >
          {exportResult ? (
            <ExportArtifactPanel
              title="Statistics Report Bundle"
              paths={[
                { label: 'Descriptive CSV', path: exportResult.csv_path },
                { label: 'Multi-Sheet Workbook (XLSX)', path: exportResult.xlsx_path },
                { label: 'Research Summary Report (PDF)', path: exportResult.pdf_path },
                { label: 'Standalone Offline Report (HTML)', path: exportResult.html_path },
              ]}
            />
          ) : (
            <p className="text-[12px] text-[var(--text-muted)]">
              Click Export Report to write verified statistical bundles under reports/ with SHA-256 provenance checksums.
            </p>
          )}
        </PanelCard>
      )}
    </div>
  );
}
