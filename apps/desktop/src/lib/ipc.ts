import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type {
  DatasetSnapshotOutcome,
  FeatureExtractionOutcome,
  JobAccepted,
  JobOutcome,
  JobProgressPayload,
  JobProgressUpdate,
  JobSnapshot,
  LinkedWorkspaceLookupResult,
  OnnxInferenceOutcome,
  OperationStatus,
  PersistedModelRow,
  ProbeResult,
  ArchiveStageResult,
  RecordingListRow,
  StatisticsRunBundleDto,
  StatisticsRunSummaryDto,
  StatsReportExportOutcome,
  StudySubjectRow,
  UserManualInfo,
  WaveformWindowPayload,
  WelchPsdPayload,
} from '../types/eeg';

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__)
  );
}

export function hasTauriEventPlugin(): boolean {
  if (!isTauriRuntime()) return false;
  const win = window as unknown as Record<string, unknown>;
  const internals = win.__TAURI_INTERNALS__ as { transformCallback?: unknown } | undefined;
  const evtInternals = win.__TAURI_EVENT_PLUGIN_INTERNALS__ as { unregisterListener?: unknown } | undefined;
  return (
    typeof internals?.transformCallback === 'function' &&
    typeof evtInternals?.unregisterListener === 'function'
  );
}

export async function invokeBackend<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error('Desktop backend IPC unavailable outside Tauri runtime.');
  }
  return invoke<T>(cmd, args);
}

export async function pickEegFile(): Promise<string | null> {
  return invokeBackend<string | null>('pick_eeg_file');
}

export async function probeFile(sourcePath: string): Promise<ProbeResult> {
  return invokeBackend<ProbeResult>('probe_file', { sourcePath });
}

export async function savePartialRecording(sourcePath: string, expectedSha256: string, reviewer: string) {
  return invokeBackend<{ folder: string; sample_count: number }>('save_partial_recording', { sourcePath, expectedSha256, reviewer });
}

export async function importRecording(params: {
  sourcePath: string;
  participantId: string;
  consentRef?: string;
  protocolName?: string;
  mappingJson?: string;
  allowPartial?: boolean;
  partialReviewer?: string;
  expectedSha256?: string;
}): Promise<Record<string, unknown>> {
  return invokeBackend<Record<string, unknown>>('import_recording', params);
}

export async function listRecordings(): Promise<RecordingListRow[]> {
  return invokeBackend<RecordingListRow[]>('list_recordings');
}

export async function loadRecordingSession(recordingId: string): Promise<Record<string, unknown>> {
  return invokeBackend<Record<string, unknown>>('load_recording_session', { recordingId });
}

export async function exportCleanEeg(recordingId: string, processingRunId: string): Promise<{
  path: string;
  epochs: number;
  channels: number;
} | null> {
  return invokeBackend('export_clean_eeg', { recordingId, processingRunId });
}

export async function readSignalWindow(params: {
  fifPath: string;
  startS: number;
  durationS: number;
  montage?: string;
  badChannels?: string[];
}): Promise<WaveformWindowPayload> {
  return invokeBackend<WaveformWindowPayload>('read_signal_window', params);
}

export async function computePsd(fifPath: string, fmaxHz = 45): Promise<WelchPsdPayload> {
  return invokeBackend<WelchPsdPayload>('compute_psd', { fifPath, fmaxHz });
}

export async function setChannelBad(recordingId: string, channelName: string, isBad: boolean): Promise<void> {
  return invokeBackend<void>('set_channel_bad', { recordingId, channelName, isBad });
}

export async function addEventAnnotation(params: {
  recordingId: string;
  onsetS: number;
  durationS: number;
  code: string;
  description: string;
}): Promise<string> {
  return invokeBackend<string>('add_event_annotation', params);
}

export async function startPreprocessingJob(params: {
  rawFif: string;
  recordingId: string;
  configJson: string;
}): Promise<JobAccepted> {
  return invokeBackend<JobAccepted>('start_preprocessing_job', params);
}

export async function startFeatureExtractionJob(params: {
  epochsFif: string;
  recordingId: string;
  participantId: string;
  processingRunId: string;
  label?: number | null;
  stage?: string;
}): Promise<JobAccepted> {
  return invokeBackend<JobAccepted>('start_feature_extraction_job', params);
}

export async function listStudySubjects(): Promise<StudySubjectRow[]> {
  return invokeBackend<StudySubjectRow[]>('list_study_subjects');
}

export async function upsertSubjectLabel(params: {
  participantId: string;
  recordingId: string;
  protocolStage: string;
  pssScore: number;
  pssThreshold: number;
}): Promise<number> {
  return invokeBackend<number>('upsert_subject_label', params);
}

