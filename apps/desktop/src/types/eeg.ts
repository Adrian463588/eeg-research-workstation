export type RouteId =
  | 'import'
  | 'batch'
  | 'overview'
  | 'explorer'
  | 'preprocess'
  | 'features'
  | 'statistics'
  | 'research'
  | 'qeeg'
  | 'datasets'
  | 'models'
  | 'results'
  | 'assistant'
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
  type: string;
  isBad: boolean;
  visible: boolean;
  color: string;
}

export interface EventMarkerItem {
  id: string;
  onsetS: number;
  durationS: number;
  label: 'Baseline' | 'Task' | 'Eye blink' | 'Recovery' | string;
  color: string;
}

export interface WaveformTrace {
  channel: string;
  is_bad: boolean;
  rms_uv: number;
  ptp_uv: number;
  flatline: boolean;
  clipping: boolean;
  min_uv: number[];
  max_uv: number[];
}

export interface WaveformWindowPayload {
  start_s: number;
  end_s: number;
  total_duration_s: number;
  sfreq_hz: number;
  unit: string;
  montage?: string;
  traces: WaveformTrace[];
  events: Array<{ onset_s: number; duration_s: number; description: string }>;
}

export interface ProbeResult {
  supported: boolean;
  format: string;
  requires_mapping?: boolean;
  missing_companions?: string[];
  sha256?: string;
  size_bytes?: number;
  channel_names?: string[];
  n_channels?: number;
  sfreq_hz?: number;
  duration_s?: number;
  columns?: string[];
  preview_rows?: Array<Record<string, unknown>>;
  error_code?: string;
  message?: string;
  remediation?: string;
  recording_files?: Array<{ path: string; relative_entry: string; format: string }>;
  parser_warnings?: string[];
  source_integrity?: {
    status: 'VALID' | 'HEADER_COUNT_MISMATCH' | 'RECOVERABLE_PARTIAL' | 'CORRUPT_UNSUPPORTED';
    declared_duration_s?: number | null;
    available_duration_s?: number;
    validated_duration_s?: number | null;
    missing_interval_s?: [number, number];
    declared_records?: number;
    records?: number;
    trailing_bytes?: number;
    incomplete?: boolean;
    header_count_mismatch?: boolean;
    approved_partial?: boolean;
    reviewer?: string;
  } | null;
}

export interface PreprocessingOutcome {
  recording_id: string;
  processing_run_id?: string;
  epochs_fif_path: string;
  epochs_npy_path: string;
  manifest_path: string;
  npy_sha256: string;
  epochs_shape: number[];
  n_total_epochs: number;
  n_retained_epochs: number;
  retention_pct: number;
  notch_attenuation_db: number | null;
  ica_applied: boolean;
  ica_skipped_reason: string;
  ica_excluded_components: number[];
  before_window?: WaveformWindowPayload;
  after_window?: WaveformWindowPayload;
  manifest?: {
    config: { use_qc: boolean };
    effective_passband_hz: [number, number];
    notch_applied_hz: number | null;
    reference_applied: 'average' | 'recorded';
    reference_reason: string;
    interp_reason: string;
  };
  qc_summary: {
    flatline_channels: string[];
    nan_channels: string[];
    clipped_channels: string[];
    bad_channels: string[];
    qc_passed: boolean;
  };
}

export interface FeatureSummaryRow {
  metric: string;
  column: string;
  unit: string;
  category: string;
  median: number;
  min_val: number;
  max_val: number;
}

export interface FeatureExtractionOutcome {
  parquet_path: string;
  csv_path?: string | null;
  parquet_sha256?: string;
  n_rows: number;
  schema_columns: Array<{ name: string; type: string }>;
  summary_rows: FeatureSummaryRow[];
  schema_metadata?: { epochs_fif_sha256?: string };
  hrv_status: string | null;
  faa_status: string | null;
}

export interface WelchPsdPayload {
  sfreq_hz: number;
  nyquist_hz: number;
  fmin_applied_hz: number;
  fmax_applied_hz: number;
  signal_source: 'retained_epochs' | 'raw_continuous';
  n_channels: number;
  n_epochs: number | null;
  excluded_channels: string[];
  unit: string;
  freqs_hz: number[];
  mean_psd_uv2_hz: number[];
  band_summary_uv2: Record<string, number>;
  band_summary_rel_pct: Record<string, number>;
  band_ranges_hz: Record<string, [number, number]>;
  total_power_uv2: number;
}

