import { memo, useMemo, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, Loader2, ShieldAlert, XCircle } from 'lucide-react';
import { formatUserError } from '../lib/formatError';
import type { ChannelState, EventMarkerItem, OperationStatus, WaveformTrace } from '../types/eeg';
import { InfoTooltip, OperationStatusBadge } from './UiControls';

export interface HeaderAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  disabledReason?: string;
}

export function SessionHeader(props: {
  title: string;
  subtitle: string;
  statusBadge?: { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' };
  primaryAction?: HeaderAction;
  secondaryActions?: HeaderAction[];
}) {
  const badgeClasses = {
    success: 'bg-[var(--status-success-bg)] text-[var(--status-success)] border-[var(--status-success)]/35',
    warning: 'bg-[var(--status-warning-bg)] text-[var(--status-warning)] border-[var(--status-warning)]/35',
    error: 'bg-[var(--status-error-bg)] text-[var(--status-error)] border-[var(--status-error)]/35',
    neutral: 'bg-[var(--bg-surface-raised)] text-[var(--text-secondary)] border-[var(--border-default)]',
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-default)] pb-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[24px] leading-8 font-semibold tracking-tight text-[var(--text-primary)]">{props.title}</h1>
          {props.statusBadge && (
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[12px] font-medium ${badgeClasses[props.statusBadge.tone]}`}
            >
              {props.statusBadge.label}
            </span>
          )}
        </div>
        <p className="mt-1 text-[14px] leading-5 text-[var(--text-secondary)]">{props.subtitle}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {props.secondaryActions?.map((action) => {
          const isDisabled = Boolean(action.disabled || action.loading);
          return (
            <button
              key={action.label}
              type="button"
              disabled={isDisabled}
              aria-busy={action.loading || undefined}
              title={isDisabled && action.disabledReason ? action.disabledReason : undefined}
              onClick={action.onClick}
              className="ws-btn inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-3.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {action.loading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>{action.label}</span>
            </button>
          );
        })}
        {props.primaryAction && (
          <button
            type="button"
            disabled={Boolean(props.primaryAction.disabled || props.primaryAction.loading)}
            aria-busy={props.primaryAction.loading || undefined}
            title={
              (props.primaryAction.disabled || props.primaryAction.loading) && props.primaryAction.disabledReason
                ? props.primaryAction.disabledReason
                : undefined
            }
            onClick={props.primaryAction.onClick}
            className="ws-btn inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-cta)] px-4 text-[13px] font-semibold text-white hover:bg-[var(--accent-cta-hover)] active:bg-[var(--accent-cta-active)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {props.primaryAction.loading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            <span>{props.primaryAction.label}</span>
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
  tooltip?: string;
}) {
  const valTone =
    props.accent === 'success'
      ? 'text-[var(--status-success)]'
      : props.accent === 'warning'
        ? 'text-[var(--status-warning)]'
        : 'text-[var(--text-primary)]';
  return (
    <div className="flex min-h-24 flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[12px] font-medium text-[var(--text-secondary)]">{props.label}</span>
        {props.tooltip && <InfoTooltip label={`About ${props.label}`} content={props.tooltip} />}
      </div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className={`tnum text-[22px] font-semibold ${valTone}`}>{props.value}</span>
        {props.unit && <span className="text-[12px] text-[var(--text-muted)]">{props.unit}</span>}
      </div>
      <span className="mt-1 text-[12px] text-[var(--text-muted)]">{props.sublabel}</span>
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
      wrap: 'border-[var(--status-success)]/40 bg-[var(--status-success-bg)] text-[var(--text-primary)]',
      icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--status-success)]" aria-hidden="true" />,
      role: 'status' as const,
    },
    warning: {
      wrap: 'border-[var(--status-warning)]/50 bg-[var(--status-warning-bg)] text-[var(--text-primary)]',
      icon: <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />,
      role: 'status' as const,
    },
    error: {
      wrap: 'border-[var(--status-error)]/50 bg-[var(--status-error-bg)] text-[var(--text-primary)]',
      icon: <XCircle className="h-4 w-4 shrink-0 text-[var(--status-error)]" aria-hidden="true" />,
      role: 'alert' as const,
    },
  }[props.tone];

  const formattedError = props.tone === 'error' ? formatUserError(props.detail) : null;
  const visibleDetail = formattedError ? formattedError.summary : props.detail;
  const technicalDetail = formattedError?.technicalDetail;

  return (
    <div
      role={styles.role}
      aria-live={props.tone === 'error' ? 'assertive' : 'polite'}
      className={`ws-panel-enter flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${styles.wrap}`}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <div className="mt-0.5">{styles.icon}</div>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold">{props.title}</p>
          <p className="break-words text-[12px] text-[var(--text-secondary)]">{visibleDetail}</p>
          {technicalDetail && (
            <details className="mt-1.5 text-[11px] text-[var(--text-secondary)]">
              <summary className="cursor-pointer font-medium hover:underline">Technical details</summary>
              <pre className="mt-1 max-h-32 overflow-auto rounded border border-[var(--status-error)] bg-[var(--bg-canvas)] p-2 font-mono-tech text-[10px] whitespace-pre-wrap">
                {technicalDetail}
              </pre>
            </details>
          )}
        </div>
      </div>
      {props.actionLabel && props.onAction && (
        <button
          type="button"
          onClick={props.onAction}
          className="ws-btn min-h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          {props.actionLabel}
        </button>
      )}
    </div>
  );
}

export function NonDiagnosticBanner() {
  return (
    <p className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
      <span>Research interpretation, not a clinical diagnosis.</span>
    </p>
  );
}

export function JobProgress(props: {
  title: string;
  activeStep: string;
  progressPct: number | null;
  indeterminate?: boolean;
  status?: OperationStatus;
  jobId?: string;
  canceling?: boolean;
  onCancel?: () => void;
  cancelDisabled?: boolean;
  onRetry?: () => void;
}) {
  const showIndeterminate = props.indeterminate || props.progressPct === null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="ws-panel-enter rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[13px] font-semibold text-[var(--text-primary)]">{props.title}</p>
            {props.status && <OperationStatusBadge status={props.status} />}
            {props.jobId && (
              <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">{props.jobId}</span>
            )}
          </div>
          <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">Active step: {props.activeStep}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="tnum text-[13px] font-semibold text-[var(--text-primary)]">
            {showIndeterminate ? 'In progress' : `${props.progressPct}%`}
          </span>
          {props.onCancel && (
            <button
              type="button"
              onClick={props.onCancel}
              disabled={props.cancelDisabled || props.canceling}
              aria-busy={props.canceling || undefined}
              className="ws-btn inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--status-error)]/50 bg-[var(--status-error-bg)] px-3 text-[12px] font-medium text-[var(--status-error)] hover:bg-[var(--status-error-bg)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {props.canceling && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>{props.canceling ? 'Canceling…' : 'Cancel Job'}</span>
            </button>
          )}
          {props.onRetry && (
            <button
              type="button"
              onClick={props.onRetry}
              className="ws-btn min-h-10 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Retry
            </button>
          )}
        </div>
      </div>
      <div
        role="progressbar"
        aria-label={props.title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={showIndeterminate ? undefined : (props.progressPct ?? 0)}
        className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-raised)]"
      >
        {showIndeterminate ? (
          <div className="ws-indeterminate-bar h-full rounded-full bg-[var(--accent-cta)]" />
        ) : (
          <div
            className="h-full rounded-full bg-[var(--accent-cta)] transition-all"
            style={{ width: `${Math.max(2, Math.min(100, props.progressPct ?? 0))}%` }}
          />
        )}
      </div>
    </div>
  );
}

export function EmptyState(props: {
  onGoImport: () => void;
  onGoBatch?: () => void;
  onOpenHelp?: () => void;
  extraAction?: ReactNode;
}) {
  return (
    <section className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-raised)]">
        <FileUp className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
      </div>
      <h2 className="mt-4 text-[18px] font-semibold text-[var(--text-primary)]">Start your EEG analysis</h2>
      <p className="mt-1 text-[11px] font-medium text-[var(--text-muted)]">No EEG recording loaded yet</p>
      <p className="mt-2 max-w-lg text-[13px] text-[var(--text-secondary)]">
        Import one EDF/BDF file or a multi-participant research folder to begin post-acquisition processing. Supported formats:{' '}
        <span className="font-mono-tech text-[var(--text-primary)]">.edf, .bdf, .vhdr, .set, .fif</span> and explicitly mapped{' '}
        <span className="font-mono-tech text-[var(--text-primary)]">.csv / .xlsx</span>.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={props.onGoImport}
          className="ws-btn min-h-10 rounded-lg bg-[var(--accent-cta)] px-5 text-[13px] font-semibold text-white hover:bg-[var(--accent-cta-hover)] active:bg-[var(--accent-cta-active)]"
        >
          Import EEG Recording
        </button>
        {props.extraAction ??
          (props.onGoBatch && (
            <button
              type="button"
              onClick={props.onGoBatch}
              className="ws-btn min-h-10 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-4 text-[13px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Import Research Batch
            </button>
          ))}
        {props.onOpenHelp && (
          <button
            type="button"
            onClick={props.onOpenHelp}
            className="ws-btn min-h-10 rounded-lg border border-transparent px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-raised)] hover:text-[var(--text-primary)]"
          >
            Open Offline Help & Manual
          </button>
        )}
      </div>
    </section>
  );
}

function traceEnvelopePath(trace: WaveformTrace, width: number, centerY: number, gainUv: number, rowHalfPx: number): string {
  const n = Math.min(trace.min_uv.length, trace.max_uv.length);
  if (n === 0) return '';
  const scale = rowHalfPx / Math.max(5, gainUv);
  const clampY = (value: number) =>
    centerY - Math.max(-rowHalfPx * 0.95, Math.min(rowHalfPx * 0.95, value * scale));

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

export const SignalWaveformSvg = memo(function SignalWaveformSvg(props: {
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
  highlightedChannel?: string | null;
}) {
  const winDur = props.windowDurationS ?? 10;
  const height = props.height ?? 340;
  const width = 760;

  const { tracesToShow, colorByName, computedPaths } = useMemo(() => {
    const hiddenSet = new Set(props.channels.filter((c) => !c.visible).map((c) => c.name));
    const colors = new Map(props.channels.map((c) => [c.name, c.color]));
    const visibleTraces = (props.traces ?? []).filter((t) => !hiddenSet.has(t.channel));
    const rowHeight = visibleTraces.length > 0 ? height / visibleTraces.length : height;
    const palette = ['#7DC8F0', '#B89BFA', '#79CCAA', '#F2C579'];

    const paths = visibleTraces.map((tr, idx) => {
      const cy = rowHeight * idx + rowHeight / 2;
      const color = colors.get(tr.channel) ?? palette[idx % palette.length];
      const compareMatch = props.compareTraces?.find((c) => c.channel === tr.channel);
      const dMain = traceEnvelopePath(tr, width - 66, cy, props.gainUv, rowHeight * 0.44);
      const dCompare = compareMatch
        ? traceEnvelopePath(compareMatch, width - 66, cy, props.gainUv, rowHeight * 0.44)
        : '';
      return { tr, cy, color, dMain, dCompare };
    });

    return { tracesToShow: visibleTraces, colorByName: colors, computedPaths: paths };
  }, [props.channels, props.traces, props.compareTraces, props.gainUv, height]);

  void colorByName;

  if (tracesToShow.length === 0) {
    return (
      <div className="flex min-h-44 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas)] p-6 text-center text-[12px] text-[var(--text-muted)]">
        <span>{props.emptyMessage ?? 'No real signal window loaded for this recording yet.'}</span>
      </div>
    );
  }

  return (
    <div className="w-full overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2">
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
            stroke="var(--bg-surface)"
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

        {computedPaths.map(({ tr, cy, color, dMain, dCompare }) => {
          const dimmed = Boolean(props.highlightedChannel && props.highlightedChannel !== tr.channel);
          const strokeOp = dimmed ? 0.28 : tr.is_bad ? 0.55 : 0.95;

          return (
            <g key={tr.channel}>
              <line x1={60} x2={width} y1={cy} y2={cy} stroke="var(--bg-surface)" />
              <text
                x={8}
                y={cy + 4}
                fill={tr.is_bad ? '#F36C70' : color}
                fillOpacity={dimmed ? 0.45 : 1}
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
                  stroke="var(--text-muted)"
                  strokeOpacity={dimmed ? 0.2 : 0.45}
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
                  strokeOpacity={strokeOp}
                  strokeWidth={props.highlightedChannel === tr.channel ? 1.7 : 1.3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex items-center justify-between px-2 text-[11px] text-[var(--text-muted)]">
        <span>Scale: ±{props.gainUv} µV/div</span>
        <span className="tnum">
          Window: {props.offsetS.toFixed(1)} s – {(props.offsetS + winDur).toFixed(1)} s
        </span>
      </div>
    </div>
  );
});

export function PanelCard(props: { title: string; subtitle?: string; rightSlot?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[16px] leading-6 font-semibold text-[var(--text-primary)]">{props.title}</h2>
          {props.subtitle && <p className="text-[13px] text-[var(--text-secondary)]">{props.subtitle}</p>}
        </div>
        {props.rightSlot}
      </div>
      {props.children}
    </section>
  );
}
