import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { cancelJob, invokeBackend, openLocalFolder, trackJobProgress } from '../lib/ipc';

export type ChannelReview = {
  channel: string; type: string; site: string | null; reference: string | null;
  coordinate_m: number[] | null; region: string; qc: 'GOOD' | 'REVIEW' | 'BAD' | 'UNKNOWN';
  reason?: string; eligible: boolean;
  metrics?: { std_uv: number; ptp_uv: number; clip_fraction: number };
};
type Range = [number, number];
type Mode = 'cleaned' | 'raw' | 'both';
type Metric = 'absolute_uv2' | 'relative_percent' | 'log_power_db';
type Trace = { channel: string; min_uv: number[]; max_uv: number[] };
type Signal = {
  start_s: number; end_s: number; mode: Mode; raw: Trace[]; cleaned: Trace[]; overlay_issue?: string;
  annotations: { start: number; end: number; label: string }[];
  spectrogram?: { channel: string; frequency_hz: number[]; times_s: number[]; density_uv2_hz: number[][] };
  cursors: { time_s: number; uv: number }[];
};
type Power = { channel: string; band: string } & Record<Metric, number | null>;
type Spectrum = { role: string; signal: string; frequency_hz: number[]; density_uv2_hz: number[] };
type Movie = { band: string; unit: string; limits: Range; frames: { time_range_s: Range; reason: string | null; png?: string }[] };
type Evidence = {
  png: string | null; folder: string; rows: Power[]; raw_rows: Power[];
  code?: string; issue?: string; time_range_s?: Range; spectra: Spectrum[]; movie: Movie | null;
};
type ExplorerProps = {
  source: Record<string, unknown>; recording: string; duration: number; channelDetails: ChannelReview[];
  condition?: { condition: string; review_id: number };
  settings: { window_s: number; log_power: boolean; bands?: Record<string, number[]>; [key: string]: unknown };
};
type State<T> = { key: string; value?: T; error?: string };
const defaultBands: Record<string, number[]> = { Delta: [1, 4], Theta: [4, 8], Alpha: [8, 13], Beta: [13, 30], Gamma: [30, 45] };
const colors: Record<string, string> = { Frontal: '#7DC8F0', Central: '#79CCAA', Parietal: '#F2C579',
  Occipital: '#B89BFA', Temporal: '#F39487', Unknown: '#A5A8B1' };
const qcBadges: Record<ChannelReview['qc'], string> = {
  GOOD: 'border-[var(--status-success)]/40 bg-[var(--status-success-bg)] text-[var(--status-success)]',
  REVIEW: 'border-[var(--status-warning)]/45 bg-[var(--status-warning-bg)] text-[var(--status-warning)]',
  BAD: 'border-[var(--status-error)]/50 bg-[var(--status-error-bg)] text-[var(--status-error)]',
  UNKNOWN: 'border-[var(--border-strong)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]',
};
const bandShadeColors = ['#1D2D3E', '#2A251A', '#1B2D25', '#2E2226', '#252136', '#242A32'];
const units: Record<Metric, string> = { absolute_uv2: 'µV²', relative_percent: '%', log_power_db: 'dB re 1 µV²' };
const surface = 'min-w-0 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4';
const control = 'ws-btn min-h-11 min-w-0 max-w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-50';
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const time = (seconds: number) => seconds.toFixed(3);
const sorted = (a: number, b: number): Range => [Math.min(a, b), Math.max(a, b)];
const number = (value?: number | null) => value == null ? 'Unavailable' : value.toPrecision(5);
const command = <T,>(request: Record<string, unknown>) => invokeBackend<T>('qeeg_command', { request });
const qcSummaryText = (row: ChannelReview) => {
  const parts: string[] = [`QC: ${row.qc}`];
  if (row.reason) parts.push(row.reason.replaceAll('_', ' '));
  if (row.metrics) {
    parts.push(`std ${row.metrics.std_uv.toFixed(1)} µV`, `ptp ${row.metrics.ptp_uv.toFixed(1)} µV`, `clip ${(row.metrics.clip_fraction * 100).toFixed(2)}%`);
  }
  return parts.join(' · ');
};