export interface RecordingSession {
  recordingId: string;
  fileName: string;
  participantId: string;
  consentRef: string;
  protocolName: string;
  format: 'edf' | 'bdf' | 'vhdr' | 'set' | 'fif' | 'csv' | 'tsv' | 'xlsx' | string;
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
  processingRunId?: string;
  epochsFifPath?: string;
  epochsNpyPath?: string;
  preprocessingOutcome?: PreprocessingOutcome;
  parquetPath?: string;
}

export interface RecordingListRow {
  recording_id: string;
  participant_id: string;
  consent_ref: string;
  session_id: string;
  protocol_name: string;
  raw_rel_path: string;
  format: string;
  sha256: string;
  sfreq_hz: number;
  duration_s: number;
  n_channels: number;
  read_only_verified: boolean;
  created_at: string;
}

export interface StudySubjectRow {
  recording_id: string;
  participant_id: string;
  consent_ref: string;
  session_id: string;
  protocol_stage: string;
  pss_score: number | null;
  threshold_cutoff: number;
  label_value: number | null;
  n_epochs: number;
  epochs_fif_path: string | null;
  epochs_npy_path: string | null;
  parquet_path: string | null;
}

export interface ParticipantTargetRow {
  id: string;
  recording_id: string;
  participant_id: string;
  session_id: string;
  target_name: string;
  task_type: 'binary' | 'multiclass' | 'regression';
  raw_value: string;
  numeric_value: number | null;
  class_label: string | null;
  condition_name: string | null;
  label_source: string;
  threshold_rule: string;
  updated_at: string;
}

export interface LabelFileInspection {
  path: string;
  columns: string[];
  total_rows?: number;
  preview_rows: Array<Record<string, unknown>>;
}

export interface LabelImportAudit {
  matched_count: number;
  unmatched_recording_count: number;
  unmatched_label_count: number;
  duplicate_count: number;
  missing_value_count: number;
  unmatched_recordings: string[];
  unmatched_labels: string[];
  duplicate_participants: string[];
  missing_rows?: string[];
}

export interface LabelImportResult {
  audit_csv_path: string;
  target_name?: string;
  task_type?: 'binary' | 'multiclass' | 'regression';
  audit: LabelImportAudit;
  matched_targets: ParticipantTargetRow[];
}

export interface DatasetSnapshotOutcome {
  manifest_path: string;
  features_table_path: string;
  epochs_tensor_path: string;
  dataset_sha256: string;
  n_folds: number;
  n_subjects: number;
  synthetic?: boolean;
  split_strategy: 'loso' | 'group_kfold' | 'stratified_group_kfold';
  task_type?: 'binary' | 'multiclass' | 'regression';
  target?: string;
  audit: {
    n_folds: number;
    shared_subjects_count: number;
    shared_sessions_count: number;
    leakage_free: boolean;
  };
}

export interface PersistedModelRow {
  id: string;
  model_name: string;
  track: string;
  onnx_path: string;
  manifest_path: string;
  parity_max_diff: number;
  loso_metrics_json: string;
  created_at: string;
}

export interface OnnxInferenceOutcome {
  status: 'PREDICTED' | 'ABSTAIN';
  predicted_label: string | null;
  predicted_value?: number;
  abstain_reason: string;
  probabilities: Record<string, number>;
  disclaimer: string;
}

export interface JobAccepted {
  job_id: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'canceled';
}

export type OperationStatus =
  | 'IDLE'
  | 'QUEUED'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'REVIEW_REQUIRED';

export interface JobProgressUpdate {
  jobId: string;
  status: OperationStatus;
  pct: number | null;
  indeterminate: boolean;
  stage: string;
  completedUnits: number;
  totalUnits: number;
  message: string;
}

export interface RecentStudyItem {
  path: string;
  kind: 'research' | 'batch';
  label: string;
  updatedAt: string;
  batchId?: string;
  batchPath?: string;
}

export type OnboardingGoal = 'single' | 'batch' | 'continue';

export type HelpTopicId =
  | 'single'
  | 'batch'
  | 'research'
  | 'timeline'
  | 'stats_ml'
  | 'troubleshooting';

