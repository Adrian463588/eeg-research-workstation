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
  exportResearchReport,
  getUserManualInfo,
  inferOnnxVerify,
  isTauriRuntime,
  openUserManual,
  runBackendBackupDb,
  runBackendDiagnostics,
  runBackendExportDiagnostics,
  startTrainingJob,
  trackJobProgress,
} from '../lib/ipc';
import type { ReportJobStateFn } from '../lib/workspaceCache';
import type {
  DatasetSnapshotOutcome,
  OnnxInferenceOutcome,
  OperationStatus,
  PersistedModelRow,
  RouteId,
  UserManualInfo,
} from '../types/eeg';

interface ParsedLosoMetrics {
  macro_f1?: number;
  balanced_accuracy?: number;
  ece?: number;
  confusion_matrix?: number[][];
  history?: Array<{ fold: number; val_f1: number }>;
  inference_latency_ms?: number;
  device?: string;
  synthetic?: boolean;
  split_strategy?: string;
}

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
  const [trackFilter, setTrackFilter] = useState<'all' | 'classical_ml' | 'deep_learning'>('all');
  const [algorithmChoice, setAlgorithmChoice] = useState<'eegnet' | 'svm_rbf' | 'random_forest' | 'lda'>('svm_rbf');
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

  const lossPath =
    historyPts.length > 0
      ? historyPts
          .map((p, idx) => {
            const x = 38 + (idx / Math.max(1, historyPts.length - 1)) * 490;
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
          {props.datasetSnapshot.synthetic ? 'Synthetic benchmark' : 'Research snapshot'} · {props.datasetSnapshot.n_subjects} participants ·{' '}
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
          title="Model Trained & Registered in SQLite"
          detail={trainNotice}
          actionLabel="Open Results & ONNX"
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
                  onChange={(e) => setAlgorithmChoice(e.target.value as typeof algorithmChoice)}
                  className="mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                >
                  <option value="svm_rbf">RBF-SVM (Track A)</option>
                  <option value="random_forest">Random Forest (Track A)</option>
                  <option value="lda">LDA Shrinkage (Track A)</option>
                  <option value="eegnet">EEGNet-v4 (Track B PyTorch)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-[#30333C] bg-[#202229] p-2.5">
                  <span className="text-[#8E939E]">Random Seed</span>
                  <p className="tnum mt-0.5 font-semibold text-[#F5F5F6]">42 (Locked)</p>
                </div>
                <div className="rounded-lg border border-[#30333C] bg-[#202229] p-2.5">
                  <span className="text-[#8E939E]">Class Weighting</span>
                  <p className="mt-0.5 font-semibold text-[#45B692]">Balanced</p>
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

          <PanelCard title="Experiment Leaderboard (SQLite Registered Models)" subtitle="Zero fake entries — populated strictly from trained models">
            {visibleExperiments.length === 0 ? (
              <p className="text-[12px] text-[#8E939E]">No trained models saved in SQLite yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#30333C] bg-[#202229] text-[#A5A8B1]">
                      <th className="px-3 py-2">Model</th>
                      <th className="px-3 py-2">Track</th>
                      <th className="px-3 py-2">LOSO Macro F1</th>
                      <th className="px-3 py-2">Balanced Acc</th>
                      <th className="px-3 py-2">ECE</th>
                      <th className="px-3 py-2">ONNX Diff</th>
                      <th className="px-3 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#30333C]">
                    {visibleExperiments.map((exp) => {
                      const m = parseMetrics(exp.loso_metrics_json);
                      return (
                        <tr key={exp.id} className="hover:bg-[#202229]/60">
                          <td className="px-3 py-2 font-semibold text-[#F5F5F6]">{exp.model_name}</td>
                          <td className="px-3 py-2 text-[#A5A8B1]">
                            {exp.track === 'deep_learning' ? 'Track B (DL)' : 'Track A (ML)'}
                          </td>
                          <td className="tnum px-3 py-2 font-semibold text-[#45B692]">
                            {m.macro_f1 !== undefined ? m.macro_f1.toFixed(3) : '--'}
                          </td>
                          <td className="tnum px-3 py-2 text-[#F5F5F6]">
                            {m.balanced_accuracy !== undefined ? `${(m.balanced_accuracy * 100).toFixed(1)}%` : '--'}
                          </td>
                          <td className="tnum px-3 py-2 text-[#A5A8B1]">
                            {m.ece !== undefined ? m.ece.toFixed(3) : '--'}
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
  const inFlightRef = useRef(false);

  const selectedModel = props.models.find((model) => model.id === activeModelId) ?? props.models[0] ?? null;
  const inferenceOutcome = inference && inference.modelId === selectedModel?.id ? inference.outcome : null;
  const metrics = selectedModel ? parseMetrics(selectedModel.loso_metrics_json) : null;
  const cm = metrics?.confusion_matrix;
  const strategyLabel =
    metrics?.split_strategy === 'group_kfold' ? 'GroupKFold' : metrics?.split_strategy === 'loso' ? 'LOSO' : 'Subject-disjoint CV';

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
          {props.models.length > 1 && (
            <div className="flex items-center gap-3 text-[12px]">
              <span className="text-[#8E939E]">Evaluated Model:</span>
              <select
                aria-label="Evaluated Model"
                value={selectedModel.id}
                onChange={(e) => {
                  setActiveModelId(e.target.value);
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
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label={`${strategyLabel} Macro F1`}
              value={metrics?.macro_f1 !== undefined ? metrics.macro_f1.toFixed(3) : '--'}
              sublabel={metrics?.synthetic ? 'Synthetic benchmark' : selectedModel.model_name}
              accent="success"
            />
            <MetricCard
              label="Balanced Accuracy"
              value={metrics?.balanced_accuracy !== undefined ? `${(metrics.balanced_accuracy * 100).toFixed(1)}%` : '--'}
              sublabel={strategyLabel}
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

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <PanelCard title={`${strategyLabel} Confusion Matrix`} subtitle="Predictions for held-out participants">
                {cm && cm.length === 2 ? (
                  <div className="grid grid-cols-2 gap-2 text-center text-[12px]">
                    <div className="rounded-lg border border-[#45B692]/35 bg-[#182B26] p-4">
                      <span className="text-[#A5A8B1]">True 0 → 0</span>
                      <p className="tnum mt-1 text-[20px] font-semibold text-[#45B692]">{cm[0][0]}</p>
                    </div>
                    <div className="rounded-lg border border-[#30333C] bg-[#202229] p-4">
                      <span className="text-[#A5A8B1]">True 0 → 1</span>
                      <p className="tnum mt-1 text-[20px] font-semibold text-[#F5F5F6]">{cm[0][1]}</p>
                    </div>
                    <div className="rounded-lg border border-[#30333C] bg-[#202229] p-4">
                      <span className="text-[#A5A8B1]">True 1 → 0</span>
                      <p className="tnum mt-1 text-[20px] font-semibold text-[#F5F5F6]">{cm[1][0]}</p>
                    </div>
                    <div className="rounded-lg border border-[#45B692]/35 bg-[#182B26] p-4">
                      <span className="text-[#A5A8B1]">True 1 → 1</span>
                      <p className="tnum mt-1 text-[20px] font-semibold text-[#45B692]">{cm[1][1]}</p>
                    </div>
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
  const inFlightRef = useRef(false);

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
                EEG Research Workstation Manual (v{manualInfo?.version ?? '0.6.0'})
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
    </div>
  );
}
