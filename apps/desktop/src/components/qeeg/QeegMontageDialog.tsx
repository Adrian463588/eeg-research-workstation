import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Search } from 'lucide-react';
import { ActionButton } from '../UiControls';
import { ModalFrame } from '../WorkstationModals';
import {
  ACTION_CLS,
  CONTROL_CLS,
  type Inspection,
  type PersistedMontageConfig,
} from './qeegTypes';

type Props = {
  open: boolean;
  config: PersistedMontageConfig;
  inspection?: Inspection;
  busy?: boolean;
  error?: string;
  onClose: () => void;
  onVerify: (next: PersistedMontageConfig) => Promise<boolean>;
  onApprove: (next: PersistedMontageConfig) => Promise<boolean>;
};

export function QeegMontageDialog({
  open,
  config,
  inspection,
  busy = false,
  error = '',
  onClose,
  onVerify,
  onApprove,
}: Props) {
  const [draft, setDraft] = useState<PersistedMontageConfig>(config);
  const [search, setSearch] = useState('');
  const [localError, setLocalError] = useState('');
  const reviewerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setDraft(config);
      setLocalError('');
      setSearch('');
    }
  }, [open, config]);

  if (!open) return null;

  const missingReviewer = Boolean(draft.standard && !draft.reviewer.trim());
  const details = inspection?.channel_details ?? [];
  const recognizedCount = details.filter((row) => Boolean(row.site)).length;
  const mapping = inspection?.montage.mapping ?? {};
  const spatialExclusions = inspection?.montage.spatial_exclusions ?? {};
  const mappedCount = Object.keys(mapping).length;
  const unmappedCount = details.filter(
    (row) => !mapping[row.channel] && (!draft.useProposals || !row.site),
  ).length;
  const filteredRows = details.filter((row) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      row.channel.toLowerCase().includes(q) ||
      (row.site ?? '').toLowerCase().includes(q) ||
      row.region.toLowerCase().includes(q)
    );
  });

  function validateAliases(raw: string): string | null {
    const seen = new Set<string>();
    for (const line of raw.split('\n').map((s) => s.trim()).filter(Boolean)) {
      const parts = line.split('=').map((p) => p.trim());
      if (parts.length !== 2 || !parts[0] || !parts[1] || seen.has(parts[0])) {
        return 'Enter one unique recording label and electrode name per line, separated by =.';
      }
      seen.add(parts[0]);
    }
    return null;
  }

  function validateDraft(): boolean {
    if (draft.standard && !draft.reviewer.trim()) {
      setLocalError('Enter the researcher who reviewed this montage.');
      reviewerRef.current?.focus();
      return false;
    }
    const aliasErr = draft.standard ? validateAliases(draft.aliases) : null;
    if (aliasErr) {
      setLocalError(aliasErr);
      return false;
    }
    setLocalError('');
    return true;
  }

  function loadStandard1020() {
    setDraft((prev) => ({
      ...prev,
      standard: 'standard_1020',
      useProposals: true,
      allowSubset: true,
    }));
    setLocalError('');
    setTimeout(() => {
      if (!draft.reviewer.trim()) reviewerRef.current?.focus();
    }, 0);
  }

  const displayError = localError || error;
  const verified = Boolean(inspection && !inspection.montage.issue);

  return (
    <ModalFrame title="Review Electrode Mapping & Montage Geometry" onClose={onClose} maxWidthClass="max-w-4xl">
      <div className="grid gap-4 text-sm text-[var(--text-primary)]">
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 sm:grid-cols-4">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-[var(--text-secondary)]">Recognized 10–20</p>
            <p className="tnum text-base font-semibold">{recognizedCount} ch</p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-[var(--text-secondary)]">Mapped to Scalp</p>
            <p className="tnum text-base font-semibold text-[var(--status-success)]">{mappedCount || (draft.standard && draft.useProposals ? recognizedCount : 0)} ch</p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-[var(--text-secondary)]">Unmapped / Excluded</p>
            <p className="tnum text-base font-semibold text-[var(--status-warning)]">
              {Object.keys(spatialExclusions).length || unmappedCount} ch
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-[var(--text-secondary)]">Coordinate Source</p>
            <p className="truncate font-semibold">
              {inspection?.montage.source && inspection.montage.source !== 'unavailable'
                ? inspection.montage.source
                : draft.standard || 'Digitized only'}
            </p>
          </div>
        </div>

        <p className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 py-2 text-xs text-[var(--text-secondary)]">
          Electrical reference labels (e.g. A1, A2) are preserved in provenance without rereferencing voltages. Unknown channels such as Add_lead remain unmapped and excluded from spatial interpolation.
        </p>

        <div className="grid gap-3 md:grid-cols-2">
          <label className="grid gap-1 text-sm">
            <span>Electrode positions</span>
            <select
              className={CONTROL_CLS}
              value={draft.standard}
              onChange={(e) => {
                const nextStandard = e.target.value;
                setDraft((prev) => ({
                  ...prev,
                  standard: nextStandard,
                  useProposals: nextStandard ? true : prev.useProposals,
                  allowSubset: nextStandard ? true : prev.allowSubset,
                }));
                setLocalError('');
              }}
            >
              <option value="">Digitized head coordinates (from recording)</option>
              <option value="standard_1020">Reviewed standard 10–20 template (colin27)</option>
              <option value="standard_1005">Reviewed standard 10–05 template (colin27)</option>
            </select>
          </label>

          {draft.standard ? (
            <div className="grid gap-1 text-sm">
              <label htmlFor="dialog-montage-reviewer" className="font-medium">
                Montage reviewer <span className="text-xs font-normal text-[var(--status-error)]">(required)</span>
              </label>
              <input
                id="dialog-montage-reviewer"
                ref={reviewerRef}
                className={missingReviewer ? `${CONTROL_CLS} !border-[var(--accent-primary)]` : CONTROL_CLS}
                value={draft.reviewer}
                maxLength={80}
                placeholder="e.g. Dr. Researcher"
                aria-invalid={missingReviewer || undefined}
                aria-describedby="dialog-reviewer-help"
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, reviewer: e.target.value }));
                  setLocalError('');
                }}
              />
              <span id="dialog-reviewer-help" className="text-xs text-[var(--text-secondary)]">
                Stored in methods.json for scientific montage accountability.
              </span>
            </div>
          ) : (
            <div className="flex items-end">
              <button type="button" className={ACTION_CLS + ' w-full'} onClick={loadStandard1020}>
                Setup Standard 10–20 Proposals
              </button>
            </div>
          )}
        </div>

        {draft.standard && (
          <div className="grid gap-2">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.useProposals}
                onChange={(e) => setDraft((prev) => ({ ...prev, useProposals: e.target.checked }))}
              />
              Use reviewed scalp-site proposals from recorded labels (e.g. Fp1-A1 → Fp1, T3 → T7)
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.allowSubset}
                onChange={(e) => setDraft((prev) => ({ ...prev, allowSubset: e.target.checked }))}
              />
              Omit unmapped channels (e.g. Add_lead1–16) from scalp interpolation
            </label>
            <details className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm">
              <summary className="min-h-11 cursor-pointer py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                Custom electrode aliases (optional)
              </summary>
              <label className="mt-2 grid gap-1 text-xs text-[var(--text-secondary)]">
                Enter one reviewed mapping per line, for example <span className="font-mono">EEG Fp1=Fp1</span>.
                <textarea
                  rows={3}
                  className={CONTROL_CLS + ' mt-1 font-mono text-xs'}
                  value={draft.aliases}
                  onChange={(e) => setDraft((prev) => ({ ...prev, aliases: e.target.value }))}
                />
              </label>
            </details>
          </div>
        )}

        {displayError && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-[var(--status-error)] bg-[var(--status-error-bg)] p-3 text-xs text-[var(--text-primary)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-error)]" aria-hidden="true" />
            <span>{displayError}</span>
          </div>
        )}

        {verified && inspection && (
          <div role="status" className="flex items-center gap-2 rounded-lg border border-[var(--status-success)]/45 bg-[var(--status-success-bg)] p-3 text-xs text-[var(--text-primary)]">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
            <span>
              Verified geometry · {inspection.montage.source} ({mappedCount} scalp sites mapped, {Object.keys(spatialExclusions).length} spatially excluded).
            </span>
          </div>
        )}

        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">Channel Mapping Preview</h3>
            <label className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              <input
                type="search"
                aria-label="Filter channel mappings"
                placeholder="Filter channel or site..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="min-h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
              />
            </label>
          </div>

          <div className="max-h-60 overflow-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]" tabIndex={0}>
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]">
                <tr>
                  {['Original', 'Proposed Site', 'Ref', 'Region', 'QC', 'Coordinate Source', 'Coordinate (m)'].map((col) => (
                    <th key={col} scope="col" className="px-2.5 py-2 font-semibold">{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {filteredRows.map((row) => {
                  const mappedSite = mapping[row.channel] ?? (draft.useProposals ? row.site : null);
                  const coordSource = row.coordinate_m
                    ? (inspection?.montage.source === 'recorded_head_coordinates' ? 'Digitized' : 'Template (colin27)')
                    : mappedSite && draft.standard
                      ? 'Pending template verify'
                      : 'Unmapped (excluded)';
                  return (
                    <tr key={row.channel}>
                      <th scope="row" className="px-2.5 py-1.5 font-mono text-[var(--text-primary)]">{row.channel}</th>
                      <td className="px-2.5 py-1.5">{mappedSite ?? 'unmapped'}</td>
                      <td className="px-2.5 py-1.5 text-[var(--text-secondary)]">{row.reference ?? '—'}</td>
                      <td className="px-2.5 py-1.5 text-[var(--text-secondary)]">{row.region}</td>
                      <td className="px-2.5 py-1.5">{row.qc}</td>
                      <td className="px-2.5 py-1.5 text-[var(--text-secondary)]">{coordSource}</td>
                      <td className="px-2.5 py-1.5 font-mono text-[var(--text-secondary)]">
                        {row.coordinate_m ? row.coordinate_m.map((v) => v.toFixed(3)).join(', ') : 'Not verified'}
                      </td>
                    </tr>
                  );
                })}
                {!filteredRows.length && (
                  <tr>
                    <td colSpan={7} className="px-3 py-4 text-center text-[var(--text-secondary)]">
                      No matching channel rows.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-default)] pt-3">
          <ActionButton variant="secondary" onClick={onClose}>
            Cancel
          </ActionButton>
          <ActionButton
            variant="secondary"
            loading={busy}
            onClick={() => {
              if (!validateDraft()) return;
              void onVerify(draft);
            }}
          >
            Verify Geometry
          </ActionButton>
          <ActionButton
            variant="primary"
            loading={busy}
            onClick={() => {
              if (!validateDraft()) return;
              void onApprove(draft);
            }}
          >
            Approve & Apply Mapping
          </ActionButton>
        </div>
      </div>
    </ModalFrame>
  );
}