export interface OnboardingPreferences {
  onboarding_version: '1.0.0';
  selected_goal: OnboardingGoal | null;
  goal_dismissed: boolean;
  dismissed_guides: string[];
  completed_guides: string[];
  last_help_topic: HelpTopicId;
  checklist_collapsed: boolean;
}

export interface LinkedWorkspaceCandidate {
  workspace_path: string;
  workspace_id: string;
  batch_id: string;
  status: 'VALID' | 'MISSING' | 'STALE' | 'CORRUPT';
  batch_hash_match: boolean;
  modified_at_ms: number;
  reason?: string;
}

export interface LinkedWorkspaceLookupResult {
  batch_id: string;
  batch_path: string;
  batch_manifest_sha256: string;
  default_destination: string;
  valid_matches: LinkedWorkspaceCandidate[];
  recovery_matches: LinkedWorkspaceCandidate[];
}

export interface ResearchSeed {
  batch: string;
  workspace?: string;
  sources: string[];
  autoAction?: 'reopen' | 'create';
  nonce?: number;
}

export interface UserManualInfo {
  exists: boolean;
  path: string;
  size_bytes: number;
  sha256: string | null;
  version: string;
}

export interface OnboardingChecklistItem {
  id: string;
  label: string;
  done: boolean;
  blockedReason?: string;
  route?: RouteId;
  tab?: string;
}

export interface SpotlightStepSpec {
  id: string;
  guideGroup: string;
  stepNumber: number;
  totalSteps: number;
  targetId: string;
  title: string;
  description: string;
  nextPreview?: string;
  route: RouteId;
  prevStepId?: string;
}

export interface DerivedWorkflowState {
  active_project_id: string | null;
  batch_run_id: string | null;
  batch_status: 'NOT_STARTED' | 'RUNNING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'FAILED' | 'CANCELLED';
  batch_manifest_path: string | null;
  research_workspace_id: string | null;
  workspace_status: 'NONE' | 'VALID' | 'MULTIPLE' | 'MISSING' | 'STALE' | 'CORRUPT';
  participant_mapping_status: 'UNSCANNED' | 'NEEDS_RESOLUTION' | 'READY' | 'APPROVED';
  qc_review_status: 'PENDING' | 'PARTIAL' | 'COMPLETE';
  timeline_alignment_status: 'MISSING' | 'PARTIAL' | 'APPROVED';
  feature_artifact_status: 'PENDING' | 'AVAILABLE';
  statistics_readiness: 'BLOCKED' | 'DESCRIPTIVE_ONLY' | 'FULL_ELIGIBLE';
  model_readiness: 'BLOCKED_LABELS_REQUIRED' | 'SNAPSHOT_READY' | 'MODEL_VERIFIED';
  mode: 'single' | 'batch';
  checklist: OnboardingChecklistItem[];
  recommendedAction: {
    label: string;
    detail: string;
    route: RouteId;
    tab?: string;
  } | null;
}

export interface JobOutcome {
  job_id: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'canceled';
  artifact_ids: string[];
  checksums: Record<string, unknown> | null;
  error_code: string | null;
  diagnostics: string | null;
  result: Record<string, unknown> | null;
}

export interface JobSnapshot {
  job_id: string;
  kind: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'canceled';
  progress: {
    job_id: string;
    stage: string;
    completed_units: number;
    total_units: number;
    message: string;
  } | null;
  outcome: JobOutcome | null;
}

export interface JobProgressPayload {
  job_id: string;
  status: string;
  stage?: string;
  completed_units?: number;
  total_units?: number;
  message?: string;
  outcome?: JobOutcome;
}

export interface PipelineStepItem {
  id: string;
  order: number;
  title: string;
  summary: string;
  enabled: boolean;
  statusTag: string;
}

export interface CsvMappingDraft {
  sourcePath: string;
  fileName: string;
  detectedColumns: string[];
  timeColumn: string;
  channelColumns: string[];
  unit: '' | 'uV' | 'mV' | 'V';
  sfreqHz: string;
  headerRows: string;
  participantId: string;
  consentRef: string;
}

export interface ArchiveStageResult {
  status: string;
  archive_sha256: string;
  extracted_files: Array<{
    relative_entry: string;
    path: string;
    format: string;
    size_bytes: number;
    sha256: string;
  }>;
}

