import { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { INITIAL_SUBJECTS, VALID_FEATURE_ROWS } from '../data/fixtures';
import { VasPssModal } from '../components/WorkstationModals';
import { PanelCard, QCNotice, SessionHeader } from '../components/WorkstationPrimitives';
import type { RouteId } from '../types/eeg';

export function FeatureExplorerScreen(props: { onNavigate: (route: RouteId) => void }) {
  const [activeTab, setActiveTab] = useState<'psd' | 'time' | 'eda' | 'schema'>('psd');
  const [unitMode, setUnitMode] = useState<'abs' | 'rel'>('abs');
  const [exportedBanner, setExportedBanner] = useState(false);

  const visibleFeatures =
    activeTab === 'time'
      ? VALID_FEATURE_ROWS.filter((r) => r.category === 'Time-Domain')
      : VALID_FEATURE_ROWS;

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Feature Explorer & Exploratory Data Analysis (EDA)"
        subtitle="Welch PSD spectral power, canonical ratios, Hjorth parameters, and condition comparisons exported to Apache Parquet."
        statusBadge={{ label: 'Nyquist Clamped <= 128 Hz', tone: 'success' }}
        secondaryActions={[
          { label: 'Unit: ' + (unitMode === 'abs' ? 'µV²/Hz' : 'Relative %'), onClick: () => setUnitMode((m) => (m === 'abs' ? 'rel' : 'abs')) },
          { label: 'Build Dataset Splits', onClick: () => props.onNavigate('datasets') },
        ]}
        primaryAction={{
          label: 'Export Features (Parquet / CSV)',
          onClick: () => setExportedBanner(true),
        }}
      />

      {exportedBanner && (
        <QCNotice
          tone="success"
          title="Feature Parquet Exported"
          detail="Saved data/features/sub-014_stress_01.parquet with explicit µV²/Hz and Hjorth metadata schema."
        />
      )}

      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        {[
          { id: 'psd' as const, label: 'Spectral PSD & Bands' },
          { id: 'time' as const, label: 'Time-Domain Stats' },
          { id: 'eda' as const, label: 'Condition EDA (Baseline vs Stressor)' },
          { id: 'schema' as const, label: 'Parquet Schema' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-9 rounded-lg border px-3 font-medium ${
              activeTab === tab.id
                ? 'border-[#E5484D] bg-[#302024] text-[#F5F5F6]'
                : 'border-[#30333C] bg-[#202229] text-[#A5A8B1]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <PanelCard
            title="Welch PSD Spectrum (0.5 – 45 Hz)"
            subtitle={`Peak Alpha Attenuation in Stressor condition (${unitMode === 'abs' ? 'µV²/Hz' : 'Relative Band Share'})`}
          >
            <svg viewBox="0 0 600 200" className="h-auto w-full rounded-lg bg-[#0B0C0F]" role="img" aria-label="Welch PSD frequency spectrum">
              <rect x="35" y="10" width="55" height="165" fill="#7DC8F0" fillOpacity="0.08" />
              <rect x="90" y="10" width="60" height="165" fill="#B89BFA" fillOpacity="0.08" />
              <rect x="150" y="10" width="75" height="165" fill="#45B692" fillOpacity="0.12" />
              <rect x="225" y="10" width="210" height="165" fill="#F2C579" fillOpacity="0.08" />
              <rect x="435" y="10" width="140" height="165" fill="#E5484D" fillOpacity="0.06" />
              <path d="M 35 120 Q 105 90, 185 38 T 310 112 T 560 158" fill="none" stroke="#7DC8F0" strokeWidth="2.4" />
              <path d="M 35 126 Q 115 78, 185 92 T 310 74 T 560 144" fill="none" stroke="#E5484D" strokeWidth="2.2" strokeDasharray="5 3" />
              <text x="42" y="25" fill="#A5A8B1" fontSize="10">Delta</text>
              <text x="98" y="25" fill="#A5A8B1" fontSize="10">Theta</text>
              <text x="165" y="25" fill="#45B692" fontSize="10">Alpha 8–13Hz</text>
              <text x="295" y="25" fill="#F2C579" fontSize="10">Beta 13–30Hz</text>
              <text x="465" y="25" fill="#A5A8B1" fontSize="10">Gamma</text>
            </svg>
          </PanelCard>
        </div>

        <div className="lg:col-span-5">
          <PanelCard title="Condition EDA Summary" subtitle="Baseline vs Stressor shift across epochs">
            <div className="space-y-3 text-[12px]">
              {[
                { label: 'Alpha Power (8–13 Hz)', base: '12.84 µV²/Hz', stress: '6.92 µV²/Hz', pct: 54 },
                { label: 'Theta / Beta Ratio', base: '1.92', stress: '1.24', pct: 65 },
                { label: 'Frontal Alpha Asymmetry (ln F4 - ln F3)', base: '+0.084', stress: '-0.116', pct: 72 },
              ].map((row) => (
                <div key={row.label} className="rounded-lg border border-[#30333C] bg-[#202229] p-3">
                  <div className="flex justify-between">
                    <span className="font-medium text-[#F5F5F6]">{row.label}</span>
                  </div>
                  <div className="tnum mt-1 flex justify-between text-[11px] text-[#A5A8B1]">
                    <span>Baseline: {row.base}</span>
                    <span className="text-[#F2C579]">Stressor: {row.stress}</span>
                  </div>
                </div>
              ))}
            </div>
          </PanelCard>
        </div>
      </div>

      {activeTab === 'schema' ? (
        <PanelCard
          title="Apache Parquet Export & Provenance Schema"
          subtitle="Tidy schema aligned with PRD(6).md §6 and INV-02; HRV/SDNN omitted (ECG/RR signal absent)."
        >
          <div className="font-mono-tech grid grid-cols-1 gap-2 text-[12px] sm:grid-cols-3">
            {[
              ['subject_id', 'utf8 (pseudonym)'],
              ['session_id', 'utf8'],
              ['epoch_id', 'int32'],
              ['t_start_s', 'float64 (seconds)'],
              ['t_end_s', 'float64 (seconds)'],
              ['channel', 'utf8 (10-20 label)'],
              ['unit', 'utf8 (µV / µV²/Hz)'],
              ['pipeline_hash', 'utf8 (sha256)'],
              ['hrv_status', 'omitted_no_ecg_rr'],
            ].map(([col, dtype]) => (
              <div key={col} className="rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2">
                <span className="font-semibold text-[#F5F5F6]">{col}</span>
                <p className="text-[11px] text-[#80848E]">{dtype}</p>
              </div>
            ))}
          </div>
        </PanelCard>
      ) : (
        <PanelCard
          title="Scientific EEG Feature Matrix"
          subtitle="HRV/SDNN omitted (ECG/RR signal absent) — zero non-EEG formulas synthesized."
        >
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#30333C] bg-[#202229] text-[#A5A8B1]">
                  <th className="px-3 py-2.5 font-medium">Feature</th>
                  <th className="px-3 py-2.5 font-medium">Unit</th>
                  <th className="px-3 py-2.5 font-medium">Category</th>
                  <th className="px-3 py-2.5 font-medium">Baseline Median</th>
                  <th className="px-3 py-2.5 font-medium">Stressor Median</th>
                  <th className="px-3 py-2.5 font-medium">Range (Min / Max)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#30333C]">
                {visibleFeatures.map((row) => (
                  <tr key={row.metric} className="hover:bg-[#202229]/60">
                    <td className="px-3 py-2 font-medium text-[#F5F5F6]">{row.metric}</td>
                    <td className="font-mono-tech px-3 py-2 text-[#A5A8B1]">{row.unit}</td>
                    <td className="px-3 py-2 text-[#A5A8B1]">{row.category}</td>
                    <td className="tnum px-3 py-2 text-[#7DC8F0]">{row.baselineMedian}</td>
                    <td className="tnum px-3 py-2 text-[#F2C579]">{row.stressorMedian}</td>
                    <td className="tnum px-3 py-2 text-[#80848E]">
                      {row.minVal} .. {row.maxVal}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PanelCard>
      )}
    </div>
  );
}

export function DatasetsLabelsScreen(props: { onNavigate: (route: RouteId) => void }) {
  const [strategy, setStrategy] = useState<'loso' | 'group_kfold'>('loso');
  const [snapshotReady, setSnapshotReady] = useState(false);
  const [pssModalOpen, setPssModalOpen] = useState(false);
  const [pssThreshold, setPssThreshold] = useState(14);

  const labeledSubjects = INITIAL_SUBJECTS.map((s) => ({
    ...s,
    labelClass: s.pssScore >= pssThreshold ? (`High Stress (>=${pssThreshold})` as const) : (`Low Stress (<${pssThreshold})` as const),
  }));

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Datasets, Labels & Subject-Disjoint Split Guard"
        subtitle="Attach psychological protocol / PSS thresholds while guaranteeing zero overlapping window leakage across participants (INV-04)."
        statusBadge={{ label: 'ds_stress_v2.1 · 24 subjects', tone: 'success' }}
        secondaryActions={[
          { label: 'Link VAS/PSS CSV', onClick: () => setPssModalOpen(true) },
          { label: 'Proceed to Model Training', onClick: () => props.onNavigate('models') },
        ]}
        primaryAction={{
          label: 'Build Dataset Snapshot',
          onClick: () => setSnapshotReady(true),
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

      {snapshotReady && (
        <QCNotice
          tone="success"
          title="Dataset Snapshot Built & Audited"
          detail="Snapshot SHA-256 9d72b1f4... verified with 0 shared subjects across 24 LOSO folds."
          actionLabel="Open Models Workbench"
          onAction={() => props.onNavigate('models')}
        />
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <PanelCard title="Participant & Label Mapping" subtitle="Class Balance: 48% Low Stress (<14 PSS) / 52% High Stress (>=14 PSS)">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#30333C] bg-[#202229] text-[#A5A8B1]">
                    <th className="px-3 py-2">Subject</th>
                    <th className="px-3 py-2">Consent Ref</th>
                    <th className="px-3 py-2">Epochs</th>
                    <th className="px-3 py-2">Stage</th>
                    <th className="px-3 py-2">PSS</th>
                    <th className="px-3 py-2">Label</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#30333C]">
                  {labeledSubjects.map((s) => (
                    <tr key={s.participantId}>
                      <td className="font-mono-tech px-3 py-2 font-medium text-[#F5F5F6]">{s.participantId}</td>
                      <td className="font-mono-tech px-3 py-2 text-[#80848E]">{s.consentRef}</td>
                      <td className="tnum px-3 py-2 text-[#A5A8B1]">{s.epochsCount}</td>
                      <td className="px-3 py-2 text-[#A5A8B1]">{s.protocolStage}</td>
                      <td className="tnum px-3 py-2 text-[#F5F5F6]">{s.pssScore}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            s.labelClass.startsWith('High')
                              ? 'bg-[#2E2618] text-[#E0AF5A]'
                              : 'bg-[#182B26] text-[#45B692]'
                          }`}
                        >
                          {s.labelClass}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </PanelCard>
        </div>

        <div className="lg:col-span-5">
          <PanelCard title="Subject-Disjoint Leakage Verifier (INV-04)" subtitle="Mandatory grouping prior to overlapping window slicing">
            <div className="space-y-4 text-[12px]">
              <div>
                <label htmlFor="split-strategy" className="block font-medium text-[#A5A8B1]">
                  Cross-Validation Strategy
                </label>
                <select
                  id="split-strategy"
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value as 'loso' | 'group_kfold')}
                  className="mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                >
                  <option value="loso">Leave-One-Subject-Out (LOSO)</option>
                  <option value="group_kfold">GroupKFold (k=5 subjects)</option>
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
                    Overlapping 4.0 s windows remain strictly bound to a single subject fold.
                  </p>
                </div>
              </label>

              <div className="flex items-center gap-2 rounded-lg border border-[#45B692]/40 bg-[#182B26] px-3 py-2.5 font-medium text-[#45B692]">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Leakage Audit: 0 shared subjects across Train/Val/Test</span>
              </div>
            </div>
          </PanelCard>
        </div>
      </div>
    </div>
  );
}
