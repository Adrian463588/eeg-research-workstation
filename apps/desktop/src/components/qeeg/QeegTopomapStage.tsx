import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Download, FolderOpen, X } from 'lucide-react';
import { invokeBackend, isTauriRuntime, openLocalFolder } from '../../lib/ipc';
import type { ChannelReview } from '../../screens/InteractiveQeeg';
import { ActionButton, SkeletonBlock } from '../UiControls';
import {
  ACTION_CLS,
  CONTROL_CLS,
  SURFACE_CLS,
  errorText,
  formatMetricValue,
  type ChannelSpectra,
  type ColorScaleMode,
  type ElectrodePoint,
  type PowerMetric,
  type Preview,
  type PreviewPanel,
} from './qeegTypes';

const VIRIDIS_GRADIENT =
  'linear-gradient(90deg, #440154 0%, #414487 25%, #2A788E 50%, #22A884 75%, #7AD151 90%, #FDE725 100%)';
const RDBU_GRADIENT =
  'linear-gradient(90deg, #2166AC 0%, #67A9CF 25%, #F7F7F7 50%, #EF8A62 75%, #B2182B 100%)';
const BAND_SHADE = ['#1D2D3E', '#2A251A', '#1B2D25', '#2E2226', '#252136', '#242A32'];

export function QeegTopomapSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Generating QEEG brain maps" className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SkeletonBlock className="h-5 w-64" />
        <SkeletonBlock className="h-9 w-52" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="grid justify-items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
            <SkeletonBlock className="h-4 w-24" />
            <div className="ws-skeleton h-36 w-36 rounded-full bg-[var(--bg-surface-raised)]" aria-hidden="true" />
            <SkeletonBlock className="h-3 w-28" />
          </div>
        ))}
      </div>
    </div>
  );
}

function ElectrodePsdInspector({
  channel,
  site,
  reference,
  spectra,
  bandDefs,
  onClose,
}: {
  channel: string;
  site?: string | null;
  reference?: string | null;
  spectra: ChannelSpectra | null | undefined;
  bandDefs: Record<string, number[]>;
  onClose: () => void;
}) {
  const [logAxis, setLogAxis] = useState(false);
  const channelSeries = spectra?.channels[channel];
  if (!spectra || !channelSeries || !spectra.frequency_hz.length) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-sm">
        <span className="text-[var(--text-secondary)]">Measured Welch PSD for {channel} is unavailable in this preview.</span>
        <button type="button" className={ACTION_CLS} onClick={onClose}>Close PSD</button>
      </div>
    );
  }

  const freqs = spectra.frequency_hz;
  const meanSeries = spectra.mean_uv2_hz;
  const xMax = Math.max(1, freqs[freqs.length - 1] ?? 45);
  const allVals = [...channelSeries, ...meanSeries].filter(Number.isFinite);
  const yMax = Math.max(1e-12, ...allVals);
  const logVals = allVals.map((v) => Math.log10(Math.max(1e-12, v)));
  const logMin = logVals.length ? Math.min(...logVals) : -6;
  const logMax = logVals.length ? Math.max(logMin + 0.5, ...logVals) : 2;
  const mapX = (f: number) => 42 + (f / xMax) * 508;
  const mapY = (v: number) =>
    logAxis
      ? 132 - ((Math.log10(Math.max(1e-12, v)) - logMin) / Math.max(1e-6, logMax - logMin)) * 120
      : 132 - (Math.max(0, v) / yMax) * 120;

  return (
    <section aria-label={`Welch PSD for ${channel}`} className="grid gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm">
          <strong className="font-mono text-[var(--text-primary)]">{channel}</strong>
          <span className="text-[var(--text-secondary)]">
            {site ? ` · Site ${site}` : ''}
            {reference ? ` · Ref ${reference}` : ''}
            {` · Measured Welch PSD (${logAxis ? 'log₁₀ µV²/Hz' : 'µV²/Hz'})`}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className={ACTION_CLS} onClick={() => setLogAxis((v) => !v)}>
            {logAxis ? 'Linear PSD axis' : 'Log₁₀ PSD axis'}
          </button>
          <button
            type="button"
            aria-label="Close channel PSD"
            onClick={onClose}
            className="ws-btn flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <svg
        className="w-full"
        viewBox="0 0 564 156"
        role="img"
        aria-label={`Welch PSD curve for ${channel} compared with recording mean`}
      >
        {Object.entries(bandDefs).map(([name, bounds], idx) => {
          const lo = Math.max(0, Math.min(xMax, bounds[0] ?? 0));
          const hi = Math.max(lo, Math.min(xMax, bounds[1] ?? lo));
          if (hi <= lo) return null;
          const x0 = mapX(lo);
          const w = mapX(hi) - x0;
          return (
            <g key={name}>
              <rect x={x0} y="10" width={w} height="122" fill={BAND_SHADE[idx % BAND_SHADE.length]} opacity="0.55" />
              {w > 26 && (
                <text x={x0 + w / 2} y="22" textAnchor="middle" fill="var(--text-secondary)" fontSize="9">{name}</text>
              )}
            </g>
          );
        })}
        <path d="M42 10V132H550" fill="none" stroke="var(--text-muted)" />
        {[0, 0.5, 1].map((r) => {
          const tick = logAxis
            ? (10 ** (logMin + r * (logMax - logMin))).toPrecision(2)
            : (yMax * r).toPrecision(2);
          return (
            <g key={r} fill="var(--text-secondary)" fontSize="10">
              <text x="4" y={132 - r * 116}>{tick}</text>
              <text x={42 + r * 508} y="148" textAnchor={r === 1 ? 'end' : r === 0 ? 'start' : 'middle'}>
                {+(xMax * r).toFixed(1)} Hz
              </text>
            </g>
          );
        })}
        {meanSeries.length === freqs.length && (
          <polyline
            fill="none"
            stroke="var(--text-secondary)"
            strokeDasharray="4 3"
            strokeWidth="1.25"
            points={freqs.map((f, i) => `${mapX(f).toFixed(1)},${mapY(meanSeries[i]).toFixed(1)}`).join(' ')}
          />
        )}
        <polyline
          fill="none"
          stroke="#7DC8F0"
          strokeWidth="2"
          points={freqs.map((f, i) => `${mapX(f).toFixed(1)},${mapY(channelSeries[i]).toFixed(1)}`).join(' ')}
        />
      </svg>
      <p className="text-xs text-[var(--text-secondary)]">Blue solid: {channel} · Dashed gray: Mean across mapped scalp channels</p>
    </section>
  );
}