export interface ChannelEdaStat {
  channel: string;
  unit: string;
  is_bad: boolean;
  n_total: number;
  n_valid: number;
  missing_count: number;
  missing_pct: number;
  mean: number | null;
  sd: number | null;
  variance: number | null;
  min: number | null;
  max: number | null;
  median: number | null;
  q1: number | null;
  q3: number | null;
  iqr: number | null;
  histogram_counts: number[];
  histogram_edges: number[];
}

export interface EdaOutcome {
  status: string;
  n_channels: number;
  sfreq_hz: number;
  window_start_s: number;
  window_end_s: number;
  duration_analyzed_s: number;
  unit: string;
  channel_stats: ChannelEdaStat[];
  feature_summary: Record<string, Record<string, number>> | null;
  terminology_note: string;
}

export interface ChannelPairCorr {
  channel_a: string;
  channel_b: string;
  coefficient: number | null;
  n_valid: number;
  method: string;
  status: string;
}

export interface CorrelationOutcome {
  status: string;
  n_channels: number;
  n_pairs: number;
  channels: string[];
  method: 'pearson' | 'spearman' | string;
  sfreq_hz: number;
  window_start_s: number;
  window_end_s: number;
  matrix: Array<Array<number | null>>;
  pairs: ChannelPairCorr[];
  excluded_or_bad_channels: string[];
  p_value_policy: string;
  caveat: string;
}

export interface PosthocRow {
  group_a: string;
  group_b: string;
  mean_diff?: number;
  statistic?: number;
  p_raw?: number | null;
  p_adjusted: number;
  reject: boolean;
}

export interface StatisticalTestOutcome {
  status: 'ESTIMATED' | 'NOT_ESTIMABLE' | string;
  design: string;
  test_name: string;
  hypothesis?: string;
  reason?: string;
  feature_name?: string;
  unit?: string;
  effective_n: number;
  raw_observation_count: number;
  statistic: number | null;
  df: number | number[] | null;
  p_raw: number | null;
  p_adjusted: number | null;
  correction?: string;
  alpha?: number;
  effect_size: { name: string; value: number } | null;
  ci_low: number | null;
  ci_high: number | null;
  posthoc: PosthocRow[];
  assumptions: Record<string, unknown> & { warnings?: string[] };
}

export interface StatisticsRunSummaryDto {
  id: string;
  recording_id: string;
  source_recording_sha256: string;
  feature_name: string;
  method: string;
  result_status: string;
  created_at: string;
}

export interface StatisticsRunBundleDto {
  summary: StatisticsRunSummaryDto;
  manifest_json: string;
  eda_json: string;
  correlation_json: string;
  test_result_json: string;
  artifacts: Array<{
    id: string;
    run_id: string;
    format: string;
    artifact_path: string;
    sha256: string;
    created_at: string;
  }>;
}

export interface StatsReportExportOutcome {
  status: string;
  csv_path: string;
  xlsx_path: string;
  pdf_path: string;
  html_path: string;
}

export interface OllamaModelInfo {
  name: string;
  runtime: 'local' | 'cloud';
  size_bytes: number;
  size_gb: number;
  vram_fit: 'fits_vram' | 'exceeds_vram_ram_spill' | 'cpu_ram_only' | 'cloud_hosted';
  remote_host?: string | null;
  parameter_size?: string | null;
  quantization?: string | null;
}

export interface OllamaRuntimeStatus {
  status: 'running' | 'stopped' | 'not_installed';
  installed: boolean;
  version: string | null;
  hardware: {
    gpu_name: string | null;
    vram_mib: number;
    ram_gb: number;
  };
  local_models: OllamaModelInfo[];
  cloud_models: OllamaModelInfo[];
  running_models: string[];
  recommended_local: Array<{ name: string; size_gb: number; min_vram_mib?: number; reason: string }>;
  cloud_key_configured: boolean;
}

export interface AiSessionRow {
  id: string;
  title: string;
  scope_key: string;
  workspace_path: string;
  recording_id: string;
  participant_id: string;
  session_id: string;
  analysis_revision: string;
  model_name: string;
  execution_mode: 'local' | 'cloud' | string;
  created_at: string;
  updated_at: string;
}

