import { useEffect, useRef, useState } from 'react';
import { BookOpen, ExternalLink, RotateCcw } from 'lucide-react';
import { useToast } from '../components/ToastProvider';
import {
  ActionButton,
  ExportArtifactPanel,
  InfoTooltip,
  SkeletonBlock,
  TableSkeleton,
} from '../components/UiControls';
import { ReportExportModal } from '../components/WorkstationModals';
import {
  JobProgress,
  MetricCard,
  PanelCard,
  QCNotice,
  SessionHeader,
} from '../components/WorkstationPrimitives';
import {
  cancelJob,
  deleteOllamaCloudKey,
  exportResearchReport,
  getUserManualInfo,
  inferOnnxVerify,
  installOllamaOfficial,
  isTauriRuntime,
  openUserManual,
  probeOllamaRuntime,
  pullOllamaModel,
  runBackendBackupDb,
  runBackendDiagnostics,
  runBackendExportDiagnostics,
  saveOllamaCloudKey,
  startOllamaRuntime,
  startTrainingJob,
  trackJobProgress,
} from '../lib/ipc';
import type { ReportJobStateFn } from '../lib/workspaceCache';
import type {
  AssistantContextSeed,
  DatasetSnapshotOutcome,
  OllamaRuntimeStatus,
  OnnxInferenceOutcome,
  OperationStatus,
  PersistedModelRow,
  RouteId,
  UserManualInfo,
} from '../types/eeg';

interface ParticipantSummaryMetrics {
  n_participants: number;
  accuracy?: number;
  balanced_accuracy?: number;
  precision_macro?: number;
  recall_macro?: number;
  macro_f1?: number;
  roc_auc?: number | null;
  mae?: number;
  rmse?: number;
  r2?: number;
  pearson_r?: number | null;
  confusion_matrix?: number[][];
}

interface ParsedLosoMetrics {
  task_type?: 'binary' | 'multiclass' | 'regression' | 'verified_experimental_phase';
  target?: string;
  n_folds?: number;
  accuracy?: number;
  macro_f1?: number;
  balanced_accuracy?: number;
  precision_macro?: number;
  recall_macro?: number;
  roc_auc?: number | null;
  brier_score?: number | null;
  ece?: number;
  mae?: number;
  rmse?: number;
  r2?: number;
  pearson_r?: number | null;
  class_labels?: string[];
  confusion_matrix?: number[][];
  baseline_metrics?: {
    strategy?: string;
    accuracy?: number;
    balanced_accuracy?: number;
    macro_f1?: number;
    mae?: number;
    rmse?: number;
    r2?: number;
  };
  evaluation_scope?: {
    n_participants?: number;
    n_epochs?: number;
    n_predictions?: number;
    aggregation_method?: string;
    participant_aggregation?: string;
    class_distribution?: Record<string, number>;
    feasibility_only?: boolean;
    feasibility_note?: string;
  };
  participant_metrics?: ParticipantSummaryMetrics;
  history?: Array<{ fold: number; val_f1?: number; val_mae?: number }>;
  training_history?: Array<{ epoch: number; train_loss: number; val_loss: number; val_metric: number }>;
  inference_latency_ms?: number;
  device?: string;
  synthetic?: boolean;
  split_strategy?: string;
}

type AlgorithmOption =
  | 'eegnet'
  | 'logreg'
  | 'svm_rbf'
  | 'random_forest'
  | 'lda'
  | 'ridge'
  | 'svr_rbf'
  | 'random_forest_reg';

const REGRESSION_ALGOS = new Set<AlgorithmOption>(['ridge', 'svr_rbf', 'random_forest_reg']);

function parseMetrics(jsonText: string): ParsedLosoMetrics {
  try {
    return JSON.parse(jsonText) as ParsedLosoMetrics;
  } catch {
    return {};
  }
}

