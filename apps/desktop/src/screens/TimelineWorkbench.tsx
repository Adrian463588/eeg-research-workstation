import { memo, useState, type ReactNode } from 'react';
import { ExportArtifactPanel } from '../components/UiControls';
import { PanelCard } from '../components/WorkstationPrimitives';
import { invokeBackend } from '../lib/ipc';

type Row = Record<string, unknown>;
type Work = <T,>(action: string, payload: Row) => Promise<T>;
type WorkbookRef = { source: string; member: string; name: string; supported: boolean };
type Project = { source: string; recording_groups: number; members: number; workbooks: WorkbookRef[] };
type Sheet = { name: string; rows: number; columns: number; state: string; merged: string[] };
type Cell = { value: string; type: string; original: string; cached: boolean; format: string };
type Inspection = {
  sheets: Sheet[]; sha256: string; epoch: string | null;
  headings?: { column: string; header: string }[];
  preview?: { row: number; hidden: boolean; cells: Record<string, Cell> }[];
  eeg32_profile?: { columns: Record<string, string>; last_row: number; interval_count: number; remarks: string[] };
};
type Interval = { source_row: number; condition: string; start_s: number; end_s: number; start_sample: number; end_sample: number };
type Marker = { marker_id: number; sample: number; onset_s: number; code: string; source_type: string };
type MarkerCatalog = { header_clock: string | null; markers: Marker[]; marker_count: number; scope: string; sfreq: number; samples: number };
type Preview = {
  status: string; token: string; source_labels: string[]; error_count: number; errors: { row: number | null; reason: string }[];
  intervals: Interval[]; qc: Row | null; gap_count: number | null; source_rows: number; review_id?: number;
};
type Recording = { recording_id: string; participant_id: string; session_id: string; timeline_review?: number | null };
type Signal = {
  status: string; reason: string | null; channels: string[]; matrix: (number | null)[][]; n_samples: number;
  markers: Marker[]; intervals: Interval[]; excluded_samples: number; segments: Row[]; segment_count: number;
  descriptives: Row[]; preview_range_s?: [number, number]; traces: { channel: string; times_s: number[]; min_uv: (number | null)[]; max_uv: (number | null)[] }[];
};

const field = 'min-h-11 max-w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-3 text-sm text-[var(--text-primary)]';
const button = 'ws-btn min-h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-3 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-50';
const group = 'flex flex-wrap items-end gap-3';
const stack = 'grid min-w-0 gap-2 text-sm text-[var(--text-secondary)]';
const option = (value: string, label = value) => <option key={value} value={value}>{label}</option>;

function input(label: string, value: string, change: (value: string) => void) {
  return <label className={stack}>{label}<input className={field} value={value} onChange={(event) => change(event.target.value)} /></label>;
}
function select(label: string, value: string, change: (value: string) => void, choices: ReactNode) {
  return <label className={stack}>{label}<select className={field} value={value} onChange={(event) => change(event.target.value)}>{choices}</select></label>;
}
function checkbox(label: string, value: boolean, change: (value: boolean) => void) {
  return <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-[var(--text-primary)]"><input type="checkbox" checked={value} onChange={(event) => change(event.target.checked)} />{label}</label>;
}
function table(label: string, rows: Row[], columns: string[]) {
  if (!rows.length) return <p className="text-sm text-[var(--text-secondary)]">No rows available.</p>;
  return <div tabIndex={0} role="region" aria-label={label} className="max-h-96 max-w-full overflow-auto rounded border border-[var(--border-default)]">
    <table className="w-full text-left text-sm"><thead className="sticky top-0 bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]"><tr>
      {columns.map((key) => <th scope="col" className="px-2 py-2" key={key}>{key.replaceAll('_', ' ')}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr className="border-t border-[var(--border-default)] hover:bg-[var(--bg-surface-raised)]/50" key={i}>{columns.map((key) =>
        <td key={key} className="min-w-20 break-words px-2 py-2 text-[var(--text-primary)]">{row[key] == null ? '—' : String(row[key])}</td>)}</tr>)}</tbody></table>
  </div>;
}

