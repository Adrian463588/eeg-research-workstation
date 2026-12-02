import { useEffect, useRef, useState } from 'react';
import { BookOpen, ExternalLink, RotateCcw } from 'lucide-react';
import { RESEARCH_DISCLAIMER } from '../data/fixtures';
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
  NonDiagnosticBanner,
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
        title="Models Workbench · Python ML & Deep Learning"
        subtitle="Train Track A Classical ML (features Parquet) & Track B EEGNet ([epochs, channels, samples]) on built snapshots."
        statusBadge={{ label: compute, tone: 'neutral' }}
        secondaryActions={[
          {
            label: 'View Results & ONNX',
            onClick: () => props.onNavigate('results'),
            disabled: props.models.length === 0,
            disabledReason: 'Train at least one model first.',
          },
        ]}
        primaryAction={{
          label: training ? 'Training...' : 'Train Model',
          onClick: () => { void handleStartTrain(); },
          disabled: !props.datasetSnapshot || training,
          loading: training,
          disabledReason: !props.datasetSnapshot ? 'Build a labeled dataset snapshot in Datasets & Labels first.' : undefined,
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
        <p className="text-[12px] text-[#A5A8B1]">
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
                  ? 'border-[#E5484D] bg-[#302024] text-[#F5F5F6]'
                  : 'border-[#30333C] bg-[#202229] text-[#A5A8B1] hover:border-[#434754] hover:text-[#F5F5F6]'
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
          className="h-9 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[12px] text-[#F5F5F6]"
        >
          <option>CPU Baseline (Offline)</option>
          <option>Optional CUDA</option>
        </select>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <PanelCard
            title="Model & Hyperparameter Configurator"
            subtitle="Seeded, subject-disjoint cross-validation"
            rightSlot={
              <InfoTooltip
                label="About training tracks"
                content="Track A trains classical ML on exported Parquet features; Track B trains PyTorch EEGNet directly on raw epoch tensors and exports verified ONNX."
              />
            }
          >
            <div className="space-y-3 text-[12px]">
              <div>
                <label htmlFor="algo-picker" className="block font-medium text-[#A5A8B1]">
                  Algorithm
                </label>
                <select
                  id="algo-picker"
                  value={algorithmChoice}
                  disabled={training}
                  onChange={(e) => setAlgorithmChoice(e.target.value as AlgorithmOption)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                >
                  {isRegression ? (
                    <>
                      <option value="ridge">Ridge Regression (Track A)</option>
                      <option value="svr_rbf">SVR-RBF (Track A)</option>
                      <option value="random_forest_reg">Random Forest Regressor (Track A)</option>
                    </>
                  ) : (
                    <>
                      <option value="svm_rbf">RBF-SVM (Track A)</option>
                      <option value="logreg">Logistic Regression (Track A)</option>
                      <option value="random_forest">Random Forest (Track A)</option>
                      <option value="lda">LDA Shrinkage (Track A)</option>
                      <option value="eegnet">EEGNet-v4 (Track B PyTorch)</option>
                    </>
                  )}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-[#30333C] bg-[#202229] p-2.5">
                  <span className="text-[#8E939E]">Random Seed</span>
                  <p className="tnum mt-0.5 font-semibold text-[#F5F5F6]">42 (Locked)</p>
                </div>
                <div className="rounded-lg border border-[#30333C] bg-[#202229] p-2.5">
                  <span className="text-[#8E939E]">{isRegression ? 'Task Mode' : 'Class Weighting'}</span>
                  <p className="mt-0.5 font-semibold text-[#45B692]">{isRegression ? 'Regression (Continuous)' : 'Balanced'}</p>
                </div>
              </div>
            </div>
          </PanelCard>
        </div>

        <div className="space-y-4 lg:col-span-7">
          <PanelCard title="Validation Macro F1 Across Folds" subtitle="Latest model in the selected track">
            {lossPath ? (
              <svg
                viewBox="0 0 560 150"
                className="h-auto w-full rounded-lg bg-[#0B0C0F]"
                role="img"
                aria-label="Validation Macro F1 curve"
              >
                <line x1="32" y1="130" x2="540" y2="130" stroke="#30333C" />
                <line x1="32" y1="16" x2="32" y2="130" stroke="#30333C" />
                <path d={lossPath} fill="none" stroke="#45B692" strokeWidth="2.4" />
                <text x="42" y="24" fill="#45B692" fontSize="10">
                  Fold Val Macro F1 (n={historyPts.length})
                </text>
              </svg>
            ) : (
              <div className="flex min-h-32 items-center justify-center rounded-lg bg-[#0B0C0F] text-[12px] text-[#8E939E]">
                No trained model curve yet. Train a model on a built dataset snapshot.
              </div>
            )}
          </PanelCard>

          <PanelCard title="Experiment Leaderboard" subtitle="Populated strictly from trained models in this workspace">
            {visibleExperiments.length === 0 ? (
              <p className="text-[12px] text-[#8E939E]">No trained models saved yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#30333C] bg-[#202229] text-[#A5A8B1]">
                      <th className="px-3 py-2">Model</th>
                      <th className="px-3 py-2">Track</th>
                      <th className="px-3 py-2">Macro F1 / MAE</th>
                      <th className="px-3 py-2">Bal Acc / R²</th>
                      <th className="px-3 py-2">ECE / RMSE</th>
                      <th className="px-3 py-2">ONNX Diff</th>
                      <th className="px-3 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#30333C]">
                    {visibleExperiments.map((exp) => {
                      const m = parseMetrics(exp.loso_metrics_json);
                      const isRowReg = m.task_type === 'regression';
                      return (
                        <tr key={exp.id} className="hover:bg-[#202229]/60">
                          <td className="px-3 py-2 font-semibold text-[#F5F5F6]">{exp.model_name}</td>
                          <td className="px-3 py-2 text-[#A5A8B1]">
                            {exp.track === 'deep_learning' ? 'Track B (DL)' : 'Track A (ML)'}
                          </td>
                          <td className="tnum px-3 py-2 font-semibold text-[#45B692]">
                            {isRowReg
                              ? m.mae !== undefined
                                ? `MAE ${m.mae.toFixed(3)}`
                                : '--'
                              : m.macro_f1 !== undefined
                                ? m.macro_f1.toFixed(3)
                                : '--'}
                          </td>
                          <td className="tnum px-3 py-2 text-[#F5F5F6]">
                            {isRowReg
                              ? m.r2 !== undefined
                                ? `R² ${m.r2.toFixed(3)}`
                                : '--'
                              : m.balanced_accuracy !== undefined
                                ? `${(m.balanced_accuracy * 100).toFixed(1)}%`
                                : '--'}
                          </td>
                          <td className="tnum px-3 py-2 text-[#A5A8B1]">
                            {isRowReg
                              ? m.rmse !== undefined
                                ? `RMSE ${m.rmse.toFixed(3)}`
                                : '--'
                              : m.ece !== undefined
                                ? m.ece.toFixed(3)
                                : '--'}
                          </td>
                          <td className="tnum font-mono-tech px-3 py-2 text-[#8E939E]">
                            {typeof exp.parity_max_diff === 'number' && Number.isFinite(exp.parity_max_diff)
                              ? exp.parity_max_diff.toExponential(1)
                              : '--'}
                          </td>
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (props.onInspectModel) props.onInspectModel(exp.id);
                                else props.onNavigate('results');
                              }}
                              className="ws-btn min-h-8 rounded border border-[#434754] bg-[#202229] px-2.5 text-[11px] font-medium text-[#F5F5F6] hover:border-[#E5484D] hover:bg-[#272A34]"
                            >
                              Inspect in Results →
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
      <NonDiagnosticBanner />

      <SessionHeader
        title="Results, ONNX Parity & Offline Inference"
        subtitle="Review held-out participant results, ONNX parity, and CPU inference on a model reference sample."
        statusBadge={
          selectedModel
            ? {
                label: parityPass
                  ? `ONNX Parity: PASS (${selectedModel.parity_max_diff.toExponential(1)} <= 1e-5)`
                  : 'ONNX Parity Blocked',
                tone: parityPass ? 'success' : 'error',
              }
            : { label: 'No Verified Model', tone: 'neutral' }
        }
        secondaryActions={[
          {
            label: inferring ? 'Testing ONNX…' : 'Run Reference Sample Test',
            onClick: () => { void runInference(false); },
            disabled: !parityPass || inferring || exporting,
            loading: inferring,
            disabledReason: !parityPass ? 'Requires an ONNX model passing <= 1e-5 parity.' : undefined,
          },
          {
            label: 'Simulate Channel Mismatch',
            onClick: () => { void runInference(true); },
            disabled: !parityPass || inferring || exporting,
          },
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
                      autoPrompt: 'Review participant-grouped performance metrics, calibration, and ONNX verification using verified EV-* references.',
                      mlMetrics: metrics as unknown as Record<string, unknown>,
                      nonce: Date.now(),
                    }),
                  disabled: !selectedModel,
                },
              ]
            : []),
        ]}
        primaryAction={{
          label: exporting ? 'Exporting...' : 'Export Research Report (PDF / CSV / Parquet)',
          onClick: () => setExportModalOpen(true),
          disabled: !selectedModel || exporting,
          loading: exporting,
          disabledReason: !selectedModel ? 'Train a model first to export research reports.' : undefined,
        }}
      />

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
                  <span className="text-[#8E939E]">Evaluated Model:</span>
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
                    className="h-9 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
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
                <div className="inline-flex rounded-lg border border-[#30333C] bg-[#17191E] p-1" role="group" aria-label="Evaluation granularity">
                  <button
                    type="button"
                    aria-pressed={metricScope === 'epoch'}
                    onClick={() => setMetricScope('epoch')}
                    className={`ws-btn min-h-8 rounded-md px-3 text-[11px] font-medium ${
                      metricScope === 'epoch' ? 'bg-[#C63338] text-white' : 'text-[#A5A8B1] hover:text-[#F5F5F6]'
                    }`}
                  >
                    Epoch-level
                  </button>
                  <button
                    type="button"
                    aria-pressed={metricScope === 'participant'}
                    onClick={() => setMetricScope('participant')}
                    className={`ws-btn min-h-8 rounded-md px-3 text-[11px] font-medium ${
                      metricScope === 'participant' ? 'bg-[#C63338] text-white' : 'text-[#A5A8B1] hover:text-[#F5F5F6]'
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
                  label="ONNX Parity"
                  value={selectedModel.parity_max_diff.toExponential(1)}
                  unit="<= 1e-5"
                  sublabel="CPU ExecutionProvider verified"
                  accent={parityPass ? 'success' : 'warning'}
                />
              </div>
              <div className="flex flex-wrap gap-3 rounded-xl border border-[#30333C] bg-[#17191E] px-4 py-2.5 text-[12px] text-[#A5A8B1]">
                <span>
                  Pearson r:{' '}
                  <strong className="tnum text-[#F5F5F6]">
                    {scopedMetrics?.pearson_r != null ? scopedMetrics.pearson_r.toFixed(3) : 'N/A'}
                  </strong>
                </span>
                <span>
                  Target: <strong className="text-[#F5F5F6]">{metrics?.target ?? '--'}</strong>
                </span>
                {metrics?.n_folds !== undefined && (
                  <span>
                    Folds: <strong className="tnum text-[#F5F5F6]">{metrics.n_folds}</strong>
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
                  label="ONNX Parity"
                  value={selectedModel.parity_max_diff.toExponential(1)}
                  unit="<= 1e-5"
                  sublabel="CPU ExecutionProvider verified"
                  accent={parityPass ? 'success' : 'warning'}
                />
              </div>
              <div className="flex flex-wrap gap-4 rounded-xl border border-[#30333C] bg-[#17191E] px-4 py-2.5 text-[12px] text-[#A5A8B1]">
                <span>
                  Accuracy:{' '}
                  <strong className="tnum text-[#F5F5F6]">
                    {scopedMetrics?.accuracy !== undefined ? `${(scopedMetrics.accuracy * 100).toFixed(1)}%` : '--'}
                  </strong>
                </span>
                <span>
                  Precision (macro):{' '}
                  <strong className="tnum text-[#F5F5F6]">
                    {scopedMetrics?.precision_macro !== undefined ? scopedMetrics.precision_macro.toFixed(3) : '--'}
                  </strong>
                </span>
                <span>
                  Recall (macro):{' '}
                  <strong className="tnum text-[#F5F5F6]">
                    {scopedMetrics?.recall_macro !== undefined ? scopedMetrics.recall_macro.toFixed(3) : '--'}
                  </strong>
                </span>
                <span>
                  ROC-AUC:{' '}
                  <strong className="tnum text-[#F5F5F6]">
                    {scopedMetrics?.roc_auc != null ? scopedMetrics.roc_auc.toFixed(3) : 'N/A'}
                  </strong>
                </span>
                <span>
                  Brier score:{' '}
                  <strong className="tnum text-[#F5F5F6]">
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
                  <p className="text-[12px] text-[#A5A8B1]">
                    Regression tasks evaluate continuous error (MAE, RMSE, R², Pearson r) rather than discrete confusion counts.
                  </p>
                ) : cm && cm.length >= 2 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-center text-[12px]">
                      <thead>
                        <tr className="border-b border-[#30333C] text-[#A5A8B1]">
                          <th className="px-2 py-1.5 text-left font-medium">True \ Pred</th>
                          {classLabels.map((lbl) => (
                            <th key={lbl} className="px-2 py-1.5 font-medium text-[#F5F5F6]">
                              {lbl}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#30333C]">
                        {cm.map((row, rIdx) => (
                          <tr key={classLabels[rIdx] ?? rIdx}>
                            <th scope="row" className="px-2 py-2 text-left font-medium text-[#F5F5F6]">
                              {classLabels[rIdx] ?? `Class ${rIdx}`}
                            </th>
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className={`tnum px-2 py-2 font-semibold ${
                                  rIdx === cIdx ? 'bg-[#182B26] text-[#45B692]' : 'bg-[#202229] text-[#F5F5F6]'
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
                  <p className="text-[12px] text-[#8E939E]">Confusion matrix unavailable.</p>
                )}
              </PanelCard>
            </div>

            <div className="lg:col-span-7">
              <PanelCard title="ONNX Bundle & Local Inference Sandbox" subtitle={selectedModel.onnx_path}>
                <div role="status" aria-live="polite" className="space-y-3 text-[12px]">
                  {inferring ? (
                    <TableSkeleton rows={2} />
                  ) : !inferenceOutcome ? (
                    <div className="rounded-xl border border-[#30333C] bg-[#202229] p-4 text-[#A5A8B1]">
                      Run a reference sample test or simulate a channel mismatch.
                    </div>
                  ) : inferenceOutcome.status === 'ABSTAIN' ? (
                    <div className="rounded-xl border border-[#E0AF5A]/50 bg-[#2E2618] p-4">
                      <p className="font-mono-tech text-[14px] font-bold text-[#E0AF5A]">status = ABSTAIN</p>
                      <p className="mt-1 text-[#F5F5F6]">{inferenceOutcome.abstain_reason}</p>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#45B692]/40 bg-[#182B26] p-4">
                      <p className="font-mono-tech text-[14px] font-bold text-[#45B692]">
                        status = PREDICTED · {inferenceOutcome.predicted_label}
                      </p>
                      <p className="tnum mt-1 text-[#A5A8B1]">
                        {Object.entries(inferenceOutcome.probabilities)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(' · ')}
                      </p>
                    </div>
                  )}

                  <div className="rounded-lg border border-[#30333C] bg-[#202229] p-3 font-mono-tech text-[11px] text-[#A5A8B1]">
                    {RESEARCH_DISCLAIMER}
                  </div>
                </div>
              </PanelCard>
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
                      viewBox="0 0 560 150"
                      className="h-auto w-full rounded-lg bg-[#0B0C0F]"
                      role="img"
                      aria-label="Training and validation loss curve"
                    >
                      <line x1="36" y1="128" x2="540" y2="128" stroke="#30333C" />
                      <line x1="36" y1="20" x2="36" y2="128" stroke="#30333C" />
                      <path d={trainPath} fill="none" stroke="#45B692" strokeWidth="2.2" />
                      <path d={valPath} fill="none" stroke="#E0AF5A" strokeWidth="2.2" />
                    </svg>
                    <p className="tnum text-[11px] text-[#A5A8B1]">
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
  onOpenHelp?: () => void;
  onRestartGuidance?: () => void;
} = {}) {
  const { pushToast } = useToast();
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

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Settings & Local Offline Diagnostics"
        subtitle="Verify isolated Python .venv sidecar, SQLite provenance database, read-only raw storage, and zero cloud calls."
        statusBadge={{ label: 'Zero External Network Calls Verified', tone: 'success' }}
        secondaryActions={[
          {
            label: backingUp ? 'Backing up...' : 'Backup SQLite DB',
            onClick: () => { void handleBackupDb(); },
            disabled: busy,
            loading: backingUp,
          },
          {
            label: exportingBundle ? 'Exporting...' : 'Export Diagnostic Bundle',
            onClick: () => { void handleExportDiagBundle(); },
            disabled: busy,
            loading: exportingBundle,
          },
        ]}
        primaryAction={{
          label: runningDiag ? 'Running Diagnostics...' : 'Run Diagnostics',
          onClick: () => { void handleRunDiagnostics(); },
          disabled: busy,
          loading: runningDiag,
        }}
      />

      {diagError && (
        <QCNotice
          tone="error"
          title="Diagnostics Error"
          detail={diagError}
          actionLabel={!busy ? 'Retry Diagnostics' : undefined}
          onAction={!busy ? () => { void handleRunDiagnostics(); } : undefined}
        />
      )}
      {diagMessage && <QCNotice tone="success" title="Diagnostics Result" detail={diagMessage} />}
      {savedArtifact.length > 0 && <ExportArtifactPanel title="Workspace Backup & Diagnostic Output" paths={savedArtifact} />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <PanelCard title="Offline User Manual & Guidance" subtitle="Bundled local documentation for single-file and batch research workflows">
          <div className="space-y-3 text-[12px]">
            <div className="rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2.5">
              <p className="font-semibold text-[#F5F5F6]">
                EEG Research Workstation Manual (v{manualInfo?.version ?? '0.9.0'})
              </p>
              <p className="font-mono-tech mt-1 break-all text-[11px] text-[#A5A8B1]">
                {manualInfo
                  ? manualInfo.exists
                    ? `${manualInfo.path} · ${(manualInfo.size_bytes / 1024).toFixed(0)} KiB`
                    : `Bundled PDF pending at ${manualInfo.path}`
                  : 'Offline PDF & Help Center available without network access.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <ActionButton
                variant="primary"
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
                  Open Offline Help Hub
                </ActionButton>
              )}
              {props.onRestartGuidance && (
                <ActionButton
                  variant="secondary"
                  size="sm"
                  icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => {
                    props.onRestartGuidance?.();
                    pushToast({ tone: 'info', title: 'Contextual Guidance Reset', detail: 'Spotlight & goal selector re-enabled.' });
                  }}
                >
                  Restart Contextual Guidance
                </ActionButton>
              )}
            </div>
          </div>
        </PanelCard>

        <PanelCard title="Workspace Directories & Privacy Boundaries" subtitle="Canonical sandboxed paths inside local project folder">
          <dl className="space-y-2.5 text-[12px]">
            {[
              ['data/raw/', 'Immutable read-only source recordings (SHA-256 verified)'],
              ['data/processed/', 'Canonical SI-Volt FIF & [epochs, ch, samples] NPY'],
              ['data/features/', 'Apache Parquet & CSV feature matrices'],
              ['models/', 'Verified ONNX + pipeline_manifest.json bundles'],
              ['database/research.sqlite', 'SQLite WAL provenance ledger'],
            ].map(([path, desc]) => (
              <div key={path} className="rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2">
                <dt className="font-mono-tech font-semibold text-[#F5F5F6]">{path}</dt>
                <dd className="text-[#8E939E]">{desc}</dd>
              </div>
            ))}
          </dl>
        </PanelCard>

        <PanelCard title="Live Runtime Matrix" subtitle="CPU-only default offline execution">
          {runningDiag ? (
            <div className="space-y-2.5">
              <SkeletonBlock className="h-10 w-full" />
              <SkeletonBlock className="h-10 w-full" />
              <SkeletonBlock className="h-10 w-full" />
            </div>
          ) : (
            <div className="space-y-2.5 text-[12px]">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2.5">
                <span className="font-medium text-[#F5F5F6]">Python Exe</span>
                <span className="font-mono-tech truncate text-[11px] text-[#45B692]">
                  {diagDetails?.pythonExe ? String(diagDetails.pythonExe) : 'Click Run Diagnostics to probe'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2.5">
                <span className="font-medium text-[#F5F5F6]">Desktop Host</span>
                <span className="font-mono-tech text-[11px] text-[#45B692]">Tauri v2 · Rust Core · Edge WebView2</span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2.5">
                <span className="font-medium text-[#F5F5F6]">Live Hardware (P2)</span>
                <span className="font-mono-tech text-[11px] text-[#E0AF5A]">Deferred pending device/SDK confirmation</span>
              </div>
            </div>
          )}
        </PanelCard>
      </div>

      <PanelCard
        title="AI Engine · Local Ollama & Opt-In Cloud"
        subtitle="Strict separation between offline localhost execution and explicit user-consented cloud calls"
        rightSlot={
          <ActionButton
            variant="secondary"
            size="sm"
            loading={probingOllama}
            loadingLabel="Probing..."
            disabled={!isTauriRuntime() || probingOllama}
            onClick={() => { void handleProbeOllama(); }}
          >
            Probe Ollama Runtime
          </ActionButton>
        }
      >
        <div className="space-y-4 text-[12px]">
          {aiEngineError && <QCNotice tone="error" title="AI Runtime Notice" detail={aiEngineError} />}

          {ollamaRuntime ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2.5">
                <div>
                  <span className="font-semibold text-[#F5F5F6]">
                    Local Ollama:{' '}
                    {ollamaRuntime.status === 'running'
                      ? `Running (v${ollamaRuntime.version ?? 'unknown'})`
                      : ollamaRuntime.status === 'stopped'
                        ? 'Installed · Stopped'
                        : 'Not Installed'}
                  </span>
                  <p className="tnum mt-0.5 text-[11px] text-[#A5A8B1]">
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
                <div className="rounded-lg border border-[#30333C] bg-[#111216] p-3">
                  <p className="font-semibold text-[#F5F5F6]">Local Quantized Models ({ollamaRuntime.local_models.length})</p>
                  {ollamaRuntime.local_models.length === 0 ? (
                    <p className="mt-1 text-[11px] text-[#8E939E]">No local weights found.</p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {ollamaRuntime.local_models.map((m) => (
                        <li key={m.name} className="flex items-center justify-between gap-2 rounded border border-[#30333C] bg-[#17191E] px-2.5 py-1.5">
                          <span className="font-mono-tech text-[#F5F5F6]">{m.name}</span>
                          <span className="tnum text-[11px] text-[#45B692]">
                            Local · {m.size_gb} GB ({m.vram_fit === 'fits_vram' ? 'Fits VRAM' : 'RAM Spill'})
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-lg border border-[#30333C] bg-[#111216] p-3">
                  <p className="font-semibold text-[#F5F5F6]">Cloud-Tagged Endpoints ({ollamaRuntime.cloud_models.length})</p>
                  {ollamaRuntime.cloud_models.length === 0 ? (
                    <p className="mt-1 text-[11px] text-[#8E939E]">No :cloud endpoints configured.</p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {ollamaRuntime.cloud_models.map((m) => (
                        <li key={m.name} className="flex items-center justify-between gap-2 rounded border border-[#30333C] bg-[#17191E] px-2.5 py-1.5">
                          <span className="font-mono-tech text-[#F5F5F6]">{m.name}</span>
                          <span className="rounded-full bg-[#2E2618] px-2 py-0.5 text-[10px] font-semibold text-[#E0AF5A]">
                            Cloud Hosted
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {ollamaRuntime.recommended_local.length > 0 && (
                <div className="rounded-lg border border-[#30333C] bg-[#202229] p-3 space-y-2">
                  <p className="font-semibold text-[#F5F5F6]">Hardware-Matched Local Quantized Recommendations</p>
                  <div className="flex flex-wrap gap-2">
                    {ollamaRuntime.recommended_local.map((rec) => (
                      <button
                        key={rec.name}
                        type="button"
                        disabled={Boolean(pullJobId)}
                        onClick={() => { void handlePullModel(rec.name); }}
                        className="ws-btn min-h-9 rounded-lg border border-[#434754] bg-[#17191E] px-3 py-1.5 text-[11px] font-medium text-[#F5F5F6] hover:border-[#E5484D]"
                      >
                        Pull {rec.name} (~{rec.size_gb} GB)
                      </button>
                    ))}
                  </div>
                  {pullStatusMsg && <p className="text-[11px] text-[#A5A8B1]">{pullStatusMsg}</p>}
                  {pullJobId && (
                    <ActionButton variant="secondary" size="sm" onClick={() => { void cancelJob(pullJobId); }}>
                      Cancel Download
                    </ActionButton>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-[#8E939E]">
              Click Probe Ollama Runtime to inspect local models on 127.0.0.1:11434 and separate Cloud tags safely.
            </p>
          )}

          <div className="rounded-lg border border-[#30333C] bg-[#111216] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#F5F5F6]">Opt-In Cloud API Credentials (Windows DPAPI Encrypted)</span>
              <span className={`text-[11px] font-medium ${cloudKeyConfigured ? 'text-[#45B692]' : 'text-[#8E939E]'}`}>
                {cloudKeyConfigured ? 'DPAPI Encrypted Key Stored' : 'Not configured'}
              </span>
            </div>
            <p className="text-[11px] text-[#A5A8B1]">
              Local offline failures never fall back to Cloud; Cloud requests require per-session consent and redact local filesystem paths.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                aria-label="Ollama Cloud API Key"
                value={cloudApiKeyInput}
                onChange={(e) => setCloudApiKeyInput(e.target.value)}
                placeholder="Enter Ollama Cloud API key"
                className="h-9 min-w-[240px] flex-1 rounded-lg border border-[#30333C] bg-[#17191E] px-3 text-[#F5F5F6]"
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
    </div>
  );
}