function SpectrumPlot({ spectra, bandDefs }: { spectra: Spectrum[]; bandDefs: Record<string, number[]> }) {
  const [logAxis, setLogAxis] = useState(false);
  const xMax = Math.max(1, ...spectra.flatMap((item) => item.frequency_hz));
  const yMax = Math.max(1e-20, ...spectra.flatMap((item) => item.density_uv2_hz));
  const logVals = spectra.flatMap((item) => item.density_uv2_hz.map((v) => Math.log10(Math.max(1e-12, v))));
  const logMin = logVals.length ? Math.min(...logVals) : -6;
  const logMax = logVals.length ? Math.max(logMin + 0.5, ...logVals) : 2;
  if (!spectra.length) return <p>No spectra available for this selection.</p>;
  const projectY = (v: number) => logAxis
    ? 132 - ((Math.log10(Math.max(1e-12, v)) - logMin) / Math.max(1e-6, logMax - logMin)) * 122
    : 132 - (v / yMax) * 122;
  return <figure className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <figcaption className="text-sm">Mean channel Welch PSD · µV²/Hz ({logAxis ? 'log₁₀ axis' : 'linear axis'})</figcaption>
      <button type="button" className="ws-btn min-h-8 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-2.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        onClick={() => setLogAxis((v) => !v)}>
        {logAxis ? 'Linear PSD axis' : 'Log₁₀ PSD axis'}
      </button>
    </div>
    <svg className="mt-2 w-full" viewBox="0 0 540 156" role="img" aria-label="Welch power spectral density by frequency">
      {Object.entries(bandDefs).map(([bName, bounds], idx) => {
        const lo = Math.max(0, Math.min(xMax, bounds[0]));
        const hi = Math.max(lo, Math.min(xMax, bounds[1]));
        if (hi <= lo) return null;
        const x0 = 38 + (lo / xMax) * 492;
        const bw = ((hi - lo) / xMax) * 492;
        return <g key={bName}>
          <rect x={x0} y="8" width={bw} height="124" fill={bandShadeColors[idx % bandShadeColors.length]} opacity="0.55" />
          {bw > 22 && <text x={x0 + bw / 2} y="19" textAnchor="middle" fill="var(--text-secondary)" fontSize="9">{bName}</text>}
        </g>;
      })}
      <path d="M38 8V132H533" fill="none" stroke="var(--text-muted)" />
      {[0, .5, 1].map((ratio) => {
        const tickText = logAxis
          ? (10 ** (logMin + ratio * (logMax - logMin))).toPrecision(2)
          : (yMax * ratio).toPrecision(2);
        return <g key={ratio} fill="var(--text-secondary)" fontSize="10">
          <text x="2" y={132 - ratio * 117}>{tickText}</text>
          <text x={38 + ratio * 492} y="148" textAnchor={ratio === 1 ? 'end' : ratio === 0 ? 'start' : 'middle'}>{+(xMax * ratio).toFixed(2)} Hz</text>
        </g>;
      })}
      {spectra.map((item) => <polyline key={item.role + item.signal} fill="none" strokeWidth="1.5"
        stroke={item.signal === 'raw' ? '#A5A8B1' : '#7DC8F0'}
        points={item.frequency_hz.map((f, i) => [38 + f / xMax * 492, projectY(item.density_uv2_hz[i])].join(',')).join(' ')} />)}
    </svg>
    <p className="text-xs text-[var(--text-secondary)]">{spectra.map((line) => (line.signal === 'raw' ? 'Gray' : 'Blue') + ' · ' + line.signal).join(' / ')}</p>
  </figure>;
}

function TimeFrequency({ data, start, end }: { data: NonNullable<Signal['spectrogram']>; start: number; end: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    const w = 512, h = 108;
    const dt = data.times_s.length > 1 ? data.times_s[1] - data.times_s[0] : 1;
    const dx = dt / (end - start) * w, dy = h / data.frequency_hz.length;
    ctx.clearRect(0, 0, w, h);
    data.density_uv2_hz.forEach((row, i) => row.forEach((value, j) => {
      const f = Math.max(0, Math.min(1, (10 * Math.log10(Math.max(1e-8, value)) + 40) / 80));
      ctx.fillStyle = 'rgb(' + [38 + 207 * f, 32 + 183 * f, 79 + 14 * f].join(',') + ')';
      ctx.fillRect((data.times_s[j] - start) / (end - start) * w - dx / 2, h - (i + 1) * dy, dx + .6, dy + .5);
    }));
  }, [data, start, end]);
  return <figure className="text-sm">
    <figcaption>{data.channel} spectrogram · 0–{data.frequency_hz.at(-1)} Hz · −40 to 40 dB re 1 µV²/Hz</figcaption>
    <canvas ref={ref} width={512} height={108} className="w-full bg-[var(--bg-canvas)]" aria-label="Time–frequency power on the waveform time axis" />
  </figure>;
}