const Waveform = memo(function Waveform({ signal }: { signal: Signal }) {
  if (!signal.preview_range_s || !signal.traces.length) return null;
  const [start, end] = signal.preview_range_s;
  const x = (value: number) => 90 + 520 * (value - start) / (end - start);
  const hues = ['#7DC8F0', '#B89BFA', '#79CCAA', '#F2C579'];
  return <figure className="rounded bg-[var(--bg-canvas)] p-3">
    <figcaption className="text-sm text-[var(--text-primary)]">Cleaned waveform · {start.toFixed(3)}–{end.toFixed(3)} s · µV</figcaption>
    <svg role="img" aria-label="Measured cleaned EEG waveform with approved interval and marker overlays" viewBox="0 0 640 260" className="w-full">
      {signal.intervals.filter((r) => r.start_s < end && r.end_s > start).map((r) =>
        <rect key={r.source_row} x={x(Math.max(start, r.start_s))} y="10" width={x(Math.min(end, r.end_s)) - x(Math.max(start, r.start_s))}
          height="232" fill="#43889d" opacity=".2"><title>{r.condition}</title></rect>)}
      {signal.markers.filter((r) => r.onset_s >= start && r.onset_s <= end).map((r) =>
        <line key={r.marker_id} x1={x(r.onset_s)} x2={x(r.onset_s)} y1="10" y2="242" stroke="var(--status-warning)" strokeDasharray="4 3"><title>{r.code}</title></line>)}
      {signal.traces.map((trace, index) => {
        const baseline = 37 + index * 63;
        const peak = Math.max(1, ...[...trace.min_uv, ...trace.max_uv].map((n) => Math.abs(n ?? 0)));
        const y = (value: number) => baseline - value * 25 / peak;
        return <g key={trace.channel}><text x="4" y={baseline} fill={hues[index]} fontSize="11">{trace.channel}</text>
          <text x="4" y={baseline + 13} fill="var(--text-secondary)" fontSize="8">±{peak.toFixed(1)} µV</text>
          {trace.times_s.map((time, i) => trace.min_uv[i] == null || trace.max_uv[i] == null ? null :
            <line key={i} x1={x(time)} x2={x(time)} y1={y(trace.min_uv[i]!)} y2={y(trace.max_uv[i]!)} stroke={hues[index]} strokeWidth="1.15" />)}</g>;
      })}
    </svg>
  </figure>;
});

const Heatmap = memo(function Heatmap({ signal }: { signal: Signal }) {
  if (!signal.matrix.length) return null;
  const size = 440 / signal.channels.length;
  const color = (v: number | null) => v === null ? '#565b64' :
    `hsl(${v < 0 ? 212 : 6} ${45 + Math.abs(v) * 37}% ${87 - Math.abs(v) * 50}%)`;
  return <figure className="rounded bg-[var(--bg-canvas)] p-3">
    <figcaption className="text-sm text-[var(--text-primary)]">{signal.channels.length} × {signal.channels.length} synchronous channel matrix · {signal.n_samples.toLocaleString()} unique samples</figcaption>
    <svg role="img" aria-label="Channel correlation heatmap" viewBox="0 0 550 560" className="w-full max-w-xl">
      {signal.matrix.map((row, i) => row.map((v, j) => <rect key={`${i}-${j}`} width={size} height={size}
        x={95 + j * size} y={90 + i * size} fill={color(v)}>
        <title>{signal.channels[i]} / {signal.channels[j]} · {v?.toFixed(5) ?? 'Undefined'}</title></rect>))}
      {signal.channels.map((name, i) => <g key={name} fill="var(--text-primary)" fontSize={signal.channels.length > 24 ? 9 : 11}>
        <text x="90" y={93 + (i + .5) * size} textAnchor="end">{name}</text>
        <text transform={`translate(${99 + (i + .5) * size} 85) rotate(-62)`}>{name}</text>
      </g>)}
    </svg>
    <p className="text-sm text-[var(--text-secondary)]">Blue −1 · white 0 · red +1 · grey undefined. Descriptive coefficients use samples from the same recording.</p>
  </figure>;
});

