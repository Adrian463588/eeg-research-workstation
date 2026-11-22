import { useRef, useState, type ReactNode } from 'react';
import { History } from 'lucide-react';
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
import { JobProgress, PanelCard, QCNotice, SessionHeader } from '../components/WorkstationPrimitives';
import { cancelJob, invokeBackend, isTauriRuntime, trackJobProgress } from '../lib/ipc';
import type { ReportJobStateFn } from '../lib/workspaceCache';
import type {
  DatasetSnapshotOutcome,
  JobAccepted,
  OperationStatus,
  RecentStudyItem,
  WaveformWindowPayload,
  WelchPsdPayload,
} from '../types/eeg';
import { TimelineWorkbench } from './TimelineWorkbench';

type Row = Record<string, unknown>;
type Recording = {
  recording_id: string; participant_id: string; session_id: string; channels: string[];
  retained_epochs: number; rejected_epochs: number; retained_s: number; bad_channels: string[];
  qc_passed: boolean; review: string; alternate_count: number;
  timeline_review?: number | null;
  study_group?: string | null; visit?: string | null; approved_intervals?: number;
};
type Workspace = {
  workspace: string; batch_id: string; counts: Record<string, number>; recordings: Recording[];
  conditions: string[]; features: string[]; channels: string[]; failed_or_skipped: string[];
  mapped_recordings: number; runs: string[]; availability: Record<string, string>;
};
type Metadata = {
  columns: string[]; missing_columns: string[]; matched: number; error_count: number;
  errors: { row: number; reason: string }[]; unmatched_recordings: string[]; token: string; rows: Row[];
};
type QC = {
  reference: string; passband: number[]; ica: string | number[];
  epoch_counts: Record<string, number>; epoch_reasons: Record<string, number>;
  raw: Record<string, unknown>; clean: Record<string, unknown>; history: Review[];
  thresholds: Record<string, unknown>;
  waveform?: { before: WaveformWindowPayload; after: WaveformWindowPayload };
  psd_before?: WelchPsdPayload; psd_after?: WelchPsdPayload;
};
type Figure = { id: string; title: string; caption: string; dpi: number; source_sha256: string };
type Result = {
  run_id: string; manifest_sha256: string; figures: Figure[]; tables: string[]; inference: Row[];
  methods: string[]; results: string[]; report_status: string; report_reviews: Review[];
};
type Review = { id: number; reviewer: string; recorded_at: string; payload: { decision: string; reason: string } };
type Trajectory = {
  unit: string; definition: string; n_epochs: number; display_step: number; rejected_count: number;
  points: { window_start_s: number; value: number | null }[];
  rejected: { window_start_s: number; window_end_s: number }[];
  psd?: { frequency: number[]; density: number[] };
};
type Table = { columns: string[]; rows: Row[]; total: number; offset: number; name: string };
type Series = { label: string; points: [number, number][] };

const tabs = ['Overview', 'Timeline', 'Metadata', 'QC Review', 'Features', 'Statistics', 'Figures & Tables', 'Report'] as const;
const field = 'min-h-11 max-w-full rounded-lg border border-[#434754] bg-[#202229] px-3 text-sm text-[#F5F5F6]';
const button = 'ws-btn min-h-11 max-w-full rounded-lg border border-[#434754] bg-[#202229] px-3 text-sm font-medium text-[#F5F5F6] hover:bg-[#292d36] active:bg-[#191B21] disabled:cursor-not-allowed disabled:opacity-50';
const controls = 'flex flex-wrap items-end gap-3';
const stacked = 'grid min-w-0 gap-2 text-sm text-[#A5A8B1]';
const names = ['participant_id', 'session_id', 'recording_id', 'condition', 'source', 'start_s', 'end_s', 'timing_basis',
  'timezone', 'score', 'score_unit', 'score_scale', 'scale_direction'];