export function InteractiveQeeg({ source, recording, duration, channelDetails, condition, settings }: ExplorerProps) {
  const storeKey = 'eeg:interactive:' + recording;
  const [saved] = useState<{ channels?: string[]; interval?: Range }>(() => {
    try { return JSON.parse(localStorage.getItem(storeKey) ?? 'null') ?? {}; } catch { return {}; }
  });
  const [selected, setSelected] = useState(() => (saved.channels ?? channelDetails.filter((row) => row.eligible && row.site).map((row) => row.channel)).slice(0, 64));
  const [interval, setInterval] = useState<Range | null>(saved.interval ?? null);
  const [search, setSearch] = useState('');
  const [region, setRegion] = useState('');
  const [hideBad, setHideBad] = useState(false);
  const [offset, setOffset] = useState(0);
  const [width, setWidth] = useState(10);
  const [gain, setGain] = useState(100);
  const [mode, setMode] = useState<Mode>('cleaned');
  const [butterfly, setButterfly] = useState(false);
  const bandDefs = settings.bands && Object.keys(settings.bands).length ? settings.bands : defaultBands;
  const bandNames = Object.keys(bandDefs);
  const [band, setBand] = useState(() => (bandNames.includes('Alpha') ? 'Alpha' : bandNames[0]));
  const activeBand = bandNames.includes(band) ? band : bandNames[0];
  const [metric, setMetric] = useState<Metric>('absolute_uv2');
  const [isolate, setIsolate] = useState(false);
  const [showTf, setShowTf] = useState(false);
  const [shade, setShade] = useState(true);
  const [opacity, setOpacity] = useState(.75);
  const [cursorMode, setCursorMode] = useState(0);
  const [cursors, setCursors] = useState<number[]>([]);
  const [drag, setDrag] = useState<Range | null>(null);
  const anchor = useRef<number | null>(null);
  const [waveState, setWaveState] = useState<State<Signal>>();
  const [analysis, setAnalysis] = useState<State<Evidence>>();
  const [retry, setRetry] = useState(0);
  const [waveRetry, setWaveRetry] = useState(0);
  const [canceled, setCanceled] = useState('');
  const [stage, setStage] = useState('');
  const queue = useRef<Promise<void>>(Promise.resolve());
  const recent = useRef(new Map<string, string>());
  const [movieConfig, setMovieConfig] = useState<{ band: string; metric: Metric; window_s: number; step_s: number }>();
  const [movieWindow, setMovieWindow] = useState(3);
  const [movieStep, setMovieStep] = useState(1);
  const [speed, setSpeed] = useState(1);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);

  const visible = channelDetails.filter((row) => (!region || row.region === region) && (!hideBad || row.qc !== 'BAD')
    && row.channel.toLowerCase().includes(search.toLowerCase()));
  const choices = channelDetails.filter((row) => selected.includes(row.channel));
  const channels = choices.map((row) => row.channel);
  const eligible = choices.filter((row) => row.eligible).map((row) => row.channel);
  const maxOffset = Math.max(0, duration - width);
  const start = Math.min(offset, maxOffset), end = Math.min(duration, start + width);
  const waveRequest = JSON.stringify({ ...source, action: 'waveform', recording_id: recording, channels, time_range_s: [start, end],
    mode, band_filter: isolate ? activeBand : undefined, band_bounds: isolate ? bandDefs[activeBand] : undefined,
    spectrogram_channel: showTf ? channels[0] : undefined,
    cursor_channel: cursorMode ? channels[0] : undefined, cursors_s: cursorMode ? cursors : [] });
  const waveKey = waveRetry + ':' + waveRequest;
  const wave = waveState?.key === waveKey ? waveState.value : undefined;
  const waveError = waveState?.key === waveKey ? waveState.error : undefined;
  const runRequest = interval && eligible.length && mode !== 'raw' && (mode !== 'both' || wave || waveError)
    ? JSON.stringify({ ...source, settings, selections: [{ recording_id: recording, selection: {
      ...condition, channels: eligible, time_range_s: interval, compare_raw: wave?.mode === 'both',
    } }], movie: movieConfig }) : '';
  const runKey = runRequest ? retry + ':' + runRequest : '';
  const current = runKey && analysis?.key === runKey ? analysis.value : undefined;
  const failure = runKey && analysis?.key === runKey ? analysis.error : undefined;
  const updating = !!runKey && !current && !failure && canceled !== runKey;
  const movie = current?.movie;
  const movieFrame = movie?.frames[frame];

  useEffect(() => {
    localStorage.setItem(storeKey, JSON.stringify({ channels: selected, interval }));
  }, [storeKey, selected, interval]);
  useEffect(() => {
    const request = JSON.parse(waveRequest);
    if (!request.channels.length) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void command<Signal>(request).then((value) => {
        if (active) setWaveState({ key: waveKey, value });
      }, (error) => { if (active) setWaveState({ key: waveKey, error: errorText(error) }); });
    }, 100);
    return () => { active = false; window.clearTimeout(timer); };
  }, [waveKey, waveRequest]);
  useEffect(() => {
    if (!runKey || canceled === runKey) return;
    let obsolete = false;
    let jobId: string | undefined;
    setStage('Waiting for selected interval');
    setPlaying(false);
    setFrame(0);
    const timer = window.setTimeout(() => {
      queue.current = queue.current.then(async () => {
        if (obsolete) return;
        try {
          const resume = recent.current.get(runRequest);
          const submit = async (resumeId?: string) => {
            const job = await invokeBackend<{ job_id: string; run_id: string }>('start_qeeg_job', {
              request: JSON.parse(runRequest), resume: resumeId,
            });
            jobId = job.job_id;
            if (obsolete) await cancelJob(jobId);
            const ended = await trackJobProgress(jobId, (_, value) => { if (!obsolete) setStage(value); }).promise;
            const item = (ended.result as { items: { status: string; issue?: string }[] }).items[0];
            return { run: job.run_id, item };
          };
          let { run, item } = await submit(resume);
          if (obsolete) return;
          if (resume && item.status === 'FAILED') {
            recent.current.delete(runRequest);
            ({ run, item } = await submit());
          }
          if (item.status === 'FAILED') throw new Error(item.issue ?? 'Interval analysis failed.');
          if (obsolete) return;
          const value = await command<Evidence>({ action: 'preview', run_id: run, item: 0 });
          if (!obsolete) {
            const cache = recent.current;
            cache.set(runRequest, run);
            if (cache.size > 8) cache.delete(cache.keys().next().value!);
            localStorage.setItem('eeg:last-qeeg-run', run);
            setAnalysis({ key: runKey, value });
          }
        } catch (error) {
          if (!obsolete) setAnalysis({ key: runKey, error: errorText(error) });
        }
      });
    }, 140);
    return () => {
      obsolete = true;
      window.clearTimeout(timer);
      if (jobId) void cancelJob(jobId).catch(() => undefined);
    };
  }, [runKey, runRequest, canceled]);
  useEffect(() => {
    if (!playing || !movie) return;
    const timer = window.setInterval(() => setFrame((i) => (i + 1) % movie.frames.length), 1000 / speed);
    return () => window.clearInterval(timer);
  }, [playing, movie, speed]);

  const actualStart = wave?.start_s ?? start, actualEnd = wave?.end_s ?? end;
  const x = (seconds: number) => (seconds - actualStart) * 1000 / Math.max(.001, actualEnd - actualStart);
  const height = butterfly ? 242 : Math.max(150, channels.length * 28);
  const highlighted = drag ?? interval;
  const updateSelection = (range: Range | null) => { setInterval(range); setMovieConfig(undefined); };
  const rows = current?.rows.filter((row) => row.band === activeBand) ?? [];
  const rawRows = new Map(current?.raw_rows.filter((row) => row.band === activeBand).map((row) => [row.channel, row]));
  function pointerTime(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const widthPx = Math.max(1, box.width);
    return Math.round((actualStart + (actualEnd - actualStart) * Math.max(0, Math.min(1, (event.clientX - box.left) / widthPx))) * 10000) / 10000;
  }
  function draw(traces: Trace[], raw: boolean) {
    return traces.map((trace, row) => {
      const offsetY = butterfly ? height / 2 : (row + .5) * height / traces.length;
      const factor = (butterfly ? 110 : 13) / gain;
      const path = trace.min_uv.map((min, i) => 'M' + (i + .5) * 1000 / trace.min_uv.length + ',' +
        (offsetY - trace.max_uv[i] * factor) + 'V' + (offsetY - min * factor - .06)).join('');
      return <path key={trace.channel} d={path} fill="none" vectorEffect="non-scaling-stroke" opacity={raw ? opacity : 1}
        stroke={raw ? '#A5A8B1' : colors[choices.find((row) => row.channel === trace.channel)?.region ?? 'Unknown']} />;
    });
  }

  return <section aria-label="Interactive QEEG Explorer" className="grid min-w-0 gap-3" tabIndex={0}
    onKeyDown={(event) => {
      if ((event.target as HTMLElement).closest('input,select,textarea,button,summary')) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault(); setOffset(Math.max(0, Math.min(maxOffset, start + (event.key === 'ArrowRight' ? 10 : -10))));
      } else if (event.key === '+' || event.key === '-') setGain((g) => Math.max(5, Math.min(1000, g * (event.key === '+' ? .8 : 1.25))));
      else if (/^[1-8]$/.test(event.key) && bandNames[Number(event.key) - 1]) setBand(bandNames[Number(event.key) - 1]);
      else if (event.key === 'Escape') updateSelection(null);
      else if (event.key === ' ' && movie) { event.preventDefault(); setPlaying((p) => !p); }
    }}>
    <h2 className="text-xl font-semibold">Interactive QEEG Explorer</h2>
    <p className="text-sm text-[var(--text-secondary)]">Drag across cleaned EEG or enter a range. Focus the explorer and use Left/Right to pan, +/− for gain, 1–{bandNames.length} for a band, Escape to clear, and Space for movie playback.</p>
    <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(210px,1fr)_minmax(0,4fr)]">
      <section aria-label="Channels and quality control" className={surface}>
        <h3 className="mb-2 font-semibold">Channels and QC</h3>
        <label className="grid gap-1 text-sm">Search channels<input className={control} value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        <label className="my-2 grid gap-1 text-sm">Region<select className={control} value={region} onChange={(e) => setRegion(e.target.value)}>
          <option value="">All regions</option>{Object.keys(colors).map((name) => <option key={name}>{name}</option>)}
        </select></label>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={hideBad} onChange={(e) => setHideBad(e.target.checked)} /> Hide bad channels in list</label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={control} onClick={() => setSelected(visible.map((row) => row.channel).slice(0, 64))}>Select visible</button>
          <button type="button" className={control} onClick={() => setSelected(channelDetails.filter((row) => row.eligible && row.site).map((row) => row.channel).slice(0, 64))}>Select valid EEG</button>
          <button type="button" className={control} onClick={() => setSelected([])}>Clear channels</button>
        </div>
        <ul className="mt-2 max-h-80 space-y-1 overflow-y-auto">
          {visible.map((row) => <li key={row.channel}>
            <label className="flex min-h-11 items-center gap-2 text-sm" title={qcSummaryText(row)}>
              <input type="checkbox" checked={selected.includes(row.channel)} disabled={!selected.includes(row.channel) && selected.length >= 64}
                onChange={(e) => setSelected(e.target.checked ? [...selected, row.channel] : selected.filter((c) => c !== row.channel))} />
              <span style={{ color: colors[row.region] }} className="min-w-0 flex-1 break-words">{row.channel}</span>
              <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${qcBadges[row.qc]}`} title={qcSummaryText(row)}>{row.qc}</span>
            </label>
            {row.reason && <p className="ml-6 break-words text-xs text-[var(--text-secondary)]">{row.reason.replaceAll('_', ' ')}</p>}
          </li>)}
        </ul>
      </section>
      <section aria-label="Linked waveform" className={surface + ' grid content-start gap-3'}>
        <div className="flex flex-wrap gap-2">
          <label>Signal <select className={control} value={mode} onChange={(e) => { setMode(e.target.value as Mode); setIsolate(false); }}>
            <option value="cleaned">Cleaned</option><option value="raw">Raw</option><option value="both">Both</option>
          </select></label>
          <label>View <select className={control} value={butterfly ? 'butterfly' : 'stacked'} onChange={(e) => setButterfly(e.target.value === 'butterfly')}>
            <option value="stacked">Stacked</option><option value="butterfly">Butterfly</option>
          </select></label>
          <label>Window <select className={control} value={width} onChange={(e) => setWidth(+e.target.value)}>
            {[5, 10, 20, 30, 60].map((s) => <option key={s} value={s}>{s} s</option>)}
          </select></label>
          <label>Gain (µV) <input className={control + ' w-24'} type="number" min="5" max="1000" value={gain} onChange={(e) => setGain(Math.max(5, +e.target.value))} /></label>
        </div>
        <div className="grid gap-1.5">
          <span className="text-sm">Recording overview · {time(start)} of {time(duration)} s</span>
          <svg
            viewBox="0 0 1000 22"
            preserveAspectRatio="none"
            className="h-5 w-full cursor-pointer rounded border border-[var(--border-default)] bg-[var(--bg-canvas)]"
            role="img"
            aria-label="Recording timeline bar showing visible window, selected interval, and QC annotations"
            onClick={(event) => {
              if (!duration) return;
              const box = event.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (event.clientX - box.left) / Math.max(1, box.width)));
              setOffset(Math.max(0, Math.min(maxOffset, ratio * duration - width / 2)));
            }}
          >
            {duration > 0 && shade && wave?.annotations.map((qc, i) => (
              <rect key={i} x={(qc.start / duration) * 1000} width={Math.max(2, ((qc.end - qc.start) / duration) * 1000)} y="0" height="22" fill="var(--status-warning)" opacity="0.45" />
            ))}
            {duration > 0 && interval && (
              <rect x={(interval[0] / duration) * 1000} width={Math.max(3, ((interval[1] - interval[0]) / duration) * 1000)} y="0" height="22" fill="var(--accent-cta)" opacity="0.45" />
            )}
            {duration > 0 && (
              <rect x={(start / duration) * 1000} width={Math.max(6, ((end - start) / duration) * 1000)} y="1" height="20" fill="none" stroke="#7DC8F0" strokeWidth="2" />
            )}
          </svg>
          <input aria-label="Recording overview" type="range" className="w-full accent-[var(--accent-primary)]"
            min="0" max={maxOffset} step=".05" value={start} onChange={(e) => setOffset(+e.target.value)} />
        </div>
        {wave?.overlay_issue && <p role="status" className="text-sm text-[var(--status-warning)]">{wave.overlay_issue} Showing {wave.mode}.</p>}
        {waveError && <p role="alert">{waveError} <button className={control} onClick={() => setWaveRetry((n) => n + 1)}>Retry waveform</button></p>}
        {!channels.length && <p>Select channels to view their signals.</p>}
        {!!channels.length && !wave && !waveError && <p role="status">Loading actual signal window</p>}
        {wave && <>
          <div tabIndex={0} role="region" aria-label="Scrollable EEG trace strip"
            className="max-h-[360px] overflow-y-auto rounded-lg border border-[var(--border-default)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]">
            <div className="flex min-w-0 bg-[var(--bg-canvas)]" style={{ height }}>
              {!butterfly && <div aria-hidden="true" className="flex w-20 shrink-0 flex-col text-[10px] text-[var(--text-secondary)]">
                {channels.map((name) => <span key={name} className="flex flex-1 items-center truncate px-1">{name}</span>)}
              </div>}
              <svg className="min-w-0 flex-1 cursor-crosshair touch-none select-none" viewBox={'0 0 1000 ' + height} preserveAspectRatio="none"
                role="img" aria-label="EEG waveform in microvolts. Drag to select time."
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  const t = pointerTime(event);
                  if (cursorMode) { setCursors(cursorMode === 1 || cursors.length === 2 ? [t] : [...cursors, t]); return; }
                  if (mode === 'raw') return;
                  event.currentTarget.setPointerCapture(event.pointerId); anchor.current = t; setDrag([t, t]);
                }}
                onPointerMove={(event) => { if (anchor.current !== null) setDrag(sorted(anchor.current, pointerTime(event))); }}
                onPointerUp={(event) => {
                  if (anchor.current === null) return;
                  const range = sorted(anchor.current, pointerTime(event)); anchor.current = null; setDrag(null);
                  if (range[1] > range[0]) updateSelection(range);
                }}
                onPointerCancel={() => { anchor.current = null; setDrag(null); }}>
                {Array.from({ length: 11 }, (_, i) => <path key={i} d={'M' + i * 100 + ',0V' + height} stroke="var(--border-default)" />)}
                {shade && wave.annotations.map((qc, i) => <rect key={i} x={x(qc.start)} width={Math.max(1, x(qc.end) - x(qc.start))}
                  height={height} fill="var(--status-warning)" opacity=".22"><title>{qc.label}</title></rect>)}
                {highlighted && <rect x={x(highlighted[0])} width={Math.max(1, x(highlighted[1]) - x(highlighted[0]))} height={height} fill="var(--accent-primary)" opacity=".25" />}
                {draw(wave.raw, true)}{draw(wave.cleaned, false)}
                {wave.cursors.map((cursor, i) => <path key={i} d={'M' + x(cursor.time_s) + ',0V' + height} stroke="#F2C579" strokeWidth="2" />)}
                {movieFrame && <path d={'M' + x((movieFrame.time_range_s[0] + movieFrame.time_range_s[1]) / 2) + ',0V' + height} stroke="#7DC8F0" strokeWidth="2" />}
              </svg>
            </div>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">{time(actualStart)}–{time(actualEnd)} s · µV · {wave.mode === 'both' ? 'Gray raw / colored cleaned' : wave.mode}
            {shade && wave.annotations.length ? ' · Amber = saved QC exclusions' : ''}</p>
          {wave.spectrogram && <TimeFrequency data={wave.spectrogram} start={actualStart} end={actualEnd} />}
          {isolate && mode === 'cleaned' && (
            <p className="text-xs text-[var(--text-secondary)]">
              4th-order zero-phase Butterworth bandpass ({activeBand}, sosfiltfilt, 2 s edge padding) · display derivative only; cleaned FIF unmodified.
            </p>
          )}
          {!!wave.cursors.length && (() => {
            const dt = wave.cursors.length === 2 ? wave.cursors[1].time_s - wave.cursors[0].time_s : 0;
            const estHz = Math.abs(dt) > 0 ? (1 / Math.abs(dt)).toFixed(2) : null;
            return <p aria-live="polite" className="text-sm">{wave.cursors.map((c) => time(c.time_s) + ' s · ' + c.uv.toFixed(3) + ' µV').join(' / ')}
              {wave.cursors.length === 2 && (' · Δ ' + time(dt) + ' s, ' + (wave.cursors[1].uv - wave.cursors[0].uv).toFixed(3) + ' µV' + (estHz ? ' · ~' + estHz + ' Hz (period estimate)' : ''))}</p>;
          })()}
        </>}
        <form className="flex flex-wrap items-end gap-2" key={interval?.join('-') ?? start} onSubmit={(event) => {
          event.preventDefault(); const form = new FormData(event.currentTarget);
          updateSelection([Number(form.get('start')), Number(form.get('end'))]);
        }}>
          <label className="grid gap-1">Selection start (s)<input name="start" required type="number" min="0" max={duration} step="any" defaultValue={interval?.[0] ?? start} className={control + ' w-32'} /></label>
          <label className="grid gap-1">Selection end (s)<input name="end" required type="number" min="0" max={duration} step="any" defaultValue={interval?.[1] ?? end} className={control + ' w-32'} /></label>
          <button className={control} disabled={mode === 'raw' || !eligible.length}>Analyze interval</button>
          {interval && <button type="button" className={control} onClick={() => updateSelection(null)}>Clear interval</button>}
        </form>
        {mode === 'raw' && <p className="text-sm">Choose Cleaned or Both to analyze a cleaned interval.</p>}
        <details>
          <summary className="min-h-11 cursor-pointer py-2">Waveform tools</summary>
          <div className="flex flex-wrap gap-3">
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={shade} onChange={(e) => setShade(e.target.checked)} /> QC shading</label>
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={showTf} onChange={(e) => setShowTf(e.target.checked)} /> Spectrogram for first selected channel</label>
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" disabled={mode !== 'cleaned'} checked={isolate} onChange={(e) => setIsolate(e.target.checked)} /> Isolate selected band in waveform</label>
            <label>Cursors <select className={control} value={cursorMode} onChange={(e) => { setCursorMode(+e.target.value); setCursors([]); }}>
              <option value="0">Off</option><option value="1">Single</option><option value="2">Dual</option>
            </select></label>
            {mode === 'both' && <label className="flex items-center gap-2">Raw opacity <input type="range" min=".1" max="1" step=".05" value={opacity} onChange={(e) => setOpacity(+e.target.value)} /></label>}
          </div>
        </details>
      </section>
    </div>
    <section aria-label="Selected interval results" aria-busy={updating} className={surface + ' grid gap-3'}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold">Selected interval results</h3>
        <label>Band <select className={control} value={activeBand} onChange={(e) => setBand(e.target.value)}>{bandNames.map((name) => <option key={name}>{name}</option>)}</select></label>
        <label>Power metric <select className={control} value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
          <option value="absolute_uv2">Absolute</option><option value="relative_percent">Relative</option>
          {settings.log_power && <option value="log_power_db">Log power</option>}
        </select></label>
      </div>
      {interval && <p className="text-sm">Selection {time(interval[0])}–{time(interval[1])} s · {eligible.length} eligible channels</p>}
      {!interval && <p className="text-sm">Drag or enter a waveform interval to generate spectral results.</p>}
      {interval && !eligible.length && <p className="text-sm">Choose at least one eligible channel.</p>}
      {updating && <div role="status" className="flex flex-wrap items-center gap-2">UPDATING · {stage}
        <button className={control} onClick={() => setCanceled(runKey)}>Cancel interval analysis</button>
      </div>}
      {(failure || (!!runKey && canceled === runKey)) && <div role="alert">{failure ?? 'Interval analysis canceled.'}
        <button className={control} onClick={() => setRetry((n) => n + 1)}>Retry interval</button></div>}
      {current && <>
        {current.issue && <p role="status" className="text-[var(--status-warning)]">{current.code ? current.code + ' · ' : ''}{current.issue}</p>}
        <p className="text-xs text-[var(--text-secondary)]">Analyzed {current.time_range_s?.map(time).join('–')} s. Each band has its own color scale.</p>
        {current.png && <img className="w-full rounded-lg bg-white" src={'data:image/png;base64,' + current.png} alt="Computed scalp band power for the selected interval" />}
        <SpectrumPlot spectra={current.spectra} bandDefs={bandDefs} />
        <div className="max-h-64 overflow-auto" tabIndex={0} role="region" aria-label="Selected interval channel power">
          <table className="w-full text-left text-sm">
            <thead><tr><th className="p-2" scope="col">Channel</th><th scope="col">Cleaned ({units[metric]})</th>
              {!!rawRows.size && metric !== 'log_power_db' && <th scope="col">Raw ({units[metric]})</th>}</tr></thead>
            <tbody>{rows.map((row) => <tr key={row.channel} className="border-t border-[var(--border-default)]">
              <th className="p-2" scope="row">{row.channel}</th><td>{number(row[metric])}</td>
              {!!rawRows.size && metric !== 'log_power_db' && <td>{number(rawRows.get(row.channel)?.[metric])}</td>}
            </tr>)}</tbody>
          </table>
        </div>
        <button type="button" className={control + ' justify-self-start'} onClick={() => void openLocalFolder(current.folder)}>Open interval exports</button>
      </>}
      <details>
        <summary className="min-h-11 cursor-pointer py-2">Brain movie</summary>
        <p className="text-sm text-[var(--text-secondary)]">Sensor-space power over time. Up to 24 measured windows with one color scale.</p>
        <div className="my-2 flex flex-wrap items-end gap-2">
          <label className="grid">Frame length (s)<input className={control + ' w-28'} type="number" min={settings.window_s} max="30" step=".25" value={movieWindow} onChange={(e) => setMovieWindow(+e.target.value)} /></label>
          <label className="grid">Frame step (s)<input className={control + ' w-28'} type="number" min=".25" max="30" step=".25" value={movieStep} onChange={(e) => setMovieStep(+e.target.value)} /></label>
          <button className={control} disabled={!current?.png || updating} onClick={() => {
            setMovieConfig({ band: activeBand, metric, window_s: movieWindow, step_s: movieStep }); setRetry((n) => n + 1);
          }}>Generate movie frames</button>
        </div>
        {movie && movieFrame && current && <>
          <p>{movie.band} · {movieFrame.time_range_s.map(time).join('–')} s · {movie.limits.map(number).join(' to ')} {movie.unit}</p>
          {movieFrame.png ? <img className="w-64 max-w-full" src={'data:image/png;base64,' + movieFrame.png} alt={movie.band + ' scalp power at ' + movieFrame.time_range_s.map(time).join(' to ') + ' seconds'} />
            : <p>{movieFrame.reason}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button className={control} onClick={() => setPlaying((p) => !p)}>{playing ? 'Pause movie' : 'Play movie'}</button>
            <label>Movie frame <input type="range" min="0" max={movie.frames.length - 1} value={frame} onChange={(e) => { setFrame(+e.target.value); setPlaying(false); }} /></label>
            <label>Speed <select className={control} value={speed} onChange={(e) => setSpeed(+e.target.value)}>
              {[.5, 1, 2, 4].map((n) => <option key={n} value={n}>{n}×</option>)}
            </select></label>
            <button className={control} onClick={() => void openLocalFolder(current.folder)}>Open movie frame exports</button>
          </div>
        </>}
      </details>
    </section>
  </section>;
}
