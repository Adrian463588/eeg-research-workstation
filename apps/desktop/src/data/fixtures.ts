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
  { id: 'import', code: '', label: 'Import EEG', group: 'Workspace' },
  { id: 'batch', code: '', label: 'Batch EEG', group: 'Workspace' },
  { id: 'overview', code: '', label: 'Overview', group: 'Workspace' },
  { id: 'explorer', code: '', label: 'Signal Explorer', group: 'Workspace' },
  { id: 'preprocess', code: '', label: 'Preprocessing', group: 'Workspace' },
  { id: 'features', code: '', label: 'Feature Explorer', group: 'Workspace' },
  { id: 'statistics', code: '', label: 'Statistics & EDA', group: 'Workspace' },
  { id: 'research', code: '', label: 'Research Workbench', group: 'Research & AI' },
  { id: 'qeeg', code: '', label: 'QEEG Brain Mapping', group: 'Research & AI' },
  { id: 'datasets', code: '', label: 'Datasets & Labels', group: 'Research & AI' },
  { id: 'models', code: '', label: 'Model Training', group: 'Research & AI' },
  { id: 'results', code: '', label: 'Model Results', group: 'Research & AI' },
  { id: 'assistant', code: '', label: 'AI Research Assistant', group: 'Research & AI' },
  { id: 'settings', code: '', label: 'Settings', group: 'System' },
];

export const INITIAL_PIPELINE_STEPS: PipelineStepItem[] = [
  { id: 'qc', order: 1, title: 'Step 1 · Auto QC Scan', summary: 'Flatline < 0.1 µV, Clipping > 500 µV, NaN/Inf guard', enabled: true, statusTag: 'QC Gate' },
  { id: 'interp', order: 2, title: 'Step 2 · Bad Channel Interpolation', summary: 'Requires valid sensor positions', enabled: true, statusTag: 'If supported' },
  { id: 'notch', order: 3, title: 'Step 3 · Notch Filter', summary: '50 Hz mains interference removal', enabled: true, statusTag: '50 Hz' },
  { id: 'bandpass', order: 4, title: 'Step 4 · Band-Pass Filter', summary: '1.0 – 40.0 Hz FIR zero-phase Hamming', enabled: true, statusTag: '1–40 Hz' },
  { id: 'car', order: 5, title: 'Step 5 · Re-Reference', summary: 'CAR when the recorded derivations permit it', enabled: true, statusTag: 'If supported' },
  { id: 'ica', order: 6, title: 'Step 6 · ICA / EOG Artifact Reject', summary: 'Requires a usable recorded EOG channel', enabled: true, statusTag: 'If supported' },
  { id: 'epoch', order: 7, title: 'Step 7 · Epoch Windowing & Tensor', summary: '2.0 s window · 50% overlap -> [epochs, ch, samples]', enabled: true, statusTag: '2.0 s / 50%' },
];
