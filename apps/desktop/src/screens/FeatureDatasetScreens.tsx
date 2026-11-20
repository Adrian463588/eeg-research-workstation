import { useEffect, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { VasPssModal } from '../components/WorkstationModals';
import { EmptyState, JobProgress, PanelCard, QCNotice, SessionHeader } from '../components/WorkstationPrimitives';
import {
  buildDatasetSnapshot,
  cancelJob,
  computePsd,
  inspectFeatureParquet,
  isTauriRuntime,
  startFeatureExtractionJob,
  startSyntheticStudyJob,
  trackJobProgress,
  upsertSubjectLabel,
} from '../lib/ipc';
import type {
  DatasetSnapshotOutcome,
  FeatureExtractionOutcome,
  RecordingSession,
  RouteId,
  StudySubjectRow,
  WelchPsdPayload,
} from '../types/eeg';

function buildPsdPath(freqs: number[], values: number[], unitMode: 'abs' | 'rel'): string {
  if (freqs.length === 0 || values.length === 0) return '';
  const sum = values.reduce((a, b) => a + b, 0) || 1;
  const series = unitMode === 'rel' ? values.map((v) => (v / sum) * 100) : values;
  const maxVal = Math.max(...series, 1e-6);
  const minVal = Math.min(...series, 0);
  const span = Math.max(maxVal - minVal, 1e-6);
  const fMax = Math.max(freqs[freqs.length - 1] ?? 45, 1);

  return freqs
    .map((f, idx) => {
      const x = 35 + (f / fMax) * 535;
      const y = 170 - ((series[idx] - minVal) / span) * 135;
      return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

export function FeatureExplorerScreen(props: {
  session: RecordingSession | null;
  featureOutcome: FeatureExtractionOutcome | null;
  onFeaturesComplete: (out: FeatureExtractionOutcome) => void;
  onNavigate: (route: RouteId) => void;
}) {
  const [activeTab, setActiveTab] = useState<'psd' | 'time' | 'schema'>('psd');
  const [unitMode, setUnitMode] = useState<'abs' | 'rel'>('abs');
  const [psd, setPsd] = useState<WelchPsdPayload | null>(null);
  const [psdError, setPsdError] = useState('');
  const [savedFeatures, setSavedFeatures] = useState<FeatureExtractionOutcome | null>(null);
  const [readError, setReadError] = useState('');
  const [featError, setFeatError] = useState('');
  const [exportNotice, setExportNotice] = useState('');
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [activeStepMsg, setActiveStepMsg] = useState('');

  const fifTarget = props.session?.epochsFifPath || props.session?.canonicalRawPath || '';
  const recordingId = props.session?.recordingId;
  const parquetPath = props.session?.parquetPath;

  useEffect(() => {
    let active = true;
    setPsd(null);
    if (!fifTarget || !isTauriRuntime()) {
      setPsd(null);
      return;
    }
    setPsdError('');
    computePsd(fifTarget, 45)
      .then((res) => {
        if (active) setPsd(res);
      })
      .catch((err) => {
        if (active) setPsdError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [fifTarget]);

  useEffect(() => {
    setSavedFeatures(null);
    setReadError('');
    if (!recordingId || !parquetPath || props.featureOutcome?.parquet_path === parquetPath || !isTauriRuntime()) return;
    let active = true;
    inspectFeatureParquet(recordingId)
      .then((result) => { if (active) setSavedFeatures(result); })
      .catch((err) => { if (active) setReadError(String(err)); });
    return () => { active = false; };
  }, [recordingId, parquetPath, props.featureOutcome]);

  if (!props.session) {
    return <EmptyState onGoImport={() => props.onNavigate('import')} />;
  }

  async function handleExtractFeatures() {
    if (!props.session?.epochsFifPath || !props.session.processingRunId || activeJobId) return;
    setFeatError('');
    setExportNotice('');
    setProgressPct(5);
    setActiveStepMsg('Launching Parquet/CSV feature extractor...');
    try {
      const accepted = await startFeatureExtractionJob({
        epochsFif: props.session.epochsFifPath,
        recordingId: props.session.recordingId,
        participantId: props.session.participantId,
        processingRunId: props.session.processingRunId,
      });
      setActiveJobId(accepted.job_id);
      const outcome = await trackJobProgress(accepted.job_id, (pct, msg) => {
        setProgressPct(pct);
        setActiveStepMsg(msg);
      }).promise;
      const res = outcome.result as unknown as FeatureExtractionOutcome;
      props.onFeaturesComplete(res);
      setActiveJobId(null);
      setExportNotice(
        `Extracted ${res.n_rows} channel-epoch feature rows to ${res.parquet_path}${res.csv_path ? ` (+ ${res.csv_path})` : ''}.`,
      );
    } catch (err) {
      setActiveJobId(null);
      setFeatError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleCancel() {
    if (!activeJobId) return;
    const id = activeJobId;
    setActiveJobId(null);
    await cancelJob(id).catch(() => undefined);
  }

  const featureData = props.featureOutcome ?? (savedFeatures?.parquet_path === parquetPath ? savedFeatures : null);
  const summaryRows = featureData?.summary_rows ?? [];
  const visibleFeatures =
    activeTab === 'time' ? summaryRows.filter((r) => r.category === 'Time-Domain') : summaryRows;
  const psdPathD = psd ? buildPsdPath(psd.freqs_hz, psd.mean_psd_uv2_hz, unitMode) : '';
  const bandEntries = psd ? Object.entries(psd.band_summary_uv2) : [];

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Feature Explorer & Exploratory Data Analysis (EDA)"
        subtitle="Welch PSD spectral power, canonical ratios, Hjorth parameters, and condition comparisons exported to Apache Parquet."
        statusBadge={
          psd
            ? { label: `Nyquist Clamped <= ${psd.fmax_applied_hz} Hz`, tone: 'success' }
            : { label: props.session.epochsFifPath ? 'Cleaned Epochs Ready' : 'Requires Preprocessing', tone: 'neutral' }
        }
        secondaryActions={[
          { label: 'Unit: ' + (unitMode === 'abs' ? 'µV²/Hz' : 'Relative %'), onClick: () => setUnitMode((m) => (m === 'abs' ? 'rel' : 'abs')) },
          { label: 'Build Dataset Splits', onClick: () => props.onNavigate('datasets') },
        ]}
        primaryAction={{
          label: activeJobId ? 'Extracting...' : 'Export Features (Parquet / CSV)',
          onClick: () => { void handleExtractFeatures(); },
          disabled: !props.session.epochsFifPath || !props.session.processingRunId || Boolean(activeJobId),
        }}
      />

      {!props.session.epochsFifPath && (
        <QCNotice
          tone="warning"
          title="Preprocessing Required Before Feature Extraction"
          detail="Run Step 04 Auto-Cleaning first to generate cleaned epochs_clean-epo.fif; PSD preview below reflects raw continuous signal."
          actionLabel="Open Preprocessing"
          onAction={() => props.onNavigate('preprocess')}
        />
      )}

      {psdError && activeTab === 'psd' && <QCNotice tone="error" title="Welch PSD Failed" detail={psdError} />}
      {readError && <QCNotice tone="error" title="Parquet Read Failed" detail={readError} />}
      {featError && <QCNotice tone="error" title="Feature Extraction Failed" detail={featError} />}
      {exportNotice && <QCNotice tone="success" title="Feature Parquet & CSV Exported" detail={exportNotice} />}

      {activeJobId && (
        <JobProgress
          title={`Extracting Spectral & Time-Domain Features (${activeJobId})`}
          activeStep={activeStepMsg || 'Computing Welch PSD & Hjorth matrix'}
          progressPct={progressPct}
          onCancel={() => { void handleCancel(); }}
        />
      )}

      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        {[
          { id: 'psd' as const, label: 'Spectral PSD & Bands' },
          { id: 'time' as const, label: 'Time-Domain Stats' },
          { id: 'schema' as const, label: 'Parquet Schema' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            aria-pressed={activeTab === tab.id}
            className={`min-h-11 rounded-lg border px-3 font-medium ${
              activeTab === tab.id
                ? 'border-[#E5484D] bg-[#302024] text-[#F5F5F6]'
                : 'border-[#30333C] bg-[#202229] text-[#A5A8B1]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'psd' && <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <PanelCard
            title="Welch PSD Spectrum (0.5 – 45 Hz)"
            subtitle={psd ? `Measured mean PSD across channels (${unitMode === 'abs' ? 'µV²/Hz' : 'Relative %'})` : 'Computing real Welch PSD...'}
          >
            {psdPathD ? (
              <svg viewBox="0 0 600 200" className="h-auto w-full rounded-lg bg-[#0B0C0F]" role="img" aria-label="Welch PSD frequency spectrum">
                <rect x="35" y="10" width="48" height="165" fill="#7DC8F0" fillOpacity="0.08" />
                <rect x="83" y="10" width="48" height="165" fill="#B89BFA" fillOpacity="0.08" />
                <rect x="131" y="10" width="60" height="165" fill="#45B692" fillOpacity="0.10" />
                <rect x="191" y="10" width="202" height="165" fill="#F2C579" fillOpacity="0.08" />
                <rect x="393" y="10" width="177" height="165" fill="#E5484D" fillOpacity="0.06" />
                <path d={psdPathD} fill="none" stroke="#7DC8F0" strokeWidth="2.4" />
                <text x="42" y="25" fill="#A5A8B1" fontSize="10">Delta</text>
                <text x="88" y="25" fill="#A5A8B1" fontSize="10">Theta</text>
                <text x="136" y="25" fill="#45B692" fontSize="10">Alpha 8–13Hz</text>
                <text x="245" y="25" fill="#F2C579" fontSize="10">Beta 13–30Hz</text>
                <text x="435" y="25" fill="#A5A8B1" fontSize="10">Gamma</text>
              </svg>
            ) : (
              <div className="flex min-h-40 items-center justify-center rounded-lg bg-[#0B0C0F] text-[12px] text-[#80848E]">
                Awaiting real Welch PSD computation...
              </div>
            )}
          </PanelCard>
        </div>

        <div className="lg:col-span-5">
          <PanelCard title="Canonical Frequency Band Powers" subtitle="Measured integrated band power (µV²)">
            {bandEntries.length === 0 ? (
              <p className="text-[12px] text-[#80848E]">No PSD band metrics computed yet.</p>
            ) : (
              <div className="space-y-2.5 text-[12px]">
                {bandEntries.map(([band, val]) => (
                  <div key={band} className="flex items-center justify-between rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2.5">
                    <span className="font-medium capitalize text-[#F5F5F6]">{band}</span>
                    <span className="tnum font-mono-tech text-[#7DC8F0]">{val.toFixed(3)} µV²</span>
                  </div>
                ))}
              </div>
            )}
          </PanelCard>
        </div>
      </div>}

      {!featureData && !readError && (
        <p role="status" className="text-[12px] text-[#A5A8B1]">
          {parquetPath ? 'Reading saved Parquet…' : 'Run preprocessing, then export features to compute the time-domain summary and Parquet schema.'}
        </p>
      )}

      {featureData && (activeTab === 'schema' ? (
        <PanelCard
          title="Exported Parquet Schema"
          subtitle={`${featureData.n_rows} channel × epoch rows · ${featureData.schema_columns?.length ?? 0} columns`}
        >
          <p className="mb-3 break-all font-mono-tech text-[12px] text-[#A5A8B1]">{featureData.parquet_path}</p>
          <div className="font-mono-tech grid grid-cols-1 gap-2 text-[12px] sm:grid-cols-3">
            {featureData.schema_columns?.map(({ name, type }) => (
              <div key={name} className="rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2">
                <span className="font-semibold text-[#F5F5F6]">{name}</span>
                <p className="text-[11px] text-[#A5A8B1]">{type}</p>
              </div>
            ))}
          </div>
        </PanelCard>
      ) : (
        <PanelCard
          title={activeTab === 'time' ? 'Time-Domain Summary' : 'EEG Feature Summary'}
          subtitle={`Across ${featureData.n_rows} channel × epoch rows from the cleaned recording.`}
        >
          {visibleFeatures.length === 0 ? (
            <p className="text-[12px] text-[#80848E]">
              No finite values are available for these features.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#30333C] bg-[#202229] text-[#A5A8B1]">
                    <th className="px-3 py-2.5 font-medium">Feature</th>
                    <th className="px-3 py-2.5 font-medium">Unit</th>
                    <th className="px-3 py-2.5 font-medium">Category</th>
                    <th className="px-3 py-2.5 font-medium">Median</th>
                    <th className="px-3 py-2.5 font-medium">Range (Min .. Max)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#30333C]">
                  {visibleFeatures.map((row) => (
                    <tr key={row.column} className="hover:bg-[#202229]/60">
                      <td className="px-3 py-2 font-medium text-[#F5F5F6]">{row.metric}</td>
                      <td className="font-mono-tech px-3 py-2 text-[#A5A8B1]">{row.unit}</td>
                      <td className="px-3 py-2 text-[#A5A8B1]">{row.category}</td>
                      <td className="tnum px-3 py-2 text-[#7DC8F0]">{row.median}</td>
                      <td className="tnum px-3 py-2 text-[#80848E]">
                        {row.min_val} .. {row.max_val}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PanelCard>
      ))}
    </div>
  );
}

export function DatasetsLabelsScreen(props: {
  subjects: StudySubjectRow[];
  datasetSnapshot: DatasetSnapshotOutcome | null;
  onRefreshWorkspace: () => Promise<void>;
  onDatasetBuilt: (snap: DatasetSnapshotOutcome) => void;
  onNavigate: (route: RouteId) => void;
}) {
  const [strategy, setStrategy] = useState(props.datasetSnapshot?.split_strategy ?? 'loso');
  const [synthetic, setSynthetic] = useState(props.datasetSnapshot?.synthetic ?? false);
  const [pssModalOpen, setPssModalOpen] = useState(false);
  const [pssThreshold, setPssThreshold] = useState(14);
  const [selectedRecId, setSelectedRecId] = useState('');
  const [stageInput, setStageInput] = useState('Baseline');
  const [pssInput, setPssInput] = useState('12');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [building, setBuilding] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [activeStepMsg, setActiveStepMsg] = useState('');

  const subjects = props.subjects.filter((s) => s.recording_id.startsWith('rec-demo-') === synthetic);
  const readySubjects = subjects.filter(
    (s) => Boolean(s.parquet_path) && Boolean(s.epochs_npy_path) && s.n_epochs > 0 && s.label_value !== null,
  );
  const distinctReadyParticipants = new Set(readySubjects.map((s) => s.participant_id)).size;
  const classCounts = [0, 1].map((label) => new Set(
    readySubjects.filter((s) => s.label_value === label).map((s) => s.participant_id),
  ).size);
  const hasCohort = classCounts.every((count) => count >= 2);
  const canBuild = hasCohort && !building && !activeJobId;
  const snapshot = props.datasetSnapshot?.synthetic === synthetic &&
    props.datasetSnapshot.split_strategy === strategy ? props.datasetSnapshot : null;
  const pssScore = Number(pssInput);
  const canSaveLabel = Boolean(stageInput && pssInput.trim()) && Number.isFinite(pssScore) && pssScore >= 0 && pssScore <= 40;

  async function handleSaveLabel(sub: StudySubjectRow, nextStage: string, nextPss: number) {
    setActionError('');
    setActionSuccess('');
    try {
      await upsertSubjectLabel({
        participantId: sub.participant_id,
        recordingId: sub.recording_id,
        protocolStage: nextStage,
        pssScore: nextPss,
        pssThreshold,
      });
      await props.onRefreshWorkspace();
      setActionSuccess(`Saved SQLite label for ${sub.participant_id} (${nextStage}, PSS=${nextPss}).`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleBuildSnapshot() {
    if (!canBuild) return;
    setActionError('');
    setActionSuccess('');
    setBuilding(true);
    try {
      const snap = await buildDatasetSnapshot(strategy, synthetic);
      props.onDatasetBuilt(snap);
      setActionSuccess(
        `Built dataset snapshot SHA-256 ${snap.dataset_sha256.slice(0, 12)}... (${snap.n_subjects} subjects, ${snap.n_folds} folds, shared_subjects=${snap.audit.shared_subjects_count}).`,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBuilding(false);
    }
  }

  async function handleGenerateSyntheticStudy() {
    if (activeJobId) return;
    setActionError('');
    setActionSuccess('');
    setProgressPct(4);
    setActiveStepMsg('Generating 6 synthetic participant EDFs + features...');
    try {
      const accepted = await startSyntheticStudyJob(6);
      setActiveJobId(accepted.job_id);
      await trackJobProgress(accepted.job_id, (pct, msg) => {
        setProgressPct(pct);
        setActiveStepMsg(msg);
      }).promise;
      setActiveJobId(null);
      await props.onRefreshWorkspace();
      setSynthetic(true);
      setActionSuccess('Six synthetic participants are ready. Build a dataset snapshot to train a benchmark model.');
    } catch (err) {
      setActiveJobId(null);
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleCancel() {
    if (!activeJobId) return;
    const id = activeJobId;
    setActiveJobId(null);
    await cancelJob(id).catch(() => undefined);
  }

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Datasets, Labels & Subject-Disjoint Split Guard"
        subtitle="Attach psychological protocol / PSS thresholds while guaranteeing zero overlapping window leakage across participants (INV-04)."
        statusBadge={{
          label: snapshot
            ? `${snapshot.n_subjects} subjects · ${snapshot.n_folds} folds`
            : `${distinctReadyParticipants} ready participants`,
          tone: snapshot ? 'success' : hasCohort ? 'neutral' : 'warning',
        }}
        secondaryActions={[
          { label: 'Generate 6-Subject Benchmark (SYNTHETIC DEMO)', onClick: () => { void handleGenerateSyntheticStudy(); }, disabled: Boolean(activeJobId) || building },
          { label: 'PSS Cutoff Threshold', onClick: () => setPssModalOpen(true) },
          { label: 'Proceed to Model Training', onClick: () => props.onNavigate('models'), disabled: !snapshot },
        ]}
        primaryAction={{
          label: building ? 'Building Snapshot...' : 'Build Dataset Snapshot',
          onClick: () => { void handleBuildSnapshot(); },
          disabled: !canBuild,
        }}
      />

      <VasPssModal
        open={pssModalOpen}
        initialThreshold={pssThreshold}
        onClose={() => setPssModalOpen(false)}
        onApply={(next) => {
          setPssThreshold(next);
          setPssModalOpen(false);
        }}
      />

      {actionError && <QCNotice tone="error" title="Dataset Operation Failed" detail={actionError} />}
      {actionSuccess && (
        <QCNotice
          tone="success"
          title="Dataset Provenance Updated"
          detail={actionSuccess}
          actionLabel={snapshot ? 'Open Models Workbench' : undefined}
          onAction={snapshot ? () => props.onNavigate('models') : undefined}
        />
      )}

      {activeJobId && (
        <JobProgress
          title={`Generating Offline Synthetic Benchmark Study (${activeJobId})`}
          activeStep={activeStepMsg}
          progressPct={progressPct}
          onCancel={() => { void handleCancel(); }}
        />
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <PanelCard
            title="SQLite Participant & Label Inventory"
            subtitle={`Ready participants by label · Low PSS: ${classCounts[0]} · High PSS: ${classCounts[1]}`}
          >
            {!hasCohort && (
              <p className="mb-3 text-[12px] text-[#A5A8B1]">
                LOSO needs two distinct participants per class with a saved PSS label, cleaned epochs, and exported features.
                Use the synthetic benchmark to test training with demo data.
              </p>
            )}
            {subjects.length === 0 ? (
              <p className="text-[12px] text-[#80848E]">
                No recordings in this cohort.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-[#30333C] bg-[#202229] text-[#A5A8B1]">
                        <th className="px-3 py-2">Subject</th>
                        <th className="px-3 py-2">Epochs</th>
                        <th className="px-3 py-2">Stage</th>
                        <th className="px-3 py-2">PSS</th>
                        <th className="px-3 py-2">Label</th>
                        <th className="px-3 py-2">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#30333C]">
                      {subjects.map((s) => (
                        <tr key={s.recording_id}>
                          <td className="font-mono-tech px-3 py-2 font-medium text-[#F5F5F6]">{s.participant_id}</td>
                          <td className="tnum px-3 py-2 text-[#A5A8B1]">{s.n_epochs}</td>
                          <td className="px-3 py-2 text-[#A5A8B1]">{s.protocol_stage}</td>
                          <td className="tnum px-3 py-2 text-[#F5F5F6]">{s.pss_score ?? '--'}</td>
                          <td className="px-3 py-2">
                            {s.label_value === null ? (
                              <span className="rounded-full bg-[#202229] px-2 py-0.5 text-[11px] text-[#80848E]">Unlabeled</span>
                            ) : (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                  s.label_value === 1 ? 'bg-[#2E2618] text-[#E0AF5A]' : 'bg-[#182B26] text-[#45B692]'
                                }`}
                              >
                                {s.label_value === 1 ? `High PSS (>=${s.threshold_cutoff})` : `Low PSS (<${s.threshold_cutoff})`}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {!synthetic && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRecId(s.recording_id);
                                setStageInput(s.protocol_stage === 'Unlabeled' ? '' : s.protocol_stage);
                                setPssInput(s.pss_score == null ? '' : String(s.pss_score));
                              }}
                              className="rounded border border-[#30333C] bg-[#202229] px-2 py-1 text-[11px] text-[#F5F5F6] hover:border-[#E5484D]"
                            >
                              Edit Label
                            </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {selectedRecId && (
                  <div className="flex flex-wrap items-end gap-2 rounded-lg border border-[#30333C] bg-[#202229] p-3 text-[12px]">
                    <div>
                      <label htmlFor="participant-stage" className="block text-[#A5A8B1]">Stage</label>
                      <select
                        id="participant-stage"
                        value={stageInput}
                        onChange={(e) => setStageInput(e.target.value)}
                        className="mt-1 h-9 rounded border border-[#30333C] bg-[#17191E] px-2 text-[#F5F5F6]"
                      >
                        <option value="">Select stage</option>
                        <option value="Baseline">Baseline</option>
                        <option value="Stressor">Stressor</option>
                        <option value="Recovery">Recovery</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="participant-pss" className="block text-[#A5A8B1]">PSS Score</label>
                      <input
                        id="participant-pss"
                        type="number"
                        min={0}
                        max={40}
                        value={pssInput}
                        onChange={(e) => setPssInput(e.target.value)}
                        className="tnum mt-1 h-9 w-24 rounded border border-[#30333C] bg-[#17191E] px-2 text-[#F5F5F6]"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!canSaveLabel}
                      onClick={() => {
                        const target = props.subjects.find((x) => x.recording_id === selectedRecId);
                        if (target && canSaveLabel) void handleSaveLabel(target, stageInput, pssScore);
                        setSelectedRecId('');
                      }}
                      className="h-9 rounded bg-[#E5484D] px-3 font-semibold text-white hover:bg-[#F25F63] disabled:opacity-50"
                    >
                      Save Label
                    </button>
                  </div>
                )}
              </div>
            )}
          </PanelCard>
        </div>

        <div className="lg:col-span-5">
          <PanelCard title="Subject-Disjoint Leakage Verifier (INV-04)" subtitle="Mandatory grouping prior to overlapping window slicing">
            <div className="space-y-4 text-[12px]">
              <label className="block font-medium text-[#A5A8B1]">
                Cohort
                <select
                  value={synthetic ? 'demo' : 'research'}
                  disabled={building || Boolean(activeJobId)}
                  onChange={(e) => { setSynthetic(e.target.value === 'demo'); setSelectedRecId(''); }}
                  className="mt-1 h-11 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                >
                  <option value="research">Research recordings</option>
                  <option value="demo">Synthetic benchmark</option>
                </select>
              </label>
              <div>
                <label htmlFor="split-strategy" className="block font-medium text-[#A5A8B1]">
                  Cross-Validation Strategy
                </label>
                <select
                  id="split-strategy"
                  value={strategy}
                  disabled={building || Boolean(activeJobId)}
                  onChange={(e) => setStrategy(e.target.value as 'loso' | 'group_kfold')}
                  className="mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                >
                  <option value="loso">Leave-One-Subject-Out (LOSO)</option>
                  <option value="group_kfold">GroupKFold (up to 5 folds)</option>
                </select>
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-[#45B692]/35 bg-[#182B26] p-3 text-[#F5F5F6]">
                <input
                  type="checkbox"
                  checked
                  disabled
                  aria-label="Split by participant_id before overlapping windowing"
                  className="mt-0.5 h-4 w-4 accent-[#45B692]"
                />
                <div>
                  <span className="flex items-center gap-1.5 font-semibold text-[#45B692]">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    Split by participant_id BEFORE overlapping windowing (Locked ON)
                  </span>
                  <p className="mt-1 text-[11px] text-[#A5A8B1]">
                    Enforced dynamically inside Python dataset.build_dataset_snapshot().
                  </p>
                </div>
              </label>

              <div className="flex items-center gap-2 rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2.5 font-medium text-[#A5A8B1]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#45B692]" aria-hidden="true" />
                <span>
                  {snapshot
                    ? `Audit PASS: ${snapshot.audit.shared_subjects_count} shared subjects across ${snapshot.audit.n_folds} folds`
                    : 'Leakage audit runs when snapshot is built.'}
                </span>
              </div>
            </div>
          </PanelCard>
        </div>
      </div>
    </div>
  );
}