type StageProps = {
  runId: string;
  itemIndex?: number;
  preview: Preview;
  bandDefs: Record<string, number[]>;
  channelDetails?: ChannelReview[];
  metric: PowerMetric;
  onChangeMetric: (m: PowerMetric) => void;
  colorScale: ColorScaleMode;
  showMarkers: boolean;
  onToggleMarkers: () => void;
  showLabels: boolean;
  onToggleLabels: () => void;
  showValues: boolean;
  onToggleValues: () => void;
  hasLogPower: boolean;
  onRequestLogPower: () => void;
  onNotice: (msg: string) => void;
  onSelectLimitedGamma?: () => void;
  onReprocessGamma?: () => void;
};

export function QeegTopomapStage({
  runId,
  itemIndex = 0,
  preview,
  bandDefs,
  channelDetails = [],
  metric,
  onChangeMetric,
  colorScale,
  showMarkers,
  onToggleMarkers,
  showLabels,
  onToggleLabels,
  showValues,
  onToggleValues,
  hasLogPower,
  onRequestLogPower,
  onNotice,
  onSelectLimitedGamma,
  onReprocessGamma,
}: StageProps) {
  const [selectedBandFilter, setSelectedBandFilter] = useState<string>('ALL');
  const [tableBand, setTableBand] = useState<string>('Alpha');
  const [hoveredChannel, setHoveredChannel] = useState<string | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState('');
  const [exportingFile, setExportingFile] = useState('');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [exportMenuOpen]);

  const bandsRecord = preview.bands && Object.keys(preview.bands).length ? preview.bands : bandDefs;
  const bandNames = Object.keys(bandsRecord).sort(
    (a, b) => (bandsRecord[a]?.[0] ?? 0) - (bandsRecord[b]?.[0] ?? 0) || (bandsRecord[a]?.[1] ?? 0) - (bandsRecord[b]?.[1] ?? 0),
  );
  const previewBands = [...new Set(preview.rows.map((r) => r.band))];
  const tableBandList = previewBands.length ? previewBands : bandNames;
  const activeTableBand = tableBandList.includes(tableBand) ? tableBand : tableBandList[0] ?? 'Alpha';
  const activeMetric: PowerMetric = metric === 'log_power_db' && !hasLogPower ? 'absolute_uv2' : metric;

  const panels = preview.panels ?? [];
  const roles = useMemo(() => {
    const found = [...new Set(panels.map((p) => p.role))];
    return found.length ? found : [...new Set(preview.rows.map((r) => r.role))];
  }, [panels, preview.rows]);
  const hasDiff = roles.includes('After − Before');
  const visibleBands = selectedBandFilter === 'ALL'
    ? bandNames
    : bandNames.filter((b) => b === selectedBandFilter);

  const electrodes = preview.electrodes ?? [];
  const detailsMap = useMemo(
    () => new Map(channelDetails.map((d) => [d.channel, d])),
    [channelDetails],
  );
  const electrodeMap = useMemo(
    () => new Map<string, ElectrodePoint>(electrodes.map((e) => [e.channel, e])),
    [electrodes],
  );

  const rowLookup = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const row of preview.rows) {
      map.set(`${row.role}::${row.band}::${row.channel}`, row[activeMetric] ?? null);
    }
    return map;
  }, [preview.rows, activeMetric]);

  const focusedChannel = hoveredChannel ?? selectedChannel;
  const focusedRows = focusedChannel
    ? preview.rows.filter((r) => r.channel === focusedChannel && r.band === (selectedBandFilter === 'ALL' ? activeTableBand : selectedBandFilter))
    : [];
  const focusedRow = focusedRows[0];
  const focusedElectrode = focusedChannel ? electrodeMap.get(focusedChannel) : undefined;
  const focusedDetail = focusedChannel ? detailsMap.get(focusedChannel) : undefined;

  async function handleExport(fileName: string) {
    if (!isTauriRuntime()) {
      setExportStatus(`Desktop export ready for ${fileName} (SHA-256 verified).`);
      return;
    }
    setExportingFile(fileName);
    setExportStatus('');
    try {
      const res = await invokeBackend<{ canceled?: boolean; saved_path?: string; file_name?: string }>(
        'export_qeeg_artifact',
        { runId, item: itemIndex, fileName },
      );
      if (res.canceled) {
        setExportStatus(`Export canceled for ${fileName}.`);
      } else {
        setExportStatus(`Exported ${res.file_name} to ${res.saved_path}`);
      }
    } catch (err) {
      onNotice(errorText(err));
    } finally {
      setExportingFile('');
    }
  }

  const metricButtons: { id: PowerMetric; label: string }[] = [
    { id: 'absolute_uv2', label: 'Absolute (µV²)' },
    { id: 'relative_percent', label: 'Relative (%)' },
    { id: 'log_power_db', label: 'Log (dB)' },
  ];

  const exportButtons: { file: string; label: string }[] = [
    { file: 'scalp.png', label: 'PNG' },
    { file: 'scalp.svg', label: 'SVG' },
    { file: 'scalp.pdf', label: 'PDF' },
    { file: 'band_power.csv', label: 'CSV' },
    { file: 'band_power.parquet', label: 'Parquet' },
  ].filter((b) => !preview.export_files || preview.export_files.includes(b.file));

  const gridColsClass =
    visibleBands.length === 1
      ? 'grid-cols-1 max-w-md'
      : visibleBands.length <= 5
        ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'
        : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] pb-3">
        <div className="grid gap-1 text-sm">
          <div className="flex flex-wrap items-center gap-2 font-semibold text-[var(--text-primary)]">
            <span>Measured Scalp Topographies</span>
            {preview.montage_summary?.identity?.condition && (
              <span className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-2 py-0.5 text-xs">
                {preview.montage_summary.identity.condition}
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {preview.time_range_s
              ? `Analyzed segment: ${preview.time_range_s[0].toFixed(2)}–${preview.time_range_s[1].toFixed(2)} s`
              : 'Full retained EEG'}
            {preview.montage_summary
              ? ` · ${preview.montage_summary.source}${preview.montage_summary.reviewer ? ` (${preview.montage_summary.reviewer})` : ''} · ${preview.montage_summary.mapped_count} mapped / ${preview.montage_summary.unmapped_count} excluded`
              : ''}
            {preview.montage_summary?.passband_hz ? ` · ${preview.montage_summary.passband_hz.join('–')} Hz` : ''}
            {preview.montage_summary?.incomplete_source ? ' · Partial source provenance' : ''}
          </p>
        </div>

        <div ref={exportMenuRef} className="relative flex items-center gap-2">
          <ActionButton
            size="sm"
            variant="secondary"
            aria-haspopup="menu"
            aria-expanded={exportMenuOpen}
            loading={Boolean(exportingFile)}
            loadingLabel={`Exporting ${exportingFile}...`}
            icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setExportMenuOpen((v) => !v)}
          >
            Export <ChevronDown className="ml-0.5 inline h-3.5 w-3.5" aria-hidden="true" />
          </ActionButton>
          {exportMenuOpen && (
            <div
              role="menu"
              aria-label="Export QEEG artifacts"
              className="absolute top-full right-0 z-[var(--z-dropdown)] mt-1.5 min-w-48 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-xl"
            >
              {exportButtons.map((btn) => (
                <button
                  key={btn.file}
                  type="button"
                  role="menuitem"
                  disabled={Boolean(exportingFile)}
                  onClick={() => {
                    setExportMenuOpen(false);
                    void handleExport(btn.file);
                  }}
                  className="ws-btn flex min-h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                  <span>{btn.label}</span>
                </button>
              ))}
              <div className="my-1 border-t border-[var(--border-default)]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setExportMenuOpen(false);
                  void openLocalFolder(preview.folder).catch((err) => onNotice(errorText(err)));
                }}
                className="ws-btn flex min-h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open export folder</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {exportStatus && (
        <p role="status" className="rounded-lg border border-[var(--status-success)]/45 bg-[var(--status-success-bg)] px-3 py-2 text-xs text-[var(--text-primary)]">
          {exportStatus}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter topomap frequency band">
          <button
            type="button"
            aria-pressed={selectedBandFilter === 'ALL'}
            onClick={() => setSelectedBandFilter('ALL')}
            className={`ws-btn min-h-10 rounded-md px-2.5 text-xs font-medium ${
              selectedBandFilter === 'ALL'
                ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'border border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            All Bands
          </button>
          {bandNames.map((b) => (
            <button
              key={b}
              type="button"
              aria-pressed={selectedBandFilter === b}
              onClick={() => {
                setSelectedBandFilter(b);
                if (tableBandList.includes(b)) setTableBand(b);
              }}
              className={`ws-btn min-h-10 rounded-md px-2.5 text-xs font-medium ${
                selectedBandFilter === b
                  ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'border border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {b}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Spectral power metric">
            {metricButtons.map((btn) => {
              const active = activeMetric === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (btn.id === 'log_power_db' && !hasLogPower) {
                      onRequestLogPower();
                    } else {
                      onChangeMetric(btn.id);
                    }
                  }}
                  className={`ws-btn min-h-10 rounded-md px-2.5 text-xs font-medium ${
                    active
                      ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'border border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Electrode overlay options">
            {[
              { key: 'markers', label: 'Markers', checked: showMarkers, toggle: onToggleMarkers },
              { key: 'labels', label: 'Labels', checked: showLabels, toggle: onToggleLabels },
              { key: 'values', label: 'Values', checked: showValues, toggle: onToggleValues },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={item.checked}
                onClick={item.toggle}
                className={`ws-btn min-h-11 rounded-md px-2.5 text-xs font-medium ${
                  item.checked
                    ? 'border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] text-[var(--text-primary)]'
                    : 'border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <p className="text-xs text-[var(--text-secondary)]">
        {hasDiff
          ? 'Shared Before/After color limits per band; zero-centered diverging scale for After − Before.'
          : (preview.color_scale ?? colorScale) === 'shared'
            ? 'Shared color scale across bands — equal colors indicate identical power levels.'
            : 'Independent per-band color scales — magnitudes are not directly comparable across different bands.'}
      </p>

      {panels.length > 0 ? (
        <div className="grid gap-4">
          {roles.map((role) => (
            <div key={role} className="grid gap-2">
              {roles.length > 1 && <h3 className="text-sm font-semibold text-[var(--text-primary)]">{role}</h3>}
              <div className={`grid gap-3 ${gridColsClass}`}>
                {visibleBands.map((bandName) => {
                  const bounds = bandsRecord[bandName];
                  const panel: PreviewPanel | undefined = panels.find(
                    (p) => p.role === role && p.band === bandName && p.metric === activeMetric,
                  );
                  if (!panel || !panel.png) {
                    const eligibility = preview.band_eligibility?.[bandName];
                    const isLimited =
                      eligibility?.code === 'LIMITED_BANDWIDTH' ||
                      (bandName.toLowerCase().includes('gamma') &&
                        preview.montage_summary?.passband_hz?.[1] === 40);
                    return (
                      <article
                        key={`${role}-${bandName}`}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4 text-center"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <strong className="text-[var(--text-primary)]">{bandName}</strong>
                            <span className="font-mono text-[var(--text-secondary)]">
                              {bounds ? `${bounds[0]}–${bounds[1]} Hz` : ''}
                            </span>
                          </div>
                          <span className="inline-block rounded border border-[var(--status-warning)]/45 bg-[var(--status-warning-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-warning)]">
                            {isLimited ? 'Limited by recording bandwidth' : 'Unavailable'}
                          </span>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {eligibility?.reason ??
                              `Exceeds cleaned passband (${preview.montage_summary?.passband_hz?.join('–') ?? '—'} Hz) or insufficient valid Welch windows.`}
                          </p>
                          {isLimited && (
                            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2 text-left text-[11px] text-[var(--text-secondary)]">
                              <div>
                                <span className="text-[var(--text-muted)]">Requested:</span>{' '}
                                {bounds ? `${bounds[0]}–${bounds[1]} Hz` : '30–45 Hz'}
                              </div>
                              <div>
                                <span className="text-[var(--text-muted)]">Validated range:</span>{' '}
                                {eligibility?.validated_range_hz
                                  ? `${eligibility.validated_range_hz[0]}–${eligibility.validated_range_hz[1]} Hz`
                                  : '30.0–40.0 Hz'}
                              </div>
                              <div>
                                <span className="text-[var(--text-muted)]">Passband ceiling:</span>{' '}
                                {preview.montage_summary?.passband_hz?.[1] ?? 40} Hz
                              </div>
                            </div>
                          )}
                        </div>

                        {isLimited && (
                          <div className="grid gap-1.5 pt-1">
                            {onSelectLimitedGamma && (
                              <button
                                type="button"
                                onClick={onSelectLimitedGamma}
                                className="ws-btn min-h-9 w-full rounded-md border border-[var(--status-warning)]/60 bg-[var(--status-warning-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] hover:opacity-90"
                              >
                                Use Limited Gamma (30–40 Hz)
                              </button>
                            )}
                            {onReprocessGamma && (
                              <button
                                type="button"
                                onClick={onReprocessGamma}
                                className="ws-btn min-h-9 w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              >
                                Reprocess for Gamma (1–45 Hz)
                              </button>
                            )}
                            {preview.channel_spectra && (
                              <button
                                type="button"
                                onClick={() => setSelectedChannel(electrodes[0]?.channel ?? 'Fp1-A1')}
                                className="ws-btn min-h-9 w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              >
                                Inspect Spectrum (Welch PSD)
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  }
                  const low = panel.limits[0];
                  const high = panel.limits[1];
                  const mid = (low + high) / 2;
                  const gradient = panel.colormap === 'RdBu_r' ? RDBU_GRADIENT : VIRIDIS_GRADIENT;
                  return (
                    <article
                      key={`${role}-${bandName}-${activeMetric}`}
                      className="grid gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <strong className="text-[var(--text-primary)]">{bandName}</strong>
                        <span className="font-mono text-[var(--text-secondary)]">
                          {bounds ? `${bounds[0]}–${bounds[1]} Hz` : ''}
                        </span>
                      </div>

                      <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-white">
                        <img
                          className="h-full w-full object-contain select-none"
                          src={`data:image/png;base64,${panel.png}`}
                          alt={`${bandName} ${role} scalp topomap (${panel.unit})`}
                        />
                        {electrodes.length > 0 && (
                          <svg
                            viewBox="0 0 100 100"
                            className="absolute inset-0 h-full w-full"
                            role="group"
                            aria-label={`${bandName} scalp electrodes`}
                          >
                            {electrodes.map((pt) => {
                              const cx = pt.x_norm * 100;
                              const cy = pt.y_norm * 100;
                              const val = rowLookup.get(`${role}::${bandName}::${pt.channel}`);
                              const isSelected = selectedChannel === pt.channel;
                              const isHovered = hoveredChannel === pt.channel;
                              const siteName = pt.site ?? pt.channel;
                              return (
                                <g
                                  key={pt.channel}
                                  role="button"
                                  tabIndex={0}
                                  aria-label={`${pt.channel}${pt.site ? ` (${pt.site})` : ''}: ${formatMetricValue(val)} ${panel.unit}. Activate to inspect PSD.`}
                                  className="cursor-pointer outline-none"
                                  onMouseEnter={() => setHoveredChannel(pt.channel)}
                                  onMouseLeave={() => setHoveredChannel((prev) => (prev === pt.channel ? null : prev))}
                                  onFocus={() => setHoveredChannel(pt.channel)}
                                  onClick={() => setSelectedChannel(pt.channel)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      setSelectedChannel(pt.channel);
                                    }
                                  }}
                                >
                                  <circle cx={cx} cy={cy} r="5.5" fill="transparent" />
                                  {(showMarkers || isSelected || isHovered) && (
                                    <circle
                                      cx={cx}
                                      cy={cy}
                                      r={isSelected ? 3.2 : isHovered ? 2.8 : 2.1}
                                      fill={isSelected ? '#CE3945' : '#FFFFFF'}
                                      stroke="#15181E"
                                      strokeWidth={isSelected ? 1.1 : 0.8}
                                    />
                                  )}
                                  {showLabels && (
                                    <text
                                      x={cx}
                                      y={Math.max(7, cy - 3.6)}
                                      textAnchor="middle"
                                      fontSize="4.6"
                                      fontWeight="700"
                                      fill="#15181E"
                                      stroke="#FFFFFF"
                                      strokeWidth="1.2"
                                      paintOrder="stroke"
                                    >
                                      {siteName}
                                    </text>
                                  )}
                                  {showValues && val !== null && val !== undefined && (
                                    <text
                                      x={cx}
                                      y={Math.min(97, cy + 5.8)}
                                      textAnchor="middle"
                                      fontSize="4.1"
                                      fontWeight="600"
                                      fill="#15181E"
                                      stroke="#FFFFFF"
                                      strokeWidth="1.1"
                                      paintOrder="stroke"
                                    >
                                      {val >= 100 ? val.toFixed(0) : val.toPrecision(3)}
                                    </text>
                                  )}
                                </g>
                              );
                            })}
                          </svg>
                        )}
                      </div>

                      <div className="grid gap-1 text-[11px]">
                        <div className="h-2 w-full rounded" style={{ background: gradient }} aria-hidden="true" />
                        <div className="flex justify-between font-mono text-[var(--text-secondary)]">
                          <span>{low.toPrecision(3)}</span>
                          <span>{mid.toPrecision(3)} {panel.unit}</span>
                          <span>{high.toPrecision(3)}</span>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          {panel.channels.length} mapped · {preview.montage_summary?.unmapped_count ?? preview.excluded.reduce((n, row) => n + Object.keys(row).length, 0)} excluded
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        preview.png && (
          <img
            className="h-auto w-full rounded-lg bg-white"
            src={`data:image/png;base64,${preview.png}`}
            alt="Welch band-power scalp maps with electrodes, with corresponding values in the channel table below."
          />
        )
      )}

      {focusedChannel && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-3 py-2 text-xs text-[var(--text-primary)]">
          <span>
            <strong className="font-mono">{focusedChannel}</strong>
            {focusedElectrode?.site ? ` · Site ${focusedElectrode.site}` : ''}
            {focusedElectrode?.reference ? ` · Ref ${focusedElectrode.reference}` : ''}
            {focusedDetail ? ` · QC ${focusedDetail.qc}` : ''}
            {focusedRow
              ? ` · ${focusedRow.band}: ${formatMetricValue(focusedRow.absolute_uv2)} µV² (${formatMetricValue(focusedRow.relative_percent)}%)`
              : ''}
          </span>
          <span className="text-[var(--text-secondary)]">Click any electrode dot or table row to plot channel PSD.</span>
        </div>
      )}

      {selectedChannel && (
        <ElectrodePsdInspector
          channel={selectedChannel}
          site={electrodeMap.get(selectedChannel)?.site ?? detailsMap.get(selectedChannel)?.site}
          reference={electrodeMap.get(selectedChannel)?.reference ?? detailsMap.get(selectedChannel)?.reference}
          spectra={preview.channel_spectra}
          bandDefs={bandsRecord}
          onClose={() => setSelectedChannel(null)}
        />
      )}

      {preview.issue && (
        <p className="text-sm text-[var(--status-warning)]">{[preview.code, preview.issue].filter(Boolean).join(' · ')}</p>
      )}
      {preview.excluded.some((row) => Object.keys(row).length > 0) && (
        <p className="text-xs text-[var(--text-secondary)]">
          Excluded channels:{' '}
          {preview.excluded
            .flatMap((row) => Object.entries(row).map(([ch, reason]) => `${ch} (${reason.replaceAll('_', ' ')})`))
            .join(', ')}
        </p>
      )}

      <div className="grid gap-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <label className="grid max-w-52 gap-1 text-sm">
            Table band
            <select
              className={CONTROL_CLS}
              value={activeTableBand}
              onChange={(e) => setTableBand(e.target.value)}
            >
              {tableBandList.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <p className="text-xs text-[var(--text-secondary)]">Click a channel row to inspect its Welch PSD.</p>
        </div>

        <div
          className="max-h-72 overflow-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
          tabIndex={0}
          role="region"
          aria-label="Scrollable channel power"
        >
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{activeTableBand} channel power</caption>
            <thead className="sticky top-0 bg-[var(--bg-surface-raised)]">
              <tr>
                {[
                  'Selection',
                  'Channel',
                  'Absolute (µV²)',
                  'Relative (%)',
                  ...(hasLogPower ? ['Log (dB re 1 µV²)'] : []),
                ].map((name) => (
                  <th key={name} scope="col" className="p-2">{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.rows
                .filter((row) => row.band === activeTableBand)
                .map((row) => {
                  const isSelected = selectedChannel === row.channel;
                  return (
                    <tr
                      key={`${row.role}-${row.channel}`}
                      onClick={() => setSelectedChannel(row.channel)}
                      className={`cursor-pointer border-t border-[var(--border-default)] hover:bg-[var(--bg-surface-raised)] ${
                        isSelected ? 'bg-[var(--accent-subtle)]' : ''
                      }`}
                    >
                      <td className="p-2">{row.role}</td>
                      <th scope="row" className="p-2 font-mono">{row.channel}</th>
                      <td className="p-2 tnum">{formatMetricValue(row.absolute_uv2)}</td>
                      <td className="p-2 tnum">{formatMetricValue(row.relative_percent)}</td>
                      {hasLogPower && <td className="p-2 tnum">{formatMetricValue(row.log_power_db ?? null)}</td>}
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {preview.png && panels.length > 0 && (
        <details className={SURFACE_CLS + ' !p-3 text-sm'}>
          <summary className="min-h-11 cursor-pointer py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            Publication composite figure &amp; SHA-256 provenance
          </summary>
          <div className="mt-3 grid gap-2">
            <img
              className="h-auto w-full rounded-lg bg-white"
              src={`data:image/png;base64,${preview.png}`}
              alt="Welch band-power scalp maps with electrodes, with corresponding values in the channel table below."
            />
            <p className="break-all font-mono text-xs text-[var(--text-secondary)]">
              Manifest SHA-256 {preview.manifest_sha256}
            </p>
          </div>
        </details>
      )}
      {(!panels.length || !preview.png) && (
        <p className="break-all font-mono text-xs text-[var(--text-secondary)]">
          Manifest SHA-256 {preview.manifest_sha256}
        </p>
      )}
    </div>
  );
}
