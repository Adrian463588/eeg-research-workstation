import { useMemo, useState } from 'react';
import { Layers, Search, X } from 'lucide-react';
import type { AnatomicalRegion, ChannelItem, SpatialMode } from './qeegTypes';

export const REGION_MAPPINGS: Record<string, AnatomicalRegion> = {
  // Frontal
  fp1: 'Frontal', fp2: 'Frontal', f7: 'Frontal', f3: 'Frontal', fz: 'Frontal', f4: 'Frontal', f8: 'Frontal',
  af3: 'Frontal', af4: 'Frontal', afz: 'Frontal', f1: 'Frontal', f2: 'Frontal', f5: 'Frontal', f6: 'Frontal',
  // Central
  c3: 'Central', cz: 'Central', c4: 'Central', fc1: 'Central', fc2: 'Central', fc3: 'Central', fc4: 'Central',
  fcz: 'Central', c1: 'Central', c2: 'Central', c5: 'Central', c6: 'Central',
  // Temporal
  t3: 'Temporal', t4: 'Temporal', t5: 'Temporal', t6: 'Temporal', t7: 'Temporal', t8: 'Temporal',
  ft7: 'Temporal', ft8: 'Temporal', tp7: 'Temporal', tp8: 'Temporal',
  // Parietal
  p3: 'Parietal', pz: 'Parietal', p4: 'Parietal', cp1: 'Parietal', cp2: 'Parietal', cp3: 'Parietal', cp4: 'Parietal',
  cpz: 'Parietal', p1: 'Parietal', p2: 'Parietal', p5: 'Parietal', p6: 'Parietal',
  // Occipital
  o1: 'Occipital', oz: 'Occipital', o2: 'Occipital', po3: 'Occipital', po4: 'Occipital', poz: 'Occipital', po7: 'Occipital', po8: 'Occipital',
};

export function getAnatomicalRegion(siteOrChannel: string | null | undefined): AnatomicalRegion {
  if (!siteOrChannel) return 'Unknown';
  const clean = siteOrChannel.split(/[-_]/)[0]?.trim().toLowerCase();
  if (!clean) return 'Unknown';
  return REGION_MAPPINGS[clean] ?? 'Unknown';
}

export function computeSpatialMode(selectedCount: number, distinctRegionsCount: number): SpatialMode {
  if (selectedCount < 4) return 'sensor_level';
  if (selectedCount >= 8 && distinctRegionsCount >= 3) return 'full_scalp';
  return 'regional';
}

interface QeegChannelSelectorProps {
  channels: ChannelItem[];
  selectedChannels: string[];
  onChangeSelected: (channels: string[]) => void;
  spatialMode?: SpatialMode;
  disabled?: boolean;
}

const REGIONS: Array<'All' | AnatomicalRegion> = [
  'All',
  'Frontal',
  'Central',
  'Temporal',
  'Parietal',
  'Occipital',
];

