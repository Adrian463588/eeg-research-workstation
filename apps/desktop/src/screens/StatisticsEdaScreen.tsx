import { useEffect, useMemo, useState } from 'react';
import {
  RESEARCH_DISCLAIMER,
} from '../data/fixtures';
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
import {
  EmptyState,
  MetricCard,
  PanelCard,
  QCNotice,
  SessionHeader,
} from '../components/WorkstationPrimitives';
import type {
  ChannelEdaStat,
  ChannelPairCorr,
  CorrelationOutcome,
  EdaOutcome,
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
  if (coeff === null || !Number.isFinite(coeff)) return '#111216';
  const clamped = Math.max(-1, Math.min(1, coeff));
  const alpha = Math.min(0.95, 0.14 + Math.abs(clamped) * 0.81);
  if (clamped >= 0) return `rgba(229, 72, 77, ${alpha.toFixed(2)})`;
  return `rgba(74, 144, 217, ${alpha.toFixed(2)})`;
}

export function StatisticsEdaScreen(props: {
  session: RecordingSession | null;
  studySubjects: StudySubjectRow[];
  onNavigate: (route: RouteId) => void;
}) {
  const [activeTab, setActiveTab] = useState<StatisticsTab>('overview');
  const [corrMethod, setCorrMethod] = useState<'pearson' | 'spearman'>('pearson');
  const [windowStartS, setWindowStartS] = useState('0');
  const [windowEndS, setWindowEndS] = useState('');
  const [excludeBads, setExcludeBads] = useState(true);
  const [corrThreshold, setCorrThreshold] = useState(0.0);

  const [eda, setEda] = useState<EdaOutcome | null>(null);
  const [correlation, setCorrelation] = useState<CorrelationOutcome | null>(null);
  const [testResult, setTestResult] = useState<StatisticalTestOutcome | null>(null);
  const [runId, setRunId] = useState<string>('');
  const [savedRuns, setSavedRuns] = useState<StatisticsRunSummaryDto[]>([]);
  const [exportResult, setExportResult] = useState<StatsReportExportOutcome | null>(null);

  const [selectedChannel, setSelectedChannel] = useState<string>('');
  const [selectedPair, setSelectedPair] = useState<ChannelPairCorr | null>(null);
  const [channelQuery, setChannelQuery] = useState('');

  const [testDesign, setTestDesign] = useState('welch_t');
  const [featureName, setFeatureName] = useState('rms_uv');
  const [correctionMethod, setCorrectionMethod] = useState('fdr_bh');
  const [alphaVal, setAlphaVal] = useState('0.05');
  const [refMeanVal, setRefMeanVal] = useState('0');

  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [progressStage, setProgressStage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [lastAutoRecId, setLastAutoRecId] = useState('');

  const badChannelNames = useMemo(
    () => (props.session && excludeBads ? props.session.channels.filter((c) => c.isBad).map((c) => c.name) : []),
    [props.session, excludeBads],
  );

  async function refreshHistory() {
    if (!isTauriRuntime()) return;
    try {
      const list = await listStatisticsRuns();
      setSavedRuns(list);
    } catch {
      // Ignore empty DB during standalone test setup
    }
  }

  async function handleRunEdaCorrelation(targetRec?: RecordingSession | null) {
    const active = targetRec ?? props.session;
    if (!active || activeJobId) return;
    setErrorMsg('');
    setNoticeMsg('');
    setExportResult(null);
    setProgressPct(0);
    setProgressStage('Scheduling EDA & correlation job...');

    const startNum = Number(windowStartS);
    const endNum = windowEndS.trim() ? Number(windowEndS) : undefined;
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
      const tracker = trackJobProgress(accepted.job_id, (pct, stepLabel) => {
        setProgressPct(pct);
        setProgressStage(stepLabel);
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
        setNoticeMsg(
          `Computed EDA (${nextEda.n_channels} ch) and ${nextCorr.method} correlation (${nextCorr.n_pairs} pairs).`,
        );
        void refreshHistory();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('cancel')) {
        setNoticeMsg('EDA / Correlation job canceled safely.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setActiveJobId(null);
    }
  }

  useEffect(() => {
    void refreshHistory();
  }, []);

  useEffect(() => {
    if (
      props.session &&
      isTauriRuntime() &&
      lastAutoRecId !== props.session.recordingId &&
      !activeJobId
    ) {
      setLastAutoRecId(props.session.recordingId);
      setTestResult(null);
      void handleRunEdaCorrelation(props.session);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.session?.recordingId]);

  async function handleRunStatisticalTest() {
    if (!props.session || activeJobId) return;
    setErrorMsg('');
    setNoticeMsg('');
    setProgressPct(0);
    setProgressStage('Running participant-level statistical test...');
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
        alpha: Number(alphaVal) || 0.05,
      });
      setActiveJobId(accepted.job_id);
      const tracker = trackJobProgress(accepted.job_id, (pct, stepLabel) => {
        setProgressPct(pct);
        setProgressStage(stepLabel);
      });
      const outcome = await tracker.promise;
      const res = outcome.result as Record<string, unknown> | null;
      if (res?.test_result) {
        setRunId(String(res.run_id ?? runId));
        setTestResult(res.test_result as StatisticalTestOutcome);
        setNoticeMsg(`Statistical analysis completed with status ${(res.test_result as StatisticalTestOutcome).status}.`);
        void refreshHistory();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('cancel')) {
        setNoticeMsg('Statistical test canceled safely.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setActiveJobId(null);
    }
  }

  async function handleExportReport() {
    if (!props.session || (!eda && !testResult)) return;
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
      setNoticeMsg(`Exported CSV, XLSX, PDF, and HTML statistics report bundle.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleLoadSavedRun(id: string) {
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
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleCancel() {
    if (!activeJobId) return;
    await cancelJob(activeJobId);
  }

  const filteredStats = useMemo(() => {
    const rows = eda?.channel_stats ?? [];
    const q = channelQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.channel.toLowerCase().includes(q));
  }, [eda, channelQuery]);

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
            ? [{ label: 'Cancel Job', onClick: () => { void handleCancel(); } }]
            : [{ label: 'Export Report', onClick: () => { void handleExportReport(); }, disabled: !eda && !testResult }]),
        ]}
        primaryAction={{
          label: activeJobId ? 'Running...' : 'Run EDA & Correlation',
          onClick: () => { void handleRunEdaCorrelation(); },
          disabled: Boolean(activeJobId),
        }}
      />

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-[#30333C] bg-[#17191E] px-4 py-2.5 text-[11px] text-[#A5A8B1]">
          <span className="font-semibold text-[#F5F5F6]">Terminology Guard: </span>
          {eda?.terminology_note ??
            'EDA refers strictly to Exploratory Data Analysis across EEG signals and extracted features, NOT Electrodermal Activity.'}
        </div>
        <div className="rounded-xl border border-[#E0AF5A]/30 bg-[#2E2618]/50 px-4 py-2.5 text-[11px] text-[#E0AF5A]">
          <span className="font-semibold">{RESEARCH_DISCLAIMER}</span> —{' '}
          {correlation?.caveat ??
            'Sensor-space EEG correlation is descriptive only and does not establish causal neural connectivity.'}
        </div>
      </div>

      {activeJobId && (
        <div role="status" className="rounded-xl border border-[#E5484D]/40 bg-[#302024]/50 p-3 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="font-medium text-[#F5F5F6]">{progressStage || 'Processing statistics job...'}</span>
            <span className="font-mono-tech text-[#F36C70]">{progressPct}%</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#0B0C0F]">
            <div className="h-full bg-[#E5484D] transition-all" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      )}

      {errorMsg && <QCNotice tone="error" title="Statistics Worker Error" detail={errorMsg} />}
      {noticeMsg && <QCNotice tone="success" title="Statistics Updated" detail={noticeMsg} />}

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
          sublabel={correlation ? `${correlation.method} · sample p-values suppressed` : 'Run correlation'}
        />
        <MetricCard
          label="Effective N (Subjects)"
          value={testResult ? String(testResult.effective_n) : String(distinctParticipants || 1)}
          unit="subj"
          sublabel={
            testResult
              ? `Raw rows: ${testResult.raw_observation_count} · Zero pseudoreplication`
              : 'Unit of inference: participant_id'
          }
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#30333C] bg-[#17191E] p-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'descriptives', label: 'Descriptive EDA' },
            { id: 'correlation', label: 'Correlation Matrix' },
            { id: 'tests', label: 'Statistical Tests' },
            { id: 'export', label: 'Export & Report' },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as StatisticsTab)}
                className={`min-h-9 rounded-lg px-3 text-[12px] font-medium transition ${
                  active
                    ? 'bg-[#E5484D] text-white'
                    : 'border border-[#30333C] bg-[#202229] text-[#A5A8B1] hover:text-[#F5F5F6]'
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
            className="h-9 rounded-lg border border-[#30333C] bg-[#202229] px-2.5 text-[#F5F5F6]"
          >
            <option value="pearson">Pearson r</option>
            <option value="spearman">Spearman rho</option>
          </select>
          <input
            aria-label="Window start seconds"
            value={windowStartS}
            onChange={(e) => setWindowStartS(e.target.value)}
            placeholder="Start s"
            className="font-mono-tech h-9 w-20 rounded-lg border border-[#30333C] bg-[#202229] px-2 text-[#F5F5F6]"
          />
          <input
            aria-label="Window end seconds"
            value={windowEndS}
            onChange={(e) => setWindowEndS(e.target.value)}
            placeholder="End s"
            className="font-mono-tech h-9 w-20 rounded-lg border border-[#30333C] bg-[#202229] px-2 text-[#F5F5F6]"
          />
          <label className="flex items-center gap-1.5 text-[#A5A8B1]">
            <input
              type="checkbox"
              checked={excludeBads}
              onChange={(e) => setExcludeBads(e.target.checked)}
              className="accent-[#E5484D]"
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
              {rankedPairs.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[12px]">
                    <thead className="border-b border-[#30333C] text-[11px] text-[#80848E]">
                      <tr>
                        <th className="py-2 pr-3">Channel Pair</th>
                        <th className="py-2 pr-3">Coefficient</th>
                        <th className="py-2 pr-3">Valid Samples</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rankedPairs.slice(0, 12).map((p) => (
                        <tr
                          key={`${p.channel_a}-${p.channel_b}`}
                          onClick={() => {
                            setSelectedPair(p);
                            setActiveTab('correlation');
                          }}
                          className="cursor-pointer border-b border-[#30333C]/40 hover:bg-[#202229]"
                        >
                          <td className="font-mono-tech py-2 pr-3 text-[#F5F5F6]">
                            {p.channel_a} ↔ {p.channel_b}
                          </td>
                          <td className="font-mono-tech py-2 pr-3 font-semibold text-[#F36C70]">
                            {fmtNum(p.coefficient, 4)}
                          </td>
                          <td className="font-mono-tech py-2 pr-3 text-[#A5A8B1]">{p.n_valid}</td>
                          <td className="py-2 text-[#45B692]">{p.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-[12px] text-[#80848E]">No correlation pairs loaded yet.</p>
              )}
            </PanelCard>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <PanelCard title="Saved Statistics Runs (SQLite)" subtitle="Reload prior reproducible analysis bundles">
              {savedRuns.length > 0 ? (
                <div className="max-h-56 space-y-2 overflow-y-auto">
                  {savedRuns.slice(0, 8).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => { void handleLoadSavedRun(r.id); }}
                      className="flex w-full items-center justify-between rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2 text-left text-[12px] hover:border-[#E5484D]"
                    >
                      <div className="min-w-0">
                        <p className="font-mono-tech truncate text-[#F5F5F6]">{r.id}</p>
                        <p className="text-[11px] text-[#80848E]">
                          {r.method} · {r.feature_name}
                        </p>
                      </div>
                      <span className="rounded bg-[#17191E] px-2 py-0.5 text-[10px] text-[#45B692]">
                        {r.result_status}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[12px] text-[#80848E]">No persisted statistics runs yet.</p>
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
              rightSlot={
                <input
                  aria-label="Filter channels"
                  value={channelQuery}
                  onChange={(e) => setChannelQuery(e.target.value)}
                  placeholder="Filter channel..."
                  className="h-8 rounded-lg border border-[#30333C] bg-[#202229] px-2.5 text-[12px] text-[#F5F5F6]"
                />
              }
            >
              <div className="max-h-[420px] overflow-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 border-b border-[#30333C] bg-[#17191E] text-[#80848E]">
                    <tr>
                      <th className="py-2 pr-2">Channel</th>
                      <th className="py-2 pr-2">Mean</th>
                      <th className="py-2 pr-2">SD</th>
                      <th className="py-2 pr-2">Median</th>
                      <th className="py-2 pr-2">IQR</th>
                      <th className="py-2 pr-2">Min / Max</th>
                      <th className="py-2">Missing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStats.map((row) => {
                      const active = activeChannelStat?.channel === row.channel;
                      return (
                        <tr
                          key={row.channel}
                          onClick={() => setSelectedChannel(row.channel)}
                          className={`cursor-pointer border-b border-[#30333C]/40 ${
                            active ? 'bg-[#302024]' : 'hover:bg-[#202229]'
                          }`}
                        >
                          <td className="font-mono-tech py-1.5 pr-2 font-medium text-[#F5F5F6]">
                            {row.channel}
                          </td>
                          <td className="font-mono-tech py-1.5 pr-2 text-[#A5A8B1]">{fmtNum(row.mean, 2)}</td>
                          <td className="font-mono-tech py-1.5 pr-2 text-[#A5A8B1]">{fmtNum(row.sd, 2)}</td>
                          <td className="font-mono-tech py-1.5 pr-2 text-[#A5A8B1]">{fmtNum(row.median, 2)}</td>
                          <td className="font-mono-tech py-1.5 pr-2 text-[#A5A8B1]">{fmtNum(row.iqr, 2)}</td>
                          <td className="font-mono-tech py-1.5 pr-2 text-[#A5A8B1]">
                            {fmtNum(row.min, 1)} / {fmtNum(row.max, 1)}
                          </td>
                          <td className="font-mono-tech py-1.5 text-[#45B692]">
                            {row.missing_count} ({fmtNum(row.missing_pct, 1)}%)
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </PanelCard>
          </div>

          <div className="lg:col-span-5">
            <PanelCard
              title={activeChannelStat ? `Distribution: ${activeChannelStat.channel}` : 'Channel Distribution'}
              subtitle="Sample amplitude histogram & Tukey boxplot quartiles (µV)"
            >
              {activeChannelStat ? (
                <div className="space-y-4">
                  <svg viewBox="0 0 360 150" className="h-40 w-full rounded-lg border border-[#30333C] bg-[#0B0C0F] p-2">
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
                            fill="#E5484D"
                            fillOpacity={0.85}
                          />
                        );
                      });
                    })()}
                  </svg>

                  <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#30333C] bg-[#202229] p-3 text-[11px]">
                    <div>
                      <span className="text-[#80848E]">Q1 (25%)</span>
                      <p className="font-mono-tech text-[#F5F5F6]">{fmtNum(activeChannelStat.q1, 3)} µV</p>
                    </div>
                    <div>
                      <span className="text-[#80848E]">Median</span>
                      <p className="font-mono-tech text-[#45B692]">{fmtNum(activeChannelStat.median, 3)} µV</p>
                    </div>
                    <div>
                      <span className="text-[#80848E]">Q3 (75%)</span>
                      <p className="font-mono-tech text-[#F5F5F6]">{fmtNum(activeChannelStat.q3, 3)} µV</p>
                    </div>
                  </div>

                  {eda?.feature_summary && (
                    <div className="rounded-lg border border-[#30333C] bg-[#202229] p-3 text-[11px]">
                      <p className="mb-2 font-semibold text-[#F5F5F6]">Extracted Feature EDA Summary</p>
                      <div className="max-h-36 space-y-1 overflow-y-auto">
                        {Object.entries(eda.feature_summary).map(([col, vals]) => (
                          <div key={col} className="flex justify-between font-mono-tech">
                            <span className="text-[#A5A8B1]">{col}</span>
                            <span className="text-[#F5F5F6]">
                              mean={fmtNum(vals.mean, 3)} · sd={fmtNum(vals.sd, 3)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[12px] text-[#80848E]">Select a channel row to inspect its distribution.</p>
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
                <label className="flex items-center gap-2 text-[11px] text-[#A5A8B1]">
                  <span>Min |r|:</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max="1"
                    value={corrThreshold}
                    onChange={(e) => setCorrThreshold(Number(e.target.value) || 0)}
                    className="font-mono-tech h-8 w-16 rounded border border-[#30333C] bg-[#202229] px-2 text-[#F5F5F6]"
                  />
                </label>
              }
            >
              {correlation && correlation.channels.length > 0 ? (
                <div className="overflow-auto">
                  <div
                    className="inline-grid gap-[1px] rounded-lg border border-[#30333C] bg-[#0B0C0F] p-2"
                    style={{
                      gridTemplateColumns: `80px repeat(${correlation.channels.length}, minmax(16px, 22px))`,
                    }}
                  >
                    <div />
                    {correlation.channels.map((ch) => (
                      <div
                        key={`hdr-${ch}`}
                        title={ch}
                        className="truncate text-center font-mono-tech text-[9px] text-[#80848E]"
                      >
                        {ch.replace('-A1', '').replace('-A2', '').slice(0, 4)}
                      </div>
                    ))}
                    {correlation.channels.map((rowCh, rIdx) => (
                      <div key={`row-${rowCh}`} className="contents">
                        <div
                          title={rowCh}
                          className="truncate pr-1.5 text-right font-mono-tech text-[10px] text-[#A5A8B1]"
                        >
                          {rowCh}
                        </div>
                        {correlation.channels.map((colCh, cIdx) => {
                          const val = correlation.matrix[rIdx]?.[cIdx] ?? null;
                          const muted = val !== null && rIdx !== cIdx && Math.abs(val) < corrThreshold;
                          return (
                            <button
                              key={`cell-${rIdx}-${cIdx}`}
                              type="button"
                              title={`${rowCh} vs ${colCh}: ${val !== null ? val.toFixed(4) : 'Unavailable'}`}
                              onClick={() => {
                                const pair = correlation.pairs.find(
                                  (p) => (p.channel_a === rowCh && p.channel_b === colCh)
                                    || (p.channel_a === colCh && p.channel_b === rowCh),
                                );
                                setSelectedPair(pair ?? {
                                  channel_a: rowCh,
                                  channel_b: colCh,
                                  coefficient: val,
                                  n_valid: val === null ? 0 : eda?.channel_stats[rIdx]?.n_valid ?? 0,
                                  method: correlation.method,
                                  status: val === null ? 'unavailable' : 'ok',
                                });
                              }}
                              style={{
                                backgroundColor: muted ? '#17191E' : corrHeatColor(val),
                              }}
                              className="h-4 w-full rounded-[2px] border border-transparent hover:border-white"
                            />
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-[12px] text-[#80848E]">Correlation matrix unavailable.</p>
              )}
            </PanelCard>
          </div>

          <div className="lg:col-span-4">
            <PanelCard title="Pair Inspector & Method Guard" subtitle="Descriptive sensor-space coupling">
              {selectedPair ? (
                <div className="space-y-3 text-[12px]">
                  <div className="rounded-lg border border-[#30333C] bg-[#202229] p-3">
                    <span className="text-[#80848E]">Selected Channel Pair</span>
                    <p className="font-mono-tech mt-1 text-[14px] font-semibold text-[#F5F5F6]">
                      {selectedPair.channel_a} ↔ {selectedPair.channel_b}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-[#30333C] bg-[#202229] p-3">
                      <span className="text-[#80848E]">Coefficient ({selectedPair.method})</span>
                      <p className="font-mono-tech mt-1 text-[16px] font-semibold text-[#F36C70]">
                        {fmtNum(selectedPair.coefficient, 4)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#30333C] bg-[#202229] p-3">
                      <span className="text-[#80848E]">Valid Samples</span>
                      <p className="font-mono-tech mt-1 text-[16px] font-semibold text-[#F5F5F6]">
                        {selectedPair.n_valid}
                      </p>
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#30333C] bg-[#202229] p-3 text-[11px] text-[#A5A8B1]">
                    <p className="font-semibold text-[#F5F5F6]">Status: {selectedPair.status}</p>
                    <p className="mt-1">{correlation?.p_value_policy}</p>
                    <p className="mt-1 text-[#E0AF5A]">{correlation?.caveat}</p>
                  </div>
                </div>
              ) : (
                <p className="text-[12px] text-[#80848E]">Select any heatmap cell to inspect pair metrics.</p>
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
            >
              <div className="space-y-3 text-[12px]">
                <div>
                  <label htmlFor="stat-design" className="block font-medium text-[#A5A8B1]">
                    Statistical Test / ANOVA Design
                  </label>
                  <select
                    id="stat-design"
                    value={testDesign}
                    onChange={(e) => setTestDesign(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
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
                  <label htmlFor="stat-feature" className="block font-medium text-[#A5A8B1]">
                    Target Feature Column (Parquet)
                  </label>
                  <select
                    id="stat-feature"
                    value={featureName}
                    onChange={(e) => setFeatureName(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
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
                    <label htmlFor="stat-corr" className="block font-medium text-[#A5A8B1]">
                      Multiplicity
                    </label>
                    <select
                      id="stat-corr"
                      value={correctionMethod}
                      onChange={(e) => setCorrectionMethod(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-2 text-[#F5F5F6]"
                    >
                      <option value="fdr_bh">FDR (BH)</option>
                      <option value="holm">Holm</option>
                      <option value="bonferroni">Bonferroni</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="stat-alpha" className="block font-medium text-[#A5A8B1]">
                      Alpha
                    </label>
                    <input
                      id="stat-alpha"
                      value={alphaVal}
                      onChange={(e) => setAlphaVal(e.target.value)}
                      className="font-mono-tech mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-2 text-[#F5F5F6]"
                    />
                  </div>
                  <div>
                    <label htmlFor="stat-ref" className="block font-medium text-[#A5A8B1]">
                      Ref Mean
                    </label>
                    <input
                      id="stat-ref"
                      value={refMeanVal}
                      onChange={(e) => setRefMeanVal(e.target.value)}
                      className="font-mono-tech mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-2 text-[#F5F5F6]"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => { void handleRunStatisticalTest(); }}
                  disabled={Boolean(activeJobId)}
                  className="min-h-10 w-full rounded-lg bg-[#E5484D] px-4 text-[13px] font-semibold text-white hover:bg-[#F25F63] disabled:opacity-50"
                >
                  Run Statistical Test
                </button>
              </div>
            </PanelCard>
          </div>

          <div className="lg:col-span-7">
            <PanelCard title="Statistical Inference & Assumption Report" subtitle="Verified SciPy / statsmodels outputs">
              {testResult ? (
                <div className="space-y-3 text-[12px]">
                  <div className="flex items-center justify-between rounded-lg border border-[#30333C] bg-[#202229] p-3">
                    <div>
                      <p className="font-semibold text-[#F5F5F6]">{testResult.test_name}</p>
                      <p className="text-[11px] text-[#A5A8B1]">
                        {testResult.hypothesis ?? testResult.reason ?? ''}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                        testResult.status === 'ESTIMATED'
                          ? 'bg-[#182B26] text-[#45B692]'
                          : 'bg-[#2E2618] text-[#E0AF5A]'
                      }`}
                    >
                      {testResult.status}
                    </span>
                  </div>

                  {testResult.status === 'ESTIMATED' ? (
                    <>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <div className="rounded-lg border border-[#30333C] bg-[#202229] p-2.5">
                          <span className="text-[11px] text-[#80848E]">Statistic</span>
                          <p className="font-mono-tech text-[#F5F5F6]">{fmtNum(testResult.statistic, 4)}</p>
                        </div>
                        <div className="rounded-lg border border-[#30333C] bg-[#202229] p-2.5">
                          <span className="text-[11px] text-[#80848E]">p (raw / adj)</span>
                          <p className="font-mono-tech text-[#45B692]">
                            {fmtNum(testResult.p_raw, 4)} / {fmtNum(testResult.p_adjusted, 4)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-[#30333C] bg-[#202229] p-2.5">
                          <span className="text-[11px] text-[#80848E]">{testResult.effect_size?.name ?? 'Effect'}</span>
                          <p className="font-mono-tech text-[#F36C70]">
                            {fmtNum(testResult.effect_size?.value, 4)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-[#30333C] bg-[#202229] p-2.5">
                          <span className="text-[11px] text-[#80848E]">95% CI</span>
                          <p className="font-mono-tech text-[#F5F5F6]">
                            [{fmtNum(testResult.ci_low, 3)}, {fmtNum(testResult.ci_high, 3)}]
                          </p>
                        </div>
                      </div>

                      {testResult.posthoc.length > 0 && (
                        <div className="rounded-lg border border-[#30333C] bg-[#202229] p-3">
                          <p className="mb-2 font-semibold text-[#F5F5F6]">Post-Hoc Pairwise Comparisons</p>
                          <table className="w-full text-left text-[11px]">
                            <thead className="border-b border-[#30333C] text-[#80848E]">
                              <tr>
                                <th className="py-1">Comparison</th>
                                <th className="py-1">p_adjusted</th>
                                <th className="py-1">Reject H0</th>
                              </tr>
                            </thead>
                            <tbody>
                              {testResult.posthoc.map((ph, i) => (
                                <tr key={i} className="border-b border-[#30333C]/40">
                                  <td className="font-mono-tech py-1 text-[#F5F5F6]">
                                    {ph.group_a} vs {ph.group_b}
                                  </td>
                                  <td className="font-mono-tech py-1 text-[#A5A8B1]">{fmtNum(ph.p_adjusted, 4)}</td>
                                  <td className="py-1 text-[#45B692]">{ph.reject ? 'Yes' : 'No'}</td>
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
                    />
                  )}
                </div>
              ) : (
                <p className="text-[12px] text-[#80848E]">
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
            <button
              type="button"
              onClick={() => { void handleExportReport(); }}
              disabled={!eda && !testResult}
              className="min-h-9 rounded-lg bg-[#E5484D] px-4 text-[12px] font-semibold text-white hover:bg-[#F25F63] disabled:opacity-50"
            >
              Generate CSV / XLSX / PDF / HTML
            </button>
          }
        >
          {exportResult ? (
            <div className="grid grid-cols-1 gap-3 text-[12px] sm:grid-cols-2">
              {[
                { label: 'Descriptive CSV', path: exportResult.csv_path },
                { label: 'Multi-Sheet Workbook (XLSX)', path: exportResult.xlsx_path },
                { label: 'Research Summary Report (PDF)', path: exportResult.pdf_path },
                { label: 'Standalone Offline Report (HTML)', path: exportResult.html_path },
              ].map((item) => (
                <div key={item.label} className="rounded-lg border border-[#30333C] bg-[#202229] p-3">
                  <span className="text-[11px] text-[#80848E]">{item.label}</span>
                  <p className="font-mono-tech mt-1 break-all text-[#45B692]">{item.path}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[12px] text-[#80848E]">
              Click Export Report to write verified statistical bundles under reports/ and record SHA-256 checksums in SQLite.
            </p>
          )}
        </PanelCard>
      )}
    </div>
  );
}
