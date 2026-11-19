import type {
  ChannelState,
  EventMarkerItem,
  FeatureMetricRow,
  ModelExperiment,
  NavConfigItem,
  PipelineStepItem,
  RecordingSession,
  SubjectRecord,
} from '../types/eeg';

export const RESEARCH_DISCLAIMER =
  'RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS';

export const NAV_ITEMS: NavConfigItem[] = [
  { id: 'import', code: '01', label: '01 Import', group: 'Workspace' },
  { id: 'overview', code: '02', label: '02 Overview', group: 'Workspace' },
  { id: 'explorer', code: '03', label: '03 Signal Explorer', group: 'Workspace' },
  { id: 'preprocess', code: '04', label: '04 Preprocessing', group: 'Workspace' },
  { id: 'features', code: '05', label: '05 Feature Explorer', group: 'Workspace' },
  { id: 'datasets', code: '06', label: '06 Datasets & Labels', group: 'Research & AI' },
  { id: 'models', code: '07', label: '07 Models', group: 'Research & AI' },
  { id: 'results', code: '08', label: '08 Results', group: 'Research & AI' },
  { id: 'settings', code: '09', label: '09 Settings', group: 'System' },
];

export const DEFAULT_CHANNELS: ChannelState[] = [
  { index: 0, name: 'Fp1', type: 'EEG', unit: 'µV', montage: '10-20', qualityPct: 98, rmsUv: 18.4, flatline: false, clipping: false, isBad: false, visible: true, color: '#7DC8F0' },
  { index: 1, name: 'Fp2', type: 'EEG', unit: 'µV', montage: '10-20', qualityPct: 96, rmsUv: 17.9, flatline: false, clipping: false, isBad: false, visible: true, color: '#B89BFA' },
  { index: 2, name: 'F3', type: 'EEG', unit: 'µV', montage: '10-20', qualityPct: 84, rmsUv: 21.6, flatline: false, clipping: false, isBad: false, visible: true, color: '#79CCAA' },
  { index: 3, name: 'F4', type: 'EEG', unit: 'µV', montage: '10-20', qualityPct: 91, rmsUv: 19.2, flatline: false, clipping: false, isBad: false, visible: true, color: '#F2C579' },
  { index: 4, name: 'C3', type: 'EEG', unit: 'µV', montage: '10-20', qualityPct: 95, rmsUv: 14.8, flatline: false, clipping: false, isBad: false, visible: true, color: '#7DC8F0' },
  { index: 5, name: 'C4', type: 'EEG', unit: 'µV', montage: '10-20', qualityPct: 94, rmsUv: 15.1, flatline: false, clipping: false, isBad: false, visible: true, color: '#B89BFA' },
  { index: 6, name: 'O1', type: 'EEG', unit: 'µV', montage: '10-20', qualityPct: 97, rmsUv: 22.3, flatline: false, clipping: false, isBad: false, visible: true, color: '#79CCAA' },
  { index: 7, name: 'O2', type: 'EEG', unit: 'µV', montage: '10-20', qualityPct: 96, rmsUv: 21.8, flatline: false, clipping: false, isBad: false, visible: true, color: '#F2C579' },
];

export const DEFAULT_EVENTS: EventMarkerItem[] = [
  { id: 'ev-1', onsetS: 15, durationS: 105, label: 'Baseline', color: '#45B692' },
  { id: 'ev-2', onsetS: 120, durationS: 212, label: 'Task', color: '#E5484D' },
  { id: 'ev-3', onsetS: 332, durationS: 4.2, label: 'Eye blink', color: '#E0AF5A' },
  { id: 'ev-4', onsetS: 480, durationS: 280, label: 'Recovery', color: '#7DC8F0' },
];

export const INITIAL_RECORDING: RecordingSession = {
  recordingId: 'rec-sub-014-01',
  fileName: 'sub-014_stress_01.edf',
  participantId: 'sub-014',
  consentRef: 'IRB-2026-014',
  protocolName: 'Stroop Cognitive Stress Protocol',
  format: 'edf',
  sha256: '4f9b2c88d7e10b223a6f4d89e1c47b829d10fa68a1b7c3298c44e993b21c5e14',
  canonicalRawPath: 'data/processed/rec-sub-014-01/canonical_raw.fif',
  sfreqHz: 256,
  durationS: 760,
  flaggedIntervalsCount: 3,
  flaggedDurationS: 4.2,
  qcReviewed: true,
  readOnlyLocked: true,
  channels: DEFAULT_CHANNELS,
  events: DEFAULT_EVENTS,
};

export const INITIAL_PIPELINE_STEPS: PipelineStepItem[] = [
  { id: 'qc', order: 1, title: 'Step 1 · Auto QC Scan', summary: 'Flatline < 0.1 µV, Clipping > 500 µV, NaN/Inf guard', enabled: true, statusTag: '0 bad detected' },
  { id: 'interp', order: 2, title: 'Step 2 · Bad Channel Interpolation', summary: 'Spherical spline interpolation on flagged channels', enabled: true, statusTag: 'Standby' },
  { id: 'bandpass', order: 3, title: 'Step 3 · Band-Pass Filter', summary: '1.0 – 40.0 Hz FIR zero-phase Hamming', enabled: true, statusTag: '1–40 Hz' },
  { id: 'notch', order: 4, title: 'Step 4 · Notch Filter', summary: '50 Hz mains interference removal', enabled: true, statusTag: '50 Hz' },
  { id: 'car', order: 5, title: 'Step 5 · Re-Reference', summary: 'Common Average Reference (CAR) across good EEG', enabled: true, statusTag: 'Average Ref' },
  { id: 'ica', order: 6, title: 'Step 6 · ICA / EOG Artifact Reject', summary: 'Reversible FastICA ocular component review', enabled: true, statusTag: 'Auto EOG' },
  { id: 'epoch', order: 7, title: 'Step 7 · Epoch Windowing & Tensor', summary: '4.0 s window · 50% overlap · 256 Hz -> [342, 8, 1024]', enabled: true, statusTag: '4.0 s / 50%' },
];

