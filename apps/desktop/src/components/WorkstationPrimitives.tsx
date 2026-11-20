import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, ShieldAlert, XCircle } from 'lucide-react';
import { RESEARCH_DISCLAIMER } from '../data/fixtures';
import type { ChannelState, EventMarkerItem, WaveformTrace } from '../types/eeg';

export function SessionHeader(props: {
  title: string;
  subtitle: string;
  statusBadge?: { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' };
  primaryAction?: { label: string; onClick: () => void; disabled?: boolean };
  secondaryActions?: Array<{ label: string; onClick: () => void; disabled?: boolean }>;
}) {
  const badgeClasses = {
    success: 'bg-[#182B26] text-[#45B692] border-[#45B692]/35',
    warning: 'bg-[#2E2618] text-[#E0AF5A] border-[#E0AF5A]/35',
    error: 'bg-[#351B1E] text-[#F36C70] border-[#F36C70]/35',
    neutral: 'bg-[#202229] text-[#A5A8B1] border-[#30333C]',
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#30333C] pb-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[20px] font-semibold tracking-tight text-[#F5F5F6]">{props.title}</h1>
          {props.statusBadge && (
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badgeClasses[props.statusBadge.tone]}`}
            >
              {props.statusBadge.label}
            </span>
          )}
        </div>
        <p className="mt-1 text-[13px] text-[#A5A8B1]">{props.subtitle}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {props.secondaryActions?.map((action) => (
          <button
            key={action.label}
            type="button"
            disabled={action.disabled}
            onClick={action.onClick}
            className="min-h-10 rounded-lg border border-[#30333C] bg-[#202229] px-3.5 text-[13px] font-medium text-[#F5F5F6] transition hover:border-[#434754] hover:bg-[#272A34] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {action.label}
          </button>
        ))}
        {props.primaryAction && (
          <button
            type="button"
            disabled={props.primaryAction.disabled}
            onClick={props.primaryAction.onClick}
            className="min-h-10 rounded-lg bg-[#E5484D] px-4 text-[13px] font-semibold text-white transition hover:bg-[#F25F63] disabled:cursor-not-allowed disabled:bg-[#302024] disabled:text-[#80848E]"
          >
            {props.primaryAction.label}
          </button>
        )}
      </div>
    </div>
  );
}

export function MetricCard(props: {
  label: string;
  value: string;
  unit?: string;
  sublabel: string;
  accent?: 'default' | 'success' | 'warning';
}) {
  const valTone =
    props.accent === 'success'
      ? 'text-[#45B692]'
      : props.accent === 'warning'
        ? 'text-[#E0AF5A]'
        : 'text-[#F5F5F6]';
  return (
    <div className="flex min-h-24 flex-col justify-between rounded-xl border border-[#30333C] bg-[#17191E] p-4">
      <span className="text-[11px] font-medium tracking-wide text-[#A5A8B1] uppercase">{props.label}</span>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className={`tnum text-[20px] font-semibold ${valTone}`}>{props.value}</span>
        {props.unit && <span className="text-[12px] text-[#80848E]">{props.unit}</span>}
      </div>
      <span className="mt-1 text-[11px] text-[#80848E]">{props.sublabel}</span>
    </div>
  );
}

export function QCNotice(props: {
  tone: 'success' | 'warning' | 'error';
  title: string;
  detail: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const styles = {
    success: {
      wrap: 'border-[#45B692]/40 bg-[#182B26] text-[#F5F5F6]',
      icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-[#45B692]" aria-hidden="true" />,
      role: 'status' as const,
    },
    warning: {
      wrap: 'border-[#E0AF5A]/50 bg-[#2E2618] text-[#F5F5F6]',
      icon: <AlertTriangle className="h-4 w-4 shrink-0 text-[#E0AF5A]" aria-hidden="true" />,
      role: 'status' as const,
    },
    error: {
      wrap: 'border-[#F36C70]/50 bg-[#351B1E] text-[#F5F5F6]',
      icon: <XCircle className="h-4 w-4 shrink-0 text-[#F36C70]" aria-hidden="true" />,
      role: 'alert' as const,
    },
  }[props.tone];

  return (
    <div
      role={styles.role}
      aria-live={props.tone === 'error' ? 'assertive' : 'polite'}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${styles.wrap}`}
    >
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5">{styles.icon}</div>
        <div>
          <p className="text-[13px] font-semibold">{props.title}</p>
          <p className="text-[12px] text-[#A5A8B1]">{props.detail}</p>
        </div>
      </div>
      {props.actionLabel && props.onAction && (
        <button
          type="button"
          onClick={props.onAction}
          className="min-h-9 rounded-lg border border-[#434754] bg-[#202229] px-3 text-[12px] font-medium text-[#F5F5F6] hover:bg-[#272A34]"
        >
          {props.actionLabel}
        </button>
      )}
    </div>
  );
}

export function NonDiagnosticBanner() {
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-[#E0AF5A]/50 bg-[#2E2618] px-4 py-2.5 text-[12px] font-semibold tracking-wide text-[#E0AF5A]">
      <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{RESEARCH_DISCLAIMER}</span>
    </div>
  );
}

export function JobProgress(props: {
  title: string;
  activeStep: string;
  progressPct: number;
  onCancel: () => void;
  cancelDisabled?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-xl border border-[#434754] bg-[#17191E] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[13px] font-semibold text-[#F5F5F6]">{props.title}</p>
          <p className="text-[12px] text-[#A5A8B1]">Active step: {props.activeStep}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="tnum text-[13px] font-semibold text-[#F5F5F6]">{props.progressPct}%</span>
          <button
            type="button"
            onClick={props.onCancel}
            disabled={props.cancelDisabled}
            className="min-h-11 rounded-lg border border-[#F36C70]/50 bg-[#351B1E] px-3 text-[12px] font-medium text-[#F36C70] hover:bg-[#492226] disabled:opacity-50"
          >
            Cancel Job
          </button>
        </div>
      </div>
      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#202229]">
        <div
          className="h-full rounded-full bg-[#E5484D] transition-all"
          style={{ width: `${Math.max(2, Math.min(100, props.progressPct))}%` }}
        />
      </div>
    </div>
  );
}

export function EmptyState(props: { onGoImport: () => void }) {
  return (
    <section className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#434754] bg-[#17191E] px-6 py-16 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#30333C] bg-[#202229]">
        <FileUp className="h-5 w-5 text-[#E5484D]" aria-hidden="true" />
      </div>
      <h2 className="mt-4 text-[18px] font-semibold text-[#F5F5F6]">No EEG recording loaded</h2>
      <p className="mt-2 max-w-lg text-[13px] text-[#A5A8B1]">
        Import an offline local recording before inspecting signals or running QC. Zero synthetic telemetry is displayed until real data is loaded. Supported formats: <span className="font-mono-tech text-[#F5F5F6]">.edf, .bdf, .vhdr, .set, .fif</span> and explicitly mapped <span className="font-mono-tech text-[#F5F5F6]">.csv / .xlsx</span>.
      </p>
      <button
        type="button"
        onClick={props.onGoImport}
        className="mt-6 min-h-10 rounded-lg bg-[#E5484D] px-5 text-[13px] font-semibold text-white hover:bg-[#F25F63]"
      >
        Import Recording
      </button>
    </section>
  );
}

function traceEnvelopePath(trace: WaveformTrace, width: number, centerY: number, gainUv: number, rowHalfPx: number): string {
  const n = Math.min(trace.min_uv.length, trace.max_uv.length);
  if (n === 0) return '';
  const scale = rowHalfPx / Math.max(5, gainUv);
  const clampY = (value: number) =>
    centerY - Math.max(-rowHalfPx * 0.95, Math.min(rowHalfPx * 0.95, value * scale));

  // Interleave min/max vertical excursions along a single open stroke so dense
  // decimated windows never outline separate upper/lower "double" borders.
  const cmds: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const x = ((i * width) / Math.max(1, n - 1)).toFixed(2);
    const yLo = clampY(trace.min_uv[i]);
    const yHi = clampY(trace.max_uv[i]);
    const cmd = i === 0 ? 'M' : 'L';
    if (Math.abs(yLo - yHi) < 0.25) {
      cmds.push(`${cmd}${x} ${((yLo + yHi) / 2).toFixed(2)}`);
    } else if (i % 2 === 0) {
      cmds.push(`${cmd}${x} ${yHi.toFixed(2)} L${x} ${yLo.toFixed(2)}`);
    } else {
      cmds.push(`${cmd}${x} ${yLo.toFixed(2)} L${x} ${yHi.toFixed(2)}`);
    }
  }
  return cmds.join(' ');
}

export function SignalWaveformSvg(props: {
  channels: ChannelState[];
  traces?: WaveformTrace[];
  compareTraces?: WaveformTrace[];
  events?: EventMarkerItem[];
  gainUv: number;
  offsetS: number;
  windowDurationS?: number;
  mode?: 'continuous' | 'raw-vs-clean';
  height?: number;
  emptyMessage?: string;
}) {
  const winDur = props.windowDurationS ?? 10;
  const height = props.height ?? 340;
  const width = 760;

  // Match visible channel filter when channel names match (or show all montage-derived bipolar traces)
  const hiddenSet = new Set(props.channels.filter((c) => !c.visible).map((c) => c.name));
  const colorByName = new Map(props.channels.map((c) => [c.name, c.color]));
  const tracesToShow = (props.traces ?? []).filter((t) => !hiddenSet.has(t.channel));

  if (tracesToShow.length === 0) {
    return (
      <div className="flex min-h-44 flex-col items-center justify-center rounded-xl border border-dashed border-[#30333C] bg-[#0B0C0F] p-6 text-center text-[12px] text-[#80848E]">
        <span>{props.emptyMessage ?? 'No real signal window loaded for this recording yet.'}</span>
      </div>
    );
  }

  const rowHeight = height / tracesToShow.length;
  const palette = ['#7DC8F0', '#B89BFA', '#79CCAA', '#F2C579'];

  return (
    <div className="w-full overflow-hidden rounded-xl border border-[#30333C] bg-[#0B0C0F] p-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label="Multichannel EEG trace amplitude in microvolts (µV)"
      >
        {[0.2, 0.4, 0.6, 0.8].map((frac) => (
          <line
            key={frac}
            x1={width * frac}
            x2={width * frac}
            y1={0}
            y2={height}
            stroke="#1C1F26"
            strokeDasharray="3 4"
          />
        ))}

        {props.events
          ?.filter((ev) => ev.onsetS >= props.offsetS && ev.onsetS <= props.offsetS + winDur)
          .map((ev) => {
            const x = 58 + ((ev.onsetS - props.offsetS) / winDur) * (width - 62);
            return (
              <line
                key={ev.id}
                x1={x}
                x2={x}
                y1={0}
                y2={height}
                stroke={ev.color}
                strokeOpacity={0.55}
                strokeDasharray="4 4"
              />
            );
          })}

        {tracesToShow.map((tr, idx) => {
          const cy = rowHeight * idx + rowHeight / 2;
          const color = colorByName.get(tr.channel) ?? palette[idx % palette.length];
          const compareMatch = props.compareTraces?.find((c) => c.channel === tr.channel);
          const dMain = traceEnvelopePath(tr, width - 66, cy, props.gainUv, rowHeight * 0.44);
          const dCompare = compareMatch
            ? traceEnvelopePath(compareMatch, width - 66, cy, props.gainUv, rowHeight * 0.44)
            : '';

          return (
            <g key={tr.channel}>
              <line x1={60} x2={width} y1={cy} y2={cy} stroke="#17191E" />
              <text
                x={8}
                y={cy + 4}
                fill={tr.is_bad ? '#F36C70' : color}
                fontSize="11"
                fontFamily="Cascadia Mono, monospace"
              >
                {tr.channel}
              </text>
              {props.mode === 'raw-vs-clean' && dCompare && (
                <path
                  d={dCompare}
                  transform="translate(62,0)"
                  fill="none"
                  stroke="#80848E"
                  strokeOpacity={0.45}
                  strokeDasharray="3 2"
                  strokeWidth={1.15}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {dMain && (
                <path
                  d={dMain}
                  transform="translate(62,0)"
                  fill="none"
                  stroke={tr.is_bad ? '#F36C70' : color}
                  strokeOpacity={tr.is_bad ? 0.55 : 0.95}
                  strokeWidth={1.3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex items-center justify-between px-2 text-[11px] text-[#80848E]">
        <span>Scale: ±{props.gainUv} µV/div</span>
        <span className="tnum">
          Window: {props.offsetS.toFixed(1)} s – {(props.offsetS + winDur).toFixed(1)} s
        </span>
      </div>
    </div>
  );
}

export function PanelCard(props: { title: string; subtitle?: string; rightSlot?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-[#30333C] bg-[#17191E] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-semibold text-[#F5F5F6]">{props.title}</h2>
          {props.subtitle && <p className="text-[12px] text-[#80848E]">{props.subtitle}</p>}
        </div>
        {props.rightSlot}
      </div>
      {props.children}
    </section>
  );
}