export interface AiMessageRow {
  id: string;
  session_id: string;
  role: 'user' | 'assistant' | string;
  status: string;
  raw_prompt: string;
  response_markdown: string;
  structured_json: string;
  evidence_packet_sha256: string;
  scope_key: string;
  model_name: string;
  execution_mode: 'local' | 'cloud' | string;
  created_at: string;
}

export interface KnowledgeSourceItem {
  id: string;
  title: string;
  url: string;
  license_access?: string;
  review_status?: string;
}

export interface KnowledgeCardItem {
  id: string;
  topic: string;
  title: string;
  text_id: string;
  source_ids: string[];
  limitations_id: string;
  review_status: string;
  review_notice?: string;
  score?: number;
}

export interface RetrievedKbBundle {
  kb_sha256: string;
  kb_status?: string;
  retrieval_engine?: string;
  sufficient_relevance: boolean;
  pending_review_present: boolean;
  cards: KnowledgeCardItem[];
  cited_sources: KnowledgeSourceItem[];
  cited_source_ids: string[];
}

export interface StructuredAssistantPayload {
  status: 'ok' | 'limited' | 'insufficient' | string;
  summary: string;
  findings: Array<{ text: string; evidence_ids: string[]; source_ids: string[] }>;
  limitations: string[];
  next_research_steps: string[];
  classifier_ref?: Record<string, unknown> | null;
}

export interface EvidenceRefItem {
  id: string;
  section?: string;
  metric?: string;
  name?: string;
  value: number | string | null;
  unit: string;
  source_artifact?: string;
  artifact_ref?: string;
}

export interface EvidencePacketDto {
  schema_version: string;
  snapshot_id?: string;
  snapshot_sha256?: string;
  snapshot_file?: string;
  stage?: 'raw' | 'cleaned' | 'preprocessed' | string;
  protocol?: {
    sampling_hz: number;
    reference: string;
    channels: string[];
    condition: string | null;
    montage?: string | null;
    sensor_coordinates_status?: string | null;
    window_seconds?: [number, number] | null;
  };
  qc?: {
    status: string;
    usable_seconds: number;
    bad_channels?: string[];
    warnings: string[];
  };
  scope: {
    scope_key: string;
    workspace_path?: string;
    recording_id?: string;
    participant_id?: string;
    session_id?: string;
    analysis_kind?: string;
    batch_mode?: boolean;
    qeeg_run_id?: string;
  };
  batch_qeeg_summary?: Record<string, unknown>;
  refs: EvidenceRefItem[];
  features?: EvidenceRefItem[];
  limitations?: string[];
  retrieved_kb?: RetrievedKbBundle;
  unavailable_sections: string[];
  untrusted_notes?: string[];
  untrusted_notes_filtered: boolean;
  analysis_revision: string;
  evidence_packet_sha256: string;
  non_diagnostic_notice?: string;
}

export interface AssistantContextSeed {
  scopeKey: string;
  recordingId?: string;
  participantId?: string;
  sessionId?: string;
  modelId?: string;
  stage?: 'raw' | 'cleaned' | 'preprocessed';
  windowSeconds?: [number, number];
  analysisKind: string;
  label: string;
  autoPrompt?: string;
  batchMode?: boolean;
  qeegRunId?: string;
  recordingFileName?: string;
  qeegSummary?: Record<string, unknown>;
  statisticsBundle?: Record<string, unknown>;
  edaSummary?: Record<string, unknown>;
  featureSummary?: Record<string, unknown>;
  mlMetrics?: Record<string, unknown>;
  nonce?: number;
}

export interface AiChatOutcome {
  session_id: string;
  status: 'completed' | 'validation_failed' | 'canceled' | string;
  response_markdown: string;
  structured?: StructuredAssistantPayload;
  cited_evidence_ids: string[];
  cited_source_ids?: string[];
  retrieved_kb?: RetrievedKbBundle;
  fallback_used?: boolean;
  model_digest?: string | null;
  violations: Array<{ kind: string; detail: string }>;
  repair_retried: boolean;
  draft_rejected_reason?: string;
  evidence_packet_sha256: string;
}

export interface AiSessionBundle {
  session: AiSessionRow;
  messages: AiMessageRow[];
}