const designs: Record<string, string> = {
  descriptive: 'Descriptive', one_sample_t: 'One-sample t', welch_t: 'Welch t (independent)',
  paired_t: 'Paired t', one_way_anova: 'One-way ANOVA', welch_anova: 'Welch ANOVA', rm_anova: 'Repeated-measures ANOVA',
};
const channelsAll = 'All measured channels';
const display = (key: string) => key.replaceAll('_', ' ');
const cleanPath = (value: string) => value.trim().replace(/^['"]+|['"]+$/g, '');
const text = (value: unknown): string => value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value);
const options = (values: string[]) => values.map((v) => <option key={v}>{v}</option>);
const pair = (x: number[], y: number[]): [number, number][] => x.map((value, index) => [value, y[index]]);

function DataTable({ columns, rows, label }: { columns: string[]; rows: Row[]; label: string }) {
  if (!rows.length) return <p className="text-sm text-[#B8BDC8]">No rows available.</p>;
  if (rows.length > 40) {
    const vCols: VirtualColumn<Row>[] = columns.map((c) => ({
      key: c,
      label: display(c),
      sortable: true,
      sortValue: (r) => {
        const val = r[c];
        return typeof val === 'number' ? val : text(val);
      },
      render: (r) => <span className="min-w-24 break-words">{text(r[c])}</span>,
    }));
    return (
      <VirtualizedDataTable
        label={label}
        rows={rows}
        columns={vCols}
        rowKey={(r, i) => String(r.recording_id ?? r.id ?? i)}
      />
    );
  }
  return (
    <div className="max-w-full overflow-auto rounded border border-[#30333C]" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full text-left text-sm">
        <thead className="bg-[#202229] text-[#A5A8B1]">
          <tr>
            {columns.map((c) => (
              <th className="px-3 py-2" scope="col" key={c}>
                {display(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-t border-[#30333C] hover:bg-[#202229]/50">
              {columns.map((c) => (
                <td className="min-w-24 break-words px-3 py-2 text-[#F5F5F6]" key={c}>
                  {text(row[c])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Chart({ label, xUnit, unit, series, rejected = [] }: {
  label: string; xUnit: string; unit: string; series: Series[]; rejected?: Trajectory['rejected'];
}) {
  const present = series.map((s) => ({ ...s, points: s.points.filter((p) => p.every(Number.isFinite)) }));
  const points = present.flatMap((s) => s.points);
  if (!points.length) return <p className="text-sm text-[#A5A8B1]">No measured points available.</p>;
  const left = Math.min(...points.map(([x]) => x), ...rejected.map((r) => r.window_start_s));
  const right = Math.max(...points.map(([x]) => x), ...rejected.map((r) => r.window_end_s));
  const low = Math.min(...points.map(([, y]) => y));
  const high = Math.max(...points.map(([, y]) => y));
  const x = (v: number) => 8 + (624 * (v - left)) / (right - left || 1);
  const y = (v: number) => 153 - (141 * (v - low)) / (high - low || 1);
  const colors = ['#F2C579', '#7DC8F0', '#D8B5FA', '#79CCAA'];
  return (
    <figure className="rounded-lg bg-[#101114] p-3">
      <figcaption className="text-sm text-[#F5F5F6]">
        {label} ({unit}) · {low.toPrecision(4)} to {high.toPrecision(4)}
      </figcaption>
      <svg viewBox="0 0 640 164" role="img" aria-label={label} className="w-full">
        {rejected.map((r, i) => (
          <rect key={i} x={x(r.window_start_s)} y="0" width={x(r.window_end_s) - x(r.window_start_s)} height="164" fill="#df6262" opacity=".2" />
        ))}
        {present.map((s, i) => (
          <polyline
            key={s.label}
            points={s.points.map(([time, v]) => `${x(time)},${y(v)}`).join(' ')}
            fill="none"
            stroke={colors[i % colors.length]}
            strokeWidth="1.3"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <p className="flex flex-wrap justify-between gap-2 text-xs text-[#A5A8B1]">
        <span>
          {left.toFixed(2)}–{right.toFixed(2)} {xUnit}
        </span>
        <span className="flex flex-wrap gap-3">
          {present.map((s, i) => (
            <span style={{ color: colors[i % colors.length] }} key={s.label}>
              {s.label}
            </span>
          ))}
        </span>
      </p>
    </figure>
  );
}

function HistoryList({ reviews }: { reviews: Review[] }) {
  return (
    <DataTable
      label="Review history"
      columns={['decision', 'reviewer', 'recorded_at', 'reason']}
      rows={[...reviews].reverse().map((r) => ({ ...r.payload, reviewer: r.reviewer, recorded_at: r.recorded_at }))}
    />
  );
}

export function ResearchWorkbenchScreen({
  seed,
  openModels,
  recentStudies,
  onRecordRecentStudy,
  reportJobState,
}: {
  seed?: { batch: string; sources: string[] };
  openModels?: (snapshot: DatasetSnapshotOutcome) => void;
  recentStudies?: RecentStudyItem[];
  onRecordRecentStudy?: (item: RecentStudyItem) => void;
  reportJobState?: ReportJobStateFn;
}) {
  const { pushToast } = useToast();
  const [tab, setTab] = useState<(typeof tabs)[number]>('Overview');
  const [comparisonAxis, setComparisonAxis] = useState('condition');
  const [comparisonVisit, setComparisonVisit] = useState('pre');
  const [workspace, setWorkspace] = useState<Workspace>();
  const [batch, setBatch] = useState(seed?.batch ?? '');
  const [destination, setDestination] = useState('');
  const [open, setOpen] = useState('');
  const [actor, setActor] = useState('');
  const [reason, setReason] = useState('');
  const [metadataFile, setMetadataFile] = useState('');
  const [clinical, setClinical] = useState<Record<string, string>>({});
  const [clinicalResult, setClinicalResult] = useState<{ recording_id: string; entry: Row | null }>();
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [metadata, setMetadata] = useState<Metadata>();
  const [mappingEdited, setMappingEdited] = useState(false);
  const [recording, setRecording] = useState('');
  const [qc, setQc] = useState<QC>();
  const [qcChannel, setQcChannel] = useState('');
  const [channel, setChannel] = useState('');
  const [featureCondition, setFeatureCondition] = useState('');
  const [feature, setFeature] = useState('rms_uv');
  const [trajectory, setTrajectory] = useState<Trajectory>();
  const [statChannel, setStatChannel] = useState(channelsAll);
  const [design, setDesign] = useState('descriptive');
  const [levels, setLevels] = useState<string[]>([]);
  const [intent, setIntent] = useState('exploratory');
  const [hypothesis, setHypothesis] = useState('');
  const [reference, setReference] = useState('');
  const [alpha, setAlpha] = useState('0.05');
  const [correction, setCorrection] = useState('holm');
  const [missing, setMissing] = useState('require_complete');
  const [correlation, setCorrelation] = useState('pearson');
  const [dpi, setDpi] = useState('300');
  const [timelineOnly, setTimelineOnly] = useState(false);
  const [waveformScope, setWaveformScope] = useState<Row>();
  const [result, setResult] = useState<Result>();
  const [figure, setFigure] = useState<{ id: string; image: string }>();
  const [table, setTable] = useState<Table>();
  const [exportPath, setExportPath] = useState('');
  const [segmentPath, setSegmentPath] = useState('');
  const [segmentCsv, setSegmentCsv] = useState(false);
  const [segmentExport, setSegmentExport] = useState<{
    path: string;
    segment_count: number;
    published_segments: number;
    paired_participants: number;
    published_recordings: number;
    scope: 'intervals' | 'recordings';
  }>();
  const [modelFolder, setModelFolder] = useState('');
  const [validationFolder, setValidationFolder] = useState('');
  const [predictionFolder, setPredictionFolder] = useState('');
  const [predictions, setPredictions] = useState<{ path: string; predicted: number; abstained: number }>();
  const [phaseLabels, setPhaseLabels] = useState<[string, string]>(['', '']);
  const [exported, setExported] = useState('');
  const [datasetFolder, setDatasetFolder] = useState('');
  const [datasetExport, setDatasetExport] = useState<{ path: string; recordings: number }>();
  const [job, setJob] = useState('');
  const [jobStatus, setJobStatus] = useState<OperationStatus>('IDLE');
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [lastTaskRetry, setLastTaskRetry] = useState<(() => void) | null>(null);
  const inFlightRef = useRef(false);

  const disabled = !isTauriRuntime() || busy;
  const selected = workspace?.recordings.find((r) => r.recording_id === recording) ?? workspace?.recordings[0];
  const defaultFeature = workspace?.features.includes(feature) ? feature : workspace?.features[0] ?? '';
  const unreviewed = workspace?.recordings.filter((r) => r.review === 'needs_review' && r.qc_passed) ?? [];

  const command = <T,>(action: string, payload: Row = {}) =>
    invokeBackend<T>('research_command', {
      request: { action, workspace: workspace?.workspace, ...payload },
    });

  async function task<T>(run: () => Promise<T>, receive: (value: T) => void) {
    if (inFlightRef.current || busy) return;
    inFlightRef.current = true;
    setLastTaskRetry(() => () => {
      void task(run, receive);
    });
    setBusy(true);
    setCanceling(false);
    setError('');
    setJobStatus('QUEUED');
    setProgressPct(null);
    setProgress('Working…');
    try {
      receive(await run());
      setJobStatus('COMPLETED');
      setProgress('');
      setProgressPct(null);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      if (/cancel/i.test(detail)) {
        setJobStatus('CANCELLED');
        setProgress('Job canceled. Published evidence is available under its existing version.');
      } else {
        setJobStatus('FAILED');
        setProgress('');
        setError(detail);
      }
    } finally {
      reportJobState?.('research', null);
      setBusy(false);
      setJob('');
      setCanceling(false);
      inFlightRef.current = false;
    }
  }

  async function background<T>(action: string, payload: Row): Promise<T> {
    const accepted = await invokeBackend<JobAccepted>('start_research_job', {
      request: { action, workspace: workspace?.workspace, ...payload },
    });
    setJob(accepted.job_id);
    reportJobState?.('research', {
      jobId: accepted.job_id,
      route: 'research',
      label: `Research · ${action}`,
      status: 'QUEUED',
      pct: null,
      indeterminate: true,
    });
    const { result: value } = await trackJobProgress(accepted.job_id, (pct, message, detail) => {
      setProgressPct(pct);
      setProgress(message);
      const st = detail?.status ?? 'RUNNING';
      setJobStatus(st);
      reportJobState?.('research', {
        jobId: accepted.job_id,
        route: 'research',
        label: `Research · ${action}`,
        status: st,
        pct,
        indeterminate: detail?.indeterminate,
      });
    }).promise;
    return value as unknown as T;
  }

  function loadWorkspace(value: Workspace) {
    setWorkspace(value);
    setOpen(value.workspace);
    setRecording('');
    setChannel('');
    setQcChannel('');
    setQc(undefined);
    setMetadata(undefined);
    setMetadataFile('');
    setMapping({});
    setLevels([]);
    setStatChannel(channelsAll);
    setFeatureCondition('');
    setTimelineOnly(false);
    setWaveformScope(undefined);
    setTrajectory(undefined);
    setResult(undefined);
    setFigure(undefined);
    setTable(undefined);
    setExported('');
    setDatasetExport(undefined);
    setSegmentExport(undefined);
    setPredictions(undefined);
    setPhaseLabels(['', '']);
    onRecordRecentStudy?.({
      path: value.workspace,
      kind: 'research',
      label: value.batch_id || value.workspace.split(/[\\/]/).pop() || value.workspace,
      updatedAt: new Date().toISOString(),
    });
    pushToast({
      tone: 'success',
      title: 'Research Workspace Active',
      detail: `${value.recordings.length} recordings · ${value.channels.length} channels`,
    });
  }

  function loadResult(value: Result) {
    setResult(value);
    setFigure(undefined);
    setTable(undefined);
    setExported('');
  }

  function browse(kind: 'folder' | 'research_metadata', onPick: (value: string) => void) {
    void task(
      () => invokeBackend<string[]>('pick_batch_paths', { kind }),
      (paths) => {
        if (paths[0]) onPick(paths[0]);
      },
    );
  }

  const pathField = (label: string, value: string, change: (value: string) => void, kind: 'folder' | 'research_metadata' = 'folder') => (
    <div className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
      <label className={`${stacked} min-w-0 flex-1`}>
        {label}
        <input className={field} value={value} onChange={(e) => change(e.target.value)} spellCheck={false} />
      </label>
      <button disabled={disabled} className={button} aria-label={`Browse ${label}`} onClick={() => browse(kind, change)}>
        Browse
      </button>
    </div>
  );

  const select = (label: string, value: string, change: (value: string) => void, choices: ReactNode) => (
    <label className={stacked}>
      {label}
      <select className={field} value={value} onChange={(e) => change(e.target.value)}>
        {choices}
      </select>
    </label>
  );

  const input = (label: string, value: string, change: (value: string) => void) => (
    <label className={stacked}>
      {label}
      <input className={field} value={value} onChange={(e) => change(e.target.value)} />
    </label>
  );

  const act = (label: string, run: () => void, inactive = false, disabledReason?: string) => (
    <button
      type="button"
      className={button}
      disabled={disabled || inactive}
      title={disabled || inactive ? disabledReason : undefined}
      onClick={run}
    >
      {label}
    </button>
  );

  const reviewFields = (
    <div className={controls}>
      {input('Reviewer', actor, setActor)}
      {input('Review reason', reason, setReason)}
    </div>
  );

  const recordingField =
    selected &&
    select(
      'Recording',
      selected.recording_id,
      (value) => {
        setRecording(value);
        setQc(undefined);
        setTrajectory(undefined);
        setQcChannel('');
        setChannel('');
        setClinical({});
        setClinicalResult(undefined);
      },
      workspace?.recordings.map((r) => (
        <option key={r.recording_id} value={r.recording_id}>
          {r.participant_id} · {r.session_id} · {r.recording_id}
        </option>
      )),
    );

  const unshareable = !actor.trim() || !reason.trim();
  const researchRecents = (recentStudies ?? []).filter((r) => r.kind === 'research');

  function viewTable(name: string, offset = 0) {
    void task(
      () => command<Omit<Table, 'name'>>('table', { run_id: result?.run_id, name, offset }),
      (value) => setTable({ ...value, name }),
    );
  }

  function viewQc(payload: Row = {}) {
    void task(async () => {
      const detail = await command<QC>('qc', { recording_id: selected?.recording_id, ...payload });
      if (payload.decision) setWorkspace(await command<Workspace>('overview'));
      return detail;
    }, setQc);
  }

  const wave = qc?.waveform;
  const waveNames = wave?.after.traces.map((trace) => trace.channel) ?? [];
  const waveName = waveNames.includes(qcChannel) ? qcChannel : waveNames[0];
  const waveSeries = wave
    ? [wave.before, wave.after].flatMap((window, index) => {
        const trace = window.traces.find((item) => item.channel === waveName);
        if (!trace) return [];
        const times = trace.min_uv.map((_, i) => window.start_s + ((window.end_s - window.start_s) * i) / trace.min_uv.length);
        return [
          { label: index ? 'Clean maximum' : 'Raw maximum', points: pair(times, trace.max_uv) },
          { label: index ? 'Clean minimum' : 'Raw minimum', points: pair(times, trace.min_uv) },
        ];
      })
    : [];
  const psdSeries = [qc?.psd_before, qc?.psd_after].flatMap((psd, i) =>
    psd ? [{ label: i ? 'Retained epochs' : 'Raw continuous', points: pair(psd.freqs_hz, psd.mean_psd_uv2_hz) }] : [],
  );

  return (
    <section className="grid min-w-0 gap-5">
      <SessionHeader
        title="Research Workbench"
        subtitle="Review validated batch evidence, define participant-level analyses, and export publication artifacts."
        statusBadge={workspace ? { label: workspace.batch_id, tone: 'neutral' } : undefined}
      />

      <nav className="flex flex-wrap gap-2" aria-label="Research sections">
        {tabs.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={tab === item}
            disabled={item !== 'Overview' && item !== 'Timeline' && !workspace}
            title={item !== 'Overview' && item !== 'Timeline' && !workspace ? 'Create or open a research workspace first.' : undefined}
            className={`${button} ${tab === item ? '!border-[#DF6262] !bg-[#352125]' : ''}`}
            onClick={() => setTab(item)}
          >
            {item}
          </button>
        ))}
      </nav>

      {!isTauriRuntime() && <p role="status" className="text-sm text-[#A5A8B1]">Offline research commands are available in the Windows desktop app.</p>}
      {error && (
        <QCNotice
          tone="error"
          title="Research Command Failed"
          detail={error}
          actionLabel={lastTaskRetry && !busy ? 'Retry Last Action' : undefined}
          onAction={lastTaskRetry && !busy ? lastTaskRetry : undefined}
        />
      )}

      {(busy || progress) && (
        <JobProgress
          title={job ? 'Research Background Operation' : 'Working on Research Workspace'}
          activeStep={canceling ? 'Waiting for cancellation…' : progress}
          progressPct={progressPct}
          indeterminate={progressPct === null}
          status={jobStatus}
          jobId={job || undefined}
          canceling={canceling}
          cancelDisabled={!job || canceling}
          onCancel={
            job
              ? () => {
                  setCanceling(true);
                  void cancelJob(job)
                    .then((accepted) => {
                      if (accepted) setProgress('Cancel requested…');
                      else setCanceling(false);
                    })
                    .catch((cause) => {
                      setCanceling(false);
                      setError(String(cause));
                    });
                }
              : undefined
          }
        />
      )}

      <div hidden={tab !== 'Timeline'}>
        <TimelineWorkbench
          key={workspace?.workspace ?? 'project'}
          recordings={workspace?.recordings ?? []}
          command={command}
          background={background}
          task={task}
          disabled={disabled}
          sources={seed?.sources}
          refresh={async () => {
            setWorkspace(await command<Workspace>('overview'));
            setLevels([]);
          }}
          useCorrelation={(scope) => {
            setWaveformScope(scope);
            setTab('Statistics');
          }}
        />
      </div>

      {tab === 'Overview' && (
        <>
          <PanelCard title="Batch and research workspace" subtitle="Select a completed Sprint 06 batch output folder containing batch_manifest.json.">
            {!workspace && <p className="mb-3 text-sm text-[#A5A8B1]">Batch output required to start a workspace.</p>}
            <div className="grid gap-3">
              {pathField('Validated batch folder', batch, setBatch)}
              {pathField('Research destination', destination, setDestination)}
              <div>
                {act(
                  'Create research workspace',
                  () =>
                    void task(
                      () => background<Workspace>('create', { batch: cleanPath(batch), destination: cleanPath(destination) }),
                      loadWorkspace,
                    ),
                  !batch.trim() || !destination.trim(),
                  'Provide both a validated batch folder and a research destination folder.',
                )}
              </div>
              {pathField('Existing research workspace', open, setOpen)}
              <div>
                {act(
                  'Open research workspace',
                  () => void task(() => command<Workspace>('overview', { workspace: cleanPath(open) }), loadWorkspace),
                  !open.trim(),
                  'Enter or browse an existing research workspace directory.',
                )}
              </div>

              {researchRecents.length > 0 && (
                <div className="mt-2 border-t border-[#30333C] pt-3">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#A5A8B1]">
                    <History className="h-3.5 w-3.5 text-[#E5484D]" aria-hidden="true" />
                    Recent Research Workspaces (1-Click Reopen)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {researchRecents.map((item) => (
                      <ActionButton
                        key={item.path}
                        variant="secondary"
                        size="sm"
                        disabled={disabled}
                        onClick={() => {
                          setOpen(item.path);
                          void task(() => command<Workspace>('overview', { workspace: cleanPath(item.path) }), loadWorkspace);
                        }}
                      >
                        {item.label}
                      </ActionButton>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </PanelCard>

          {workspace && (
            <PanelCard title="Research dataset export" subtitle="QC-reviewed recordings with their measured channel order and sampling rate.">
              <p className="mb-3 text-sm text-[#F2BC71]">Supervised training · Verified classification labels required.</p>
              {!workspace.counts.included && <p className="mb-3 text-sm text-[#A5A8B1]">Include at least one QC-passing recording in QC Review.</p>}
              <div className="grid gap-3">
                {pathField('Dataset destination folder', datasetFolder, setDatasetFolder)}
                <div>
                  {act(
                    'Export unlabeled features and epochs',
                    () =>
                      void task(
                        () => background<{ path: string; recordings: number }>('dataset_unlabeled', { destination: cleanPath(datasetFolder) }),
                        setDatasetExport,
                      ),
                    !datasetFolder.trim() || !workspace.counts.included,
                    !workspace.counts.included ? 'Include >= 1 QC-passing recording in QC Review.' : 'Choose dataset destination folder.',
                  )}
                </div>
              </div>
              {datasetExport && (
                <div className="mt-3 space-y-2">
                  <p className="break-all text-sm text-[#45B692]" role="status">
                    Exported {datasetExport.recordings} recordings to {datasetExport.path}
                  </p>
                  <ExportArtifactPanel title="Unlabeled Dataset Output" paths={[{ label: 'Dataset Folder', path: datasetExport.path }]} />
                </div>
              )}
              {openModels && (
                <details className="mt-3 border-t border-[#30333C] pt-3">
                  <summary className="cursor-pointer text-sm font-medium text-[#F5F5F6]">Train a binary experimental-phase model</summary>
                  <div className="mt-3 grid gap-3">
                    <p className="text-sm text-[#A5A8B1]">
                      Choose two approved phases as the prediction target. All recordings and epochs from each participant stay in the same fold.
                    </p>
                    <div className={controls}>
                      {phaseLabels.map((label, index) => (
                        <div key={index}>
                          {select(
                            'Phase ' + (index + 1),
                            label,
                            (value) => setPhaseLabels((previous) => (index === 0 ? [value, previous[1]] : [previous[0], value])),
                            <>
                              <option value="">Choose approved phase</option>
                              {options(workspace.conditions)}
                            </>,
                          )}
                        </div>
                      ))}
                    </div>
                    <div>
                      {act(
                        'Build phase dataset and open Models',
                        () => void task(() => background<DatasetSnapshotOutcome>('experiment_training_dataset', { phases: phaseLabels }), openModels),
                        new Set(phaseLabels).size !== 2 || phaseLabels.some((label) => !workspace.conditions.includes(label)),
                        'Choose two distinct approved experimental phases.',
                      )}
                    </div>
                  </div>
                </details>
              )}
              <details className="mt-3 border-t border-[#30333C] pt-3">
                <summary className="cursor-pointer text-sm font-medium text-[#F5F5F6]">Apply existing ONNX model</summary>
                <div className="mt-3 grid gap-3">
                  <p className="text-sm text-[#A5A8B1]">
                    Use a verified model bundle and a QC-reviewed unlabeled export from the evaluation experiment. Results contain predictions and abstentions.
                  </p>
                  {pathField('ONNX bundle folder', modelFolder, setModelFolder)}
                  {pathField('Evaluation dataset folder', validationFolder, setValidationFolder)}
                  {pathField('Predictions destination folder', predictionFolder, setPredictionFolder)}
                  <div>
                    {act(
                      'Apply model to external experiment',
                      () =>
                        void task(
                          () =>
                            background<NonNullable<typeof predictions>>('external_predict', {
                              model_folder: cleanPath(modelFolder),
                              dataset_folder: cleanPath(validationFolder),
                              destination: cleanPath(predictionFolder),
                            }),
                          setPredictions,
                        ),
                      [modelFolder, validationFolder, predictionFolder].some((value) => !value.trim()),
                      'Specify ONNX bundle, evaluation dataset, and predictions destination folders.',
                    )}
                  </div>
                  {predictions && (
                    <div className="space-y-2">
                      <p className="break-all text-sm text-[#F5F5F6]" role="status">
                        {predictions.predicted} predicted epochs · {predictions.abstained} abstentions · {predictions.path}
                      </p>
                      <ExportArtifactPanel title="External ONNX Predictions" paths={[{ label: 'Predictions Output', path: predictions.path }]} />
                    </div>
                  )}
                </div>
              </details>
            </PanelCard>
          )}

          {workspace && (
            <PanelCard title="Export cleaned experiment EEG">
              <div className="grid gap-3">
                <p className="text-sm text-[#A5A8B1]">
                  Include recordings in QC Review and approve their Excel intervals in Timeline. Each interval keeps its remark, sample bounds, QC exclusions, and measured features.
                </p>
                {pathField('Experiment output folder', segmentPath, setSegmentPath)}
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-[#F5F5F6]">
                  <input type="checkbox" checked={segmentCsv} onChange={(event) => setSegmentCsv(event.target.checked)} /> Also export cleaned CSV
                </label>
                <div className={controls}>
                  {act(
                    'Export cleaned intervals',
                    () =>
                      void task(
                        () => background<NonNullable<typeof segmentExport>>('experiment_export', { destination: cleanPath(segmentPath), csv: segmentCsv }),
                        setSegmentExport,
                      ),
                    !segmentPath.trim() || !workspace.recordings.some((row) => row.timeline_review && row.qc_passed && row.review === 'include'),
                    'Include >= 1 QC-passing recording with an approved Timeline review.',
                  )}
                  {act(
                    'Export QC-reviewed recordings without phase labels',
                    () =>
                      void task(
                        () =>
                          background<NonNullable<typeof segmentExport>>('experiment_export', {
                            destination: cleanPath(segmentPath),
                            csv: segmentCsv,
                            scope: 'recordings',
                          }),
                        setSegmentExport,
                      ),
                    !segmentPath.trim() || !workspace.counts.included,
                    'Include >= 1 QC-passing recording in QC Review.',
                  )}
                </div>
                {segmentExport && (
                  <div className="space-y-2">
                    <p className="break-all text-sm text-[#45B692]" role="status">
                      {segmentExport.scope === 'recordings'
                        ? segmentExport.published_recordings + ' recordings exported without phase labels'
                        : segmentExport.published_segments +
                          ' / ' +
                          segmentExport.segment_count +
                          ' reviewed intervals exported · ' +
                          segmentExport.paired_participants +
                          ' pre/post participants'}
                      <br />
                      {segmentExport.path}
                    </p>
                    <ExportArtifactPanel title="Cleaned Experiment Export" paths={[{ label: 'Export Folder', path: segmentExport.path }]} />
                  </div>
                )}
              </div>
            </PanelCard>
          )}

          {workspace && (
            <PanelCard title="Cohort inventory" subtitle={`${workspace.mapped_recordings} mapped recordings · ${workspace.channels.length} measured channels`}>
              <p className="mb-3 text-sm text-[#A5A8B1]">
                {Object.entries(workspace.counts)
                  .map(([key, count]) => `${display(key)} ${count}`)
                  .join(' · ')}
              </p>
              <DataTable
                label="Recording inventory"
                columns={[
                  'participant_id',
                  'study_group',
                  'visit',
                  'session_id',
                  'recording_id',
                  'approved_intervals',
                  'retained_epochs',
                  'retained_s',
                  'rejected_epochs',
                  'bad_channels',
                  'review',
                  'alternate_count',
                ]}
                rows={workspace.recordings}
              />
              {!!workspace.failed_or_skipped.length && (
                <p className="mt-3 text-sm text-[#E0AF5A]">Failed or skipped recordings · {workspace.failed_or_skipped.join(', ')}</p>
              )}
              <details className="mt-3">
                <summary className="cursor-pointer text-sm text-[#A5A8B1]">Measured channels and optional analyses</summary>
                <p className="mt-2 font-mono-tech text-xs text-[#F5F5F6]">{workspace.channels.join(', ')}</p>
                <ul className="mt-2 text-xs text-[#A5A8B1]">
                  {Object.entries(workspace.availability).map(([key, detail]) => (
                    <li key={key}>
                      {display(key)} · {display(detail)}
                    </li>
                  ))}
                </ul>
              </details>
            </PanelCard>
          )}
        </>
      )}

      {tab === 'Metadata' && (
        <PanelCard
          title="Approve retrospective metadata"
          subtitle="Exact participant, session and recording keys are required. Supply provenance and the EEG-relative time basis for windows."
        >
          <div className="grid gap-3">
            {pathField(
              'Study metadata file',
              metadataFile,
              (value) => {
                setMetadataFile(value);
                setMapping({});
                setMetadata(undefined);
              },
              'research_metadata',
            )}
            <div>
              {act(
                'Preview recorded metadata',
                () =>
                  void task(
                    () => command<Metadata>('metadata', { file: cleanPath(metadataFile), columns: mapping }),
                    (value) => {
                      setMetadata(value);
                      setMappingEdited(false);
                    },
                  ),
                !metadataFile.trim(),
                'Select a CSV/TSV/XLSX metadata file first.',
              )}
            </div>
            {metadata && (
              <>
                <div className={controls}>
                  {names.map((name) => (
                    <div key={name}>
                      {select(
                        name,
                        mapping[name] ?? (metadata.columns.includes(name) ? name : ''),
                        (value) => {
                          setMapping((previous) => ({ ...previous, [name]: value }));
                          setMappingEdited(true);
                        },
                        <>
                          <option value="">Unset</option>
                          {options(metadata.columns)}
                        </>,
                      )}
                    </div>
                  ))}
                </div>
                <p className="text-sm text-[#F5F5F6]">
                  Matched rows {metadata.matched} · Unmatched recordings {metadata.unmatched_recordings.length} · Errors {metadata.error_count}
                </p>
                {!!metadata.missing_columns.length && <p className="text-sm text-[#E0AF5A]">Map required fields · {metadata.missing_columns.join(', ')}</p>}
                {!!metadata.unmatched_recordings.length && (
                  <details>
                    <summary className="text-sm text-[#A5A8B1]">Unmatched recording IDs</summary>
                    <p className="text-xs text-[#A5A8B1]">{metadata.unmatched_recordings.join(', ')}</p>
                  </details>
                )}
                {!!metadata.errors.length && (
                  <ul className="list-inside list-disc text-sm text-[#F36C70]">
                    {metadata.errors.map((err) => (
                      <li key={err.row}>
                        Row {err.row} · {err.reason}
                      </li>
                    ))}
                  </ul>
                )}
                <DataTable
                  label="Previewed metadata"
                  columns={['participant_id', 'session_id', 'recording_id', 'condition', 'source', 'start_s', 'end_s', 'score']}
                  rows={metadata.rows}
                />
                {input('Reviewer', actor, setActor)}
                <div>
                  {act(
                    'Approve current mapping',
                    () =>
                      void task(
                        async () => {
                          await command('metadata', { file: cleanPath(metadataFile), columns: mapping, token: metadata.token, actor });
                          return command<Workspace>('overview');
                        },
                        (value) => {
                          setWorkspace(value);
                          setLevels([]);
                          setFeatureCondition('');
                          setTrajectory(undefined);
                          setMetadata(undefined);
                        },
                      ),
                    mappingEdited || !actor.trim() || !metadata.matched || !!metadata.error_count || !!metadata.missing_columns.length,
                    mappingEdited ? 'Re-preview after editing column mappings.' : 'Provide Reviewer name and resolve any mapping errors.',
                  )}
                </div>
              </>
            )}
            <p className="text-sm text-[#A5A8B1]">Approved conditions · {workspace?.conditions.join(', ') || 'None recorded'}</p>
            <div className="grid gap-3 border-t border-[#30333C] pt-3">
              <h3 className="font-semibold text-[#F5F5F6]">Record a collected score</h3>
              <p className="text-sm text-[#A5A8B1]">Use a pseudonym and visit. Record the instrument and its scale for the selected recording.</p>
              {recordingField}
              <div className={controls}>
                {Object.entries({
                  score: 'Collected score',
                  score_unit: 'Unit',
                  score_scale: 'Instrument and scale',
                  scale_direction: 'Scale direction',
                  source: 'Evidence reference',
                }).map(([key, label]) => (
                  <div key={key}>
                    {input(label, clinical[key] ?? '', (value) => setClinical((current) => ({ ...current, [key]: value })))}
                  </div>
                ))}
                {input('Score reviewer', actor, setActor)}
              </div>
              <div className={controls}>
                {act(
                  'Load recorded score',
                  () =>
                    void task(
                      () => command<{ entry: Row | null }>('clinical_score', { recording_id: selected?.recording_id }),
                      ({ entry }) => selected && setClinicalResult({ recording_id: selected.recording_id, entry }),
                    ),
                  !selected,
                )}
                {act(
                  'Save reviewed score',
                  () =>
                    void task(
                      () => command<{ entry: Row }>('clinical_score', { ...clinical, actor, recording_id: selected?.recording_id }),
                      ({ entry }) => selected && setClinicalResult({ recording_id: selected.recording_id, entry }),
                    ),
                  !selected ||
                    !actor.trim() ||
                    ['score', 'score_unit', 'score_scale', 'scale_direction', 'source'].some((key) => !clinical[key]?.trim()),
                  'Complete all score provenance fields and Score reviewer.',
                )}
              </div>
              {clinicalResult && clinicalResult.recording_id === selected?.recording_id && (
                <p role="status" className="text-sm text-[#45B692]">
                  {clinicalResult.entry
                    ? 'Recorded score · ' +
                      text(clinicalResult.entry.score) +
                      ' ' +
                      text(clinicalResult.entry.score_unit) +
                      ' · ' +
                      text(clinicalResult.entry.score_scale)
                    : 'No reviewed score recorded for this recording.'}
                </p>
              )}
            </div>
          </div>
        </PanelCard>
      )}

      {tab === 'QC Review' && (
        <PanelCard title="Recording QC and review" subtitle="Compare measured QC evidence and record an inclusion or exclusion decision.">
          <div className="grid gap-3">
            <div className={controls}>
              {recordingField}
              {act('Inspect measured QC', () => viewQc(), !selected)}
            </div>
            {busy && !qc ? (
              <ChartSkeleton heightClass="h-56" />
            ) : (
              qc && (
                <>
                  <p className="text-sm text-[#A5A8B1]">
                    Reference {text(qc.reference)} · Passband {text(qc.passband)} Hz · ICA {text(qc.ica)} · Epochs {qc.epoch_counts.retained}/
                    {qc.epoch_counts.candidate} retained
                  </p>
                  {!!waveNames.length && select('Waveform channel', waveName, setQcChannel, options(waveNames))}
                  {waveSeries.length ? (
                    <Chart label={`Before and after · ${waveName}`} xUnit="s" unit="µV" series={waveSeries} />
                  ) : (
                    <p className="text-sm text-[#A5A8B1]">Waveform comparison unavailable for this batch revision.</p>
                  )}
                  {psdSeries.length > 0 && <Chart label="Measured Welch PSD" xUnit="Hz" unit="µV²/Hz" series={psdSeries} />}
                  <details>
                    <summary className="cursor-pointer text-sm text-[#A5A8B1]">Raw, cleaned and epoch QC metrics</summary>
                    <pre className="mt-2 max-h-80 overflow-auto text-xs text-[#F5F5F6]">
                      {JSON.stringify({ thresholds: qc.thresholds, raw: qc.raw, clean: qc.clean, epoch_reasons: qc.epoch_reasons }, null, 2)}
                    </pre>
                  </details>
                  <HistoryList reviews={qc.history} />
                </>
              )
            )}
            {reviewFields}
            <div className={controls}>
              {act('Include inspected recording', () => viewQc({ decision: 'include', actor, reason }), unshareable || !qc || !selected?.qc_passed, 'Inspect QC and enter Reviewer + Review reason.')}
              {act('Exclude inspected recording', () => viewQc({ decision: 'exclude', actor, reason }), unshareable || !qc, 'Inspect QC and enter Reviewer + Review reason.')}
              {act('Mark recording for review', () => viewQc({ decision: 'needs_review', actor, reason }), unshareable || !qc)}
              {act(
                `Include ${unreviewed.length} unreviewed QC-passing recordings`,
                () =>
                  void task(
                    () => command<Workspace>('qc_many', { recording_ids: unreviewed.map((r) => r.recording_id), actor, reason }),
                    (value) => {
                      setWorkspace(value);
                      setQc(undefined);
                    },
                  ),
                unshareable || !unreviewed.length,
                'Enter Reviewer and Review reason to bulk-include QC-passing recordings.',
              )}
            </div>
          </div>
        </PanelCard>
      )}

      {tab === 'Features' && selected && (
        <PanelCard title="Retained-window feature trajectory" subtitle="Time is measured relative to the recording origin. Shaded intervals indicate rejected candidates.">
          <div className="grid gap-3">
            <div className={controls}>
              {recordingField}
              {select(
                'Feature',
                defaultFeature,
                (value) => {
                  setFeature(value);
                  setTrajectory(undefined);
                },
                options(workspace?.features ?? []),
              )}
              {select(
                'Channel',
                channel || selected.channels[0],
                (value) => {
                  setChannel(value);
                  setTrajectory(undefined);
                },
                options(selected.channels),
              )}
              {select(
                'Feature condition',
                featureCondition,
                (value) => {
                  setFeatureCondition(value);
                  setTrajectory(undefined);
                },
                <>
                  <option value="">All retained epochs</option>
                  {options(workspace?.conditions ?? [])}
                </>,
              )}
              {act(
                'Load feature trajectory',
                () =>
                  void task(
                    () =>
                      command<Trajectory>('trajectory', {
                        recording_id: selected.recording_id,
                        channel: channel || selected.channels[0],
                        feature: defaultFeature,
                        condition: featureCondition,
                      }),
                    setTrajectory,
                  ),
                !defaultFeature,
              )}
            </div>
            {busy && !trajectory ? (
              <ChartSkeleton heightClass="h-52" />
            ) : (
              trajectory && (
                <>
                  <p className="text-sm text-[#A5A8B1]">
                    {trajectory.definition} · {trajectory.n_epochs} retained windows · {trajectory.rejected_count} rejected
                    {trajectory.display_step > 1 && ` · Display sampling every ${trajectory.display_step} points`}
                  </p>
                  <Chart
                    label={`${defaultFeature} · ${channel || selected.channels[0]}`}
                    unit={trajectory.unit}
                    xUnit="s"
                    series={[
                      {
                        label: 'Retained window',
                        points: trajectory.points.flatMap((point) => (point.value == null ? [] : [[point.window_start_s, point.value]])),
                      },
                    ]}
                    rejected={trajectory.rejected}
                  />
                  {trajectory.psd && (
                    <Chart
                      label="Welch PSD · all retained epochs"
                      unit="µV²/Hz"
                      xUnit="Hz"
                      series={[{ label: channel || selected.channels[0], points: pair(trajectory.psd.frequency, trajectory.psd.density) }]}
                    />
                  )}
                </>
              )
            )}
          </div>
        </PanelCard>
      )}

      {tab === 'Statistics' && workspace && (
        <PanelCard
          title="Participant-level analysis"
          subtitle="Each participant contributes one summary per channel and condition. Additional factors and covariates are unavailable for these designs."
          rightSlot={
            <InfoTooltip
              label="Participant-level statistical rule"
              content="Summaries aggregate to participant_id before testing so epoch repetition never inflates degrees of freedom."
            />
          }
        >
          <div className="grid gap-4">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-[#F5F5F6]">
              <input type="checkbox" checked={timelineOnly} onChange={(event) => setTimelineOnly(event.target.checked)} />
              Require approved timeline intervals for this analysis
            </label>
            {waveformScope && (
              <div className={controls}>
                <p className="text-sm text-[#A5A8B1]">
                  Include synchronous {text(waveformScope.method)} · {text(waveformScope.recording_id)} · {text(waveformScope.scope)}
                </p>
                {act('Remove recording correlation', () => setWaveformScope(undefined))}
              </div>
            )}
            <div className={controls}>
              {select(
                'Compare by',
                comparisonAxis,
                setComparisonAxis,
                <>
                  <option value="condition">Experimental phase</option>
                  <option value="visit">Paired pre/post in one phase</option>
                  <option value="group">Study groups at one visit</option>
                  <option value="group_time">Study groups on post − pre change</option>
                </>,
              )}
              {comparisonAxis === 'group' && select('Comparison visit', comparisonVisit, setComparisonVisit, options(['pre', 'post']))}
              {select(
                'Design',
                design,
                setDesign,
                Object.entries(designs).map(([key, value]) => (
                  <option key={key} value={key}>
                    {value}
                  </option>
                )),
              )}
              {select(
                'Dependent feature',
                defaultFeature,
                (value) => {
                  setFeature(value);
                  setTrajectory(undefined);
                },
                options(workspace.features),
              )}
              {select('Channel family', statChannel, setStatChannel, options([channelsAll, ...workspace.channels]))}
              {select('Analysis intent', intent, setIntent, options(['exploratory', 'confirmatory']))}
              {select('Correlation figure', correlation, setCorrelation, options(['pearson', 'spearman']))}
              {select(
                'Multiplicity',
                correction,
                setCorrection,
                <>
                  <option value="holm">Holm</option>
                  <option value="fdr_bh">Benjamini–Hochberg</option>
                </>,
              )}
              {select(
                'Missing data',
                missing,
                setMissing,
                <>
                  <option value="require_complete">Require complete cohort</option>
                  <option value="complete_cases">Complete cases</option>
                </>,
              )}
              {input('Alpha', alpha, setAlpha)}
              {input('PNG DPI', dpi, setDpi)}
              {design === 'one_sample_t' && input('Reference mean', reference, setReference)}
            </div>
            {design !== 'one_sample_t' && (
              <>
                <fieldset>
                  <legend className="text-sm text-[#A5A8B1]">Approved contrast conditions</legend>
                  <div className="flex flex-wrap gap-3">
                    {workspace.conditions.map((condition) => (
                      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-[#F5F5F6]" key={condition}>
                        <input
                          type="checkbox"
                          checked={levels.includes(condition)}
                          onChange={(e) => setLevels(e.target.checked ? [...levels, condition] : levels.filter((value) => value !== condition))}
                        />
                        {condition}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <p className="text-sm text-[#A5A8B1]">
                  {levels.length
                    ? `Contrast order · ${levels.join(' → ')}`
                    : 'No conditions selected. Condition-dependent inference requires an approved mapping.'}
                </p>
              </>
            )}
            {design !== 'descriptive' && input('Hypothesis or exploratory question', hypothesis, setHypothesis)}
            {!workspace.counts.included && <p className="text-sm text-[#E0AF5A]">Use QC Review to include at least one QC-passing recording.</p>}
            <div>
              {act(
                'Run analysis and generate evidence',
                () =>
                  void task(async () => {
                    const value = await background<Result>('run', {
                      design,
                      feature: defaultFeature,
                      channels: statChannel === channelsAll ? [] : [statChannel],
                      conditions: design === 'one_sample_t' ? [] : levels,
                      reference_mean: design === 'one_sample_t' ? Number(reference) : null,
                      alpha: Number(alpha),
                      dpi: Number(dpi),
                      hypothesis,
                      intent,
                      correction,
                      missing,
                      correlation,
                      timeline_only: timelineOnly,
                      waveform: waveformScope,
                      comparison_axis: comparisonAxis,
                      comparison_visit: comparisonVisit,
                    });
                    setWorkspace(await command<Workspace>('overview'));
                    return value;
                  }, loadResult),
                !workspace.counts.included || (design !== 'descriptive' && !hypothesis.trim()) || (design === 'one_sample_t' && !reference.trim()),
                'Include >= 1 QC-passing recording and supply hypothesis/reference mean.',
              )}
            </div>
            {result && (
              <>
                <ul className="list-inside list-disc text-sm text-[#F5F5F6]">
                  {result.results.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                {!!result.inference.length && (
                  <DataTable
                    label="Participant inference"
                    rows={result.inference}
                    columns={[
                      'channel',
                      'status',
                      'test_name',
                      'effective_n',
                      'statistic',
                      'df',
                      'p_raw',
                      'p_adjusted',
                      'effect_size',
                      'ci_low',
                      'ci_high',
                      'n_missing_participants',
                      'reason',
                    ]}
                  />
                )}
              </>
            )}
          </div>
        </PanelCard>
      )}

      {(tab === 'Figures & Tables' || tab === 'Report') && (
        <PanelCard title="Published analysis version">
          <div className={controls}>
            {select(
              'Analysis run',
              result?.run_id ?? '',
              (run) => void task(() => command<Result>('result', { run_id: run }), loadResult),
              <>
                <option value="" disabled>
                  Select a published run
                </option>
                {options([...(workspace?.runs ?? [])].reverse())}
              </>,
            )}
          </div>
          {!workspace?.runs.length && <p className="mt-3 text-sm text-[#A5A8B1]">Run an analysis in Statistics to publish evidence.</p>}
        </PanelCard>
      )}

      {tab === 'Figures & Tables' && result && (
        <PanelCard title="Publication figures and numeric tables">
          <div className="grid gap-4">
            <div className={controls}>
              {result.figures.map((item) => (
                <div key={item.id}>
                  {act(item.title, () =>
                    void task(() => command<{ id: string; image: string }>('figure', { run_id: result.run_id, id: item.id }), setFigure),
                  )}
                </div>
              ))}
            </div>
            {busy && !figure && !table && <TableSkeleton rows={4} />}
            {figure && (
              <figure className="grid gap-2">
                <img
                  src={figure.image}
                  alt={result.figures.find((f) => f.id === figure.id)?.title}
                  className="w-full max-w-4xl rounded bg-white"
                />
                <figcaption className="text-sm text-[#A5A8B1]">{result.figures.find((f) => f.id === figure.id)?.caption}</figcaption>
              </figure>
            )}
            <div className={controls}>
              {result.tables.map((name) => (
                <div key={name}>{act(display(name), () => viewTable(name))}</div>
              ))}
            </div>
            {table && (
              <>
                <DataTable label={table.name} rows={table.rows} columns={table.columns} />
                <div className={controls}>
                  {act('Previous 50', () => viewTable(table.name, table.offset - 50), table.offset === 0)}
                  {act('Next 50', () => viewTable(table.name, table.offset + 50), table.offset + 50 >= table.total)}
                  <p className="text-sm text-[#A5A8B1]">
                    {Math.min(table.offset + table.rows.length, table.total)} of {table.total} rows
                  </p>
                </div>
              </>
            )}
          </div>
        </PanelCard>
      )}

      {tab === 'Report' && result && (
        <PanelCard title={`Report · ${result.report_status}`} subtitle={result.run_id}>
          <div className="grid gap-4">
            <p className="break-all text-xs text-[#A5A8B1]">Evidence SHA-256 {result.manifest_sha256}</p>
            {[
              ['Methods', result.methods],
              ['Results', result.results],
            ].map(([heading, lines]) => (
              <div key={heading as string}>
                <h3 className="font-semibold text-[#F5F5F6]">{heading}</h3>
                {(lines as string[]).map((line) => (
                  <p className="mt-1 text-sm text-[#A5A8B1]" key={line}>
                    {line}
                  </p>
                ))}
              </div>
            ))}
            {reviewFields}
            <div className={controls}>
              {['DRAFT', 'REVIEW_REQUIRED', 'APPROVED'].map((decision) => (
                <div key={decision}>
                  {act(
                    `Save ${display(decision)}`,
                    () =>
                      void task(
                        () =>
                          command<Result>('review_report', {
                            run_id: result.run_id,
                            manifest_sha256: result.manifest_sha256,
                            actor,
                            reason,
                            decision,
                          }),
                        setResult,
                      ),
                    unshareable,
                    'Enter Reviewer and Review reason before changing report status.',
                  )}
                </div>
              ))}
            </div>
            <HistoryList reviews={result.report_reviews} />
            {pathField('Evidence export folder', exportPath, setExportPath)}
            <div>
              {act(
                'Export verified evidence pack',
                () =>
                  void task(
                    () => background<{ path: string }>('share', { run_id: result.run_id, destination: cleanPath(exportPath) }),
                    (value) => setExported(value.path),
                  ),
                !exportPath.trim(),
                'Choose an evidence export folder first.',
              )}
            </div>
            {exported && (
              <div className="space-y-2">
                <p className="break-all text-sm text-[#45B692]" role="status">
                  Evidence exported to {exported}
                </p>
                <ExportArtifactPanel title="Verified Evidence Pack" paths={[{ label: 'Evidence Bundle', path: exported }]} />
              </div>
            )}
          </div>
        </PanelCard>
      )}
    </section>
  );
}