export const VALID_FEATURE_ROWS: FeatureMetricRow[] = [
  { metric: 'Mean Amplitude', unit: 'µV', category: 'Time-Domain', baselineMedian: 0.12, stressorMedian: -0.08, minVal: -2.4, maxVal: 2.8 },
  { metric: 'Standard Deviation (SD)', unit: 'µV', category: 'Time-Domain', baselineMedian: 14.6, stressorMedian: 18.2, minVal: 6.1, maxVal: 39.4 },
  { metric: 'RMS Amplitude', unit: 'µV', category: 'Time-Domain', baselineMedian: 14.9, stressorMedian: 18.5, minVal: 6.3, maxVal: 40.1 },
  { metric: 'Line Length', unit: 'µV', category: 'Time-Domain', baselineMedian: 1940.5, stressorMedian: 2684.2, minVal: 810.0, maxVal: 5120.4 },
  { metric: 'Zero-Crossing Rate (ZCR)', unit: 'ratio', category: 'Time-Domain', baselineMedian: 0.142, stressorMedian: 0.218, minVal: 0.06, maxVal: 0.41 },
  { metric: 'Hjorth Activity', unit: 'µV²', category: 'Time-Domain', baselineMedian: 213.2, stressorMedian: 331.4, minVal: 37.2, maxVal: 1552.0 },
  { metric: 'Hjorth Mobility', unit: 'Hz-eq', category: 'Time-Domain', baselineMedian: 0.294, stressorMedian: 0.418, minVal: 0.14, maxVal: 0.72 },
  { metric: 'Hjorth Complexity', unit: 'ratio', category: 'Time-Domain', baselineMedian: 1.54, stressorMedian: 1.79, minVal: 1.12, maxVal: 2.65 },
  { metric: 'Alpha Power (8–13 Hz)', unit: 'µV²/Hz', category: 'Spectral', baselineMedian: 12.84, stressorMedian: 6.92, minVal: 1.8, maxVal: 28.4 },
  { metric: 'Theta / Beta Ratio', unit: 'ratio', category: 'Spectral', baselineMedian: 1.92, stressorMedian: 1.24, minVal: 0.55, maxVal: 3.8 },
  { metric: 'Frontal Alpha Asymmetry (ln F4 - ln F3)', unit: 'log-ratio', category: 'Cross-Channel', baselineMedian: 0.084, stressorMedian: -0.116, minVal: -0.62, maxVal: 0.58 },
];

export const INITIAL_SUBJECTS: SubjectRecord[] = [
  { participantId: 'sub-001', consentRef: 'IRB-2026-001', epochsCount: 342, protocolStage: 'Baseline', pssScore: 9, labelClass: 'Low Stress (<14)', splitFold: 'Fold 01 (Test)' },
  { participantId: 'sub-002', consentRef: 'IRB-2026-002', epochsCount: 338, protocolStage: 'Stressor', pssScore: 22, labelClass: 'High Stress (>=14)', splitFold: 'Fold 01 (Train)' },
  { participantId: 'sub-003', consentRef: 'IRB-2026-003', epochsCount: 340, protocolStage: 'Baseline', pssScore: 11, labelClass: 'Low Stress (<14)', splitFold: 'Fold 01 (Train)' },
  { participantId: 'sub-004', consentRef: 'IRB-2026-004', epochsCount: 336, protocolStage: 'Stressor', pssScore: 24, labelClass: 'High Stress (>=14)', splitFold: 'Fold 01 (Train)' },
  { participantId: 'sub-014', consentRef: 'IRB-2026-014', epochsCount: 342, protocolStage: 'Recovery', pssScore: 18, labelClass: 'High Stress (>=14)', splitFold: 'Fold 14 (Held-out)' },
  { participantId: 'sub-024', consentRef: 'IRB-2026-024', epochsCount: 334, protocolStage: 'Baseline', pssScore: 8, labelClass: 'Low Stress (<14)', splitFold: 'Fold 24 (Held-out)' },
];

export const INITIAL_EXPERIMENTS: ModelExperiment[] = [
  { id: 'exp-svm', track: 'classical_ml', algorithm: 'RBF-SVM', seed: 42, losoMacroF1: 0.781, balancedAccPct: 78.9, eceCalibration: 0.058, latencyMs: 1.4, device: 'CPU Baseline' },
  { id: 'exp-rf', track: 'classical_ml', algorithm: 'Random Forest', seed: 42, losoMacroF1: 0.764, balancedAccPct: 77.2, eceCalibration: 0.064, latencyMs: 2.1, device: 'CPU Baseline' },
  { id: 'exp-lda', track: 'classical_ml', algorithm: 'LDA Shrinkage', seed: 42, losoMacroF1: 0.742, balancedAccPct: 74.8, eceCalibration: 0.072, latencyMs: 0.6, device: 'CPU Baseline' },
  { id: 'exp-eegnet', track: 'deep_learning', algorithm: 'EEGNet-v4', seed: 42, losoMacroF1: 0.824, balancedAccPct: 83.1, eceCalibration: 0.041, latencyMs: 4.8, device: 'CPU Baseline' },
];