export async function buildDatasetSnapshot(
  strategy = 'loso',
  targetName?: string,
  taskType: 'binary' | 'multiclass' | 'regression' = 'binary',
): Promise<DatasetSnapshotOutcome> {
  return invokeBackend('build_dataset_snapshot', { strategy, targetName, taskType });
}

export async function inspectLabelFile(path: string): Promise<import('../types/eeg').LabelFileInspection> {
  return invokeBackend('inspect_label_file', { path });
}

export async function importParticipantLabels(params: {
  labelPath: string;
  participantCol: string;
  targetCol: string;
  taskType: 'binary' | 'multiclass' | 'regression';
  sessionCol?: string;
  recordingCol?: string;
  conditionCol?: string;
  thresholdCutoff?: number;
}): Promise<import('../types/eeg').LabelImportResult> {
  return invokeBackend('import_participant_labels', params);
}

export async function listParticipantTargets(targetName?: string): Promise<import('../types/eeg').ParticipantTargetRow[]> {
  return invokeBackend('list_participant_targets', { targetName });
}

export async function clearParticipantTarget(recordingId: string, targetName: string): Promise<void> {
  return invokeBackend('clear_participant_target', { recordingId, targetName });
}

export async function loadLatestDatasetSnapshot(): Promise<DatasetSnapshotOutcome | null> {
  return invokeBackend('load_latest_dataset_snapshot');
}

export async function inspectFeatureParquet(recordingId: string, processingRunId: string): Promise<FeatureExtractionOutcome> {
  return invokeBackend('inspect_feature_parquet', { recordingId, processingRunId });
}

export async function listModels(): Promise<PersistedModelRow[]> {
  return invokeBackend<PersistedModelRow[]>('list_models');
}

export async function startTrainingJob(params: {
  manifestPath: string;
  track: string;
  algorithm: string;
  seed?: number;
  maxEpochs?: number;
  preferCuda?: boolean;
}): Promise<JobAccepted> {
  return invokeBackend<JobAccepted>('start_training_job', params);
}

export async function inferOnnxVerify(params: {
  onnxPath: string;
  manifestPath: string;
  simulateMismatch: boolean;
}): Promise<OnnxInferenceOutcome> {
  return invokeBackend<OnnxInferenceOutcome>('infer_onnx_verify', params);
}

export async function exportResearchReport(params: {
  studyTitle: string;
  rawSha256?: string;
  losoMetricsJson?: string;
  predictionsJson?: string;
}): Promise<{ pdf_path: string; csv_path: string; parquet_path: string }> {
  return invokeBackend<{ pdf_path: string; csv_path: string; parquet_path: string }>('export_research_report', params);
}

export async function getJobStatus(jobId: string): Promise<JobSnapshot | null> {
  return invokeBackend<JobSnapshot | null>('get_job_status', { jobId });
}

export async function cancelJob(jobId: string): Promise<boolean> {
  return invokeBackend<boolean>('cancel_job', { jobId });
}

export async function listJobs(): Promise<JobSnapshot[]> {
  return invokeBackend<JobSnapshot[]>('list_jobs');
}

export async function openLocalFolder(path: string): Promise<void> {
  return invokeBackend<void>('open_local_folder', { path });
}

export async function findLinkedResearchWorkspaces(
  batchPath: string,
  knownWorkspaces: string[] = [],
): Promise<LinkedWorkspaceLookupResult> {
  return invokeBackend<LinkedWorkspaceLookupResult>('find_linked_research_workspaces', {
    batchPath,
    knownWorkspaces,
  });
}

export async function registerWorkspaceLink(
  batchPath: string,
  batchId: string,
  workspacePath: string,
): Promise<Record<string, unknown>> {
  return invokeBackend<Record<string, unknown>>('register_workspace_link', {
    batchPath,
    batchId,
    workspacePath,
  });
}

export async function getUserManualInfo(): Promise<UserManualInfo> {
  return invokeBackend<UserManualInfo>('get_user_manual_info');
}

export async function openUserManual(): Promise<{ opened: boolean; path: string; version: string }> {
  return invokeBackend<{ opened: boolean; path: string; version: string }>('open_user_manual');
}

export function mapBackendJobStatus(status?: string): OperationStatus {
  switch ((status ?? '').toLowerCase()) {
    case 'queued':
      return 'QUEUED';
    case 'running':
      return 'RUNNING';
    case 'completed':
      return 'COMPLETED';
    case 'failed':
      return 'FAILED';
    case 'canceled':
    case 'cancelled':
      return 'CANCELLED';
    case 'review_required':
      return 'REVIEW_REQUIRED';
    default:
      return 'IDLE';
  }
}

