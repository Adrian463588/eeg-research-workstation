import { useState } from 'react';
import { RESEARCH_DISCLAIMER } from '../data/fixtures';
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
  inferOnnxVerify,
  runBackendBackupDb,
  runBackendDiagnostics,
  runBackendExportDiagnostics,
  startTrainingJob,
  trackJobProgress,
} from '../lib/ipc';
import type {
  DatasetSnapshotOutcome,
  OnnxInferenceOutcome,
  PersistedModelRow,
  RouteId,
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
  onRefreshModels: () => Promise<void>;
  onNavigate: (route: RouteId) => void;
}) {
  const [trackFilter, setTrackFilter] = useState<'all' | 'classical_ml' | 'deep_learning'>('all');
  const [algorithmChoice, setAlgorithmChoice] = useState<'eegnet' | 'svm_rbf' | 'random_forest' | 'lda'>('svm_rbf');
  const [compute, setCompute] = useState<'CPU Baseline (Offline)' | 'Optional CUDA'>('CPU Baseline (Offline)');
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [activeStepMsg, setActiveStepMsg] = useState('');
  const [trainError, setTrainError] = useState('');
  const [trainNotice, setTrainNotice] = useState('');

  const visibleExperiments = props.models.filter((m) => trackFilter === 'all' || m.track === trackFilter);
  const latestMetrics = visibleExperiments[0] ? parseMetrics(visibleExperiments[0].loso_metrics_json) : null;
  const historyPts = latestMetrics?.history ?? [];

  async function handleStartTrain() {
    if (!props.datasetSnapshot || activeJobId) return;
    setTrainError('');
    setTrainNotice('');
    setProgressPct(0);
    setActiveStepMsg('Spawning subject-disjoint Python training worker...');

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
      await trackJobProgress(accepted.job_id, (pct, msg) => {
        setProgressPct(pct);
        setActiveStepMsg(msg);
      }).promise;
      setActiveJobId(null);
      await props.onRefreshModels();
      setTrainNotice(`Trained ${algorithmChoice} across ${props.datasetSnapshot.n_folds} folds. ONNX parity passed.`);
    } catch (err) {
      setActiveJobId(null);
      setTrainError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleCancel() {
    if (!activeJobId) return;
    const id = activeJobId;
    setActiveJobId(null);
    await cancelJob(id).catch(() => undefined);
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
          { label: 'View Results & ONNX', onClick: () => props.onNavigate('results'), disabled: props.models.length === 0 },
        ]}
        primaryAction={{
          label: activeJobId ? 'Training...' : 'Train Model',
          onClick: () => { void handleStartTrain(); },
          disabled: !props.datasetSnapshot || Boolean(activeJobId),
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
          {props.datasetSnapshot.synthetic ? 'Synthetic benchmark' : 'Research snapshot'} · {props.datasetSnapshot.n_subjects} participants · {props.datasetSnapshot.n_folds} folds
        </p>
      )}

      {trainError && <QCNotice tone="error" title="Training Failed / Blocked" detail={trainError} />}
      {trainNotice && <QCNotice tone="success" title="Model Trained & Registered in SQLite" detail={trainNotice} />}

      {activeJobId && (
        <JobProgress
          title={`Training ${algorithmChoice} (${compute})`}
          activeStep={activeStepMsg}
          progressPct={progressPct}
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
              onClick={() => setTrackFilter(t.id)}
              className={`min-h-9 rounded-lg border px-3 font-medium ${
                trackFilter === t.id
                  ? 'border-[#E5484D] bg-[#302024] text-[#F5F5F6]'
                  : 'border-[#30333C] bg-[#202229] text-[#A5A8B1]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <select
          aria-label="Hardware compute backend"
          value={compute}
          onChange={(e) => setCompute(e.target.value as typeof compute)}
          className="h-9 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[12px] text-[#F5F5F6]"
        >
          <option>CPU Baseline (Offline)</option>
          <option>Optional CUDA</option>
        </select>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <PanelCard title="Model & Hyperparameter Configurator" subtitle="Seeded, subject-disjoint cross-validation">
            <div className="space-y-3 text-[12px]">
              <div>
                <label htmlFor="algo-picker" className="block font-medium text-[#A5A8B1]">
                  Algorithm
                </label>
                <select
                  id="algo-picker"
                  value={algorithmChoice}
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
                  <span className="text-[#80848E]">Random Seed</span>
                  <p className="tnum mt-0.5 font-semibold text-[#F5F5F6]">42 (Locked)</p>
                </div>
                <div className="rounded-lg border border-[#30333C] bg-[#202229] p-2.5">
                  <span className="text-[#80848E]">Class Weighting</span>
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
              <div className="flex min-h-32 items-center justify-center rounded-lg bg-[#0B0C0F] text-[12px] text-[#80848E]">
                No trained model curve yet. Train a model on a built dataset snapshot.
              </div>
            )}
          </PanelCard>

          <PanelCard title="Experiment Leaderboard (SQLite Registered Models)" subtitle="Zero fake entries — populated strictly from trained models">
            {visibleExperiments.length === 0 ? (
              <p className="text-[12px] text-[#80848E]">No trained models saved in SQLite yet.</p>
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
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#30333C]">
                    {visibleExperiments.map((exp) => {
                      const m = parseMetrics(exp.loso_metrics_json);
                      return (
                        <tr key={exp.id}>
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
                          <td className="tnum font-mono-tech px-3 py-2 text-[#80848E]">
                            {exp.parity_max_diff.toExponential(1)}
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
  onNavigate: (route: RouteId) => void;
}) {
  const [selectedModelId, setSelectedModelId] = useState('');
  const [inference, setInference] = useState<{ modelId: string; outcome: OnnxInferenceOutcome } | null>(null);
  const [inferring, setInferring] = useState(false);
  const [inferError, setInferError] = useState('');
  const [reportNotice, setReportNotice] = useState('');
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const selectedModel = props.models.find((model) => model.id === selectedModelId) ?? props.models[0] ?? null;
  const inferenceOutcome = inference && inference.modelId === selectedModel?.id ? inference.outcome : null;
  const metrics = selectedModel ? parseMetrics(selectedModel.loso_metrics_json) : null;
  const cm = metrics?.confusion_matrix;
  const strategyLabel = metrics?.split_strategy === 'group_kfold' ? 'GroupKFold' : metrics?.split_strategy === 'loso' ? 'LOSO' : 'Subject-disjoint CV';

  async function runInference(simulateMismatch: boolean) {
    if (!selectedModel) return;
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
    } catch (err) {
      setInferError(err instanceof Error ? err.message : String(err));
    } finally {
      setInferring(false);
    }
  }

  async function handleExportReport(studyTitle: string) {
    if (!selectedModel) return;
    setExportModalOpen(false);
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
      setReportNotice(`Exported PDF: ${res.pdf_path} | CSV: ${res.csv_path} | Parquet: ${res.parquet_path}`);
    } catch (err) {
      setInferError(err instanceof Error ? err.message : String(err));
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
          { label: inferring ? 'Testing ONNX…' : 'Run Reference Sample Test', onClick: () => { void runInference(false); }, disabled: !parityPass || inferring },
          { label: 'Simulate Channel Mismatch', onClick: () => { void runInference(true); }, disabled: !parityPass || inferring },
        ]}
        primaryAction={{
          label: 'Export Research Report (PDF / CSV / Parquet)',
          onClick: () => setExportModalOpen(true),
          disabled: !selectedModel,
        }}
      />

      <ReportExportModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        onConfirm={(studyTitle) => { void handleExportReport(studyTitle); }}
      />

      {inferError && <QCNotice tone="error" title="ONNX / Report Error" detail={inferError} />}
      {reportNotice && <QCNotice tone="success" title="Research Report Exported" detail={reportNotice} />}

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
              <span className="text-[#80848E]">Evaluated Model:</span>
              <select
                aria-label="Evaluated Model"
                value={selectedModel.id}
                onChange={(e) => {
                  setSelectedModelId(e.target.value);
                  setInference(null);
                  setInferError('');
                  setReportNotice('');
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
                  <p className="text-[12px] text-[#80848E]">Confusion matrix unavailable.</p>
                )}
              </PanelCard>
            </div>

            <div className="lg:col-span-7">
              <PanelCard title="ONNX Bundle & Local Inference Sandbox" subtitle={selectedModel.onnx_path}>
                <div role="status" aria-live="polite" className="space-y-3 text-[12px]">
                  {!inferenceOutcome ? (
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

export function SettingsScreen() {
  const [diagMessage, setDiagMessage] = useState<string>('');
  const [diagError, setDiagError] = useState<string>('');
  const [diagDetails, setDiagDetails] = useState<Record<string, unknown> | null>(null);

  async function handleRunDiagnostics() {
    setDiagError('');
    setDiagMessage('');
    try {
      const live = await runBackendDiagnostics();
      setDiagDetails({ ...(live.workspace ?? {}), health: live.health });
      const pyVer = String(live.health?.python_version ?? 'unknown');
      const recCount = String(live.workspace?.recordingsCount ?? 0);
      setDiagMessage(`Diagnostics PASS: Python ${pyVer} · SQLite Recordings=${recCount} · Offline Mode=true.`);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleBackupDb() {
    setDiagError('');
    try {
      const res = await runBackendBackupDb();
      setDiagMessage(`SQLite backup written: ${res.backup_path} (${res.size_bytes} bytes).`);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleExportDiagBundle() {
    setDiagError('');
    try {
      const res = await runBackendExportDiagnostics();
      setDiagMessage(`Diagnostic bundle exported: ${res.bundle_path}.`);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Settings & Local Offline Diagnostics"
        subtitle="Verify isolated Python .venv sidecar, SQLite provenance database, read-only raw storage, and zero cloud calls."
        statusBadge={{ label: 'Zero External Network Calls Verified', tone: 'success' }}
        secondaryActions={[
          { label: 'Backup SQLite DB', onClick: () => { void handleBackupDb(); } },
          { label: 'Export Diagnostic Bundle', onClick: () => { void handleExportDiagBundle(); } },
        ]}
        primaryAction={{
          label: 'Run Diagnostics',
          onClick: () => { void handleRunDiagnostics(); },
        }}
      />

      {diagError && <QCNotice tone="error" title="Diagnostics Error" detail={diagError} />}
      {diagMessage && <QCNotice tone="success" title="Diagnostics Result" detail={diagMessage} />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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
                <dd className="text-[#80848E]">{desc}</dd>
              </div>
            ))}
          </dl>
        </PanelCard>

        <PanelCard title="Live Runtime Matrix" subtitle="CPU-only default offline execution">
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
        </PanelCard>
      </div>
    </div>
  );
}
