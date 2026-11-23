import { useEffect, useRef, useState } from 'react';
import { cancelJob, invokeBackend, isTauriRuntime, openLocalFolder, trackJobProgress } from '../lib/ipc';
import { InteractiveQeeg, type ChannelReview } from './InteractiveQeeg';

export type QeegSeed = { source: 'batch' | 'workspace'; path: string; nonce: number };
type Source = { source: 'single'; single_id: string } | Omit<QeegSeed, 'nonce'>;
type RecordRow = {
  recording_id: string; participant_id: string; session_id: string;
  conditions: string[]; review_id: number | null; review?: string; reason?: string;
};
type Catalog = { records: RecordRow[]; unavailable: RecordRow[]; normative: string };
type Selection = { recording_id: string; selection?: { condition: string; review_id: number } };
type Inspection = {
  channels: string[]; excluded: Record<string, string>; passband_hz: number[]; reference: string;
  duration_s: number | null; channel_details: ChannelReview[];
  montage: { source: string; issue: string | null; code?: string; mapping: Record<string, string>;
    spatial_exclusions?: Record<string, string> };
};
type Result = { items: { item: number; label: string; status: string; issue: string | null }[]; normative: string };
type Power = {
  role: string; channel: string; band: string; absolute_uv2: number | null;
  relative_percent: number | null; log_power_db?: number | null; status: string;
};
type Preview = {
  png: string | null; rows: Power[]; folder: string; status: string; issue: string | null; code?: string;
  excluded: Record<string, string>[]; manifest_sha256: string;
};

const defaults: Record<string, number[]> = { Delta: [1, 4], Theta: [4, 8], Alpha: [8, 13], Beta: [13, 30], Gamma: [30, 45] };
const EEG32_PRESET: Record<string, number[]> = {
  Delta: [0.8, 3.8],
  Theta: [4.0, 7.8],
  Alpha1: [8.0, 9.8],
  Alpha2: [10.0, 12.8],
  Beta1: [13.0, 19.8],
  Beta2: [20.0, 30.0],
};
const savedRun = 'eeg:last-qeeg-run';
const action = 'min-h-11 rounded-lg border border-[#434754] bg-[#202229] px-3 py-2 text-sm hover:bg-[#272A34] active:bg-[#30333C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F25F63] disabled:opacity-50 disabled:cursor-not-allowed';
const primary = `${action} !border-[#C63338] !bg-[#C63338] text-white hover:!bg-[#D63E43] active:!bg-[#A8292E]`;
const control = 'min-h-11 w-full rounded-lg border border-[#434754] bg-[#111216] px-3 py-2 focus-visible:outline-2 focus-visible:outline-[#F25F63]';
const surface = 'min-w-0 rounded-xl border border-[#30333C] bg-[#17191E] p-4';
const label = (row: RecordRow) => `${row.participant_id} / ${row.session_id} · ${row.recording_id}`;
const format = (value: number | null) => value === null ? 'Unavailable' : value.toPrecision(5);
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

function command<T>(request: Record<string, unknown>) {
  return invokeBackend<T>('qeeg_command', { request });
}

