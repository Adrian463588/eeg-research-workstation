import { useState } from 'react';
import { cancelJob, invokeBackend, isTauriRuntime, trackJobProgress } from '../lib/ipc';
import { PanelCard, QCNotice, SessionHeader } from '../components/WorkstationPrimitives';
import type { JobAccepted } from '../types/eeg';

interface ReviewRow {
  id: string;
  folder: string;
  source_name?: string | null;
  stem: string;
  participant: string;
  selected: string | null;
  alternatives: { ref: string; path: string; bytes: number }[];
  excluded?: boolean;
  study_group?: string;
  visit?: 'pre' | 'post' | '';
}

interface BatchReview {
  sources: string[];
  signature: string;
  member_count: number;
  expanded_bytes: number;
  ignored: Record<string, number>;
  groups: ReviewRow[];
}

interface BatchResult {
  path: string;
  state: string;
  elapsed_s: number;
  succeeded: number;
  failed: number;
  skipped: number;
  reused: number;
  statistics?: { status: string; reason?: string };
  cross_participant_waveform?: { status: string; reason?: string };
  supervised_ml?: { status: string; reason: string };
  records: { recording_id: string; participant_id: string; session_id: string; status: string; detail?: string }[];
}

const field = 'min-h-11 w-full rounded-lg border border-[#434754] bg-[#202229] px-3 text-sm text-[#F5F5F6]';
const button = 'min-h-11 rounded-lg border border-[#434754] bg-[#202229] px-3 text-sm font-medium hover:bg-[#272A34] disabled:opacity-50';
const folderKey = (row: ReviewRow) => [row.source_name, row.folder.split('/')[0]].filter(Boolean).join(' / ');

interface StudyOverview {
  signature: string;
  validated_recordings: number;
  duration_s: number;
  channels: string[];
  source_folders: Record<string, number>;
  recordings: { recording_id: string; verified: boolean; duration_s?: number; sfreq_hz?: number; channels?: string[]; reason?: string }[];
  workbooks: { name: string; worksheets: number; interval_rows: number; unique_candidates: number; ambiguous: number;
    unmatched: number; phases: string[]; reason?: string }[];
}

