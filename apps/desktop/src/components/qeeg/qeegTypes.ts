import type { ChannelReview } from '../../screens/InteractiveQeeg';

export type SpatialMode = 'full_scalp' | 'regional' | 'sensor_level';

export type AnatomicalRegion = 'Frontal' | 'Central' | 'Temporal' | 'Parietal' | 'Occipital' | 'Unknown';

export interface ChannelItem {
  channel: string;
  site: string | null;
  reference: string | null;
  region: AnatomicalRegion;
  qc: 'GOOD' | 'REVIEW' | 'BAD' | 'UNKNOWN';
  eligible: boolean;
  included: boolean;
}

export type QeegSeed =
  | { source: 'batch' | 'workspace'; path: string; nonce: number }
  | {
      source: 'single';
      single_id: string;
      nonce: number;
      channels?: string[];
      time_range_s?: [number, number];
      preset?: 'research' | 'limited_gamma' | 'four_band' | 'eeg32';
      metric?: PowerMetric;
    };
export type Source =
  | { source: 'single'; single_id: string }
  | { source: 'batch' | 'workspace'; path: string };

export type RecordRow = {
  recording_id: string;
  participant_id: string;
  session_id: string;
  conditions: string[];
  review_id: number | null;
  review?: string;
  reason?: string;
};

export type Catalog = {
  records: RecordRow[];
  unavailable: RecordRow[];
  normative: string;
};

export type Selection = {
  recording_id: string;
  selection?: {
    condition?: string;
    review_id?: number;
    time_range_s?: [number, number];
    channels?: string[];
  };
};

export type Inspection = {
  channels: string[];
  excluded: Record<string, string>;
  passband_hz: number[];
  reference: string;
  duration_s: number | null;
  channel_details: ChannelReview[];
  montage: {
    source: string;
    issue: string | null;
    code?: string;
    mapping: Record<string, string>;
    spatial_exclusions?: Record<string, string>;
    reviewer?: string | null;
    labels?: { original: string; proposed: string | null; reference: string | null }[];
  };
};

export type Result = {
  items: { item: number; label: string; status: string; issue: string | null }[];
  normative: string;
};

export type Power = {
  role: string;
  channel: string;
  band: string;
  absolute_uv2: number | null;
  relative_percent: number | null;
  log_power_db?: number | null;
  status: string;
};

export type PowerMetric = 'absolute_uv2' | 'relative_percent' | 'log_power_db';
export type ColorScaleMode = 'independent' | 'shared';
export type InterpolationMode = 'linear' | 'cubic' | 'nearest';

export type PreviewPanel = {
  role: string;
  band: string;
  bounds_hz?: [number, number];
  metric: PowerMetric;
  unit: string;
  limits: [number, number];
  colormap: string;
  color_scale?: ColorScaleMode;
  contours: number;
  channels: string[];
  panel_file?: string;
  png?: string;
  spatial_mode?: SpatialMode;
};

export type ElectrodePoint = {
  channel: string;
  x_norm: number;
  y_norm: number;
  site?: string | null;
  reference?: string | null;
};

export type ChannelSpectra = {
  frequency_hz: number[];
  channels: Record<string, number[]>;
  mean_uv2_hz: number[];
};

export type MontageSummary = {
  source: string;
  reviewer: string | null;
  mapped_count: number;
  unmapped_count: number;
  excluded_count: number;
  recognized_count: number;
  mapping: Record<string, string>;
  spatial_exclusions: Record<string, string>;
  passband_hz?: number[] | null;
  reference?: string | null;
  incomplete_source?: boolean;
  identity?: {
    recording_id: string;
    participant_id: string;
    session_id: string;
    condition?: string | null;
  } | null;
};

export type BandEligibilityCode =
  | 'AVAILABLE'
  | 'LIMITED_BANDWIDTH'
  | 'OUTSIDE_EFFECTIVE_PASSBAND'
  | 'INSUFFICIENT_VALID_WINDOWS'
  | 'NYQUIST_LIMIT';

export interface BandEligibility {
  band: string;
  code: BandEligibilityCode;
  requested_range_hz: [number, number];
  validated_range_hz?: [number, number] | null;
  passband_hz: [number, number];
  usable_windows: number;
  reason?: string | null;
  suggested_actions?: Array<'use_limited_gamma' | 'reprocess_gamma' | 'inspect_spectrum' | 'select_longer_interval'>;
}

export type Preview = {
  png: string | null;
  rows: Power[];
  folder: string;
  status: string;
  issue: string | null;
  code?: string;
  excluded: Record<string, string>[];
  manifest_sha256: string;
  time_range_s?: [number, number] | null;
  bands?: Record<string, number[]>;
  color_scale?: ColorScaleMode;
  interpolation?: InterpolationMode;
  export_files?: string[];
  montage_summary?: MontageSummary;
  electrodes?: ElectrodePoint[];
  panels?: PreviewPanel[];
  channel_spectra?: ChannelSpectra | null;
  band_eligibility?: Record<string, BandEligibility> | null;
  spatial_mode?: SpatialMode;
};

export type PersistedMontageConfig = {
  standard: string;
  reviewer: string;
  aliases: string;
  useProposals: boolean;
  allowSubset: boolean;
};

export const DEFAULT_BANDS: Record<string, number[]> = {
  Delta: [1, 4],
  Theta: [4, 8],
  Alpha: [8, 13],
  Beta: [13, 30],
  Gamma: [30, 45],
};

export const LIMITED_GAMMA_PRESET: Record<string, number[]> = {
  Delta: [1, 4],
  Theta: [4, 8],
  Alpha: [8, 13],
  Beta: [13, 30],
  'Limited Gamma': [30, 40],
};

export const FOUR_BAND_PRESET: Record<string, number[]> = {
  Delta: [1, 4],
  Theta: [4, 8],
  Alpha: [8, 13],
  Beta: [13, 30],
};

export const EEG32_PRESET: Record<string, number[]> = {
  Delta: [0.8, 3.8],
  Theta: [4.0, 7.8],
  Alpha1: [8.0, 9.8],
  Alpha2: [10.0, 12.8],
  Beta1: [13.0, 19.8],
  Beta2: [20.0, 30.0],
};

export const SAVED_QEEG_RUN_KEY = 'eeg:last-qeeg-run';
export const PERSISTED_MONTAGE_PREFIX = 'eeg:qeeg-montage:';

export const ACTION_CLS =
  'ws-btn min-h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-3 py-2 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:bg-[var(--border-default)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-50 disabled:cursor-not-allowed';
export const PRIMARY_CLS = `${ACTION_CLS} !border-[var(--accent-cta)] !bg-[var(--accent-cta)] font-semibold text-white hover:!bg-[var(--accent-cta-hover)] active:!bg-[var(--accent-cta-active)]`;
export const CONTROL_CLS =
  'min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]';
export const SURFACE_CLS = 'min-w-0 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4';

export const formatMetricValue = (value: number | null | undefined) =>
  value === null || value === undefined ? 'Unavailable' : value.toPrecision(5);

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export const recordLabel = (row: RecordRow) =>
  `${row.participant_id} / ${row.session_id} · ${row.recording_id}`;
