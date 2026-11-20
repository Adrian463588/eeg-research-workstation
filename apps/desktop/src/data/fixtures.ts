import type { NavConfigItem, PipelineStepItem } from '../types/eeg';

export const RESEARCH_DISCLAIMER =
  'RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS';

export const CHANNEL_PALETTE = [
  '#7DC8F0',
  '#B89BFA',
  '#79CCAA',
  '#F2C579',
  '#7DC8F0',
  '#B89BFA',
  '#79CCAA',
  '#F2C579',
];

export const NAV_ITEMS: NavConfigItem[] = [
  { id: 'import', code: '01', label: '01 Import', group: 'Workspace' },
  { id: 'overview', code: '02', label: '02 Overview', group: 'Workspace' },
  { id: 'explorer', code: '03', label: '03 Signal Explorer', group: 'Workspace' },
  { id: 'preprocess', code: '04', label: '04 Preprocessing', group: 'Workspace' },
  { id: 'features', code: '05', label: '05 Feature Explorer', group: 'Workspace' },
  { id: 'statistics', code: '06', label: '06 Statistics & EDA', group: 'Workspace' },
  { id: 'datasets', code: '07', label: '07 Datasets & Labels', group: 'Research & AI' },
  { id: 'models', code: '08', label: '08 Models', group: 'Research & AI' },
  { id: 'results', code: '09', label: '09 Results', group: 'Research & AI' },
  { id: 'settings', code: '10', label: '10 Settings', group: 'System' },
];

export const INITIAL_PIPELINE_STEPS: PipelineStepItem[] = [
  { id: 'qc', order: 1, title: 'Step 1 · Auto QC Scan', summary: 'Flatline < 0.1 µV, Clipping > 500 µV, NaN/Inf guard', enabled: true, statusTag: 'QC Gate' },
  { id: 'interp', order: 2, title: 'Step 2 · Bad Channel Interpolation', summary: 'Spherical spline interpolation on flagged channels', enabled: true, statusTag: 'Standby' },
  { id: 'bandpass', order: 3, title: 'Step 3 · Band-Pass Filter', summary: '1.0 – 40.0 Hz FIR zero-phase Hamming', enabled: true, statusTag: '1–40 Hz' },
  { id: 'notch', order: 4, title: 'Step 4 · Notch Filter', summary: '50 Hz mains interference removal', enabled: true, statusTag: '50 Hz' },
  { id: 'car', order: 5, title: 'Step 5 · Re-Reference', summary: 'Common Average Reference (CAR) across good EEG', enabled: true, statusTag: 'Average Ref' },
  { id: 'ica', order: 6, title: 'Step 6 · ICA / EOG Artifact Reject', summary: 'FastICA ocular component review (>= 3 good active ch)', enabled: true, statusTag: 'Auto EOG' },
  { id: 'epoch', order: 7, title: 'Step 7 · Epoch Windowing & Tensor', summary: '2.0 s window · 50% overlap -> [epochs, ch, samples]', enabled: true, statusTag: '2.0 s / 50%' },
];