export function QeegScreen({ recordingId, seed }: { recordingId?: string; seed?: QeegSeed }) {
  const [source, setSource] = useState<Source>();
  const [catalog, setCatalog] = useState<Catalog>();
  const [record, setRecord] = useState('');
  const [condition, setCondition] = useState('');
  const [selections, setSelections] = useState<Selection[]>([]);
  const [pair, setPair] = useState(false);
  const [pairReviewer, setPairReviewer] = useState('');
  const [standard, setStandard] = useState('');
  const [reviewer, setReviewer] = useState('');
  const [aliases, setAliases] = useState('');
  const [useProposals, setUseProposals] = useState(false);
  const [allowSubset, setAllowSubset] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [interactive, setInteractive] = useState(false);
  const [windowS, setWindowS] = useState(2);
  const [overlap, setOverlap] = useState(50);
  const [fft, setFft] = useState(1);
  const [reference, setReference] = useState([1, 45]);
  const [preset, setPreset] = useState<'research' | 'eeg32'>('research');
  const [bands, setBands] = useState<Record<string, number[]>>(defaults);
  const [labels, setLabels] = useState(false);
  const [contours, setContours] = useState(0);
  const [inspection, setInspection] = useState<Inspection>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [jobId, setJobId] = useState('');
  const [runId, setRunId] = useState(() => localStorage.getItem(savedRun) ?? '');
  const [progress, setProgress] = useState<number | null>(null);
  const [stage, setStage] = useState('');
  const [result, setResult] = useState<Result>();
  const [preview, setPreview] = useState<Preview>();
  const [band, setBand] = useState('Alpha');

  const current = catalog?.records.find((r) => r.recording_id === record);
  const selected: Selection | undefined = current ? {
    recording_id: current.recording_id,
    ...(condition && current.review_id ? { selection: { condition, review_id: current.review_id } } : {}),
  } : undefined;
  const desktop = isTauriRuntime();
  const reviewerInputRef = useRef<HTMLInputElement>(null);
  const missingReviewer = Boolean(standard && !reviewer.trim());
  const needsMontageReview = preview?.code === 'MONTAGE_REVIEW_REQUIRED' ||
    Boolean(result?.items.some((it) => it.status === 'NUMERIC_ONLY' && /montage/i.test(it.issue ?? '')));

  function focusReviewer() {
    reviewerInputRef.current?.focus();
    reviewerInputRef.current?.scrollIntoView?.({ block: 'center' });
  }

  function applyStandard1020Proposals() {
    setStandard('standard_1020');
    setUseProposals(true);
    setAllowSubset(true);
    setInspection(undefined);
    setInteractive(false);
    setNotice('');
    if (!current && recordingId) {
      load({ source: 'single', single_id: recordingId });
    }
    if (!reviewer.trim()) {
      setTimeout(() => focusReviewer(), 0);
    }
  }

  function montage() {
    if (!standard) return {};
    if (!reviewer.trim()) throw new Error('Enter the researcher who reviewed this montage.');
    const mapping: Record<string, string> = Object.create(null);
    for (const line of aliases.split('\n').map((line) => line.trim()).filter(Boolean)) {
      const [original, mapped, extra] = line.split('=').map((word) => word.trim());
      if (!original || !mapped || extra !== undefined || Object.hasOwn(mapping, original)) {
        throw new Error('Enter one unique recording label and electrode name per line, separated by =.');
      }
      mapping[original] = mapped;
    }
    return { standard, reviewer: reviewer.trim(), aliases: mapping,
      use_proposals: useProposals, allow_subset: allowSubset };
  }

  function settings() {
    return { window_s: windowS, overlap: overlap / 100, fft_multiplier: fft, reference_hz: reference,
      bands, montage: montage(), labels, contours, log_power: showLog };
  }

  async function perform<T>(title: string, work: () => Promise<T>, done: (value: T) => void) {
    setBusy(title);
    setNotice('');
    try { done(await work()); }
    catch (error) { setNotice(message(error)); }
    finally { setBusy(''); }
  }

  function load(next: Source) {
    void perform('Reading published recording inventory', () => command<Catalog>({ ...next, action: 'catalog' }), (value) => {
      setSource(next);
      setCatalog(value);
      setSelections([]);
      setPair(false);
      setPairReviewer('');
      setCondition('');
      setInspection(undefined);
      setInteractive(false);
      setRecord(value.records[0]?.recording_id ?? '');
    });
  }

  useEffect(() => {
    if (seed) load({ source: seed.source, path: seed.path });
    // Each entry point supplies a new seed when the user opens a source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  async function choose(kind: 'batch' | 'workspace') {
    try {
      const paths = await invokeBackend<string[]>('pick_batch_paths', { kind: 'folder' });
      if (paths[0]) load({ source: kind, path: paths[0] });
    } catch (error) { setNotice(message(error)); }
  }

  function inspect() {
    let nextMontage: Record<string, unknown>;
    try {
      nextMontage = montage();
    } catch (error) {
      setNotice(message(error));
      if (missingReviewer) focusReviewer();
      return;
    }
    void perform('Inspecting channel types and coordinates', () => command<Inspection>({
      ...source, action: 'inspect', recording_id: record, montage: nextMontage,
    }), setInspection);
  }

  const toAnalyze = selections.length ? selections : selected ? [selected] : [];
  const canRun = Boolean(source && toAnalyze.length && (!pair || (selections.length === 2 && pairReviewer.trim())));
  function run(resume?: string) {
    let nextSettings: Record<string, unknown> | undefined;
    if (!resume) {
      try {
        nextSettings = settings();
      } catch (error) {
        setNotice(message(error));
        if (missingReviewer) focusReviewer();
        return;
      }
    }
    setPreview(undefined);
    setResult(undefined);
    setProgress(null);
    setStage('Starting background worker');
    void perform('Analyzing cleaned EEG', async () => {
      const request = resume ? {} : {
        ...source, selections: toAnalyze, pair_reviewer: pair ? pairReviewer.trim() : null,
        settings: nextSettings,
      };
      const job = await invokeBackend<{ job_id: string; run_id: string }>('start_qeeg_job', { request, resume });
      setJobId(job.job_id);
      setRunId(job.run_id);
      localStorage.setItem(savedRun, job.run_id);
      try {
        const tracked = trackJobProgress(job.job_id, (pct, text) => { setProgress(pct); setStage(text); });
        const finalResult = (await tracked.promise).result as Result;
        let autoPreview: Preview | undefined;
        if (finalResult.items.length === 1 && finalResult.items[0].status !== 'FAILED') {
          try {
            autoPreview = await command<Preview>({ action: 'preview', run_id: job.run_id, item: finalResult.items[0].item });
          } catch {
            autoPreview = undefined;
          }
        }
        return { finalResult, autoPreview };
      } finally {
        setJobId('');
      }
    }, ({ finalResult, autoPreview }) => {
      setResult(finalResult);
      if (autoPreview) setPreview(autoPreview);
    });
  }

  function reopen() {
    void perform('Checking saved QEEG job', async () => {
      const saved = await command<Result | null>({ action: 'state', run_id: runId });
      let autoPreview: Preview | undefined;
      if (saved && saved.items.length === 1 && saved.items[0].status !== 'FAILED') {
        try {
          autoPreview = await command<Preview>({ action: 'preview', run_id: runId, item: saved.items[0].item });
        } catch {
          autoPreview = undefined;
        }
      }
      return { saved, autoPreview };
    }, ({ saved, autoPreview }) => {
      if (saved) {
        setResult(saved);
        if (autoPreview) setPreview(autoPreview);
      } else {
        setNotice('This run was interrupted. Resume to verify and reuse completed outputs.');
      }
    });
  }

  function openPreview(item: number) {
    setPreview(undefined);
    void perform('Verifying saved figure and channel table',
      () => command<Preview>({ action: 'preview', run_id: runId, item }), setPreview);
  }

  return (
    <section className="grid min-w-0 gap-4" aria-label="QEEG Brain Mapping">
      <p className="text-sm text-[#A5A8B1]">Estimate band power from cleaned EEG. Review sensor locations and export the figures with their measurement tables.</p>
      {!desktop && <p role="status">Open the Windows desktop app to process cleaned recordings.</p>}
      {notice && <p role="alert" className="rounded-lg border border-[#9D4A50] bg-[#351B1E] p-3 text-[#F5F5F6]">{notice}</p>}
      {interactive && <button type="button" className={action + ' justify-self-start'} onClick={() => setInteractive(false)}>
        Back to mapping setup
      </button>}
      <div className={interactive ? 'hidden' : 'grid gap-4 xl:grid-cols-[minmax(310px,1fr)_minmax(0,2fr)]'}>
        <fieldset disabled={!!busy || !desktop} className={`${surface} grid content-start gap-3`}>
          <legend className="px-1 font-semibold">Analysis setup</legend>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
            <button type="button" className={action} disabled={!recordingId} onClick={() => recordingId && load({ source: 'single', single_id: recordingId })}>Use current cleaned recording</button>
            <button type="button" className={action} onClick={() => void choose('batch')}>Open completed batch</button>
            <button type="button" className={action} onClick={() => void choose('workspace')}>Open Research Workspace</button>
          </div>
          {catalog && (
            <>
              <p className="text-sm text-[#A5A8B1]">{catalog.records.length} eligible recordings</p>
              {catalog.unavailable.length > 0 && (
                <details className="break-words text-sm">
                  <summary className="py-3">Unavailable recordings ({catalog.unavailable.length})</summary>
                  <ul>{catalog.unavailable.map((row) => <li key={row.recording_id}>{label(row)} · {row.reason}</li>)}</ul>
                </details>
              )}
              {catalog.records.length > 0 && (
                <label className="grid gap-1 text-sm">Recording
                  <select className={control} value={record} onChange={(event) => {
                    setRecord(event.target.value); setCondition(''); setInspection(undefined);
                  }}>
                    {catalog.records.map((row) => <option key={row.recording_id} value={row.recording_id}>{label(row)}</option>)}
                  </select>
                </label>
              )}
              {!!current?.conditions.length && (
                <label className="grid gap-1 text-sm">Verified condition
                  <select className={control} value={condition} onChange={(event) => setCondition(event.target.value)}>
                    <option value="">All retained EEG</option>
                    {current.conditions.map((name) => <option key={name}>{name}</option>)}
                  </select>
                </label>
              )}
              {source?.source === 'workspace' && current && !current.conditions.length && (
                <p className="text-sm text-[#A5A8B1]">Approve aligned intervals in the Timeline workbench to map conditions.</p>
              )}
              {current && source?.source !== 'single' && (
                <>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={action} disabled={!selected || selections.length >= 128 ||
                      selections.some((entry) => JSON.stringify(entry) === JSON.stringify(selected))}
                    onClick={() => selected && setSelections([...selections, selected])}>Add selection</button>
                    {catalog.records.length > 1 && catalog.records.length <= 128 && !pair && (
                      <button type="button" className={action} onClick={() =>
                        setSelections(catalog.records.map((row) => ({ recording_id: row.recording_id })))}>
                        Add all eligible
                      </button>
                    )}
                  </div>
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input type="checkbox" checked={pair} onChange={(event) => setPair(event.target.checked)} />
                    Compare two reviewed selections
                  </label>
                  {!!selections.length && (
                    <ol aria-label="Analysis selections" className="grid gap-1 text-sm">
                      {selections.map((entry, index) => (
                        <li className="flex items-center justify-between gap-2" key={JSON.stringify(entry)}>
                          <span className="min-w-0 break-words">
                            {pair && index < 2 ? `${index === 0 ? 'Before' : 'After'} · ` : ''}
                            {label(catalog.records.find((row) => row.recording_id === entry.recording_id)!)}
                            {entry.selection ? ` · ${entry.selection.condition}` : ''}
                          </span>
                          <button type="button" className={action} aria-label={`Remove selection ${index + 1}`}
                            onClick={() => setSelections(selections.filter((_, i) => i !== index))}>Remove</button>
                        </li>
                      ))}
                    </ol>
                  )}
                  {pair && (
                    <label className="grid gap-1 text-sm">Pair reviewer
                      <input className={control} value={pairReviewer} maxLength={80} onChange={(event) => setPairReviewer(event.target.value)} aria-describedby="qeeg-pair-help" />
                      <span id="qeeg-pair-help" className="text-[#A5A8B1]">Confirm participant identity, matching reference and the before/after order.</span>
                    </label>
                  )}
                </>
              )}
              {current && (
                <>
                  <label className="grid gap-1 text-sm">Electrode positions
                    <select className={control} value={standard} onChange={(event) => {
                      const nextStandard = event.target.value;
                      setStandard(nextStandard);
                      setInspection(undefined);
                      if (nextStandard && !reviewer.trim()) {
                        setTimeout(() => focusReviewer(), 0);
                      }
                    }}>
                      <option value="">Digitized head coordinates</option>
                      <option value="standard_1020">Reviewed standard 10–20</option>
                      <option value="standard_1005">Reviewed standard 10–05</option>
                    </select>
                  </label>
                  {standard && (
                    <>
                      <div className="grid gap-1 text-sm">
                        <label htmlFor="qeeg-montage-reviewer" className="font-medium">
                          Montage reviewer <span className="text-xs font-normal text-[#FCA5A5]">(required for standard montage)</span>
                        </label>
                        <input
                          id="qeeg-montage-reviewer"
                          ref={reviewerInputRef}
                          className={missingReviewer ? `${control} !border-[#E5484D]` : control}
                          value={reviewer}
                          maxLength={80}
                          required
                          placeholder="e.g. Dr. Researcher"
                          aria-invalid={missingReviewer || undefined}
                          aria-describedby="qeeg-reviewer-help"
                          onChange={(event) => { setReviewer(event.target.value); setInspection(undefined); setNotice(''); }}
                        />
                        <span id="qeeg-reviewer-help" className={missingReviewer ? 'text-xs text-[#E0AF5A]' : 'text-xs text-[#A5A8B1]'}>
                          {missingReviewer
                            ? "Enter the reviewing researcher's name before inspecting electrodes or generating scalp maps."
                            : 'Recorded in methods.json for montage provenance.'}
                        </span>
                      </div>
                      <label className="grid gap-1 text-sm">Electrode aliases (optional)
                        <textarea className={control} value={aliases} onChange={(event) => { setAliases(event.target.value); setInspection(undefined); }}
                          aria-describedby="qeeg-alias-help" />
                        <span id="qeeg-alias-help" className="text-[#A5A8B1]">Enter one reviewed mapping per line, for example EEG Fp1=Fp1.</span>
                      </label>
                      <label className="flex min-h-11 items-center gap-2 text-sm">
                        <input type="checkbox" checked={useProposals} onChange={(event) => { setUseProposals(event.target.checked); setInspection(undefined); }} />
                        Use reviewed scalp-site proposals from recorded labels
                      </label>
                      <label className="flex min-h-11 items-center gap-2 text-sm">
                        <input type="checkbox" checked={allowSubset} onChange={(event) => { setAllowSubset(event.target.checked); setInspection(undefined); }} />
                        Omit unmapped channels from the scalp interpolation
                      </label>
                    </>
                  )}
                  <button type="button" className={action} onClick={inspect}>Inspect electrodes</button>
                  {inspection && (
                    <div className="grid gap-1 break-words text-sm">
                      <strong>{inspection.montage.issue ? [inspection.montage.code, inspection.montage.issue].filter(Boolean).join(' · ') : `Verified geometry · ${inspection.montage.source}`}</strong>
                      <span>{inspection.channels.length} EEG channels · {inspection.passband_hz.join('–')} Hz · {inspection.reference} reference</span>
                      <span>{inspection.channels.join(', ')}</span>
                      {Object.keys(inspection.excluded).length > 0 && <span>Excluded · {Object.keys(inspection.excluded).join(', ')}</span>}
                      {Object.keys(inspection.montage.spatial_exclusions ?? {}).length > 0 &&
                        <span>Unverified spatial positions · {Object.keys(inspection.montage.spatial_exclusions ?? {}).join(', ')}</span>}
                      {inspection.montage.code === 'MONTAGE_REVIEW_REQUIRED' && inspection.channel_details.some((r) => r.site) && (
                        <button type="button" className={action} onClick={applyStandard1020Proposals}>
                          Load reviewed standard 10–20 proposals
                        </button>
                      )}
                      <details className="text-sm">
                        <summary className="min-h-11 cursor-pointer py-2">Review channel positions and reference labels</summary>
                        <div className="max-h-64 overflow-auto rounded-lg border border-[#30333C] bg-[#111216]">
                          <table className="w-full text-left text-xs">
                            <thead className="sticky top-0 bg-[#202229] text-[#A5A8B1]">
                              <tr>
                                {['Original', 'Proposed Site', 'Ref', 'Type', 'Region', 'QC', 'Coordinate (m)'].map((col) => (
                                  <th key={col} scope="col" className="px-2 py-1.5 font-semibold">{col}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#30333C]">
                              {inspection.channel_details.map((row) => (
                                <tr key={row.channel}>
                                  <th scope="row" className="px-2 py-1.5 font-mono text-[#F5F5F6]">{row.channel}</th>
                                  <td className="px-2 py-1.5">{inspection.montage.mapping[row.channel] ?? row.site ?? 'unmapped'}</td>
                                  <td className="px-2 py-1.5 text-[#A5A8B1]">{row.reference ?? '—'}</td>
                                  <td className="px-2 py-1.5 text-[#A5A8B1]">{row.type}</td>
                                  <td className="px-2 py-1.5 text-[#A5A8B1]">{row.region}</td>
                                  <td className="px-2 py-1.5">{row.qc}</td>
                                  <td className="px-2 py-1.5 font-mono text-[#A5A8B1]">
                                    {row.coordinate_m ? row.coordinate_m.map((v) => v.toFixed(3)).join(', ') : 'Not verified'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </details>
                      <button type="button" className={action} disabled={!inspection.duration_s}
                        onClick={() => setInteractive(true)}>Open linked signal explorer</button>
                      {!inspection.duration_s && <p>Run cleaning to create a continuous FIF for linked viewing.</p>}
                    </div>
                  )}
                  <button type="button" className={primary} disabled={!canRun} onClick={() => run()}>
                    {pair ? 'Generate comparison' : 'Generate QEEG'}
                  </button>
                  {missingReviewer && (
                    <p className="text-xs text-[#E0AF5A]">Enter Montage reviewer above before clicking {pair ? 'Generate comparison' : 'Generate QEEG'}.</p>
                  )}
                  <details className="text-sm">
                    <summary className="cursor-pointer py-3">Welch and figure settings</summary>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="col-span-2">Band preset
                        <select
                          className={control}
                          value={preset}
                          onChange={(event) => {
                            const next = event.target.value === 'eeg32' ? 'eeg32' : 'research';
                            setPreset(next);
                            const nextBands = next === 'eeg32' ? EEG32_PRESET : defaults;
                            setBands(nextBands);
                            setReference(next === 'eeg32' ? [0.8, 30] : [1, 45]);
                            setBand(next === 'eeg32' ? 'Alpha1' : 'Alpha');
                          }}
                        >
                          <option value="research">Research 5-band (Delta–Gamma)</option>
                          <option value="eeg32">EEG32 6-band (Delta, Theta, Alpha1/2, Beta1/2)</option>
                        </select>
                      </label>
                      <label>Window (s)<input className={control} type="number" min="1" max="16" step=".5" value={windowS} onChange={(event) => setWindowS(event.target.valueAsNumber)} /></label>
                      <label>Overlap (%)<input className={control} type="number" min="0" max="75" value={overlap} onChange={(event) => setOverlap(event.target.valueAsNumber)} /></label>
                      <label>FFT length<select className={control} value={fft} onChange={(event) => setFft(Number(event.target.value))}>
                        {[1, 2, 4].map((n) => <option key={n} value={n}>{n}× window</option>)}
                      </select></label>
                      <label>Contours<input className={control} type="number" min="0" max="8" value={contours} onChange={(event) => setContours(event.target.valueAsNumber)} /></label>
                      {reference.map((value, i) => (
                        <label key={i}>Reference {i === 0 ? 'low' : 'high'} (Hz)
                          <input className={control} type="number" min="0" max="250" step=".5" value={value}
                            onChange={(event) => setReference(reference.map((old, index) => i === index ? event.target.valueAsNumber : old))} />
                        </label>
                      ))}
                      {Object.entries(bands).flatMap(([name, bounds]) => bounds.map((value, i) => (
                        <label key={`${name}-${i}`}>{name} {i === 0 ? 'low' : 'high'} (Hz)
                          <input className={control} type="number" min="0" max="250" step=".5" value={value}
                            onChange={(event) => setBands({ ...bands, [name]: bounds.map((old, index) => i === index ? event.target.valueAsNumber : old) })} />
                        </label>
                      )))}
                      <label className="col-span-2 flex min-h-11 items-center gap-2">
                        <input type="checkbox" checked={labels} onChange={(event) => setLabels(event.target.checked)} /> Label electrodes
                      </label>
                      <label className="col-span-2 flex min-h-11 items-center gap-2">
                        <input type="checkbox" checked={showLog} onChange={(event) => setShowLog(event.target.checked)} /> Include log power (dB re 1 µV²)
                      </label>
                    </div>
                  </details>
                </>
              )}
            </>
          )}
        </fieldset>

        <section aria-label="QEEG results" aria-busy={!!busy} className={`${surface} grid content-start gap-3`}>
          <h2 className="font-semibold">Figures and channel power</h2>
          {busy && (
            <div role="status" className="grid gap-2">
              <p>{jobId ? stage : busy}</p>
              {jobId ? <progress className="h-2 w-full accent-[#E5484D]" aria-label="QEEG background job" max={100} value={progress ?? undefined} />
                : <div aria-hidden="true" className="h-10 rounded-lg bg-[#272A34] motion-safe:animate-pulse" />}
            </div>
          )}
          {jobId && <button type="button" className={action} onClick={() => void cancelJob(jobId).catch((error) => setNotice(message(error)))}>Cancel QEEG job</button>}
          {!result && !busy && <p className="text-sm text-[#A5A8B1]">Select cleaned EEG and generate channel power.</p>}
          {runId && !busy && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={action} onClick={reopen}>Open latest saved result</button>
              {(!result || result.items.some((item) => item.status === 'FAILED')) &&
                <button type="button" className={action} onClick={() => run(runId)}>Resume latest job</button>}
            </div>
          )}
          {result?.items.map((item) => (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#30333C] py-2" key={item.item}>
              <div className="min-w-0 break-words text-sm"><strong>{item.label}</strong>
                <p className="text-[#A5A8B1]">{item.status === 'MAPPED' ? 'Figure and tables ready' : item.issue}</p>
              </div>
              {item.status !== 'FAILED' && <button type="button" disabled={!!busy} className={action} onClick={() => openPreview(item.item)}>View results</button>}
            </div>
          ))}
          {needsMontageReview && !preview?.png && (
            <div className="grid gap-2 rounded-lg border border-[#9A7432] bg-[#241D14] p-3 text-sm text-[#F5F5F6]">
              <strong className="text-[#E0AF5A]">Scalp map requires reviewed Standard 10–20 montage</strong>
              <p className="text-[#F5F5F6]">
                EDF/BDF recordings do not embed 3D digitized head coordinates. Apply reviewed Standard 10–20 mapping (parses 10–20 scalp labels and omits unmapped channels like Add_lead), enter Montage reviewer, then click Generate QEEG.
              </p>
              <div className="flex flex-wrap gap-2">
                {(!standard || !useProposals || !allowSubset) ? (
                  <button type="button" className={primary} onClick={applyStandard1020Proposals}>
                    Setup Standard 10–20 for EEG32
                  </button>
                ) : missingReviewer ? (
                  <button type="button" className={primary} onClick={focusReviewer}>
                    Focus Montage reviewer
                  </button>
                ) : (
                  <button type="button" className={primary} disabled={!canRun || !!busy} onClick={() => run()}>
                    Re-run QEEG with Standard 10–20
                  </button>
                )}
              </div>
            </div>
          )}
          {preview && (() => {
            const previewBands = [...new Set(preview.rows.map((row) => row.band))];
            const bandList = previewBands.length ? previewBands : Object.keys(bands);
            const activeBand = bandList.includes(band) ? band : bandList[0];
            const hasLog = preview.rows.some((row) => row.log_power_db != null);
            const hasDiff = preview.rows.some((row) => row.role === 'After − Before');
            return (
              <>
                {preview.png && <img className="h-auto w-full rounded-lg bg-white" src={`data:image/png;base64,${preview.png}`}
                  alt="Welch band-power scalp maps with electrodes, with corresponding values in the channel table below." />}
                <p className="text-xs text-[#A5A8B1]">
                  {hasDiff
                    ? 'Shared Before/After color limits per band; zero-centered diverging scale for After − Before.'
                    : 'Independent per-band color scales — magnitudes are not directly comparable across different bands.'}
                </p>
                {preview.issue && <p className="text-sm text-[#E0AF5A]">{[preview.code, preview.issue].filter(Boolean).join(' · ')}</p>}
                {preview.excluded.flatMap((row, i) => Object.entries(row).map(([channel, reason]) => (
                  <p className="text-sm text-[#A5A8B1]" key={`${i}-${channel}`}>{channel} excluded · {reason.replaceAll('_', ' ')}</p>
                )))}
                <button type="button" className={action} onClick={() => void openLocalFolder(preview.folder).catch((error) => setNotice(message(error)))}>Open export folder</button>
                <p className="break-all text-xs text-[#A5A8B1]">Manifest SHA-256 {preview.manifest_sha256}</p>
                <label className="grid max-w-52 gap-1 text-sm">Table band
                  <select className={control} value={activeBand} onChange={(event) => setBand(event.target.value)}>
                    {bandList.map((name) => <option key={name}>{name}</option>)}
                  </select>
                </label>
                <div className="max-h-80 overflow-auto focus-visible:outline-2 focus-visible:outline-[#F25F63]" tabIndex={0} role="region" aria-label="Scrollable channel power">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">{activeBand} channel power</caption>
                    <thead className="sticky top-0 bg-[#202229]"><tr>
                      {['Selection', 'Channel', 'Absolute (µV²)', 'Relative (%)', ...(hasLog ? ['Log (dB re 1 µV²)'] : [])].map((name) => <th key={name} scope="col" className="p-2">{name}</th>)}
                    </tr></thead>
                    <tbody>{preview.rows.filter((row) => row.band === activeBand).map((row) => (
                      <tr key={`${row.role}-${row.channel}`} className="border-t border-[#30333C]">
                        <td className="p-2">{row.role}</td><th scope="row" className="p-2">{row.channel}</th>
                        <td className="p-2">{format(row.absolute_uv2)}</td><td className="p-2">{format(row.relative_percent)}</td>
                        {hasLog && <td className="p-2">{format(row.log_power_db ?? null)}</td>}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </>
            );
          })()}
          <p className="text-xs text-[#A5A8B1]">{catalog?.normative ?? 'BLOCKED — VALIDATED REFERENCE REQUIRED'} · Normative Z-scores</p>
        </section>
      </div>
      {interactive && inspection?.duration_s && source && (
        <InteractiveQeeg key={record} source={source} recording={record} duration={inspection.duration_s}
          channelDetails={inspection.channel_details} condition={selected?.selection} settings={settings()} />
      )}
    </section>
  );
}