export function QeegChannelSelector({
  channels,
  selectedChannels,
  onChangeSelected,
  spatialMode,
  disabled = false,
}: QeegChannelSelectorProps) {
  const [activeRegion, setActiveRegion] = useState<'All' | AnatomicalRegion>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const eligibleChannels = useMemo(() => channels.filter((ch) => ch.eligible), [channels]);
  const eligibleNames = useMemo(() => eligibleChannels.map((ch) => ch.channel), [eligibleChannels]);

  const filteredChannels = useMemo(() => {
    return channels.filter((ch) => {
      if (activeRegion !== 'All' && ch.region !== activeRegion) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchChannel = ch.channel.toLowerCase().includes(q);
        const matchSite = ch.site?.toLowerCase().includes(q);
        if (!matchChannel && !matchSite) return false;
      }
      return true;
    });
  }, [channels, activeRegion, searchQuery]);

  const selectedSet = useMemo(() => new Set(selectedChannels), [selectedChannels]);

  // Compute distinct regions among currently selected
  const distinctRegions = useMemo(() => {
    const set = new Set<AnatomicalRegion>();
    for (const ch of channels) {
      if (selectedSet.has(ch.channel) && ch.region !== 'Unknown') {
        set.add(ch.region);
      }
    }
    return set;
  }, [channels, selectedSet]);

  const effectiveSpatialMode = spatialMode ?? computeSpatialMode(selectedChannels.length, distinctRegions.size);

  function handleToggleChannel(channelName: string) {
    if (disabled) return;
    if (selectedSet.has(channelName)) {
      onChangeSelected(selectedChannels.filter((name) => name !== channelName));
    } else {
      onChangeSelected([...selectedChannels, channelName]);
    }
  }

  function handleSelectAllEligible() {
    if (disabled) return;
    onChangeSelected(eligibleNames);
  }

  function handleDeselectAll() {
    if (disabled) return;
    onChangeSelected([]);
  }

  function handleSelectRegion(region: AnatomicalRegion) {
    if (disabled) return;
    const regionEligible = eligibleChannels
      .filter((ch) => ch.region === region)
      .map((ch) => ch.channel);
    const combined = Array.from(new Set([...selectedChannels, ...regionEligible]));
    onChangeSelected(combined);
  }

  function handleInvertSelection() {
    if (disabled) return;
    const inverted = eligibleNames.filter((name) => !selectedSet.has(name));
    onChangeSelected(inverted);
  }

  function handleExcludeBad() {
    if (disabled) return;
    const cleaned = selectedChannels.filter((name) => {
      const item = channels.find((ch) => ch.channel === name);
      return item?.qc !== 'BAD';
    });
    onChangeSelected(cleaned);
  }

  const selectedEligibleCount = useMemo(
    () => selectedChannels.filter((name) => eligibleNames.includes(name)).length,
    [selectedChannels, eligibleNames],
  );

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-[var(--text-primary)]" data-testid="qeeg-channel-selector">
      {/* Header & Spatial Mode Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-[var(--focus-ring)]" aria-hidden="true" />
          <span className="text-xs font-semibold tracking-wide uppercase text-[var(--text-primary)]">Channel Analysis Selection</span>
          <span className="rounded bg-[var(--bg-surface-raised)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
            {selectedEligibleCount} / {eligibleNames.length} selected
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <span className="text-[var(--text-muted)]">Mapping Mode:</span>
          <span
            className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
              effectiveSpatialMode === 'full_scalp'
                ? 'border-[var(--status-success)]/50 bg-[var(--status-success-bg)] text-[var(--status-success)]'
                : effectiveSpatialMode === 'regional'
                ? 'border-[var(--border-strong)] bg-[var(--bg-surface-raised)] text-[var(--text-primary)]'
                : 'border-[var(--status-warning)]/60 bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
            }`}
            data-testid="spatial-mode-badge"
          >
            {effectiveSpatialMode === 'full_scalp'
              ? 'Mode A (Full Scalp Topomap)'
              : effectiveSpatialMode === 'regional'
              ? 'Mode B (Regional Topomap)'
              : 'Mode C (Sensor-Level Power Map)'}
          </span>
        </div>
      </div>

      {/* Filter Chips & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Region filters">
          {REGIONS.map((reg) => {
            const count = reg === 'All'
              ? eligibleChannels.length
              : eligibleChannels.filter((ch) => ch.region === reg).length;
            const isCurrent = activeRegion === reg;
            return (
              <button
                key={reg}
                type="button"
                onClick={() => setActiveRegion(reg)}
                className={`ws-btn min-h-8 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                  isCurrent
                    ? 'border border-[var(--border-strong)] bg-[var(--bg-hover)] text-[var(--text-primary)]'
                    : 'border border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {reg} ({count})
              </button>
            );
          })}
        </div>

        <div className="relative min-w-[140px] max-w-[200px]">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search channels..."
            aria-label="Filter channels by name"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] py-1 pl-8 pr-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-1.5 top-1.5 rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              aria-label="Clear search"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Bulk Action Buttons */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <button
          type="button"
          onClick={handleSelectAllEligible}
          disabled={disabled || selectedEligibleCount === eligibleNames.length}
          className="ws-btn min-h-8 rounded border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 py-1 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
        >
          Select All Eligible
        </button>
        <button
          type="button"
          onClick={handleDeselectAll}
          disabled={disabled || selectedChannels.length === 0}
          className="ws-btn min-h-8 rounded border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 py-1 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
        >
          Deselect All
        </button>
        {activeRegion !== 'All' && (
          <button
            type="button"
            onClick={() => handleSelectRegion(activeRegion)}
            disabled={disabled}
            className="ws-btn min-h-8 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-2.5 py-1 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            Add All {activeRegion}
          </button>
        )}
        <button
          type="button"
          onClick={handleInvertSelection}
          disabled={disabled || eligibleNames.length === 0}
          className="ws-btn min-h-8 rounded border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
        >
          Invert
        </button>
        {channels.some((ch) => ch.qc === 'BAD') && (
          <button
            type="button"
            onClick={handleExcludeBad}
            disabled={disabled}
            className="ws-btn min-h-8 rounded border border-[var(--accent-primary)]/40 bg-[var(--accent-subtle)] px-2.5 py-1 text-xs text-[var(--focus-ring)] hover:bg-[var(--accent-subtle)]"
          >
            Exclude Bad QC
          </button>
        )}
      </div>

      {/* Channel Grid / Chips */}
      <div
        className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6"
        role="group"
        aria-label="Channel selection checklist"
      >
        {filteredChannels.length === 0 ? (
          <p className="col-span-full py-4 text-center text-xs text-[var(--text-muted)]">
            No channels match the active region or search filter.
          </p>
        ) : (
          filteredChannels.map((ch) => {
            const isSelected = selectedSet.has(ch.channel);
            const isEligible = ch.eligible;
            return (
              <label
                key={ch.channel}
                className={`flex cursor-pointer items-center justify-between gap-1.5 rounded-md border px-2 py-1.5 text-xs transition-colors ${
                  !isEligible
                    ? 'border-[var(--border-default)]/40 bg-[var(--bg-surface)]/50 text-[var(--text-muted)] opacity-60'
                    : isSelected
                    ? 'border-[var(--focus-ring)]/50 bg-[var(--accent-subtle)]/40 text-[var(--text-primary)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    disabled={disabled || !isEligible}
                    onChange={() => handleToggleChannel(ch.channel)}
                    className="h-3.5 w-3.5 rounded border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--focus-ring)] focus:ring-0"
                    aria-label={`Include channel ${ch.channel} in QEEG calculation`}
                  />
                  <span className="truncate font-mono font-medium">{ch.channel}</span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {ch.site && ch.site !== ch.channel && (
                    <span className="rounded bg-[var(--bg-surface-raised)] px-1 py-0.2 text-[10px] font-mono text-[var(--text-muted)]">
                      {ch.site}
                    </span>
                  )}
                  {ch.qc === 'BAD' && (
                    <span className="rounded bg-[var(--accent-cta)]/30 px-1 py-0.2 text-[10px] font-bold text-[var(--focus-ring)]">
                      BAD
                    </span>
                  )}
                </div>
              </label>
            );
          })
        )}
      </div>
    </div>
  );
}