export function TimelineWorkbench({ recordings, command, background, task, disabled, refresh, useCorrelation, sources }: {
  recordings: Recording[]; command: Work; background: Work; disabled: boolean;
  sources?: string[];
  task: <T,>(run: () => Promise<T>, receive: (value: T) => void) => Promise<void>;
  refresh: () => Promise<void>; useCorrelation: (scope: Row) => void;
}) {
  const [paths, setPaths] = useState(sources?.join('\n') ?? '');
  const [projects, setProjects] = useState<Project[]>([]);
  const [workbookIndex, setWorkbookIndex] = useState('');
  const [inspection, setInspection] = useState<Inspection>();
  const [sheet, setSheet] = useState('');
  const [header, setHeader] = useState('1');
  const [lastRow, setLastRow] = useState('');
  const [cached, setCached] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [recordingId, setRecordingId] = useState('');
  const [observed, setObserved] = useState<MarkerCatalog>();
  const [matches, setMatches] = useState<Recording[]>();
  const [columns, setColumns] = useState<Record<string, string>>({});
  const [participantKey, setParticipantKey] = useState('');
  const [sessionKey, setSessionKey] = useState('');
  const [ending, setEnding] = useState('end');
  const [durationUnit, setDurationUnit] = useState('seconds');
  const [labels, setLabels] = useState('');
  const [joinEvidence, setJoinEvidence] = useState('');
  const [basis, setBasis] = useState('elapsed');
  const [unit, setUnit] = useState('seconds');
  const [sampleBasis, setSampleBasis] = useState('relative_zero');
  const [timingEvidence, setTimingEvidence] = useState('');
  const [resolution, setResolution] = useState('');
  const [offset, setOffset] = useState('0');
  const [tolerance, setTolerance] = useState('0.02');
  const [clock, setClock] = useState('');
  const [workbookDate, setWorkbookDate] = useState('');
  const [zone, setZone] = useState('');
  const [rollover, setRollover] = useState(false);
  const [anchors, setAnchors] = useState('');
  const [drift, setDrift] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [approved, setApproved] = useState<Interval[]>([]);
  const [actor, setActor] = useState('');
  const [reason, setReason] = useState('');
  const [scope, setScope] = useState('whole');
  const [scopeValue, setScopeValue] = useState('');
  const [method, setMethod] = useState('pearson');
  const [signal, setSignal] = useState<Signal>();
  const [destination, setDestination] = useState('');
  const [exported, setExported] = useState('');
  const workbooks = projects.flatMap((project) => project.workbooks);
  const workbook = workbookIndex === '' ? undefined : workbooks[Number(workbookIndex)];
  const active = recordings.find((row) => row.recording_id === recordingId);
  const change = (update: (value: string) => void) => (value: string) => { update(value); setPreview(undefined); };
  const act = (label: string, click: () => void, off = false, disabledReason?: string) => (
    <button type="button" className={button} disabled={disabled || off} title={disabled || off ? disabledReason : undefined} onClick={click}>{label}</button>
  );
  const browse = (kind: 'folder' | 'timeline_sources', use: (values: string[]) => void) =>
    void task(() => invokeBackend<string[]>('pick_batch_paths', { kind }), use);
  const pathsList = paths.split(/\r?\n/).map((value) => value.trim().replace(/^['"]+|['"]+$/g, '')).filter(Boolean);

  const labelSyntaxInvalid = labels
    .split('\n')
    .some((line) => line.trim() !== '' && line.indexOf('=') < 1);
  const anchorSyntaxInvalid = anchors
    .split('\n')
    .some((line) => {
      if (!line.trim()) return false;
      const parts = line.split('|').map((p) => p.trim());
      return parts.length < 3 || !parts[0] || !parts[1] || !parts[2] || !Number.isInteger(Number(parts[1]));
    });

  function payload() {
    const dictionary = labels.split('\n').filter((value) => value.trim()).map((line) => {
      const sep = line.indexOf('=');
      if (sep < 1) throw new Error('Enter one original label = approved condition on each line.');
      return [line.slice(0, sep).trim(), line.slice(sep + 1).trim()];
    });
    if (new Set(dictionary.map(([key]) => key)).size !== dictionary.length) throw new Error('Each original label must have one mapping.');
    const mapped = Object.fromEntries(dictionary);
    const pairs = anchors.split('\n').filter((value) => value.trim()).map((line) => {
      const [sourceTime, markerId, evidence] = line.split('|').map((part) => part.trim());
      if (!sourceTime || !markerId || !evidence || !Number.isInteger(Number(markerId))) throw new Error('Enter source time | marker ID | evidence for each anchor.');
      return { source_time: sourceTime, marker_id: Number(markerId), evidence };
    });
    return { workbook, sheet, header_row: Number(header), last_row: Number(lastRow) || null, use_cached: cached,
      include_hidden: hidden, recording_id: recordingId, columns, labels: mapped, participant_key: participantKey, session_key: sessionKey,
      ending, duration_unit: durationUnit, join_evidence: joinEvidence,
      timing: { basis, numeric_unit: unit, sample_basis: sampleBasis, evidence: timingEvidence, resolution_s: Number(resolution),
        tolerance_s: Number(tolerance), offset_s: Number(offset), eeg_origin: clock, workbook_date: workbookDate, timezone: zone,
        rollover: rollover ? 'next_day_if_before_origin' : 'none', anchors: pairs, fit_drift: drift } };
  }
  function inspect(includeSheet: boolean) {
    void task(() => command<Inspection>('timeline_workbook', { workbook, sheet: includeSheet ? sheet : undefined,
      header_row: Number(header), use_cached: cached }), (value) => {
      setInspection(value); setPreview(undefined);
      if (!includeSheet) { setSheet(value.sheets[0]?.name ?? ''); setColumns({}); }
    });
  }
  function review(decision?: 'approve' | 'reject') {
    void task(async () => {
      const value = await command<Preview>('timeline_review', { mapping: payload(), token: preview?.token, decision, actor, reason });
      if (value.status === 'VERIFIED') await refresh();
      return value;
    }, (value) => {
      setPreview(value);
      if (value.status === 'VERIFIED') { setApproved(value.intervals); setSignal(undefined); }
    });
  }
  function useEeg32Profile() {
    const profile = inspection?.eeg32_profile;
    if (!profile) return;
    setColumns(profile.columns); setLastRow(String(profile.last_row)); setCached(true);
    setBasis('samples'); setSampleBasis('relative_one'); setEnding('duration'); setDurationUnit('samples');
    setOffset('0'); setTimingEvidence(''); setAnchors(''); setDrift(false); setPreview(undefined);
    setLabels(profile.remarks.map((remark) => remark + ' = ' + remark).join('\n'));
  }
  const signalRequest = { recording_id: recordingId, scope, method, condition: scope === 'condition' ? scopeValue : undefined,
    source_row: scope === 'interval' ? Number(scopeValue) : undefined, candidate_index: scope === 'epoch' ? Number(scopeValue) : undefined };
  const scopeMissing = !active || (scope !== 'whole' && !scopeValue.trim());
  const noReview = !preview || !actor.trim() || !reason.trim();

  const steps = [
    { label: '1. Discover Sources', done: projects.length > 0 },
    { label: '2. Inspect Workbook', done: Boolean(inspection?.headings) },
    { label: '3. Select Recording', done: Boolean(active) },
    { label: '4. Approve Timeline', done: approved.length > 0 || Boolean(active?.timeline_review) },
    { label: '5. Signal & Export', done: Boolean(signal || exported) },
  ];

  return <div className="grid min-w-0 gap-4">
    <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-[11px] sm:grid-cols-5">
      {steps.map((s) => (
        <div
          key={s.label}
          className={`rounded-lg border px-2.5 py-1.5 font-medium ${
            s.done ? 'border-[var(--status-success)]/40 bg-[var(--status-success-bg)] text-[var(--status-success)]' : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]'
          }`}
        >
          {s.label}
        </div>
      ))}
    </div>

    <PanelCard title="Project sources" subtitle="Discover EEG recordings and timeline workbooks. Use Batch EEG to validate and preprocess each selected recording.">
      <div className="grid gap-3">
        <label className={stack}>Local ZIP, RAR, folder or workbook paths
          <textarea className={field} rows={3} value={paths} onChange={(event) => setPaths(event.target.value)} /></label>
        <div className={group}>
          {act('Browse projects and workbooks', () => browse('timeline_sources', (values) => setPaths([...new Set([...pathsList, ...values])].join('\n'))))}
          {act('Browse project folder', () => browse('folder', (values) => setPaths([...new Set([...pathsList, ...values])].join('\n'))))}
          {act('Discover project sources', () => void task(() => background<{ projects: Project[] }>('timeline_discover', { sources: pathsList }),
            (value) => { setProjects(value.projects); setWorkbookIndex(''); setInspection(undefined); setPreview(undefined); }), !pathsList.length, 'Enter at least one local source path.')}
        </div>
        {projects.map((project) => <p className="break-all text-sm text-[var(--text-secondary)]" key={project.source}>
          {project.source} · {project.recording_groups} recording groups · {project.workbooks.length} workbook files · {project.members} source members
        </p>)}
      </div>
    </PanelCard>
    {!!workbooks.length && <PanelCard title="Workbook and sheet inspection">
      <div className="grid gap-3">
        <div className={group}>
          {select('Workbook', workbookIndex, (value) => {
            setWorkbookIndex(value); setInspection(undefined); setSheet(''); setPreview(undefined); setMatches(undefined);
          }, <>{option('', 'Choose a workbook')}{workbooks.map((item, index) => option(String(index), item.name + (item.supported ? '' : ' · XLS adapter unavailable')))}</>)}
          {act('Inspect workbook', () => inspect(false), !workbook?.supported)}
          {inspection && <>
            {select('Worksheet', sheet, (value) => {
              setSheet(value); setInspection({ ...inspection, headings: undefined, preview: undefined }); setColumns({});
              setLastRow(''); setPreview(undefined); setMatches(undefined);
            }, inspection.sheets.map((item) => option(item.name, `${item.name} · ${item.state}`)))}
            {input('Header row', header, change(setHeader))}
            {act('Inspect worksheet cells', () => inspect(true), !sheet)}
          </>}
          {checkbox('Read stored formula values', cached, (value) => { setCached(value); setPreview(undefined); })}
        </div>
        {inspection && <p className="break-all text-sm text-[var(--text-secondary)]">SHA-256 {inspection.sha256} · {inspection.sheets.length} sheets · date base {inspection.epoch ?? 'text table'}</p>}
        {inspection && table('Workbook sheets', inspection.sheets, ['name', 'state', 'rows', 'columns', 'merged'])}
        {inspection?.preview && table('Worksheet cells', inspection.preview.slice(0, 12).flatMap((row) =>
          Object.entries(row.cells).filter(([, cell]) => cell.original).map(([column, cell]) => ({ row: row.row, hidden: row.hidden, column,
            value: cell.value, type: cell.type, format: cell.format, original: cell.type === 'formula' ? cell.original : undefined, cached: cell.cached }))),
          ['row', 'column', 'hidden', 'value', 'type', 'format', 'original', 'cached'])}
      </div>
    </PanelCard>}
    {!recordings.length && <p className="text-sm text-[var(--text-secondary)]">Open a verified batch research workspace in Overview to link a workbook to an EEG recording.</p>}
    {!!recordings.length && <PanelCard title="Recording identity and observed markers">
      <div className="grid gap-3">
        <div className={group}>
          {select('Timeline recording', recordingId, (value) => {
            setRecordingId(value); setObserved(undefined); setPreview(undefined); setApproved([]); setSignal(undefined); setScope('whole'); setScopeValue('');
          }, <>{option('', 'Choose a verified recording')}{recordings.map((r) => option(r.recording_id, `${r.participant_id} · ${r.session_id} · ${r.recording_id}`))}</>)}
          {act('Inspect recorded markers', () => void task(() => command<MarkerCatalog>('timeline_markers', { recording_id: recordingId }), setObserved), !active)}
          {act('Find exact participant matches', () => void task(() => command<{ matches: Recording[] }>('timeline_candidates', { key: participantKey || sheet }),
            (value) => setMatches(value.matches)), !sheet && !participantKey.trim())}
          {act('Load approved timeline', () => void task(() => command<{ review: { payload: { intervals: Interval[] } } | null }>(
            'timeline_open', { recording_id: recordingId }), (value) => { setApproved(value.review?.payload.intervals ?? []); setSignal(undefined); }),
          !active?.timeline_review)}
        </div>
        {matches && <><p className="text-sm text-[var(--text-secondary)]">{matches.length === 1 ? 'One exact key match. Confirm the recording in the selector.' :
          matches.length ? 'Multiple exact matches. Review recording and session identity.' : 'No exact key match. Consult the source roster.'}</p>
          {table('Exact participant matches', matches, ['participant_id', 'session_id', 'recording_id'])}</>}
        {observed && <><p className="text-sm text-[var(--text-primary)]">Recorded source {observed.scope} · {observed.samples} samples at {observed.sfreq} Hz · {observed.marker_count} observed markers</p>
          <p className="text-sm text-[var(--text-secondary)]">Header clock {observed.header_clock ?? 'unavailable'} · confirm clock origin and timezone independently.</p>
          {table('Observed markers', observed.markers, ['marker_id', 'sample', 'onset_s', 'code', 'source_type'])}</>}
      </div>
    </PanelCard>}
    {active && inspection?.headings && <PanelCard title="Map and verify condition intervals">
      <div className="grid gap-3">
        <div className={group}>
          {select('End boundary', ending, change(setEnding), [option('end', 'Explicit end'), option('duration', 'Start plus duration'),
            option('next_start', 'Following timestamp, final row needs duration')])}
          {['condition', 'start', ...(ending === 'end' ? ['end'] : ['duration']), 'marker', 'participant', 'session'].map((role) =>
            <div key={role}>{select(`${role} column`, columns[role] ?? '', change((value) => setColumns({ ...columns, [role]: value })),
              <>{option('', '—')}{inspection.headings!.map((item) => option(item.column, `${item.column} · ${item.header}`))}</>)}</div>)}
          {input('Last source row', lastRow, change(setLastRow))}
          {columns.participant && input('Participant key', participantKey, change(setParticipantKey))}
          {columns.session && input('Session key', sessionKey, change(setSessionKey))}
          {ending !== 'end' && select('Numeric duration unit', durationUnit, change(setDurationUnit), [option('seconds'), option('excel_days'), option('samples')])}
          {inspection?.eeg32_profile && act('Use EEG32 sample positions (' + inspection.eeg32_profile.interval_count + ' remarks)', useEeg32Profile)}
          {checkbox('Include hidden sheet or rows', hidden, (value) => { setHidden(value); setPreview(undefined); })}
        </div>
        <label className={stack}>Condition dictionary · original label = approved condition
          <textarea
            className={`${field} ${labelSyntaxInvalid ? '!border-[var(--status-error)] !bg-[var(--status-error-bg)]' : ''}`}
            rows={3}
            aria-invalid={labelSyntaxInvalid}
            value={labels}
            onChange={(event) => change(setLabels)(event.target.value)}
          /></label>
        {labelSyntaxInvalid && <p className="text-xs text-[var(--status-error)]">Each non-empty line must follow: original label = approved condition</p>}
        <p className="text-sm text-[var(--text-secondary)]">Leave a mapped condition blank to omit that original label explicitly.</p>
        <div className={group}>
          {input('Participant-to-recording evidence', joinEvidence, change(setJoinEvidence))}
          {select('Time basis', basis, change(setBasis), [option('elapsed'), option('clock'), option('samples'), option('markers')])}
          {basis === 'samples' ? select('Sample convention', sampleBasis, change(setSampleBasis),
            [option('relative_zero'), option('relative_one'), option('device_index')]) :
            select('Numeric time unit', unit, change(setUnit), [option('seconds'), option('excel_days')])}
          {input('Timing evidence', timingEvidence, change(setTimingEvidence))}
          {input('Source resolution (s)', resolution, change(setResolution))}
          {input('Offset (s)', offset, change(setOffset))}
          {input('Residual limit (s)', tolerance, change(setTolerance))}
        </div>
        {basis === 'clock' && <div className={group}>
          {input('Verified recording clock (ISO date and time)', clock, change(setClock))}
          {input('Workbook date (YYYY-MM-DD)', workbookDate, change(setWorkbookDate))}
          {input('Timezone or UTC offset', zone, change(setZone))}
          {checkbox('Times before origin roll to next day', rollover, (value) => { setRollover(value); setPreview(undefined); })}
        </div>}
        <details open={basis === 'markers' || undefined}><summary className="cursor-pointer text-sm text-[var(--text-primary)]">Verified marker anchors and drift</summary>
          <label className={`${stack} mt-2`}>One per line · source time | marker ID | evidence
            <textarea
              className={`${field} ${anchorSyntaxInvalid ? '!border-[var(--status-error)] !bg-[var(--status-error-bg)]' : ''}`}
              rows={3}
              aria-invalid={anchorSyntaxInvalid}
              value={anchors}
              onChange={(event) => change(setAnchors)(event.target.value)}
            /></label>
          {anchorSyntaxInvalid && <p className="text-xs text-[var(--status-error)]">Each non-empty anchor line must follow: source time | integer marker ID | evidence</p>}
          {checkbox('Fit drift using three or more anchors', drift, (value) => { setDrift(value); setPreview(undefined); })}
        </details>
        <div>{act('Preview alignment', () => review(), !columns.condition || !columns.start || labelSyntaxInvalid || anchorSyntaxInvalid, 'Select condition and start columns first.')}</div>
        {preview && <>
          <p role="status" className="text-sm text-[var(--text-primary)]">{preview.status} · {preview.source_rows} applicable source rows · {preview.error_count} blocking issues · {preview.gap_count ?? '—'} gaps</p>
          <p className="break-words text-sm text-[var(--text-secondary)]">Observed labels · {preview.source_labels.join(', ') || 'None'}</p>
          {preview.qc && table('Synchronization QC', [preview.qc], ['confidence', 'offset_s', 'drift_ppm', 'anchor_count', 'max_residual_s', 'uncertainty_floor_s'])}
          {!!preview.errors.length && table('Alignment issues', preview.errors, ['row', 'reason'])}
          {table('Timeline proposal', preview.intervals, ['source_row', 'condition', 'start_s', 'end_s', 'start_sample', 'end_sample'])}
          <div className={group}>{input('Timeline reviewer', actor, setActor)}{input('Timeline review reason', reason, setReason)}
            {act('Approve alignment', () => review('approve'), noReview || preview.status !== 'READY_FOR_REVIEW', 'Requires READY_FOR_REVIEW status plus reviewer and reason.')}
            {act('Reject alignment', () => review('reject'), noReview || !['READY_FOR_REVIEW', 'REVIEW_REQUIRED'].includes(preview.status))}</div>
        </>}
      </div>
    </PanelCard>}
    {active && <PanelCard title="Cleaned signal, segments and synchronous EDA">
      <div className="grid gap-3">
        {!!approved.length && table('Approved intervals', approved, ['source_row', 'condition', 'start_s', 'end_s', 'start_sample', 'end_sample'])}
        <div className={group}>
          {select('Signal scope', scope, (value) => { setScope(value); setScopeValue(''); setSignal(undefined); },
            <>{option('whole', 'Whole retained recording')}{option('epoch', 'Retained epoch')}
              {!!approved.length && <>{option('interval', 'Approved interval')}{option('condition', 'Approved condition')}</>}</>)}
          {scope === 'epoch' && input('Retained candidate index', scopeValue, (value) => { setScopeValue(value); setSignal(undefined); })}
          {scope === 'interval' && select('Source row', scopeValue, (value) => { setScopeValue(value); setSignal(undefined); },
            <>{option('', 'Choose an interval')}{approved.map((row) => option(String(row.source_row), `${row.source_row} · ${row.condition}`))}</>)}
          {scope === 'condition' && select('Approved condition', scopeValue, (value) => { setScopeValue(value); setSignal(undefined); },
            <>{option('', 'Choose a condition')}{[...new Set(approved.map((r) => r.condition))].map((item) => option(item))}</>)}
          {select('Synchronous correlation', method, (value) => { setMethod(value); setSignal(undefined); }, [option('pearson'), option('spearman')])}
          {act('Inspect signal and compute correlation', () => void task(() => background<Signal>('timeline_signal', signalRequest), setSignal), scopeMissing)}
        </div>
        {signal && <>
          <p role="status" className="text-sm text-[var(--status-success)]">{signal.status} · {signal.n_samples} retained samples · {signal.excluded_samples} excluded · {signal.segment_count} contiguous segments</p>
          {signal.reason && <p className="text-sm text-[var(--text-secondary)]">{signal.reason}</p>}
          <Waveform signal={signal} /><Heatmap signal={signal} />
          {table('Channel descriptives', signal.descriptives, ['channel', 'unit', 'n', 'missing', 'mean', 'sample_sd', 'variance', 'min', 'max', 'median', 'rms'])}
          <details><summary className="cursor-pointer text-sm text-[var(--text-secondary)]">Retained segment index</summary>{table('Retained segment index', signal.segments, ['start_sample', 'end_sample', 'start_s', 'end_s', 'n_samples'])}</details>
          <div>{act('Use correlation in statistics export', () => useCorrelation(signalRequest), !signal.n_samples)}</div>
        </>}
        {(scope === 'interval' || scope === 'condition') && <div className={group}>
          {input('Cleaned segment destination', destination, setDestination)}
          {act('Browse segment destination', () => browse('folder', (values) => { if (values[0]) setDestination(values[0]); }))}
          {act('Export cleaned FIF segments', () => void task(() => background<{ path: string }>('timeline_segments',
            { ...signalRequest, destination: destination.trim() }), (value) => setExported(value.path)), scopeMissing || !destination.trim())}
        </div>}
        {exported && <div className="space-y-2">
          <p role="status" className="break-all text-sm text-[var(--status-success)]">Cleaned segments saved to {exported}</p>
          <ExportArtifactPanel title="Exported Cleaned Segments" paths={[{ label: 'Segments Folder', path: exported }]} />
        </div>}
      </div>
    </PanelCard>}
  </div>;
}