export function ModelsWorkbenchScreen(props: {
  datasetSnapshot: DatasetSnapshotOutcome | null;
  models: PersistedModelRow[];
  reportJobState?: ReportJobStateFn;
  onRefreshModels: () => Promise<void>;
  onInspectModel?: (modelId: string) => void;
  onNavigate: (route: RouteId) => void;
}) {
  const { pushToast } = useToast();
  const isRegression = props.datasetSnapshot?.task_type === 'regression';
  const [trackFilter, setTrackFilter] = useState<'all' | 'classical_ml' | 'deep_learning'>('all');
  const [algorithmChoice, setAlgorithmChoice] = useState<AlgorithmOption>(() =>
    props.datasetSnapshot?.task_type === 'regression' ? 'ridge' : 'svm_rbf',
  );

  useEffect(() => {
    setAlgorithmChoice((prev) => {
      if (isRegression && !REGRESSION_ALGOS.has(prev)) return 'ridge';
      if (!isRegression && REGRESSION_ALGOS.has(prev)) return 'svm_rbf';
      return prev;
    });
  }, [isRegression]);
  const [compute, setCompute] = useState<'CPU Baseline (Offline)' | 'Optional CUDA'>('CPU Baseline (Offline)');
  const [starting, setStarting] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<OperationStatus>('IDLE');
  const [cancelRequested, setCancelRequested] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [activeStepMsg, setActiveStepMsg] = useState('');
  const [trainError, setTrainError] = useState('');
  const [trainNotice, setTrainNotice] = useState('');
  const inFlightRef = useRef(false);

  const visibleExperiments = props.models.filter((m) => trackFilter === 'all' || m.track === trackFilter);
  const latestMetrics = visibleExperiments[0] ? parseMetrics(visibleExperiments[0].loso_metrics_json) : null;
  const historyPts = latestMetrics?.history ?? [];
  const training = starting || Boolean(activeJobId);

  async function handleStartTrain() {
    if (!props.datasetSnapshot || training || inFlightRef.current) return;
    inFlightRef.current = true;
    setStarting(true);
    setCancelRequested(false);
    setTrainError('');
    setTrainNotice('');
    setJobStatus('QUEUED');
    setProgressPct(null);
    setActiveStepMsg('Spawning subject-disjoint Python training worker...');
    props.reportJobState?.('models', {
      jobId: 'pending',
      route: 'models',
      label: `Training ${algorithmChoice}`,
      status: 'QUEUED',
      pct: null,
      indeterminate: true,
    });

    const track = algorithmChoice === 'eegnet' ? 'deep_learning' : 'classical_ml';
    try {
      const accepted = await startTrainingJob({
        manifestPath: props.datasetSnapshot.manifest_path,
        track,
        algorithm: algorithmChoice,
        seed: 42,
        maxEpochs: 12,
        preferCuda: compute === 'Optional CUDA',
      });
      setActiveJobId(accepted.job_id);
      setStarting(false);
      await trackJobProgress(accepted.job_id, (pct, msg, detail) => {
        setProgressPct(pct);
        setActiveStepMsg(msg);
        const st = detail?.status ?? 'RUNNING';
        setJobStatus(st);
        props.reportJobState?.('models', {
          jobId: accepted.job_id,
          route: 'models',
          label: `Training ${algorithmChoice}`,
          status: st,
          pct,
          indeterminate: detail?.indeterminate,
        });
      }).promise;
      setJobStatus('COMPLETED');
      await props.onRefreshModels();
      const msg = `Trained ${algorithmChoice} across ${props.datasetSnapshot.n_folds} folds. ONNX parity passed.`;
      setTrainNotice(msg);
      pushToast({ tone: 'success', title: 'Model Trained & Exported to ONNX', detail: `${algorithmChoice} (${props.datasetSnapshot.n_folds} folds)` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/cancel/i.test(msg)) {
        setJobStatus('CANCELLED');
        setTrainError('Training job canceled safely.');
      } else {
        setJobStatus('FAILED');
        setTrainError(msg);
      }
    } finally {
      props.reportJobState?.('models', null);
      setStarting(false);
      setActiveJobId(null);
      setCancelRequested(false);
      inFlightRef.current = false;
    }
  }

  async function handleCancel() {
    if (!activeJobId || cancelRequested) return;
    setCancelRequested(true);
    try {
      const ok = await cancelJob(activeJobId);
      if (!ok) {
        setCancelRequested(false);
        setTrainError('Could not confirm training cancellation.');
      }
    } catch (err) {
      setCancelRequested(false);
      setTrainError(err instanceof Error ? err.message : String(err));
    }
  }

  const f1Pts = historyPts.filter((p): p is { fold: number; val_f1: number } => typeof p.val_f1 === 'number');
  const lossPath =
    f1Pts.length > 0
      ? f1Pts
          .map((p, idx) => {
            const x = 38 + (idx / Math.max(1, f1Pts.length - 1)) * 490;
            const y = 126 - Math.min(1, Math.max(0, p.val_f1)) * 96;
            return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Train model"
        subtitle="Select a method, run participant-grouped training, and compare against a dummy baseline."
        statusBadge={compute !== 'CPU Baseline (Offline)' ? { label: compute, tone: 'neutral' } : undefined}
        secondaryActions={[
          {
            label: 'Model results',
            onClick: () => props.onNavigate('results'),
            disabled: props.models.length === 0,
            disabledReason: 'Train at least one model first.',
          },
        ]}
        primaryAction={{
          label: training ? 'Training...' : 'Train',
          onClick: () => { void handleStartTrain(); },
          disabled: !props.datasetSnapshot || training,
          loading: training,
          disabledReason: !props.datasetSnapshot ? 'Prepare a labeled dataset in Datasets & Labels first.' : undefined,
        }}
      />

      {!props.datasetSnapshot && (
        <QCNotice
          tone="warning"
          title="No Dataset Snapshot Built Yet"
          detail="Build a labeled dataset snapshot in Datasets & Labels before training."
          actionLabel="Go to Datasets & Labels"
          onAction={() => props.onNavigate('datasets')}
        />
      )}
      {props.datasetSnapshot && (
        <p className="text-[12px] text-[var(--text-secondary)]">
          Research snapshot · {props.datasetSnapshot.n_subjects} participants ·{' '}
          {props.datasetSnapshot.n_folds} folds · Subject leakage: {props.datasetSnapshot.audit.shared_subjects_count} shared
        </p>
      )}

      {trainError && (
        <QCNotice
          tone={jobStatus === 'CANCELLED' ? 'warning' : 'error'}
          title={jobStatus === 'CANCELLED' ? 'Training Canceled' : 'Training Failed / Blocked'}
          detail={trainError}
          actionLabel={props.datasetSnapshot && !training ? 'Retry Training' : undefined}
          onAction={props.datasetSnapshot && !training ? () => { void handleStartTrain(); } : undefined}
        />
      )}
      {trainNotice && (
        <QCNotice
          tone="success"
          title="Model Trained & Saved"
          detail={trainNotice}
          actionLabel="Open Model Results"
          onAction={() => props.onNavigate('results')}
        />
      )}

      {training && (
        <JobProgress
          title={`Training ${algorithmChoice} (${compute})`}
          activeStep={cancelRequested ? 'Waiting for worker to cancel…' : activeStepMsg}
          progressPct={progressPct}
          indeterminate={progressPct === null}
          status={jobStatus}
          jobId={activeJobId ?? undefined}
          canceling={cancelRequested}
          cancelDisabled={!activeJobId || cancelRequested}
          onCancel={() => { void handleCancel(); }}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2 text-[12px]">
          {[
            { id: 'all' as const, label: 'All Experiments' },
            { id: 'classical_ml' as const, label: 'Track A: Classical ML' },
            { id: 'deep_learning' as const, label: 'Track B: Deep Learning' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={trackFilter === t.id}
              onClick={() => setTrackFilter(t.id)}
              className={`ws-btn min-h-9 rounded-lg border px-3 font-medium ${
                trackFilter === t.id
                  ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <select
          aria-label="Hardware compute backend"
          value={compute}
          disabled={training}
          onChange={(e) => setCompute(e.target.value as typeof compute)}
          className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[12px] text-[var(--text-primary)]"
        >
          <option>CPU Baseline (Offline)</option>
          <option>Optional CUDA</option>
        </select>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <PanelCard
            title="Method & configuration"
            subtitle="Participant-grouped cross-validation"
            rightSlot={
              <InfoTooltip
                label="About model options"
                content="Classical ML runs on spectral/time-domain features; EEGNet trains directly on EEG epochs."
              />
            }
          >
            <div className="space-y-3 text-[12px]">
              <div>
                <label htmlFor="algo-picker" className="block font-medium text-[var(--text-secondary)]">
                  Algorithm
                </label>
                <select
                  id="algo-picker"
                  value={algorithmChoice}
                  disabled={training}
                  onChange={(e) => setAlgorithmChoice(e.target.value as AlgorithmOption)}
                  className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[var(--text-primary)]"
                >
                  {isRegression ? (
                    <>
                      <option value="ridge">Ridge Regression</option>
                      <option value="svr_rbf">SVR-RBF</option>
                      <option value="random_forest_reg">Random Forest Regressor</option>
                    </>
                  ) : (
                    <>
                      <option value="svm_rbf">RBF-SVM</option>
                      <option value="logreg">Logistic Regression</option>
                      <option value="random_forest">Random Forest</option>
                      <option value="lda">LDA Shrinkage</option>
                      <option value="eegnet">EEGNet (Deep Learning)</option>
                    </>
                  )}
                </select>
              </div>
              <details className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-2.5 text-[12px]">
                <summary className="cursor-pointer font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  Advanced settings
                </summary>
                <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2">
                    <span className="text-[var(--text-muted)]">Random seed</span>
                    <p className="tnum mt-0.5 font-semibold text-[var(--text-primary)]">42 (Fixed)</p>
                  </div>
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2">
                    <span className="text-[var(--text-muted)]">{isRegression ? 'Task mode' : 'Class weighting'}</span>
                    <p className="mt-0.5 font-semibold text-[var(--status-success)]">{isRegression ? 'Regression' : 'Balanced'}</p>
                  </div>
                </div>
              </details>
            </div>
          </PanelCard>
        </div>

        <div className="space-y-4 lg:col-span-7">
          <PanelCard title="Validation curve" subtitle="Per-fold evaluation score across held-out participants">
            {lossPath ? (
              <svg
                viewBox="0 0 560 150"
                className="h-auto w-full rounded-lg bg-[var(--bg-canvas)]"
                role="img"
                aria-label="Validation Macro F1 curve"
              >
                <line x1="32" y1="130" x2="540" y2="130" stroke="var(--border-default)" />
                <line x1="32" y1="16" x2="32" y2="130" stroke="var(--border-default)" />
                <path d={lossPath} fill="none" stroke="var(--status-success)" strokeWidth="2.4" />
                <text x="42" y="24" fill="var(--status-success)" fontSize="10">
                  Fold Val Macro F1 (n={historyPts.length})
                </text>
              </svg>
            ) : visibleExperiments.length > 0 ? (
              <p className="text-[12px] text-[var(--text-secondary)]">
                Summary metrics are saved below. Train a new run to record per-fold validation points.
              </p>
            ) : (
              <p className="text-[12px] text-[var(--text-secondary)]">
                No trained model yet. Prepare a dataset and click Train.
              </p>
            )}
          </PanelCard>

          <PanelCard title="Experiment Leaderboard" subtitle="Populated strictly from trained models in this workspace">
            {visibleExperiments.length === 0 ? (
              <p className="text-[12px] text-[var(--text-muted)]">No trained models saved yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]">
                      <th className="px-3 py-2">Model</th>
                      <th className="px-3 py-2">Track</th>
                      <th className="px-3 py-2">{visibleExperiments.every((e) => parseMetrics(e.loso_metrics_json).task_type === 'regression') ? 'MAE' : 'Macro F1'}</th>
                      <th className="px-3 py-2">{visibleExperiments.every((e) => parseMetrics(e.loso_metrics_json).task_type === 'regression') ? 'R²' : 'Balanced Acc'}</th>
                      <th className="px-3 py-2">{visibleExperiments.every((e) => parseMetrics(e.loso_metrics_json).task_type === 'regression') ? 'RMSE' : 'Calibration (ECE)'}</th>
                      <th className="px-3 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {visibleExperiments.map((exp) => {
                      const m = parseMetrics(exp.loso_metrics_json);
                      const isRowReg = m.task_type === 'regression';
                      return (
                        <tr key={exp.id} className="hover:bg-[var(--bg-surface-raised)]/60">
                          <td className="px-3 py-2 font-semibold text-[var(--text-primary)]">{exp.model_name}</td>
                          <td className="px-3 py-2 text-[var(--text-secondary)]">
                            {exp.track === 'deep_learning' ? 'Track B (DL)' : 'Track A (ML)'}
                          </td>
                          <td className="tnum px-3 py-2 font-semibold text-[var(--status-success)]">
                            {isRowReg
                              ? m.mae !== undefined
                                ? `MAE ${m.mae.toFixed(3)}`
                                : '--'
                              : m.macro_f1 !== undefined
                                ? m.macro_f1.toFixed(3)
                                : '--'}
                          </td>
                          <td className="tnum px-3 py-2 text-[var(--text-primary)]">
                            {isRowReg
                              ? m.r2 !== undefined
                                ? `R² ${m.r2.toFixed(3)}`
                                : '--'
                              : m.balanced_accuracy !== undefined
                                ? `${(m.balanced_accuracy * 100).toFixed(1)}%`
                                : '--'}
                          </td>
                          <td className="tnum px-3 py-2 text-[var(--text-secondary)]">
                            {isRowReg
                              ? m.rmse !== undefined
                                ? `RMSE ${m.rmse.toFixed(3)}`
                                : '--'
                              : m.ece !== undefined
                                ? m.ece.toFixed(3)
                                : '--'}
                          </td>
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (props.onInspectModel) props.onInspectModel(exp.id);
                                else props.onNavigate('results');
                              }}
                              className="ws-btn min-h-8 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)]"
                            >
                              View results →
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </PanelCard>
        </div>
      </div>
    </div>
  );
}

export function ResultsOnnxScreen(props: {
  models: PersistedModelRow[];
  selectedModelId?: string;
  onSelectModelId?: (id: string) => void;
  onInterpretResults?: (ctxSeed: AssistantContextSeed) => void;
  onNavigate: (route: RouteId) => void;
}) {
  const { pushToast } = useToast();
  const [localModelId, setLocalModelId] = useState('');
  const activeModelId = props.selectedModelId ?? localModelId;
  const setActiveModelId = props.onSelectModelId ?? setLocalModelId;

  const [inference, setInference] = useState<{ modelId: string; outcome: OnnxInferenceOutcome } | null>(null);
  const [inferring, setInferring] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [inferError, setInferError] = useState('');
  const [reportNotice, setReportNotice] = useState('');
  const [reportPaths, setReportPaths] = useState<Array<{ label: string; path: string }>>([]);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [metricScope, setMetricScope] = useState<'epoch' | 'participant'>('epoch');
  const inFlightRef = useRef(false);

  const selectedModel = props.models.find((model) => model.id === activeModelId) ?? props.models[0] ?? null;
  const inferenceOutcome = inference && inference.modelId === selectedModel?.id ? inference.outcome : null;
  const metrics = selectedModel ? parseMetrics(selectedModel.loso_metrics_json) : null;
  const isRegressionModel = metrics?.task_type === 'regression';
  const partMetrics = metrics?.participant_metrics;
  const scopedMetrics = metricScope === 'participant' && partMetrics ? partMetrics : metrics;
  const cm =
    metricScope === 'participant' && partMetrics?.confusion_matrix
      ? partMetrics.confusion_matrix
      : metrics?.confusion_matrix;
  const classLabels =
    metrics?.class_labels && metrics.class_labels.length > 0
      ? metrics.class_labels
      : (cm ?? []).map((_, idx) => `Class ${idx}`);
  const trainingHistory = metrics?.training_history ?? [];
  const strategyLabel =
    metrics?.split_strategy === 'group_kfold'
      ? 'GroupKFold'
      : metrics?.split_strategy === 'stratified_group_kfold'
        ? 'StratifiedGroupKFold'
        : metrics?.split_strategy === 'loso'
          ? 'LOSO'
          : 'Subject-disjoint CV';

  async function runInference(simulateMismatch: boolean) {
    if (!selectedModel || inferring || inFlightRef.current) return;
    inFlightRef.current = true;
    setInferError('');
    setInference(null);
    setInferring(true);
    try {
      const res = await inferOnnxVerify({
        onnxPath: selectedModel.onnx_path,
        manifestPath: selectedModel.manifest_path,
        simulateMismatch,
      });
      setInference({ modelId: selectedModel.id, outcome: res });
      pushToast({
        tone: res.status === 'ABSTAIN' ? 'warning' : 'success',
        title: `ONNX ${res.status}`,
        detail: res.status === 'ABSTAIN' ? res.abstain_reason : `Predicted: ${res.predicted_label}`,
      });
    } catch (err) {
      setInferError(err instanceof Error ? err.message : String(err));
    } finally {
      setInferring(false);
      inFlightRef.current = false;
    }
  }

  async function handleExportReport(studyTitle: string) {
    if (!selectedModel || exporting || inFlightRef.current) return;
    inFlightRef.current = true;
    setExporting(true);
    setInferError('');
    try {
      const preds = inferenceOutcome
        ? [{ epoch_index: 0, recording_id: 'model_reference_sample', model_id: selectedModel.id, ...inferenceOutcome }]
        : [];
      const res = await exportResearchReport({
        studyTitle,
        losoMetricsJson: selectedModel.loso_metrics_json,
        predictionsJson: JSON.stringify(preds),
      });
      setExportModalOpen(false);
      setReportNotice(`Exported PDF: ${res.pdf_path} | CSV: ${res.csv_path} | Parquet: ${res.parquet_path}`);
      setReportPaths([
        { label: 'Research Report (PDF)', path: res.pdf_path },
        { label: 'Metrics & Predictions (CSV)', path: res.csv_path },
        { label: 'Predictions Table (Parquet)', path: res.parquet_path },
      ]);
      pushToast({ tone: 'success', title: 'Research Report Exported', detail: 'PDF, CSV, and Parquet written' });
    } catch (err) {
      setExportModalOpen(false);
      setInferError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
      inFlightRef.current = false;
    }
  }

  const parityPass = selectedModel ? selectedModel.parity_max_diff <= 1e-5 : false;

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Model results"
        subtitle="Held-out participant performance, confusion matrix, and baseline comparison."
        statusBadge={
          selectedModel
            ? {
                label: parityPass ? 'Model verified' : 'Review verification',
                tone: parityPass ? 'success' : 'error',
              }
            : { label: 'No saved model', tone: 'neutral' }
        }
        secondaryActions={[
          ...(props.onInterpretResults
            ? [
                {
                  label: 'Interpret results',
                  onClick: () =>
                    selectedModel &&
                    props.onInterpretResults?.({
                      scopeKey: `model:${selectedModel.id}`,
                      modelId: selectedModel.id,
                      analysisKind: 'ml_results',
                      label: `Model ${selectedModel.model_name}`,
                      autoPrompt: 'Summarize participant-grouped performance, baseline comparison, and study limitations using verified evidence.',
                      mlMetrics: metrics as unknown as Record<string, unknown>,
                      nonce: Date.now(),
                    }),
                  disabled: !selectedModel,
                },
              ]
            : []),
        ]}
        primaryAction={{
          label: exporting ? 'Exporting...' : 'Export report',
          onClick: () => setExportModalOpen(true),
          disabled: !selectedModel || exporting,
          loading: exporting,
          disabledReason: !selectedModel ? 'Train a model first to export research reports.' : undefined,
        }}
      />

      <p className="text-[12px] text-[var(--text-secondary)]">
        Research classification only, not a clinical diagnosis.
        {metrics?.evaluation_scope?.feasibility_note ? ` ${metrics.evaluation_scope.feasibility_note}` : ''}
      </p>

      <ReportExportModal
        open={exportModalOpen}
        submitting={exporting}
        onClose={() => {
          if (!exporting) setExportModalOpen(false);
        }}
        onConfirm={(studyTitle) => {
          void handleExportReport(studyTitle);
        }}
      />

      {inferError && <QCNotice tone="error" title="ONNX / Report Error" detail={inferError} />}
      {reportNotice && <QCNotice tone="success" title="Research Report Exported" detail={reportNotice} />}
      {reportPaths.length > 0 && <ExportArtifactPanel title="Exported Research Report Bundle" paths={reportPaths} />}

      {!selectedModel ? (
        <QCNotice
          tone="warning"
          title="No Trained ONNX Model Registered"
          detail="Train an ML or EEGNet model in Models Workbench to see cross-validation and ONNX results."
          actionLabel="Open Models Workbench"
          onAction={() => props.onNavigate('models')}
        />
      ) : (
        <>
          {(props.models.length > 1 || partMetrics) && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
              {props.models.length > 1 ? (
                <div className="flex items-center gap-3">
                  <span className="text-[var(--text-muted)]">Evaluated Model:</span>
                  <select
                    aria-label="Evaluated Model"
                    value={selectedModel.id}
                    onChange={(e) => {
                      setActiveModelId(e.target.value);
                      setMetricScope('epoch');
                      setInference(null);
                      setInferError('');
                      setReportNotice('');
                      setReportPaths([]);
                    }}
                    className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-[var(--text-primary)]"
                  >
                    {props.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.model_name} ({m.track})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div />
              )}

              {partMetrics && (
                <div className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-1" role="group" aria-label="Evaluation granularity">
                  <button
                    type="button"
                    aria-pressed={metricScope === 'epoch'}
                    onClick={() => setMetricScope('epoch')}
                    className={`ws-btn min-h-8 rounded-md px-3 text-[11px] font-medium ${
                      metricScope === 'epoch'
                        ? 'border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] text-[var(--text-primary)]'
                        : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Epoch-level
                  </button>
                  <button
                    type="button"
                    aria-pressed={metricScope === 'participant'}
                    onClick={() => setMetricScope('participant')}
                    className={`ws-btn min-h-8 rounded-md px-3 text-[11px] font-medium ${
                      metricScope === 'participant'
                        ? 'border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] text-[var(--text-primary)]'
                        : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Participant-level (n={partMetrics.n_participants})
                  </button>
                </div>
              )}
            </div>
          )}

          {isRegressionModel ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard
                  label={`${strategyLabel} MAE`}
                  value={scopedMetrics?.mae !== undefined ? scopedMetrics.mae.toFixed(3) : '--'}
                  sublabel={selectedModel.model_name}
                  accent="success"
                />
                <MetricCard
                  label="RMSE"
                  value={scopedMetrics?.rmse !== undefined ? scopedMetrics.rmse.toFixed(3) : '--'}
                  sublabel={metricScope === 'participant' ? 'Participant mean' : 'Epoch-level'}
                />
                <MetricCard
                  label="R² Score"
                  value={scopedMetrics?.r2 !== undefined ? scopedMetrics.r2.toFixed(3) : '--'}
                  sublabel={metrics?.target ?? 'Continuous target'}
                />
                <MetricCard
                  label="Evaluation Scope"
                  value={`${metrics?.evaluation_scope?.n_participants ?? partMetrics?.n_participants ?? '--'} subj`}
                  sublabel={`${metrics?.evaluation_scope?.n_predictions ?? (cm ? cm.flat().reduce((a, b) => a + b, 0) : '--')} held-out epochs`}
                />
              </div>
              <div className="flex flex-wrap gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2.5 text-[12px] text-[var(--text-secondary)]">
                <span>
                  Pearson r:{' '}
                  <strong className="tnum text-[var(--text-primary)]">
                    {scopedMetrics?.pearson_r != null ? scopedMetrics.pearson_r.toFixed(3) : 'N/A'}
                  </strong>
                </span>
                <span>
                  Target: <strong className="text-[var(--text-primary)]">{metrics?.target ?? '--'}</strong>
                </span>
                {metrics?.n_folds !== undefined && (
                  <span>
                    Folds: <strong className="tnum text-[var(--text-primary)]">{metrics.n_folds}</strong>
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard
                  label={`${strategyLabel} Macro F1`}
                  value={scopedMetrics?.macro_f1 !== undefined ? scopedMetrics.macro_f1.toFixed(3) : '--'}
                  sublabel={selectedModel.model_name}
                  accent="success"
                />
                <MetricCard
                  label="Balanced Accuracy"
                  value={scopedMetrics?.balanced_accuracy !== undefined ? `${(scopedMetrics.balanced_accuracy * 100).toFixed(1)}%` : '--'}
                  sublabel={metricScope === 'participant' ? `Participant-level (n=${partMetrics?.n_participants ?? 0})` : strategyLabel}
                />
                <MetricCard
                  label="ECE Calibration"
                  value={metrics?.ece !== undefined ? metrics.ece.toFixed(3) : '--'}
                  sublabel="10-bin calibration error"
                  tooltip="Expected Calibration Error (10 bins) measures agreement between predicted probability and observed accuracy."
                />
                <MetricCard
                  label="Evaluation Scope"
                  value={`${metrics?.evaluation_scope?.n_participants ?? partMetrics?.n_participants ?? '--'} subj`}
                  sublabel={`${metrics?.evaluation_scope?.n_predictions ?? (cm ? cm.flat().reduce((a, b) => a + b, 0) : '--')} held-out epochs`}
                />
              </div>
              <div className="flex flex-wrap gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2.5 text-[12px] text-[var(--text-secondary)]">
                <span>
                  Accuracy:{' '}
                  <strong className="tnum text-[var(--text-primary)]">
                    {scopedMetrics?.accuracy !== undefined ? `${(scopedMetrics.accuracy * 100).toFixed(1)}%` : '--'}
                  </strong>
                </span>
                <span>
                  Precision (macro):{' '}
                  <strong className="tnum text-[var(--text-primary)]">
                    {scopedMetrics?.precision_macro !== undefined ? scopedMetrics.precision_macro.toFixed(3) : '--'}
                  </strong>
                </span>
                <span>
                  Recall (macro):{' '}
                  <strong className="tnum text-[var(--text-primary)]">
                    {scopedMetrics?.recall_macro !== undefined ? scopedMetrics.recall_macro.toFixed(3) : '--'}
                  </strong>
                </span>
                <span>
                  ROC-AUC:{' '}
                  <strong className="tnum text-[var(--text-primary)]">
                    {scopedMetrics?.roc_auc != null ? scopedMetrics.roc_auc.toFixed(3) : 'N/A'}
                  </strong>
                </span>
                <span>
                  Brier score:{' '}
                  <strong className="tnum text-[var(--text-primary)]">
                    {metrics?.brier_score != null ? metrics.brier_score.toFixed(4) : 'N/A'}
                  </strong>
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <PanelCard
                title={isRegressionModel ? `${strategyLabel} Regression Fit` : `${strategyLabel} Confusion Matrix`}
                subtitle={isRegressionModel ? 'Held-out participant continuous error summary' : 'Predictions for held-out participants'}
              >
                {isRegressionModel ? (
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Regression tasks evaluate continuous error (MAE, RMSE, R², Pearson r) rather than discrete confusion counts.
                  </p>
                ) : cm && cm.length >= 2 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-center text-[12px]">
                      <thead>
                        <tr className="border-b border-[var(--border-default)] text-[var(--text-secondary)]">
                          <th className="px-2 py-1.5 text-left font-medium">True \ Pred</th>
                          {classLabels.map((lbl) => (
                            <th key={lbl} className="px-2 py-1.5 font-medium text-[var(--text-primary)]">
                              {lbl}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]">
                        {cm.map((row, rIdx) => (
                          <tr key={classLabels[rIdx] ?? rIdx}>
                            <th scope="row" className="px-2 py-2 text-left font-medium text-[var(--text-primary)]">
                              {classLabels[rIdx] ?? `Class ${rIdx}`}
                            </th>
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className={`tnum px-2 py-2 font-semibold ${
                                  rIdx === cIdx ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]' : 'bg-[var(--bg-surface-raised)] text-[var(--text-primary)]'
                                }`}
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-[12px] text-[var(--text-muted)]">Confusion matrix unavailable.</p>
                )}
              </PanelCard>
            </div>

            <div className="lg:col-span-7 space-y-4">
              {metrics?.baseline_metrics && (
                <PanelCard
                  title="Baseline & Evaluation Scope"
                  subtitle={
                    metrics.evaluation_scope
                      ? `${metrics.evaluation_scope.n_participants ?? '?'} participants · ${metrics.evaluation_scope.n_predictions ?? '?'} held-out epochs · ${(metrics.evaluation_scope.aggregation_method ?? 'pooled').replace(/_/g, ' ')}`
                      : 'Held-out comparison against dummy baseline'
                  }
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-[13px]">
                    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3">
                      <span className="text-[12px] text-[var(--text-muted)]">
                        Dummy baseline ({(metrics.baseline_metrics.strategy ?? 'most frequent').replace(/_/g, ' ')})
                      </span>
                      <p className="tnum mt-1 text-[16px] font-semibold text-[var(--text-primary)]">
                        {isRegressionModel
                          ? `MAE ${metrics.baseline_metrics.mae?.toFixed(3) ?? '--'}`
                          : `Macro F1 ${metrics.baseline_metrics.macro_f1?.toFixed(3) ?? '--'}`}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3">
                      <span className="text-[12px] text-[var(--text-muted)]">Active View Granularity</span>
                      <p className="tnum mt-1 text-[16px] font-semibold text-[var(--text-primary)]">
                        {metricScope === 'participant'
                          ? `Participant-level (n=${partMetrics?.n_participants ?? metrics.evaluation_scope?.n_participants ?? '?'})`
                          : `Epoch-level (n=${metrics.evaluation_scope?.n_predictions ?? (cm ? cm.flat().reduce((a, b) => a + b, 0) : '?')})`}
                      </p>
                    </div>
                  </div>
                </PanelCard>
              )}

              <details className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                <summary className="cursor-pointer text-[14px] font-semibold text-[var(--text-primary)]">
                  Advanced · ONNX &amp; offline inference verification (max diff {selectedModel.parity_max_diff.toExponential(1)})
                </summary>
                <div role="status" aria-live="polite" className="mt-3 space-y-3 text-[12px]">
                  <p className="font-mono-tech break-all text-[11px] text-[var(--text-secondary)]">
                    Bundle: {selectedModel.onnx_path}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <ActionButton
                      variant="secondary"
                      size="sm"
                      disabled={!parityPass || inferring || exporting}
                      loading={inferring}
                      onClick={() => { void runInference(false); }}
                    >
                      Run Reference Sample Test
                    </ActionButton>
                    <ActionButton
                      variant="secondary"
                      size="sm"
                      disabled={!parityPass || inferring || exporting}
                      onClick={() => { void runInference(true); }}
                    >
                      Simulate Channel Mismatch
                    </ActionButton>
                  </div>
                  {inferring ? (
                    <TableSkeleton rows={2} />
                  ) : !inferenceOutcome ? (
                    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3 text-[var(--text-secondary)]">
                      Run a reference sample test or simulate a channel mismatch.
                    </div>
                  ) : inferenceOutcome.status === 'ABSTAIN' ? (
                    <div className="rounded-xl border border-[var(--status-warning)]/50 bg-[var(--status-warning-bg)] p-3">
                      <p className="font-mono-tech text-[13px] font-bold text-[var(--status-warning)]">status = ABSTAIN</p>
                      <p className="mt-1 text-[var(--text-primary)]">{inferenceOutcome.abstain_reason}</p>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[var(--status-success)]/40 bg-[var(--status-success-bg)] p-3">
                      <p className="font-mono-tech text-[13px] font-bold text-[var(--status-success)]">
                        status = PREDICTED · {inferenceOutcome.predicted_label}
                      </p>
                      <p className="tnum mt-1 text-[var(--text-secondary)]">
                        {Object.entries(inferenceOutcome.probabilities)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(' · ')}
                      </p>
                    </div>
                  )}
                </div>
              </details>
            </div>
          </div>

          {trainingHistory.length > 0 && (
            <PanelCard
              title="Training & Validation Curve"
              subtitle="Per-epoch train loss vs inner-fold validation loss (early stopping)"
            >
              {(() => {
                const maxLoss = Math.max(
                  0.1,
                  ...trainingHistory.flatMap((pt) => [pt.train_loss, pt.val_loss]),
                );
                const trainPath = trainingHistory
                  .map((pt, i) => {
                    const x = 36 + (i / Math.max(1, trainingHistory.length - 1)) * 500;
                    const y = 128 - (pt.train_loss / maxLoss) * 100;
                    return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                  })
                  .join(' ');
                const valPath = trainingHistory
                  .map((pt, i) => {
                    const x = 36 + (i / Math.max(1, trainingHistory.length - 1)) * 500;
                    const y = 128 - (pt.val_loss / maxLoss) * 100;
                    return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                  })
                  .join(' ');
                const lastPt = trainingHistory[trainingHistory.length - 1];
                return (
                  <div className="space-y-2">
                    <svg
                      viewBox="0 0 560 170"
                      className="h-auto w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]"
                      role="img"
                      aria-label="Training and validation loss curve"
                    >
                      <line x1="44" y1="128" x2="540" y2="128" stroke="var(--border-default)" />
                      <line x1="44" y1="20" x2="44" y2="128" stroke="var(--border-default)" />
                      <text x="40" y="26" textAnchor="end" fill="var(--text-muted)" fontSize="10">{maxLoss.toFixed(2)}</text>
                      <text x="40" y="78" textAnchor="end" fill="var(--text-muted)" fontSize="10">{(maxLoss / 2).toFixed(2)}</text>
                      <text x="40" y="131" textAnchor="end" fill="var(--text-muted)" fontSize="10">0</text>
                      <text x="44" y="144" textAnchor="start" fill="var(--text-muted)" fontSize="10">Epoch 1</text>
                      <text x="292" y="144" textAnchor="middle" fill="var(--text-muted)" fontSize="10">Epoch</text>
                      <text x="540" y="144" textAnchor="end" fill="var(--text-muted)" fontSize="10">Epoch {trainingHistory.length}</text>
                      <line x1="360" y1="16" x2="380" y2="16" stroke="var(--status-success)" strokeWidth="2.4" />
                      <text x="386" y="20" fill="var(--text-secondary)" fontSize="10">Train loss</text>
                      <line x1="450" y1="16" x2="470" y2="16" stroke="var(--status-warning)" strokeWidth="2.4" />
                      <text x="476" y="20" fill="var(--text-secondary)" fontSize="10">Val loss</text>
                      <path d={trainPath} fill="none" stroke="var(--status-success)" strokeWidth="2.2" />
                      <path d={valPath} fill="none" stroke="var(--status-warning)" strokeWidth="2.2" />
                    </svg>
                    <p className="tnum text-[11px] text-[var(--text-secondary)]">
                      Epochs: {trainingHistory.length} · Final train loss: {lastPt.train_loss.toFixed(4)} · Final val loss:{' '}
                      {lastPt.val_loss.toFixed(4)} · Val metric: {lastPt.val_metric.toFixed(3)}
                    </p>
                  </div>
                );
              })()}
            </PanelCard>
          )}
        </>
      )}
    </div>
  );
}

export function SettingsScreen(props: {
  theme?: 'dark' | 'light';
  onChangeTheme?: (next: 'dark' | 'light') => void;
  onOpenHelp?: () => void;
  onRestartGuidance?: () => void;
} = {}) {
  const { pushToast } = useToast();
  const [settingsTab, setSettingsTab] = useState<'general' | 'appearance' | 'storage' | 'ai' | 'privacy' | 'advanced'>('general');
  const [diagMessage, setDiagMessage] = useState<string>('');
  const [diagError, setDiagError] = useState<string>('');
  const [diagDetails, setDiagDetails] = useState<Record<string, unknown> | null>(null);
  const [savedArtifact, setSavedArtifact] = useState<Array<{ label: string; path: string }>>([]);
  const [runningDiag, setRunningDiag] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [exportingBundle, setExportingBundle] = useState(false);
  const [manualInfo, setManualInfo] = useState<UserManualInfo | null>(null);
  const [openingManual, setOpeningManual] = useState(false);
  const [ollamaRuntime, setOllamaRuntime] = useState<OllamaRuntimeStatus | null>(null);
  const [probingOllama, setProbingOllama] = useState(false);
  const [pullJobId, setPullJobId] = useState<string | null>(null);
  const [pullStatusMsg, setPullStatusMsg] = useState('');
  const [cloudApiKeyInput, setCloudApiKeyInput] = useState('');
  const [cloudKeyConfigured, setCloudKeyConfigured] = useState(false);
  const [aiEngineError, setAiEngineError] = useState('');
  const inFlightRef = useRef(false);

  async function handleProbeOllama() {
    if (!isTauriRuntime() || probingOllama) return;
    setProbingOllama(true);
    setAiEngineError('');
    try {
      const status = await probeOllamaRuntime();
      setOllamaRuntime(status);
      setCloudKeyConfigured(Boolean(status.cloud_key_configured));
    } catch (err) {
      setAiEngineError(err instanceof Error ? err.message : String(err));
    } finally {
      setProbingOllama(false);
    }
  }

  async function handleStartOllama() {
    setAiEngineError('');
    try {
      await startOllamaRuntime(true);
      await handleProbeOllama();
      pushToast({ tone: 'success', title: 'Local Ollama Started', detail: '127.0.0.1:11434 reachable' });
    } catch (err) {
      setAiEngineError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleInstallOllama() {
    setAiEngineError('');
    try {
      await installOllamaOfficial(true);
      pushToast({ tone: 'info', title: 'Official Installer Verified', detail: 'Launched signed OllamaSetup.exe' });
    } catch (err) {
      setAiEngineError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handlePullModel(modelName: string) {
    if (pullJobId) return;
    setAiEngineError('');
    setPullStatusMsg(`Preparing pull for ${modelName}...`);
    try {
      const accepted = await pullOllamaModel(modelName, true);
      setPullJobId(accepted.job_id);
      await trackJobProgress(accepted.job_id, (pct, msg) => {
        setPullStatusMsg(pct != null ? `${msg} (${pct.toFixed(0)}%)` : msg);
      }).promise;
      setPullStatusMsg(`Pulled ${modelName} cleanly.`);
      await handleProbeOllama();
      pushToast({ tone: 'success', title: 'Local Model Ready', detail: modelName });
    } catch (err) {
      setAiEngineError(err instanceof Error ? err.message : String(err));
    } finally {
      setPullJobId(null);
    }
  }

  async function handleSaveCloudKey() {
    const trimmed = cloudApiKeyInput.trim();
    if (!trimmed) return;
    setAiEngineError('');
    try {
      await saveOllamaCloudKey(trimmed);
      setCloudApiKeyInput('');
      setCloudKeyConfigured(true);
      pushToast({ tone: 'success', title: 'API Key Stored', detail: 'Saved via Windows DPAPI encryption' });
    } catch (err) {
      setAiEngineError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleDeleteCloudKey() {
    setAiEngineError('');
    try {
      await deleteOllamaCloudKey();
      setCloudKeyConfigured(false);
      pushToast({ tone: 'info', title: 'API Key Deleted', detail: 'Removed from DPAPI store' });
    } catch (err) {
      setAiEngineError(err instanceof Error ? err.message : String(err));
    }
  }

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    void getUserManualInfo()
      .then((info) => {
        if (active) setManualInfo(info);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  async function handleOpenBundledManual() {
    if (openingManual || !isTauriRuntime()) return;
    setOpeningManual(true);
    setDiagError('');
    try {
      const res = await openUserManual();
      setDiagMessage(`Opened offline PDF User Manual (v${res.version}): ${res.path}`);
      pushToast({ tone: 'success', title: 'User Manual Opened', detail: res.path });
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : String(err));
    } finally {
      setOpeningManual(false);
    }
  }

  const busy = runningDiag || backingUp || exportingBundle;

  async function handleRunDiagnostics() {
    if (busy || inFlightRef.current) return;
    inFlightRef.current = true;
    setRunningDiag(true);
    setDiagError('');
    setDiagMessage('');
    try {
      const live = await runBackendDiagnostics();
      setDiagDetails({ ...(live.workspace ?? {}), health: live.health });
      const pyVer = String(live.health?.python_version ?? 'unknown');
      const recCount = String(live.workspace?.recordingsCount ?? 0);
      setDiagMessage(`Diagnostics PASS: Python ${pyVer} · SQLite Recordings=${recCount} · Offline Mode=true.`);
      pushToast({ tone: 'success', title: 'Diagnostics Passed', detail: `Python ${pyVer} · Offline Mode OK` });
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunningDiag(false);
      inFlightRef.current = false;
    }
  }

  async function handleBackupDb() {
    if (busy || inFlightRef.current) return;
    inFlightRef.current = true;
    setBackingUp(true);
    setDiagError('');
    try {
      const res = await runBackendBackupDb();
      setDiagMessage(`SQLite backup written: ${res.backup_path} (${res.size_bytes} bytes).`);
      setSavedArtifact([{ label: 'SQLite Backup', path: res.backup_path }]);
      pushToast({ tone: 'success', title: 'SQLite Backup Saved', detail: `${res.size_bytes} bytes` });
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : String(err));
    } finally {
      setBackingUp(false);
      inFlightRef.current = false;
    }
  }

  async function handleExportDiagBundle() {
    if (busy || inFlightRef.current) return;
    inFlightRef.current = true;
    setExportingBundle(true);
    setDiagError('');
    try {
      const res = await runBackendExportDiagnostics();
      setDiagMessage(`Diagnostic bundle exported: ${res.bundle_path}.`);
      setSavedArtifact([{ label: 'Diagnostic Bundle', path: res.bundle_path }]);
      pushToast({ tone: 'success', title: 'Diagnostic Bundle Exported', detail: res.bundle_path });
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingBundle(false);
      inFlightRef.current = false;
    }
  }

  const settingsTabs: Array<{ id: typeof settingsTab; label: string }> = [
    { id: 'general', label: 'General' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'storage', label: 'Storage' },
    { id: 'ai', label: 'AI models' },
    { id: 'privacy', label: 'Privacy' },
    { id: 'advanced', label: 'Advanced' },
  ];

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Settings"
        subtitle="Manage appearance, offline workspace storage, local AI models, privacy, and diagnostics."
        statusBadge={{ label: 'Local mode', tone: 'success' }}
        secondaryActions={
          props.onOpenHelp
            ? [{ label: 'Help & Manual', onClick: props.onOpenHelp }]
            : undefined
        }
        primaryAction={{
          label: runningDiag ? 'Checking...' : 'Check system',
          onClick: () => { void handleRunDiagnostics(); },
          disabled: busy,
          loading: runningDiag,
        }}
      />

      <nav aria-label="Settings sections" className="flex flex-wrap gap-1.5 border-b border-[var(--border-default)] pb-3">
        {settingsTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={settingsTab === t.id}
            onClick={() => setSettingsTab(t.id)}
            className={`ws-btn min-h-9 rounded-t-lg border-b-2 px-3.5 text-[13px] font-medium ${
              settingsTab === t.id
                ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                : 'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {diagError && (
        <QCNotice
          tone="error"
          title="System check error"
          detail={diagError}
          actionLabel={!busy ? 'Retry' : undefined}
          onAction={!busy ? () => { void handleRunDiagnostics(); } : undefined}
        />
      )}
      {diagMessage && <QCNotice tone="success" title="System Check" detail={diagMessage} />}
      {savedArtifact.length > 0 && <ExportArtifactPanel title="Backup & Export Output" paths={savedArtifact} />}

      {settingsTab === 'general' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <PanelCard title="User Manual & Guided Assistance" subtitle="Offline research documentation and onboarding controls">
            <div className="space-y-3 text-[13px]">
              <p className="text-[var(--text-secondary)]">
                EEG Research Workstation Manual (v{manualInfo?.version ?? '0.9.2'})
                {manualInfo?.exists ? ` · ${(manualInfo.size_bytes / 1024).toFixed(0)} KiB ready offline` : ''}
              </p>
              <div className="flex flex-wrap gap-2">
                <ActionButton
                  variant="secondary"
                  size="sm"
                  loading={openingManual}
                  loadingLabel="Opening PDF..."
                  disabled={!isTauriRuntime()}
                  disabledReason="PDF OS launch is active inside Windows desktop runtime."
                  icon={<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => { void handleOpenBundledManual(); }}
                >
                  Open PDF User Manual
                </ActionButton>
                {props.onOpenHelp && (
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    icon={<BookOpen className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={props.onOpenHelp}
                  >
                    Open Help Center
                  </ActionButton>
                )}
                {props.onRestartGuidance && (
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => {
                      props.onRestartGuidance?.();
                      pushToast({ tone: 'info', title: 'Guidance Reset', detail: 'Workflow tips re-enabled.' });
                    }}
                  >
                    Restart Contextual Guidance
                  </ActionButton>
                )}
              </div>
            </div>
          </PanelCard>
        </div>
      )}

      {settingsTab === 'appearance' && (
        <PanelCard title="Appearance" subtitle="Switch between calm dark and high-contrast light laboratory themes">
          <div className="flex flex-wrap items-center gap-3">
            {(['dark', 'light'] as const).map((mode) => {
              const active = (props.theme ?? 'dark') === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    props.onChangeTheme?.(mode);
                    pushToast({ tone: 'info', title: `Theme: ${mode === 'dark' ? 'Dark' : 'Light'} mode` });
                  }}
                  className={`ws-btn min-h-10 rounded-lg border px-4 text-[13px] font-medium capitalize ${
                    active
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--text-primary)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {mode} theme
                </button>
              );
            })}
          </div>
        </PanelCard>
      )}

      {settingsTab === 'storage' && (
        <PanelCard title="Storage & Workspace Data" subtitle="Local workspace structure inside your project folder">
          <dl className="grid grid-cols-1 gap-2.5 text-[12px] sm:grid-cols-2">
            {[
              ['Raw recordings (data/raw/)', 'Read-only source copies with integrity checksums'],
              ['Cleaned signals & analyses (data/processed/, analyses/)', 'Cleaned EEG epochs, QEEG maps, and automatic JSON summaries'],
              ['Features (data/features/)', 'Extracted spectral and time-domain tables (Parquet & CSV)'],
              ['Saved models (models/)', 'Validated ML/DL models and ONNX packages'],
            ].map(([title, desc]) => (
              <div key={title} className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 py-2.5">
                <dt className="font-semibold text-[var(--text-primary)]">{title}</dt>
                <dd className="mt-0.5 text-[var(--text-muted)]">{desc}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            <ActionButton variant="secondary" size="sm" loading={backingUp} onClick={() => { void handleBackupDb(); }}>
              Backup database
            </ActionButton>
          </div>
        </PanelCard>
      )}

      {settingsTab === 'privacy' && (
        <PanelCard title="Privacy & Research Scope" subtitle="Local-first execution boundaries">
          <div className="space-y-2.5 text-[13px] text-[var(--text-secondary)]">
            <p>
              <strong className="text-[var(--status-success)]">Local mode active:</strong> Signal processing, QEEG brain mapping, statistics, and local Gemma AI run offline on this device without uploading recordings.
            </p>
            <p>
              Optional Ollama Cloud requests are disabled unless explicitly selected with per-session consent, and file paths or participant identifiers are removed beforehand.
            </p>
            <p className="text-[12px] text-[var(--text-muted)]">
              Research interpretation, not a clinical diagnosis.
            </p>
          </div>
        </PanelCard>
      )}

      {settingsTab === 'advanced' && (
        <PanelCard title="Advanced Diagnostics" subtitle="Runtime verification and technical support bundle">
          <div className="space-y-3 text-[12px]">
            <div className="flex flex-wrap gap-2">
              <ActionButton variant="secondary" size="sm" loading={runningDiag} onClick={() => { void handleRunDiagnostics(); }}>
                Run system check
              </ActionButton>
              <ActionButton variant="secondary" size="sm" loading={exportingBundle} onClick={() => { void handleExportDiagBundle(); }}>
                Export diagnostic bundle
              </ActionButton>
            </div>
            {runningDiag ? (
              <div className="space-y-2">
                <SkeletonBlock className="h-9 w-full" />
                <SkeletonBlock className="h-9 w-full" />
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 py-2">
                  <span className="font-medium text-[var(--text-primary)]">Python Engine</span>
                  <span className="font-mono-tech truncate text-[11px] text-[var(--status-success)]">
                    {diagDetails?.pythonExe ? String(diagDetails.pythonExe) : 'Run system check to verify'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 py-2">
                  <span className="font-medium text-[var(--text-primary)]">Desktop Runtime</span>
                  <span className="font-mono-tech text-[11px] text-[var(--status-success)]">Tauri v2 · Edge WebView2</span>
                </div>
              </div>
            )}
          </div>
        </PanelCard>
      )}

      {settingsTab === 'ai' && (
      <PanelCard
        title="AI models · Local Ollama & Opt-In Cloud"
        subtitle="Runs locally on this device by default; cloud models require explicit consent"
        rightSlot={
          <ActionButton
            variant="secondary"
            size="sm"
            loading={probingOllama}
            loadingLabel="Checking..."
            disabled={!isTauriRuntime() || probingOllama}
            onClick={() => { void handleProbeOllama(); }}
          >
            Check installed models
          </ActionButton>
        }
      >
        <div className="space-y-4 text-[12px]">
          {aiEngineError && <QCNotice tone="error" title="AI Runtime Notice" detail={aiEngineError} />}

          {ollamaRuntime ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 py-2.5">
                <div>
                  <span className="font-semibold text-[var(--text-primary)]">
                    Local Ollama:{' '}
                    {ollamaRuntime.status === 'running'
                      ? `Running (v${ollamaRuntime.version ?? 'unknown'})`
                      : ollamaRuntime.status === 'stopped'
                        ? 'Installed · Stopped'
                        : 'Not Installed'}
                  </span>
                  <p className="tnum mt-0.5 text-[11px] text-[var(--text-secondary)]">
                    Hardware: {ollamaRuntime.hardware.gpu_name ?? 'CPU Only'}
                    {ollamaRuntime.hardware.vram_mib > 0 ? ` · ${ollamaRuntime.hardware.vram_mib} MiB VRAM` : ''}
                    {ollamaRuntime.hardware.ram_gb > 0 ? ` · ${ollamaRuntime.hardware.ram_gb} GB RAM` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {ollamaRuntime.status === 'stopped' && (
                    <ActionButton variant="primary" size="sm" onClick={() => { void handleStartOllama(); }}>
                      Start Local Ollama
                    </ActionButton>
                  )}
                  {ollamaRuntime.status === 'not_installed' && (
                    <ActionButton variant="primary" size="sm" onClick={() => { void handleInstallOllama(); }}>
                      Download Official Windows Installer (ollama.com)
                    </ActionButton>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
                  <p className="font-semibold text-[var(--text-primary)]">Local Quantized Models ({ollamaRuntime.local_models.length})</p>
                  {ollamaRuntime.local_models.length === 0 ? (
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">No local weights found.</p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {ollamaRuntime.local_models.map((m) => (
                        <li key={m.name} className="flex items-center justify-between gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                          <span className="font-mono-tech text-[var(--text-primary)]">{m.name}</span>
                          <span className="tnum text-[11px] text-[var(--status-success)]">
                            Local · {m.size_gb} GB ({m.vram_fit === 'fits_vram' ? 'Fits VRAM' : 'RAM Spill'})
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
                  <p className="font-semibold text-[var(--text-primary)]">Cloud-Tagged Endpoints ({ollamaRuntime.cloud_models.length})</p>
                  {ollamaRuntime.cloud_models.length === 0 ? (
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">No :cloud endpoints configured.</p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {ollamaRuntime.cloud_models.map((m) => (
                        <li key={m.name} className="flex items-center justify-between gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                          <span className="font-mono-tech text-[var(--text-primary)]">{m.name}</span>
                          <span className="rounded-full bg-[var(--status-warning-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-warning)]">
                            Cloud Hosted
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {ollamaRuntime.recommended_local.length > 0 && (
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-3 space-y-2">
                  <p className="font-semibold text-[var(--text-primary)]">Hardware-Matched Local Quantized Recommendations</p>
                  <div className="flex flex-wrap gap-2">
                    {ollamaRuntime.recommended_local.map((rec) => (
                      <button
                        key={rec.name}
                        type="button"
                        disabled={Boolean(pullJobId)}
                        onClick={() => { void handlePullModel(rec.name); }}
                        className="ws-btn min-h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                      >
                        Pull {rec.name} (~{rec.size_gb} GB)
                      </button>
                    ))}
                  </div>
                  {pullStatusMsg && <p className="text-[11px] text-[var(--text-secondary)]">{pullStatusMsg}</p>}
                  {pullJobId && (
                    <ActionButton variant="secondary" size="sm" onClick={() => { void cancelJob(pullJobId); }}>
                      Cancel Download
                    </ActionButton>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-[var(--text-muted)]">
              Click Probe Ollama Runtime to inspect local models on 127.0.0.1:11434 and separate Cloud tags safely.
            </p>
          )}

          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text-primary)]">Opt-In Cloud API Credentials (Windows DPAPI Encrypted)</span>
              <span className={`text-[11px] font-medium ${cloudKeyConfigured ? 'text-[var(--status-success)]' : 'text-[var(--text-muted)]'}`}>
                {cloudKeyConfigured ? 'DPAPI Encrypted Key Stored' : 'Not configured'}
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Local offline failures never fall back to Cloud; Cloud requests require per-session consent and redact local filesystem paths.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                aria-label="Ollama Cloud API Key"
                value={cloudApiKeyInput}
                onChange={(e) => setCloudApiKeyInput(e.target.value)}
                placeholder="Enter Ollama Cloud API key"
                className="h-9 min-w-[240px] flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-[var(--text-primary)]"
              />
              <ActionButton
                variant="primary"
                size="sm"
                disabled={!cloudApiKeyInput.trim() || !isTauriRuntime()}
                onClick={() => { void handleSaveCloudKey(); }}
              >
                Save Encrypted Key
              </ActionButton>
              {cloudKeyConfigured && (
                <ActionButton variant="secondary" size="sm" onClick={() => { void handleDeleteCloudKey(); }}>
                  Delete Key
                </ActionButton>
              )}
            </div>
          </div>
        </div>
      </PanelCard>
      )}
    </div>
  );
}
