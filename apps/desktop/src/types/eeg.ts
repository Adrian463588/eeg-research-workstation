export type RouteId =
  | 'import'
  | 'overview'
  | 'explorer'
  | 'preprocess'
  | 'features'
  | 'datasets'
  | 'models'
  | 'results'
  | 'settings';

export type NavGroup = 'Workspace' | 'Research & AI' | 'System';

export interface NavConfigItem {
  id: RouteId;
  code: string;
  label: string;
  group: NavGroup;
}

export interface ChannelState {
  index: number;
  name: string;
  type: 'EEG' | 'EOG';
  unit: 'µV';
  montage: string;
  qualityPct: number;
  rmsUv: number;
  flatline: boolean;
  clipping: boolean;
  isBad: boolean;
  visible: boolean;
  color: string;
}

export interface EventMarkerItem {
  id: string;
  onsetS: number;
  durationS: number;
  label: 'Baseline' | 'Task' | 'Eye blink' | 'Recovery';
  color: string;
}

export interface RecordingSession {
  recordingId: string;
  fileName: string;
  participantId: string;
  consentRef: string;
  protocolName: string;
  format: 'edf' | 'bdf' | 'vhdr' | 'set' | 'fif' | 'csv' | 'xlsx';
  sha256: string;
  canonicalRawPath: string;
  sfreqHz: number;
  durationS: number;
  flaggedIntervalsCount: number;
  flaggedDurationS: number;
  qcReviewed: boolean;
  readOnlyLocked: boolean;
  channels: ChannelState[];
  events: EventMarkerItem[];
}

export interface PipelineStepItem {
  id: string;
  order: number;
  title: string;
  summary: string;
  enabled: boolean;
  statusTag: string;
}

export interface FeatureMetricRow {
  metric: string;
  unit: string;
  category: 'Time-Domain' | 'Spectral' | 'Cross-Channel';
  baselineMedian: number;
  stressorMedian: number;
  minVal: number;
  maxVal: number;
}

export interface SubjectRecord {
  participantId: string;
  consentRef: string;
  epochsCount: number;
  protocolStage: 'Baseline' | 'Stressor' | 'Recovery';
  pssScore: number;
  labelClass: string;
  splitFold: string;
}

export interface ModelExperiment {
  id: string;
  track: 'classical_ml' | 'deep_learning';
  algorithm: string;
  seed: number;
  losoMacroF1: number;
  balancedAccPct: number;
  eceCalibration: number;
  latencyMs: number;
  device: 'CPU Baseline' | 'CUDA RTX 2060';
}

export interface OnnxInferenceOutcome {
  status: 'PREDICTED' | 'ABSTAIN';
  predictedLabel: string | null;
  abstainReason: string;
  probabilities: Record<string, number>;
  parityMaxDiff: number;
  parityPassed: boolean;
  disclaimer: string;
}

export interface CsvMappingDraft {
  fileName: string;
  detectedColumns: string[];
  timeColumn: string;
  channelColumns: string[];
  unit: '' | 'uV' | 'mV' | 'V';
  sfreqHz: string;
  headerRows: string;
  participantId: string;
  consentRef: string;
  protocolStage: string;
}