export function computeJobProgress(
  status: OperationStatus,
  completedUnits: number,
  totalUnits: number,
): { pct: number | null; indeterminate: boolean } {
  if (status === 'QUEUED' || (completedUnits <= 0 && totalUnits <= 1)) {
    return { pct: null, indeterminate: true };
  }
  const safeTotal = Math.max(1, totalUnits);
  const pct = Math.min(99, Math.max(0, Math.round((completedUnits / safeTotal) * 100)));
  return { pct, indeterminate: false };
}

export async function runBackendDiagnostics(): Promise<{
  workspace?: Record<string, unknown>;
  health?: Record<string, unknown>;
}> {
  const [workspace, health] = await Promise.all([
    invokeBackend<Record<string, unknown>>('workspace_diagnostics'),
    invokeBackend<Record<string, unknown>>('sidecar_health'),
  ]);
  return { workspace, health };
}

export async function runBackendBackupDb(): Promise<{ backup_path: string; size_bytes: number }> {
  return invokeBackend<{ backup_path: string; size_bytes: number }>('backup_sqlite_db');
}

export async function runBackendExportDiagnostics(): Promise<{ bundle_path: string }> {
  return invokeBackend<{ bundle_path: string }>('export_diagnostic_bundle');
}

export async function stageRecordingArchive(archivePath: string): Promise<ArchiveStageResult> {
  return invokeBackend<ArchiveStageResult>('stage_recording_archive', { archivePath });
}

export async function startEdaCorrelationJob(params: {
  recordingId: string;
  fifPath?: string;
  sha256?: string;
  featureParquet?: string;
  method?: 'pearson' | 'spearman';
  startS?: number;
  endS?: number;
  bins?: number;
  badChannels?: string[];
}): Promise<JobAccepted> {
  return invokeBackend<JobAccepted>('start_eda_correlation_job', params);
}

export async function startStatisticalTestJob(params: {
  runId?: string;
  recordingId: string;
  sha256?: string;
  recordsJson?: string;
  design: string;
  featureName: string;
  unit?: string;
  refMean?: number;
  conditionOrder?: string[];
  correction?: string;
  alpha?: number;
}): Promise<JobAccepted> {
  return invokeBackend<JobAccepted>('start_statistical_test_job', params);
}

export async function listStatisticsRuns(): Promise<StatisticsRunSummaryDto[]> {
  return invokeBackend<StatisticsRunSummaryDto[]>('list_statistics_runs');
}

export async function loadStatisticsRun(runId: string): Promise<StatisticsRunBundleDto | null> {
  return invokeBackend<StatisticsRunBundleDto | null>('load_statistics_run', { runId });
}

export async function exportStatisticsReport(
  runId: string,
  payloadJson: string,
): Promise<StatsReportExportOutcome> {
  return invokeBackend<StatsReportExportOutcome>('export_statistics_report', { runId, payloadJson });
}