export function BatchScreen({ openResearch }: { openResearch?: (batch: string, sources: string[]) => void }) {
  const [source, setSource] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [review, setReview] = useState<BatchReview | null>(null);
  const [study, setStudy] = useState<StudyOverview | null>(null);
  const [scopeFolder, setScopeFolder] = useState('');
  const [scopeGroup, setScopeGroup] = useState('');
  const [scopeVisit, setScopeVisit] = useState<ReviewRow['visit']>('');
  const [output, setOutput] = useState('');
  const [preset, setPreset] = useState('research');
  const [seconds, setSeconds] = useState('2');
  const [overlap, setOverlap] = useState('50');
  const [labels, setLabels] = useState('');
  const [design, setDesign] = useState('');
  const [feature, setFeature] = useState('rms_uv');
  const [reference, setReference] = useState('');
  const [approved, setApproved] = useState(false);
  const [working, setWorking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [jobId, setJobId] = useState('');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<BatchResult | null>(null);
  const desktop = isTauriRuntime();
  const busy = scanning || working;

  const invalidateReview = () => { setReview(null); setStudy(null); setApproved(false); setResult(null); };
  const pick = (kind: 'folder' | 'sources' | 'labels') => invokeBackend<string[]>('pick_batch_paths', { kind });
  const showError = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  async function browseSource(kind: 'folder' | 'sources') {
    try {
      const paths = await pick(kind);
      if (!paths.length) return;
      const combined = [...new Set([...picked, ...paths])];
      setPicked(combined);
      setSource(combined.length === 1 ? combined[0] : '');
      invalidateReview();
    } catch (err) { showError(err); }
  }

  async function scan() {
    setScanning(true);
    setError('');
    invalidateReview();
    try {
      const sources = picked.length ? picked : [source.trim().replace(/^['"]|['"]$/g, '')];
      const inventory = await invokeBackend<BatchReview>('scan_batch_sources', { sources });
      setReview(inventory);
      if (inventory.groups.length) await measureStudy(inventory);
    } catch (err) { showError(err); }
    finally { setScanning(false); }
  }

  function amend(groupId: string, values: Partial<ReviewRow>) {
    setReview((current) => current && ({ ...current, groups: current.groups.map((row) =>
      row.id === groupId ? { ...row, ...values } : row) }));
    setApproved(false);
  }

  async function run(request: Record<string, unknown>) {
    setWorking(true);
    setCanceling(false);
    setError('');
    setResult(null);
    setProgress('Starting background worker…');
    try {
      const accepted = await invokeBackend<JobAccepted>('start_batch_job', { request });
      setJobId(accepted.job_id);
      const outcome = await trackJobProgress(accepted.job_id, (_, message) => setProgress(message)).promise;
      setResult(outcome.result as unknown as BatchResult);
      setProgress('');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setProgress(/cancel/i.test(message) ? 'Batch canceled. Resume from its saved output folder.' : '');
      if (!/cancel/i.test(message)) showError(err);
    } finally {
      setJobId('');
      setCanceling(false);
      setWorking(false);
    }
  }

  async function measureStudy(inventory = review) {
    if (!inventory) return;
    setWorking(true); setCanceling(false); setError(''); setProgress('Reading research sources…');
    try {
      const job = await invokeBackend<JobAccepted>('start_research_job', { request: { action: 'experiment_overview', sources: inventory.sources } });
      setJobId(job.job_id);
      const response = await trackJobProgress(job.job_id, (_, message) => setProgress(message)).promise;
      const value = response.result as unknown as StudyOverview;
      if (value.signature !== inventory.signature) throw new Error('The source inventory changed. Scan it again.');
      setStudy(value);
    } catch (err) { showError(err); }
    finally { setWorking(false); setJobId(''); setProgress(''); setCanceling(false); }
  }

  async function browseRunFolder(resume: boolean) {
    try {
      const [folder] = await pick('folder');
      if (!folder) return;
      if (resume) await run({ resume: folder });
      else { setOutput(folder); setApproved(false); }
    } catch (err) { showError(err); }
  }

  const ready = Boolean(review?.groups.some((row) => !row.excluded) && review.groups.every((row) =>
    /^[a-z0-9][a-z0-9_-]{0,31}$/i.test(row.participant) && (row.excluded || (row.selected &&
      ((!row.study_group && !row.visit) || (/^[a-z0-9][a-z0-9_-]{0,31}$/.test(row.study_group ?? '') && row.visit))))))
    && Boolean(output && approved) && Number(seconds) >= 1 && Number(seconds) <= 30
    && Number(overlap) >= 0 && Number(overlap) <= 75 && (design !== 'one_sample_t' || reference !== '');

  const start = () => {
    if (!ready || !review || busy) return;
    void run({ sources: review.sources, signature: review.signature, output, preset, labels_path: labels,
      selections: review.groups.map(({ id, participant, selected, excluded, study_group, visit }) =>
        ({ id, participant, selected, excluded, study_group, visit })),
      epoch_duration_s: Number(seconds), epoch_overlap: Number(overlap) / 100,
      statistics: { design, feature, reference_mean: Number(reference) } });
  };

  const open = (report: boolean) => {
    if (result) void invokeBackend('open_batch_result', { folder: result.path, report }).catch(showError);
  };

  return (
    <div className="space-y-4">
      <SessionHeader title="Batch EEG" subtitle="Review local recordings and process each acquisition independently."
        secondaryActions={[{ label: 'Resume saved batch', disabled: !desktop || busy, onClick: () => { void browseRunFolder(true); } }]} />
      {!desktop && <p role="status">Open the Windows app to scan and run a batch.</p>}
      {error && <QCNotice tone="error" title="Batch action failed" detail={error} />}
      <PanelCard title="Source folders and archives">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 basis-full text-sm lg:flex-1">
            Local source path
            <input className={field} value={source} disabled={busy} placeholder="Folder, ZIP, RAR, or EEG file"
              onChange={(event) => { setSource(event.target.value); setPicked([]); invalidateReview(); }} />
          </label>
          <button className={button} type="button" disabled={!desktop || busy} onClick={() => { void browseSource('sources'); }}>Browse recordings or archive</button>
          <button className={button} type="button" disabled={!desktop || busy} onClick={() => { void browseSource('folder'); }}>Browse folder</button>
          <button className={button} type="button" disabled={!desktop || busy || (!source.trim() && !picked.length)} onClick={() => { void scan(); }}>Scan sources</button>
        </div>
        {picked.length > 1 && <div className="mt-2 flex items-center gap-2 text-sm">
          <p>{picked.length} local sources selected.</p>
          <button type="button" className={button} disabled={busy} onClick={() => {
            setPicked([]); setSource(''); invalidateReview();
          }}>Clear selected sources</button></div>}
        {scanning && <p className="mt-2" role="status">Reading source inventory…</p>}
      </PanelCard>

      {review && <PanelCard title="Review recording sources" subtitle={`${review.member_count} files · ${(review.expanded_bytes / 1024 ** 2).toFixed(1)} MiB declared · ${review.groups.length} acquisitions`}>
        {Object.entries(review.ignored).map(([type, count]) => <p key={type} className="text-sm text-[#A5A8B1]">{count} {type.replaceAll('_', ' ')} entries skipped.</p>)}
        {!review.groups.length && <p role="status">No supported recordings found. Select a folder or archive containing EDF, BDF or FIF recordings.</p>}
        {review.groups.some((row) => row.alternatives.length > 1) && (
          <div className="my-3 flex flex-wrap gap-2">
            {['BDF', 'EDF'].map((ext) => <button key={ext} type="button" className={button} disabled={busy} onClick={() => {
              setReview({ ...review, groups: review.groups.map((row) => {
                const matching = row.alternatives.filter((entry) => entry.path.toUpperCase().endsWith(`.${ext}`));
                return !row.selected && matching.length === 1 ? { ...row, selected: matching[0].ref } : row;
              }) });
              setApproved(false);
            }}>Choose {ext} for unresolved pairs</button>)}
          </div>
        )}
        <div className="grid gap-2 pb-3">
          <button className={button + ' justify-self-start'} disabled={busy} onClick={() => { void measureStudy(); }}>Measure research overview</button>
          {study && <div className="grid gap-2 text-sm">
            <p>{study.validated_recordings} / {study.recordings.length} valid recording headers · {study.channels.length} EEG channel labels · {(study.duration_s / 60).toFixed(1)} acquisition minutes</p>
            <p className="break-words">{Object.entries(study.source_folders).map(([name, count]) => name + ' · ' + count).join(' | ')}</p>
            <ul className="divide-y divide-[#30333C]">{study.workbooks.map((book) => <li className="break-words py-2" key={book.name}>
              {book.name} · {book.worksheets} sheets · {book.interval_rows} remark rows · {book.unique_candidates} unique candidates · {book.ambiguous} ambiguous · {book.unmatched} unmatched
              {book.reason && <p>{book.reason}</p>}
            </li>)}</ul>
          </div>}
          <p className="text-sm text-[#A5A8B1]">To establish a pair, enter the same participant pseudonym and study group for each reviewed pre/post recording.</p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-sm">Source folder<select className={field} disabled={busy} value={scopeFolder} onChange={(e) => setScopeFolder(e.target.value)}>
              <option value="">Choose a folder</option>{[...new Set(review.groups.map(folderKey))].map((key) => <option value={key} key={key}>{key}</option>)}
            </select></label>
            <label className="grid gap-1 text-sm">Folder study group<input className={field} disabled={busy} value={scopeGroup} onChange={(e) => setScopeGroup(e.target.value)} /></label>
            <label className="grid gap-1 text-sm">Folder visit<select className={field} disabled={busy} value={scopeVisit} onChange={(e) => setScopeVisit(e.target.value as ReviewRow['visit'])}>
              <option value="">Choose visit</option><option value="pre">Pre</option><option value="post">Post</option>
            </select></label>
            <button className={button} disabled={busy || !scopeFolder || !scopeVisit || !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(scopeGroup)}
              onClick={() => {
                setReview((current) => current && ({ ...current, groups: current.groups.map((row) =>
                  folderKey(row) === scopeFolder && !row.excluded ? { ...row, study_group: scopeGroup, visit: scopeVisit } : row) }));
                setApproved(false);
              }}>Assign group and visit to folder</button>
          </div>
        </div>
        <ul className="divide-y divide-[#30333C]">
          {review.groups.map((row) => <li key={row.id} className="grid items-end gap-2 py-3 text-sm md:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_minmax(0,2fr)_auto]">
            <p className="break-all">{row.id} · {row.source_name && `${row.source_name} · `}{row.folder} · {row.stem}</p>
            <label>Participant<input className={field} disabled={busy} value={row.participant} onChange={(e) => amend(row.id, { participant: e.target.value })} /></label>
            <label>Recording source<select className={field} disabled={busy || row.excluded} value={row.selected ?? ''}
              onChange={(e) => amend(row.id, { selected: e.target.value || null })}>
              <option value="">Choose one source</option>
              {row.alternatives.map((entry) => <option key={entry.ref} value={entry.ref}>{entry.path}</option>)}
            </select></label>
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={Boolean(row.excluded)} disabled={busy}
              onChange={(e) => amend(row.id, { excluded: e.target.checked })} />Exclude</label>
            <label>Study group<input className={field} disabled={busy || row.excluded} value={row.study_group ?? ''}
              onChange={(e) => amend(row.id, { study_group: e.target.value })} /></label>
            <label>Measurement visit<select className={field} disabled={busy || row.excluded} value={row.visit ?? ''}
              onChange={(e) => amend(row.id, { visit: e.target.value as ReviewRow['visit'] })}>
              <option value="">Unassigned</option><option value="pre">Pre</option><option value="post">Post</option>
            </select></label>
            {study?.recordings.filter((recording) => recording.recording_id === row.id).map((recording) =>
              <p key={recording.recording_id} className="break-words">{recording.reason ??
                [recording.channels?.length + ' ch', recording.sfreq_hz + ' Hz', recording.duration_s?.toFixed(1) + ' s'].join(' · ')}</p>)}
          </li>)}
        </ul>
      </PanelCard>}

      {review && review.groups.length > 0 && <PanelCard title="Output and processing">
        <fieldset disabled={busy} className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 basis-full text-sm lg:flex-1">Output folder
              <input className={field} value={output} onChange={(e) => { setOutput(e.target.value); setApproved(false); }} />
            </label>
            <button type="button" className={button} onClick={() => { void browseRunFolder(false); }}>Choose output folder</button>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label>Cleaning preset<select className={field} value={preset} onChange={(e) => { setPreset(e.target.value); setApproved(false); }}>
              <option value="research">Research default</option><option value="strict">Strict amplitude QC</option>
            </select></label>
            <label>Epoch duration (seconds)<input className={field} type="number" min="1" max="30" value={seconds} onChange={(e) => { setSeconds(e.target.value); setApproved(false); }} /></label>
            <label>Epoch overlap (%)<input className={field} type="number" min="0" max="75" value={overlap} onChange={(e) => { setOverlap(e.target.value); setApproved(false); }} /></label>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 basis-full text-sm lg:flex-1">Verified condition mapping (CSV/XLSX, optional)
              <input className={field} value={labels} onChange={(e) => { setLabels(e.target.value); setApproved(false); }} />
            </label>
            <button type="button" className={button} onClick={() => { void pick('labels').then(([path]) => {
              if (path) { setLabels(path); setApproved(false); }
            }).catch(showError); }}>Browse mapping</button>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label>Study test<select className={field} value={design} onChange={(e) => { setDesign(e.target.value); setApproved(false); }}>
              <option value="">Descriptives and correlations</option><option value="one_sample_t">One-sample t-test</option>
              <option value="welch_t">Welch independent t-test</option><option value="paired_t">Paired t-test</option>
              <option value="one_way_anova">One-way ANOVA</option><option value="welch_anova">Welch ANOVA</option>
              <option value="rm_anova">Repeated-measures ANOVA</option>
            </select></label>
            {design && <label>Feature<select className={field} value={feature} onChange={(e) => { setFeature(e.target.value); setApproved(false); }}>
              <option value="rms_uv">RMS</option><option value="mean_uv">Mean amplitude</option><option value="alpha_abs_uv2">Alpha power</option>
            </select></label>}
            {design === 'one_sample_t' && <label>Reference mean<input className={field} type="number" step="any" value={reference} onChange={(e) => { setReference(e.target.value); setApproved(false); }} /></label>}
          </div>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />Approve participant mappings, sources and processing settings</label>
          <button type="button" className={`${button} border-[#E5484D] bg-[#B7353B]`} disabled={!ready || busy} onClick={start}>Run approved batch</button>
        </fieldset>
      </PanelCard>}

      {(working || progress) && <PanelCard title="Batch progress">
        <p role="status" className="text-sm">{canceling ? 'Waiting for cancellation…' : progress}</p>
        {working && <button type="button" className={`${button} mt-2`} disabled={!jobId || canceling} onClick={() => {
          setCanceling(true);
          void cancelJob(jobId).catch((err: unknown) => { showError(err); setCanceling(false); });
        }}>Cancel batch</button>}
      </PanelCard>}
      {result && <PanelCard title={result.state.replaceAll('_', ' ')} subtitle={`${result.succeeded} succeeded · ${result.failed} failed · ${result.skipped} skipped · ${result.reused} reused · ${result.elapsed_s} s`}>
        <p className="break-all text-sm text-[#A5A8B1]">{result.path}</p>
        <div className="my-3 flex flex-wrap gap-2">
          <button className={button} type="button" onClick={() => open(false)}>Open output folder</button>
          <button className={button} type="button" onClick={() => open(true)}>Open batch report</button>
          {openResearch && result.succeeded > 0 && <button className={button} type="button"
            onClick={() => openResearch(result.path, review?.sources ?? [])}>Continue to Research Workbench</button>}
        </div>
        {result.statistics && <p className="text-sm">Study tests {result.statistics.status.replaceAll('_', ' ')}. {result.statistics.reason}</p>}
        {result.cross_participant_waveform && <p className="text-sm">Cross-participant waveform correlation {result.cross_participant_waveform.status.replaceAll('_', ' ')}. {result.cross_participant_waveform.reason}</p>}
        {result.supervised_ml && <p className="text-sm">Supervised ML {result.supervised_ml.status.replaceAll('_', ' ')}. {result.supervised_ml.reason}</p>}
        <ul className="mt-3 divide-y divide-[#30333C] text-sm">
          {result.records.map((row) => <li className="break-words py-2" key={row.recording_id}>{row.participant_id} · {row.session_id} · {row.status}{row.detail && ` · ${row.detail}`}</li>)}
        </ul>
      </PanelCard>}
    </div>
  );
}