export function trackJobProgress(
  jobId: string,
  onProgress: (pct: number | null, stepLabel: string, detail?: JobProgressUpdate) => void,
): { promise: Promise<JobOutcome>; stop: () => void } {
  let stopped = false;
  let unlistenFn: (() => unknown) | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const cleanup = () => {
    stopped = true;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    if (unlistenFn) {
      try {
        void Promise.resolve(unlistenFn()).catch(() => undefined);
      } catch {
        // ignore listener cleanup errors in non-event test environments
      }
      unlistenFn = null;
    }
  };

  const promise = new Promise<JobOutcome>((resolve, reject) => {
    const handleTerminal = (outcome: JobOutcome | null) => {
      if (stopped || !outcome) return;
      cleanup();
      if (outcome.status === 'completed') {
        resolve(outcome);
      } else {
        reject(new Error(outcome.diagnostics || outcome.error_code || `Job ended with status=${outcome.status}`));
      }
    };

    const emitUpdate = (
      statusRaw: string,
      stage: string,
      done: number,
      tot: number,
      message: string,
    ) => {
      const opStatus = mapBackendJobStatus(statusRaw);
      const { pct, indeterminate } = computeJobProgress(opStatus, done, tot);
      const detail: JobProgressUpdate = {
        jobId,
        status: opStatus,
        pct,
        indeterminate,
        stage,
        completedUnits: done,
        totalUnits: tot,
        message,
      };
      onProgress(pct, message, detail);
    };

    let eventListenerAttached = false;
    try {
      if (hasTauriEventPlugin()) {
        eventListenerAttached = true;
        void listen<JobProgressPayload>('job-progress', (ev) => {
          if (stopped || ev.payload.job_id !== jobId) return;
          if (ev.payload.outcome) {
            handleTerminal(ev.payload.outcome);
            return;
          }
          const done = ev.payload.completed_units ?? 0;
          const tot = Math.max(0, ev.payload.total_units ?? 0);
          emitUpdate(
            ev.payload.status,
            ev.payload.stage || 'running',
            done,
            tot,
            ev.payload.message || ev.payload.stage || 'Running',
          );
        })
          .then((unsub) => {
            if (stopped) void Promise.resolve(unsub()).catch(() => undefined);
            else unlistenFn = unsub;
          })
          .catch(() => undefined);
      }
    } catch {
      // Fall back silently to status polling
    }

    const pollOnce = async () => {
      if (stopped) return;
      try {
        const snap = await getJobStatus(jobId);
        if (stopped || !snap) return;
        if (snap.progress) {
          emitUpdate(
            snap.status,
            snap.progress.stage,
            snap.progress.completed_units,
            snap.progress.total_units,
            snap.progress.message || snap.progress.stage,
          );
        } else if (snap.status === 'queued') {
          emitUpdate('queued', 'queued', 0, 1, 'Queued for background worker...');
        }
        if (snap.status === 'completed' || snap.status === 'failed' || snap.status === 'canceled') {
          if (snap.outcome) {
            handleTerminal(snap.outcome);
          } else {
            cleanup();
            reject(new Error(`Job ended (${snap.status})`));
          }
        }
      } catch (err) {
        if (!stopped) {
          cleanup();
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };

    void pollOnce();
    timer = setInterval(() => {
      void pollOnce();
    }, eventListenerAttached ? 500 : 120);
  });

  return { promise, stop: cleanup };
}

export async function exportBatchQeeg(payload: {
  run_id: string;
  export_dir?: string;
  as_zip?: boolean;
  formats?: string[];
  study_name?: string;
  items?: number[];
}): Promise<{
  status: string;
  export_dir: string;
  zip_path: string | null;
  exported_items_count: number;
  files_count: number;
}> {
  return invokeBackend('export_batch_qeeg', payload);
}

export async function probeOllamaRuntime(): Promise<import('../types/eeg').OllamaRuntimeStatus> {
  return invokeBackend('probe_ollama_runtime');
}

export async function startOllamaRuntime(approved: boolean): Promise<{ started: boolean; version?: string }> {
  return invokeBackend('start_ollama_runtime', { approved });
}

export async function installOllamaOfficial(approved: boolean): Promise<Record<string, unknown>> {
  return invokeBackend('install_ollama_official', { approved });
}

export async function pullOllamaModel(model: string, approved: boolean): Promise<JobAccepted> {
  return invokeBackend('pull_ollama_model', { model, approved });
}

export async function saveOllamaCloudKey(apiKey: string): Promise<{ stored: boolean; masked: string }> {
  return invokeBackend('save_ollama_cloud_key', { apiKey });
}

export async function deleteOllamaCloudKey(): Promise<{ deleted: boolean }> {
  return invokeBackend('delete_ollama_cloud_key');
}

export async function buildAiEvidencePacket(scope: Record<string, unknown>): Promise<import('../types/eeg').EvidencePacketDto> {
  return invokeBackend('build_ai_evidence_packet', { scope });
}

export async function retrieveEegKnowledge(payload: {
  query: string;
  stage?: string;
  feature_keys?: string[];
  topic?: string;
  top_k?: number;
}): Promise<import('../types/eeg').RetrievedKbBundle> {
  return invokeBackend('retrieve_eeg_knowledge', { payload });
}

export async function runAiAssistantChat(request: {
  request_id?: string;
  session_id?: string;
  title?: string;
  prompt: string;
  mode: 'local' | 'cloud';
  model: string;
  use_rag?: boolean;
  consent_approved: boolean;
  evidence_packet: import('../types/eeg').EvidencePacketDto;
  history?: Array<{ role: string; content: string }>;
}): Promise<import('../types/eeg').AiChatOutcome> {
  return invokeBackend('run_ai_assistant_chat', { request });
}

export async function cancelAiChat(): Promise<boolean> {
  return invokeBackend('cancel_ai_chat');
}

export async function listAiSessions(): Promise<import('../types/eeg').AiSessionRow[]> {
  return invokeBackend('list_ai_sessions');
}

export async function loadAiSession(sessionId: string): Promise<import('../types/eeg').AiSessionBundle | null> {
  return invokeBackend('load_ai_session', { sessionId });
}

export async function deleteAiSession(sessionId: string): Promise<void> {
  return invokeBackend('delete_ai_session', { sessionId });
}

export async function exportAiSession(sessionId: string): Promise<{ markdown_path: string; json_path: string }> {
  return invokeBackend('export_ai_session', { sessionId });
}

export async function listenAiTokens(
  onToken: (payload: { request_id: string; session_id: string; token: string }) => void,
): Promise<() => void> {
  if (!hasTauriEventPlugin()) return () => {};
  return listen<{ request_id: string; session_id: string; token: string }>('ai-token', (event) => {
    onToken(event.payload);
  });
}
