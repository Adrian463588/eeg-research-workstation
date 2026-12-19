import { useState, type DragEvent, type RefObject } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  RotateCcw,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import { FieldRequirementBadge } from '../OnboardingPrimitives';
import {
  ActionButton,
  ExportArtifactPanel,
  InfoTooltip,
  SkeletonBlock,
  TableSkeleton,
} from '../UiControls';
import { PanelCard } from '../WorkstationPrimitives';
import {
  folderKey,
  formatAlternativeLabel,
  getRowStatus,
  isIncompleteGroupVisit,
  isPartialSelectionRow,
  isValidPseudonym,
  type BatchBlocker,
  type BatchRecordSummary,
  type BatchResult,
  type BatchReview,
  type BatchWizardStep,
  type MappingFilter,
  type ReviewRow,
  type StudyOverview,
} from './batchTypes';
import type { LinkedWorkspaceLookupResult } from '../../types/eeg';

const field =
  'min-h-11 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]';
const compactInput =
  'min-h-9 w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] disabled:opacity-50';
const button =
  'ws-btn min-h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-3 text-sm font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-50';
const smallBtn =
  'ws-btn min-h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-50';

export function BatchSourceStep({
  source,
  picked,
  desktop,
  busy,
  scanning,
  dragActive,
  review,
  onChangeSource,
  onClearPicked,
  onDragState,
  onDropFiles,
  onBrowse,
  onScan,
  onGoStep2,
}: {
  source: string;
  picked: string[];
  desktop: boolean;
  busy: boolean;
  scanning: boolean;
  dragActive: boolean;
  review: BatchReview | null;
  onChangeSource: (val: string) => void;
  onClearPicked: () => void;
  onDragState: (active: boolean) => void;
  onDropFiles: (e: DragEvent<HTMLDivElement>) => void;
  onBrowse: (kind: 'folder' | 'sources') => void;
  onScan: () => void;
  onGoStep2: () => void;
}) {
  return (
    <PanelCard
      title="Step 1 — Select Research Source"
      subtitle="Select a local study folder, EDF/BDF recordings, or a ZIP/RAR archive. Original files stay read-only."
      rightSlot={
        <InfoTooltip
          label="About batch sources"
          align="right"
          content="You can drop an entire cohort folder (or compressed ZIP/RAR bundle). Nested archives and vendor companion files (.dhf/.eeg/.gtr/.ifo) are excluded safely."
        />
      }
    >
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) onDragState(true);
        }}
        onDragLeave={() => onDragState(false)}
        onDrop={onDropFiles}
        className={`ws-btn rounded-xl border border-dashed p-3 transition-colors ${
          dragActive ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)]/40' : 'border-[var(--border-default)] bg-[var(--bg-canvas)]/70'
        }`}
      >
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 basis-full text-sm lg:flex-1">
            <div className="mb-1 flex items-center gap-1">
              <UploadCloud className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
              <label htmlFor="batch-source-path" className="text-[var(--text-secondary)]">
                Local source path
                <FieldRequirementBadge kind="required" />
              </label>
            </div>
            <input
              id="batch-source-path"
              className={field}
              value={source}
              disabled={busy}
              placeholder="Folder, ZIP, RAR, or EEG file"
              onChange={(event) => onChangeSource(event.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && desktop && !busy && (source.trim() || picked.length)) {
                  onScan();
                }
              }}
            />
          </div>
          <button
            className={button}
            type="button"
            disabled={!desktop || busy}
            onClick={() => onBrowse('sources')}
          >
            Browse recordings or archive
          </button>
          <button
            className={button}
            type="button"
            disabled={!desktop || busy}
            onClick={() => onBrowse('folder')}
          >
            Browse folder
          </button>
          <ActionButton
            variant="primary"
            loading={scanning}
            loadingLabel="Scanning..."
            disabled={!desktop || busy || (!source.trim() && !picked.length)}
            disabledReason={!source.trim() && !picked.length ? 'Select a local folder or archive path first.' : undefined}
            onClick={onScan}
            className="min-h-11"
          >
            Scan Recordings
          </ActionButton>
        </div>

        {picked.length > 1 && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <p className="text-[var(--text-secondary)]">{picked.length} local sources selected.</p>
            <button
              type="button"
              className={smallBtn}
              disabled={busy}
              onClick={onClearPicked}
            >
              Clear selected sources
            </button>
          </div>
        )}

        {scanning && (
          <div className="mt-4 space-y-2" role="status" aria-label="Scanning EEG sources">
            <p className="text-sm text-[var(--text-secondary)]">Reading source inventory and discovering EDF/BDF groups…</p>
            <TableSkeleton rows={3} />
          </div>
        )}

        {!scanning && review && review.groups.length === 0 && (
          <p role="status" className="mt-3 rounded-lg border border-[var(--status-warning)]/45 bg-[var(--status-warning-bg)]/50 px-3 py-2 text-sm text-[var(--status-warning)]">
            No supported recordings found. Select a folder or archive containing EDF, BDF, or FIF recordings.
          </p>
        )}

        {!scanning && review && review.groups.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--status-success)]/35 bg-[var(--status-success-bg)]/65 px-3 py-2 text-xs text-[var(--text-primary)]">
            <span>
              Last scan found <strong className="tnum text-[var(--status-success)]">{review.groups.length}</strong> logical recording(s).
            </span>
            <ActionButton variant="secondary" size="sm" onClick={onGoStep2}>
              View Research Overview
            </ActionButton>
          </div>
        )}
      </div>
    </PanelCard>
  );
}

export function BatchOverviewStep({
  review,
  study,
  measuringStudy,
  busy,
  unresolvedCount,
  onRemeasure,
  onBack,
  onNext,
}: {
  review: BatchReview;
  study: StudyOverview | null;
  measuringStudy: boolean;
  busy: boolean;
  unresolvedCount: number;
  onRemeasure: () => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const skippedEntries = Object.entries(review.ignored).reduce((sum, [, count]) => sum + count, 0);
  const invalidRecordings = study?.recordings.filter((rec) => !rec.verified) ?? [];
  const folderEntries = study ? Object.entries(study.source_folders) : [];

  return (
    <PanelCard
      title="Step 2 — Research Overview"
      subtitle="Verify header health, alternate EDF/BDF pairs, channel compatibility, and discovered Excel workbooks."
      rightSlot={
        <ActionButton
          variant="secondary"
          size="sm"
          loading={measuringStudy}
          loadingLabel="Measuring..."
          disabled={busy}
          onClick={onRemeasure}
        >
          Measure research overview
        </ActionButton>
      }
    >
      {measuringStudy && !study ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Loading research overview metrics">
          {[1, 2, 3, 4].map((idx) => (
            <SkeletonBlock key={idx} className="h-24" />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5">
              <p className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                Logical Recordings
              </p>
              <p className="tnum mt-1 text-lg font-semibold text-[var(--status-success)]">
                {study
                  ? `${study.validated_recordings} / ${study.recordings.length} valid`
                  : `${review.groups.length} discovered`}
              </p>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {study ? 'Headers verified read-only' : 'Run Measure to inspect headers'}
              </p>
            </div>

            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5">
              <p className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                EDF / BDF Source Pairs
              </p>
              <p className={`tnum mt-1 text-lg font-semibold ${unresolvedCount > 0 ? 'text-[var(--status-warning)]' : 'text-[var(--status-success)]'}`}>
                {unresolvedCount > 0 ? `${unresolvedCount} require review` : 'All resolved'}
              </p>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {review.groups.filter((g) => g.alternatives.length > 1).length} paired acquisition(s) total
              </p>
            </div>

            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5">
              <p className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                Channels &amp; Duration
              </p>
              <p className="tnum mt-1 text-lg font-semibold text-[var(--text-primary)]">
                {study ? `${study.channels.length} ch · ${(study.duration_s / 60).toFixed(1)} min` : 'Pending measure'}
              </p>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {study ? 'Measured from validated recording headers' : `${review.member_count} files scanned`}
              </p>
            </div>

            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5">
              <p className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                Skipped &amp; Workbooks
              </p>
              <p className="tnum mt-1 text-lg font-semibold text-[var(--text-primary)]">
                {skippedEntries} skipped · {study?.workbooks.length ?? 0} workbooks
              </p>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {(review.expanded_bytes / 1024 ** 2).toFixed(1)} MiB declared across {review.member_count} files
              </p>
            </div>
          </div>

          {Object.keys(review.ignored).length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs text-[var(--text-secondary)]">
              {Object.entries(review.ignored).map(([type, count]) => (
                <span key={type} className="rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1">
                  {count} {type.replaceAll('_', ' ')} entries skipped
                </span>
              ))}
            </div>
          )}

          {invalidRecordings.length > 0 && (
            <div className="rounded-lg border border-[var(--status-error)]/45 bg-[var(--status-error-bg)]/60 p-3 text-xs text-[var(--status-error)]">
              <p className="font-semibold">
                {invalidRecordings.length} recording header(s) reported issues and can be excluded in Step 3:
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[var(--text-primary)]">
                {invalidRecordings.slice(0, 5).map((rec) => (
                  <li key={rec.recording_id}>
                    <span className="font-mono-tech">{rec.recording_id}</span>: {rec.reason || 'Unreadable header'}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {study && study.workbooks.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Excel Workbook Discovered</th>
                    <th className="px-3 py-2 font-semibold">Sheets</th>
                    <th className="px-3 py-2 font-semibold">Remark Rows</th>
                    <th className="px-3 py-2 font-semibold">Candidates</th>
                    <th className="px-3 py-2 font-semibold">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)] text-[var(--text-primary)]">
                  {study.workbooks.map((book) => (
                    <tr key={book.name}>
                      <td className="px-3 py-2 font-mono-tech break-all">{book.name}</td>
                      <td className="tnum px-3 py-2">{book.worksheets}</td>
                      <td className="tnum px-3 py-2">{book.interval_rows}</td>
                      <td className="tnum px-3 py-2">{book.unique_candidates}</td>
                      <td className="px-3 py-2 text-[var(--text-secondary)]">
                        {book.ambiguous} ambiguous · {book.unmatched} unmatched
                        {book.reason ? ` (${book.reason})` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {folderEntries.length > 0 && (
            <details className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-secondary)]">
              <summary className="cursor-pointer font-semibold text-[var(--text-primary)]">
                Folder inventory ({folderEntries.length} source folders)
              </summary>
              <div className="mt-2.5 grid max-h-44 grid-cols-2 gap-1.5 overflow-y-auto sm:grid-cols-3 md:grid-cols-4">
                {folderEntries.map(([name, count]) => (
                  <div
                    key={name}
                    className="flex items-center justify-between gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5"
                    title={name}
                  >
                    <span className="truncate text-[var(--text-primary)]">{name}</span>
                    <span className="tnum shrink-0 font-semibold text-[var(--text-muted)]">{count}</span>
                  </div>
                ))}
              </div>
            </details>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3.5 py-3">
            <p className="text-sm text-[var(--text-primary)]">
              {review.groups.length} recordings found.{' '}
              {unresolvedCount > 0
                ? `Review ${unresolvedCount} EDF/BDF source pair(s) before processing.`
                : 'Sources ready. Review participant IDs or optional metadata next.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <ActionButton variant="secondary" icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />} onClick={onBack}>
                Back to Source
              </ActionButton>
              <ActionButton
                variant="primary"
                icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                onClick={onNext}
              >
                Review Recordings
              </ActionButton>
            </div>
          </div>
        </div>
      )}
    </PanelCard>
  );
}

const PAGE_SIZE = 25;

export function BatchMappingTableStep({
  review,
  study,
  busy,
  unresolvedCount,
  includedCount,
  issuesCount,
  scopeFolder,
  scopeGroup,
  scopeVisit,
  groupSearch,
  groupFilter,
  page,
  showAllGroups,
  selectedIds,
  canUndo,
  undoCount,
  overwriteCustomSources,
  overwriteCustomMeta,
  onChangeScopeFolder,
  onChangeScopeGroup,
  onChangeScopeVisit,
  onChangeSearch,
  onChangeFilter,
  onChangePage,
  onToggleShowAll,
  onToggleOverwriteSources,
  onToggleOverwriteMeta,
  onBulkResolveFormat,
  onBulkApplyGroupVisit,
  onUndo,
  onToggleRowSelected,
  onSelectAllVisible,
  onClearSelection,
  onAmendRow,
  onBack,
  onNext,
}: {
  review: BatchReview;
  study: StudyOverview | null;
  busy: boolean;
  unresolvedCount: number;
  includedCount: number;
  issuesCount: number;
  scopeFolder: string;
  scopeGroup: string;
  scopeVisit: ReviewRow['visit'];
  groupSearch: string;
  groupFilter: MappingFilter;
  page: number;
  showAllGroups: boolean;
  selectedIds: Set<string>;
  canUndo: boolean;
  undoCount: number;
  overwriteCustomSources: boolean;
  overwriteCustomMeta: boolean;
  onChangeScopeFolder: (val: string) => void;
  onChangeScopeGroup: (val: string) => void;
  onChangeScopeVisit: (val: ReviewRow['visit']) => void;
  onChangeSearch: (val: string) => void;
  onChangeFilter: (f: MappingFilter) => void;
  onChangePage: (page: number) => void;
  onToggleShowAll: () => void;
  onToggleOverwriteSources: (val: boolean) => void;
  onToggleOverwriteMeta: (val: boolean) => void;
  onBulkResolveFormat: (ext: 'BDF' | 'EDF') => void;
  onBulkApplyGroupVisit: () => void;
  onUndo: () => void;
  onToggleRowSelected: (rowId: string) => void;
  onSelectAllVisible: (rowIds: string[]) => void;
  onClearSelection: () => void;
  onAmendRow: (groupId: string, values: Partial<ReviewRow>) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [tipDismissed, setTipDismissed] = useState(false);

  const studyMap = new Map(study?.recordings.map((r) => [r.recording_id, r]) ?? []);
  const q = groupSearch.trim().toLowerCase();
  const filteredGroups = review.groups.filter((row) => {
    const rowSt = getRowStatus(row, studyMap.get(row.id));
    if (groupFilter === 'unresolved' && rowSt.kind !== 'unresolved') return false;
    if (groupFilter === 'included' && row.excluded) return false;
    if (groupFilter === 'excluded' && !row.excluded) return false;
    if (groupFilter === 'issues' && rowSt.kind !== 'invalid' && rowSt.kind !== 'unresolved') return false;
    if (!q) return true;
    return (
      row.id.toLowerCase().includes(q) ||
      row.participant.toLowerCase().includes(q) ||
      row.folder.toLowerCase().includes(q) ||
      row.stem.toLowerCase().includes(q) ||
      (row.study_group ?? '').toLowerCase().includes(q)
    );
  });

  const totalPages = Math.max(1, Math.ceil(filteredGroups.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const displayedGroups = showAllGroups
    ? filteredGroups
    : filteredGroups.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const hasPairedFiles = review.groups.some((row) => row.alternatives.length > 1);
  const canApplyBulkMeta =
    Boolean(scopeVisit) &&
    /^[a-z0-9][a-z0-9_-]{0,31}$/i.test(scopeGroup.trim()) &&
    (selectedIds.size > 0 || Boolean(scopeFolder));

  return (
    <PanelCard
      title="Step 3 — Review Participants & Sources"
      subtitle={`${includedCount} included · ${review.groups.length - includedCount} excluded · ${unresolvedCount} unresolved pair(s)`}
      rightSlot={
        <div className="flex items-center gap-2">
          {canUndo && (
            <ActionButton
              variant="secondary"
              size="sm"
              disabled={busy}
              icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={onUndo}
            >
              Undo ({undoCount})
            </ActionButton>
          )}
          <InfoTooltip
            label="Batch disambiguation policy"
            align="right"
            content="Duplicate EDF/BDF pairs for one participant require selecting one source before processing. Manual per-row overrides remain locked against bulk edits unless you check Overwrite."
          />
        </div>
      }
    >
      <div className="space-y-4">
        {unresolvedCount > 0 && !tipDismissed && (
          <div
            role="status"
            className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[var(--status-warning)]/45 bg-[var(--status-warning-bg)]/45 px-3.5 py-2.5 text-xs text-[var(--status-warning)]"
          >
            <span>
              <strong>EDF/BDF ambiguity:</strong> Both formats were found for {unresolvedCount} recording(s). Review their metadata and select the appropriate source before processing.
            </span>
            <button
              type="button"
              aria-label="Dismiss EDF/BDF guidance"
              onClick={() => setTipDismissed(true)}
              className="rounded p-0.5 text-[var(--status-warning)] hover:bg-[var(--bg-surface-raised)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {hasPairedFiles && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['BDF', 'EDF'] as const).map((ext) => (
                <button
                  key={ext}
                  type="button"
                  data-onboarding-target={ext === 'BDF' ? 'batch-choose-bdf' : undefined}
                  className={button}
                  disabled={busy}
                  onClick={() => onBulkResolveFormat(ext)}
                >
                  Choose {ext} for unresolved pairs
                </button>
              ))}
              <InfoTooltip
                label="About EDF vs BDF pairs"
                content="BDF preserves 24-bit ADC precision while EDF stores 16-bit. Manual per-row choices are preserved automatically."
              />
            </div>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={overwriteCustomSources}
                disabled={busy}
                onChange={(e) => onToggleOverwriteSources(e.target.checked)}
              />
              <span>Overwrite manual source overrides</span>
            </label>
          </div>
        )}

        <div className="space-y-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <span>
                Multi-group / pre-post study assignment (leave blank when processing a single cohort):
              </span>
              <FieldRequirementBadge kind="optional" />
              <InfoTooltip
                label="About study group"
                content="Assign a study group only when supported by the research protocol. Labels are never guessed from folder names."
              />
            </p>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={overwriteCustomMeta}
                disabled={busy}
                onChange={(e) => onToggleOverwriteMeta(e.target.checked)}
              />
              <span>Overwrite manual group/visit edits</span>
            </label>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <label className="grid gap-1 text-xs text-[var(--text-secondary)]">
              <span>{selectedIds.size > 0 ? `Target (${selectedIds.size} selected rows)` : 'Source folder'}</span>
              <select
                className={compactInput}
                disabled={busy || selectedIds.size > 0}
                value={scopeFolder}
                onChange={(e) => onChangeScopeFolder(e.target.value)}
              >
                <option value="">Choose a folder</option>
                {[...new Set(review.groups.map(folderKey))].map((key) => (
                  <option value={key} key={key}>
                    {key}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs text-[var(--text-secondary)]">
              <span>Folder study group</span>
              <input
                className={compactInput}
                disabled={busy}
                placeholder="e.g., control"
                value={scopeGroup}
                onChange={(e) => onChangeScopeGroup(e.target.value)}
              />
            </label>
            <div>
              <div className="mb-1 flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                <label htmlFor="batch-scope-visit">Folder visit</label>
                <InfoTooltip
                  label="About measurement visit"
                  content="Use the verified session label, such as Pre or Post, when available."
                />
              </div>
              <select
                id="batch-scope-visit"
                className={compactInput}
                disabled={busy}
                value={scopeVisit}
                onChange={(e) => onChangeScopeVisit(e.target.value as ReviewRow['visit'])}
              >
                <option value="">Choose visit</option>
                <option value="pre">Pre</option>
                <option value="post">Post</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                className={`${smallBtn} w-full`}
                disabled={busy || !canApplyBulkMeta}
                title={!canApplyBulkMeta ? 'Select rows or a folder, enter group name, and pick Pre/Post visit.' : undefined}
                onClick={onBulkApplyGroupVisit}
              >
                {selectedIds.size > 0 ? `Apply to ${selectedIds.size} selected` : 'Assign group and visit to folder'}
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--border-default)] py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All (${review.groups.length})` },
                { id: 'unresolved', label: `Unresolved pairs (${unresolvedCount})` },
                { id: 'included', label: `Included (${includedCount})` },
                { id: 'excluded', label: `Excluded (${review.groups.length - includedCount})` },
                { id: 'issues', label: `Issues (${issuesCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={groupFilter === tab.id}
                onClick={() => onChangeFilter(tab.id)}
                className={`ws-btn min-h-8 rounded-md border px-2.5 font-medium ${
                  groupFilter === tab.id
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {displayedGroups.length > 0 && (
              <button
                type="button"
                className={smallBtn}
                disabled={busy}
                onClick={() =>
                  selectedIds.size > 0
                    ? onClearSelection()
                    : onSelectAllVisible(displayedGroups.map((r) => r.id))
                }
              >
                {selectedIds.size > 0 ? `Clear selection (${selectedIds.size})` : 'Select visible rows'}
              </button>
            )}
            <input
              aria-label="Filter acquisitions"
              value={groupSearch}
              onChange={(e) => onChangeSearch(e.target.value)}
              placeholder="Search participant, folder, stem..."
              className="h-9 w-56 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </div>
        </div>

        {filteredGroups.length === 0 ? (
          <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-sm">
            <span className="text-[var(--text-secondary)]">No acquisitions match the current filter.</span>
            <ActionButton
              variant="secondary"
              size="sm"
              onClick={() => {
                onChangeFilter('all');
                onChangeSearch('');
              }}
            >
              Reset Filter
            </ActionButton>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
            <table aria-label="Batch participant and recording mapping table" className="w-full min-w-[820px] text-left text-xs">
              <thead className="border-b border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
                <tr>
                  <th className="w-9 px-2.5 py-2.5">
                    <span className="sr-only">Select</span>
                  </th>
                  <th className="w-32 px-2.5 py-2.5 font-semibold">Participant</th>
                  <th className="px-2.5 py-2.5 font-semibold">Source Folder</th>
                  <th className="px-2.5 py-2.5 font-semibold">Recording</th>
                  <th className="min-w-44 px-2.5 py-2.5 font-semibold">Source Format</th>
                  <th className="w-28 px-2.5 py-2.5 font-semibold">Group</th>
                  <th className="w-32 min-w-[124px] px-2.5 py-2.5 font-semibold">Visit</th>
                  <th className="w-28 px-2.5 py-2.5 font-semibold">Status</th>
                  <th className="w-20 px-2.5 py-2.5 text-center font-semibold">Exclude</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {displayedGroups.map((row) => {
                  const sRec = studyMap.get(row.id);
                  const status = getRowStatus(row, sRec);
                  const badId = !row.excluded && !isValidPseudonym(row.participant);
                  const badPair = isIncompleteGroupVisit(row);
                  const isPartialRow = isPartialSelectionRow(row, sRec);
                  const isChecked = selectedIds.has(row.id);

                  const badgeCls =
                    status.kind === 'ready'
                      ? isPartialRow
                        ? 'border-[var(--status-warning)]/45 bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                        : 'border-[var(--status-success)]/40 bg-[var(--status-success-bg)] text-[var(--status-success)]'
                      : status.kind === 'unresolved'
                        ? 'border-[var(--status-warning)]/45 bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                        : status.kind === 'invalid'
                          ? 'border-[var(--status-error)]/50 bg-[var(--status-error-bg)] text-[var(--status-error)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-muted)]';

                  return (
                    <tr
                      key={row.id}
                      className={`transition-colors hover:bg-[var(--bg-surface)] ${
                        row.excluded ? 'opacity-60' : ''
                      }`}
                    >
                      <td className="px-2.5 py-2">
                        <input
                          type="checkbox"
                          aria-label={`Select row ${row.id}`}
                          checked={isChecked}
                          disabled={busy}
                          onChange={() => onToggleRowSelected(row.id)}
                        />
                      </td>
                      <td className="px-2.5 py-2">
                        <input
                          aria-label={`Participant for ${row.id}`}
                          className={`${compactInput} ${badId ? 'border-[var(--status-error)]' : ''}`}
                          disabled={busy}
                          value={row.participant}
                          onChange={(e) => onAmendRow(row.id, { participant: e.target.value })}
                        />
                      </td>
                      <td className="max-w-44 truncate px-2.5 py-2 text-[var(--text-secondary)]" title={row.folder}>
                        {row.folder}
                      </td>
                      <td className="px-2.5 py-2">
                        <div className="font-mono-tech text-[var(--text-primary)]">{row.stem}</div>
                        <div className="tnum text-[10px] text-[var(--text-muted)]">
                          {sRec
                            ? sRec.reason ??
                              `${sRec.channels?.length ?? 0} ch · ${sRec.sfreq_hz ?? 0} Hz · ${(sRec.duration_s ?? 0).toFixed(1)}s`
                            : row.id}
                        </div>
                      </td>
                      <td className="px-2.5 py-2">
                        <div className="flex items-center gap-1">
                          <select
                            aria-label={`Source format for ${row.id}`}
                            className={`${compactInput} ${!row.excluded && !row.selected ? 'border-[var(--status-warning)]' : ''}`}
                            disabled={busy || row.excluded}
                            value={row.selected ?? ''}
                            onChange={(e) =>
                              onAmendRow(row.id, {
                                selected: e.target.value || null,
                                customSource: Boolean(e.target.value),
                              })
                            }
                          >
                            <option value="">Choose one source</option>
                            {row.alternatives.map((entry) => (
                              <option key={entry.ref} value={entry.ref}>
                                {formatAlternativeLabel(entry)}
                              </option>
                            ))}
                          </select>
                          {row.customSource && (
                            <span
                              title="Manually selected source is preserved from bulk overwrites"
                              className="shrink-0 rounded border border-[var(--status-success)]/40 bg-[var(--status-success-bg)] px-1 py-0.5 text-[9px] font-semibold text-[var(--status-success)]"
                            >
                              Custom
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2">
                        <input
                          aria-label={`Study group for ${row.id}`}
                          className={`${compactInput} ${badPair ? 'border-[var(--status-error)]' : ''}`}
                          disabled={busy || row.excluded}
                          placeholder="—"
                          value={row.study_group ?? ''}
                          onChange={(e) =>
                            onAmendRow(row.id, { study_group: e.target.value, customMeta: true })
                          }
                        />
                      </td>
                      <td className="px-2.5 py-2">
                        <select
                          aria-label={`Measurement visit for ${row.id}`}
                          className={`${compactInput} ${badPair ? 'border-[var(--status-error)]' : ''}`}
                          disabled={busy || row.excluded}
                          value={row.visit ?? ''}
                          onChange={(e) =>
                            onAmendRow(row.id, {
                              visit: e.target.value as ReviewRow['visit'],
                              customMeta: true,
                            })
                          }
                        >
                          <option value="">Unassigned</option>
                          <option value="pre">Pre</option>
                          <option value="post">Post</option>
                        </select>
                      </td>
                      <td className="px-2.5 py-2">
                        <span
                          title={status.reason}
                          className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${badgeCls}`}
                        >
                          {status.label}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 text-center">
                        <input
                          type="checkbox"
                          aria-label={`Exclude ${row.id}`}
                          checked={Boolean(row.excluded)}
                          disabled={busy}
                          onChange={(e) => onAmendRow(row.id, { excluded: e.target.checked })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {filteredGroups.length > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span className="tnum">
              {showAllGroups
                ? `Showing all ${filteredGroups.length} acquisitions`
                : `Page ${safePage + 1} of ${totalPages} (${filteredGroups.length} acquisitions)`}
            </span>
            <div className="flex items-center gap-2">
              {!showAllGroups && (
                <>
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    disabled={safePage === 0}
                    onClick={() => onChangePage(Math.max(0, safePage - 1))}
                  >
                    Previous
                  </ActionButton>
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    disabled={safePage + 1 >= totalPages}
                    onClick={() => onChangePage(Math.min(totalPages - 1, safePage + 1))}
                  >
                    Next
                  </ActionButton>
                </>
              )}
              <ActionButton variant="ghost" size="sm" onClick={onToggleShowAll}>
                {showAllGroups ? 'Paginate (25/page)' : 'Show all'}
              </ActionButton>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
          <ActionButton variant="secondary" icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />} onClick={onBack}>
            Back to Overview
          </ActionButton>
          <ActionButton
            variant="primary"
            icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            onClick={onNext}
          >
            Continue to Configuration
          </ActionButton>
        </div>
      </div>
    </PanelCard>
  );
}

export function BatchConfigStep({
  output,
  preset,
  seconds,
  overlap,
  labels,
  design,
  feature,
  reference,
  advancedOpen,
  busy,
  preApprovalBlockers,
  onChangeOutput,
  onBrowseOutput,
  onChangePreset,
  onToggleAdvanced,
  onChangeSeconds,
  onChangeOverlap,
  onChangeLabels,
  onBrowseLabels,
  onChangeDesign,
  onChangeFeature,
  onChangeReference,
  onResolveBlocker,
  enableQeeg = true,
  onChangeEnableQeeg,
  qeegPreset = 'research',
  onChangeQeegPreset,
  qeegMetric = 'absolute_uv2',
  onChangeQeegMetric,
  onBack,
  onNext,
}: {
  output: string;
  preset: string;
  seconds: string;
  overlap: string;
  labels: string;
  design: string;
  feature: string;
  reference: string;
  advancedOpen: boolean;
  busy: boolean;
  preApprovalBlockers: BatchBlocker[];
  enableQeeg?: boolean;
  onChangeEnableQeeg?: (v: boolean) => void;
  qeegPreset?: string;
  onChangeQeegPreset?: (v: string) => void;
  qeegMetric?: string;
  onChangeQeegMetric?: (v: string) => void;
  onChangeOutput: (v: string) => void;
  onBrowseOutput: () => void;
  onChangePreset: (v: string) => void;
  onToggleAdvanced: () => void;
  onChangeSeconds: (v: string) => void;
  onChangeOverlap: (v: string) => void;
  onChangeLabels: (v: string) => void;
  onBrowseLabels: () => void;
  onChangeDesign: (v: string) => void;
  onChangeFeature: (v: string) => void;
  onChangeReference: (v: string) => void;
  onResolveBlocker: (b: BatchBlocker) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [copiedOut, setCopiedOut] = useState(false);

  return (
    <PanelCard
      title="Step 4 — Processing Configuration"
      subtitle="Choose your output directory and quality preset. Epoching and optional research table settings live in Advanced Settings."
    >
      <fieldset disabled={busy} className="space-y-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 basis-full text-sm lg:flex-1">
            <div className="mb-1 flex items-center gap-1">
              <label htmlFor="batch-output-folder" className="text-[var(--text-primary)]">
                Output folder
                <FieldRequirementBadge kind="required" />
              </label>
              <InfoTooltip
                label="Destination guidance"
                content="Choose a separate folder for processed results; original EEG files remain unchanged."
              />
            </div>
            <div className="flex items-center gap-1.5">
              <input
                id="batch-output-folder"
                className={field}
                value={output}
                title={output || undefined}
                placeholder="Select a separate destination folder..."
                onChange={(e) => onChangeOutput(e.target.value)}
              />
              {output.trim() && (
                <button
                  type="button"
                  aria-label="Copy output path"
                  onClick={() => {
                    void navigator.clipboard?.writeText(output);
                    setCopiedOut(true);
                    window.setTimeout(() => setCopiedOut(false), 1500);
                  }}
                  className="ws-btn flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {copiedOut ? <Check className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                </button>
              )}
            </div>
          </div>
          <button type="button" className={button} onClick={onBrowseOutput}>
            Choose output folder
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <div className="mb-1 flex items-center gap-1 text-sm">
              <label htmlFor="batch-cleaning-preset">
                Cleaning preset
                <FieldRequirementBadge kind="optional" />
              </label>
              <InfoTooltip
                label="About cleaning presets"
                content="Research default uses 500 µV clipping and 0.1 µV flatline thresholds; Strict amplitude QC tightens rejection to 250 µV / 0.5 µV."
              />
            </div>
            <select
              id="batch-cleaning-preset"
              className={field}
              value={preset}
              onChange={(e) => onChangePreset(e.target.value)}
            >
              <option value="research">Research default</option>
              <option value="strict">Strict amplitude QC</option>
            </select>
            <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
              {preset === 'strict'
                ? 'Active limits: 250 µV ceiling · 0.5 µV flatline · 1–40 Hz bandpass · CAR reference.'
                : 'Active limits: 500 µV ceiling · 0.1 µV flatline · 1–40 Hz bandpass · CAR reference.'}
            </p>
          </div>

          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs">
            <p className="font-semibold text-[var(--text-primary)]">Processing Readiness</p>
            {preApprovalBlockers.length === 0 ? (
              <p className="mt-1 flex items-center gap-1.5 text-[var(--status-success)]">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                All participant sources and output paths are valid. Ready for Step 5 approval.
              </p>
            ) : (
              <div className="mt-1 space-y-1 text-[var(--status-warning)]">
                <p>Remaining before batch start: {preApprovalBlockers.map((b) => b.label).join(' · ')}</p>
                {preApprovalBlockers[0].step !== 4 && (
                  <button
                    type="button"
                    className="underline hover:text-[var(--text-primary)]"
                    onClick={() => onResolveBlocker(preApprovalBlockers[0])}
                  >
                    {preApprovalBlockers[0].actionLabel}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]">
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={onToggleAdvanced}
            className="ws-btn flex min-h-11 w-full items-center justify-between px-4 py-2 text-left text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
          >
            <span className="flex items-center gap-2">
              <span>Advanced Settings</span>
              <span className="text-xs font-normal text-[var(--text-muted)]">
                Epoch {seconds}s · {overlap}% overlap · Optional flat mapping &amp; study test
              </span>
            </span>
            {advancedOpen ? (
              <ChevronUp className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
            )}
          </button>

          {advancedOpen && (
            <div className="space-y-4 border-t border-[var(--border-default)] p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm">
                  <span className="mb-1 block">Epoch duration (seconds)</span>
                  <input
                    id="batch-epoch-duration"
                    className={field}
                    type="number"
                    min="1"
                    max="30"
                    value={seconds}
                    onChange={(e) => onChangeSeconds(e.target.value)}
                  />
                </label>
                <div>
                  <div className="mb-1 flex items-center gap-1 text-sm">
                    <label htmlFor="batch-epoch-overlap">Epoch overlap (%)</label>
                    <InfoTooltip
                      label="About epoch overlap"
                      content="50% overlap generates sliding windows every half-duration without crossing subject boundaries during ML splits."
                    />
                  </div>
                  <input
                    id="batch-epoch-overlap"
                    className={field}
                    type="number"
                    min="0"
                    max="75"
                    value={overlap}
                    onChange={(e) => onChangeOverlap(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-0 basis-full text-sm lg:flex-1">
                  <div className="mb-1 flex items-center gap-1">
                    <label htmlFor="batch-condition-mapping">
                      Verified condition mapping (CSV/XLSX, optional)
                      <FieldRequirementBadge kind="optional" />
                    </label>
                    <InfoTooltip
                      label="About condition mapping vs Excel Time Frame"
                      content="Use only a flat CSV/XLSX table with participant_id, recording_id, condition. Multi-sheet Excel Time Frame workbooks belong in Research Workbench -> Timeline."
                    />
                  </div>
                  <input
                    id="batch-condition-mapping"
                    className={field}
                    value={labels}
                    placeholder="Optional flat condition table (leave empty for Excel Time Frame workbooks)"
                    onChange={(e) => onChangeLabels(e.target.value)}
                  />
                </div>
                <button type="button" className={button} onClick={onBrowseLabels}>
                  Browse mapping
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-sm">
                  <span className="mb-1 inline-flex items-center gap-1">
                    Study test
                    <FieldRequirementBadge kind="optional" />
                  </span>
                  <select
                    className={field}
                    value={design}
                    onChange={(e) => onChangeDesign(e.target.value)}
                  >
                    <option value="">Descriptives and correlations</option>
                    <option value="one_sample_t">One-sample t-test</option>
                    <option value="welch_t">Welch independent t-test</option>
                    <option value="paired_t">Paired t-test</option>
                    <option value="one_way_anova">One-way ANOVA</option>
                    <option value="welch_anova">Welch ANOVA</option>
                    <option value="rm_anova">Repeated-measures ANOVA</option>
                  </select>
                </label>
                {design && (
                  <label className="text-sm">
                    <span className="mb-1 block">Feature</span>
                    <select className={field} value={feature} onChange={(e) => onChangeFeature(e.target.value)}>
                      <option value="rms_uv">RMS</option>
                      <option value="mean_uv">Mean amplitude</option>
                      <option value="alpha_abs_uv2">Alpha power</option>
                    </select>
                  </label>
                )}
                {design === 'one_sample_t' && (
                  <label className="text-sm">
                    <span className="mb-1 block">Reference mean</span>
                    <input
                      id="batch-reference-mean"
                      className={field}
                      type="number"
                      step="any"
                      value={reference}
                      onChange={(e) => onChangeReference(e.target.value)}
                    />
                  </label>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4 text-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              <span className="font-semibold text-[var(--text-primary)]">QEEG Brain Mapping Integration</span>
            </div>
            <label className="flex items-center gap-2 cursor-pointer font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={enableQeeg}
                onChange={(e) => onChangeEnableQeeg?.(e.target.checked)}
                className="accent-[var(--accent-primary)] h-4 w-4 rounded"
              />
              <span>Generate QEEG Brain Maps for all participants</span>
            </label>
          </div>
          <p className="text-[var(--text-secondary)]">
            Automatically configure MNE spectral topographies (Delta, Theta, Alpha, Beta, Gamma) and channel band powers for all eligible participants in this cohort.
          </p>
          {enableQeeg && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="grid gap-1">
                <span className="text-[var(--text-secondary)]">Band Preset</span>
                <select
                  className={field + ' !min-h-9 !py-1 text-xs'}
                  value={qeegPreset}
                  onChange={(e) => onChangeQeegPreset?.(e.target.value)}
                >
                  <option value="research">Research 5-band (Delta–Gamma 30–45 Hz)</option>
                  <option value="limited_gamma">Research 5-band (Limited Gamma 30–40 Hz)</option>
                  <option value="four_band">Research 4-band (1–30 Hz)</option>
                  <option value="eeg32">EEG32 6-band</option>
                </select>
              </label>
              <label className="grid gap-1">
                <span className="text-[var(--text-secondary)]">Power Metric</span>
                <select
                  className={field + ' !min-h-9 !py-1 text-xs'}
                  value={qeegMetric}
                  onChange={(e) => onChangeQeegMetric?.(e.target.value)}
                >
                  <option value="absolute_uv2">Absolute Power (µV²)</option>
                  <option value="relative_percent">Relative Power (%)</option>
                  <option value="log_power_db">Log Power (dB)</option>
                </select>
              </label>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
          <ActionButton variant="secondary" icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />} onClick={onBack}>
            Back to Participants
          </ActionButton>
          <ActionButton
            variant="primary"
            icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            onClick={onNext}
          >
            Review &amp; Start
          </ActionButton>
        </div>
      </fieldset>
    </PanelCard>
  );
}

export function BatchReviewStartStep({
  review,
  includedCount,
  unresolvedCount,
  output,
  preset,
  seconds,
  overlap,
  labels,
  approved,
  partialCount,
  headerMismatchCount = 0,
  isArchiveSource,
  partialApproved,
  partialReviewer,
  busy,
  working,
  measuringStudy,
  ready,
  blockers,
  preApprovalBlockers,
  enableQeeg = true,
  qeegPreset = 'research',
  qeegMetric = 'absolute_uv2',
  onToggleApproved,
  onTogglePartialApproved,
  onChangePartialReviewer,
  onResolveBlocker,
  onBack,
  onStart,
}: {
  review: BatchReview;
  includedCount: number;
  unresolvedCount: number;
  output: string;
  preset: string;
  seconds: string;
  overlap: string;
  labels: string;
  approved: boolean;
  partialCount: number;
  headerMismatchCount?: number;
  isArchiveSource: boolean;
  partialApproved: boolean;
  partialReviewer: string;
  busy: boolean;
  working: boolean;
  measuringStudy: boolean;
  ready: boolean;
  blockers: BatchBlocker[];
  preApprovalBlockers: BatchBlocker[];
  enableQeeg?: boolean;
  qeegPreset?: string;
  qeegMetric?: string;
  onToggleApproved: (val: boolean) => void;
  onTogglePartialApproved: (val: boolean) => void;
  onChangePartialReviewer: (val: string) => void;
  onResolveBlocker: (b: BatchBlocker) => void;
  onBack: () => void;
  onStart: () => void;
}) {
  const excludedCount = review.groups.length - includedCount;
  const pairedResolved = review.groups.filter((g) => !g.excluded && Boolean(g.selected)).length;
  const assignedMeta = review.groups.filter((g) => !g.excluded && Boolean(g.study_group) && Boolean(g.visit)).length;

  return (
    <PanelCard
      title="Step 5 — Review & Start"
      subtitle="Verify approved participant selections and output settings before starting offline preprocessing."
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs">
            <p className="text-[var(--text-muted)] uppercase">Participants Selected</p>
            <p className="tnum mt-1 text-sm font-semibold text-[var(--text-primary)]">
              {includedCount} included · {excludedCount} excluded
            </p>
          </div>
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs">
            <p className="text-[var(--text-muted)] uppercase">Source Pairs Resolved</p>
            <p className={`tnum mt-1 text-sm font-semibold ${unresolvedCount > 0 ? 'text-[var(--status-warning)]' : 'text-[var(--status-success)]'}`}>
              {pairedResolved} / {includedCount} resolved
            </p>
          </div>
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs">
            <p className="text-[var(--text-muted)] uppercase">Group / Visit Assigned</p>
            <p className="tnum mt-1 text-sm font-semibold text-[var(--text-primary)]">
              {assignedMeta > 0 ? `${assignedMeta} labeled row(s)` : 'Single cohort (none assigned)'}
            </p>
          </div>
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs sm:col-span-2">
            <p className="text-[var(--text-muted)] uppercase">Output Destination</p>
            <p className="font-mono-tech mt-1 truncate text-sm font-semibold text-[var(--text-primary)]" title={output || undefined}>
              {output.trim() ? output : 'Not selected yet'}
            </p>
          </div>
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs">
            <p className="text-[var(--text-muted)] uppercase">Preset &amp; Epochs</p>
            <p className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
              {preset === 'strict' ? 'Strict QC' : 'Research default'} · {seconds}s ({overlap}%)
              {labels.trim() ? ' · Mapping attached' : ''}
            </p>
          </div>
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs">
            <p className="text-[var(--text-muted)] uppercase">QEEG Brain Mapping</p>
            <p className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
              {enableQeeg ? `${qeegPreset} · ${qeegMetric}` : 'Disabled'}
            </p>
          </div>
        </div>

        {preApprovalBlockers.length > 0 && (
          <div className="space-y-2 rounded-lg border border-[var(--status-warning)]/50 bg-[var(--status-warning-bg)]/45 p-3.5 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-[var(--status-warning)]">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Action required before batch processing can start ({preApprovalBlockers.length}):</span>
            </p>
            <ul className="space-y-1.5">
              {preApprovalBlockers.map((b) => (
                <li
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--status-warning)]/30 bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)]"
                >
                  <span>{b.label}</span>
                  <ActionButton variant="secondary" size="sm" onClick={() => onResolveBlocker(b)}>
                    {b.actionLabel}
                  </ActionButton>
                </li>
              ))}
            </ul>
          </div>
        )}

        {headerMismatchCount > 0 && (
          <div className="rounded-lg border border-[var(--status-warning)]/40 bg-[var(--status-warning-bg)]/35 p-3.5 text-xs">
            <p className="font-semibold text-[var(--status-warning)]">
              EDF/BDF Header Count Notice ({headerMismatchCount} selected recording(s))
            </p>
            <p className="mt-1 text-[var(--text-primary)]">
              Headers declare more records than the binary payload, with 0 trailing bytes. Verified complete whole records will process directly without altering original files and outputs will retain incomplete-source provenance.
            </p>
          </div>
        )}

        {(partialCount > 0 || isArchiveSource) && (
          <div className="space-y-2.5 rounded-lg border border-[var(--status-warning)]/50 bg-[var(--status-warning-bg)]/45 p-3.5 text-xs">
            <p className="font-semibold text-[var(--status-warning)]">
              {partialCount > 0
                ? `Partial EDF/BDF Source Review Required (${partialCount} truncated recording(s))`
                : 'Optional Mid-Record Partial Review (Archive)'}
            </p>
            <p className="text-[var(--text-primary)]">
              {partialCount > 0
                ? 'Selected files have mid-record truncation (trailing bytes > 0). Approving processes only verified complete records, leaves original files unmodified, and marks outputs as incomplete sources.'
                : 'Whole-record header mismatches inside ZIP/RAR archives import directly. Enable this option only if the archive also contains mid-record truncated EDF/BDF files with trailing bytes.'}
            </p>
            <label
              htmlFor="batch-partial-approval-checkbox"
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
            >
              <input
                id="batch-partial-approval-checkbox"
                type="checkbox"
                checked={partialApproved}
                disabled={busy}
                onChange={(e) => onTogglePartialApproved(e.target.checked)}
              />
              <span>Approve verified partial prefixes for incomplete EDF/BDF sources</span>
            </label>
            {(partialCount > 0 || partialApproved) && (
              <label className="grid max-w-sm gap-1 text-sm text-[var(--text-primary)]">
                <span>Partial review researcher name</span>
                <input
                  id="batch-partial-reviewer"
                  maxLength={100}
                  disabled={busy}
                  placeholder="Enter researcher name"
                  value={partialReviewer}
                  onChange={(e) => onChangePartialReviewer(e.target.value)}
                  className={field}
                />
              </label>
            )}
          </div>
        )}

        <label
          htmlFor="batch-approval-checkbox"
          className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
        >
          <input
            id="batch-approval-checkbox"
            type="checkbox"
            checked={approved}
            disabled={busy}
            onChange={(e) => onToggleApproved(e.target.checked)}
          />
          <span>Approve participant mappings, sources and processing settings</span>
          <FieldRequirementBadge kind="review" />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
          <ActionButton variant="secondary" icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />} onClick={onBack}>
            Back to Configuration
          </ActionButton>

          <div className="inline-block" data-onboarding-target="batch-run-approved">
            <ActionButton
              variant="primary"
              loading={working && !measuringStudy}
              loadingLabel="Starting Batch..."
              disabled={!ready || busy}
              disabledReason={blockers[0]?.label}
              onClick={onStart}
              className="min-h-11"
            >
              Start Batch Processing
            </ActionButton>
          </div>
        </div>
      </div>
    </PanelCard>
  );
}

export function BatchCompletedPanel({
  result,
  linkedLookup,
  reviewSources,
  recordFilter,
  recordSearch,
  filteredRecords,
  recordsSectionRef,
  openResearch,
  openQeeg,
  onInterpretBatch,
  onChangeRecordFilter,
  onChangeRecordSearch,
  onOpenFolder,
  onNewBatchStep,
}: {
  result: BatchResult;
  linkedLookup: LinkedWorkspaceLookupResult | null;
  reviewSources: string[];
  recordFilter: 'all' | 'SUCCEEDED' | 'FAILED' | 'SKIPPED' | 'REUSED';
  recordSearch: string;
  filteredRecords: BatchRecordSummary[];
  recordsSectionRef: RefObject<HTMLDivElement | null>;
  openResearch?: (batch: string, sources: string[], linkedWorkspacePath?: string) => void;
  openQeeg?: (batchPath: string) => void;
  onInterpretBatch?: (batchPath: string) => void;
  onChangeRecordFilter: (f: 'all' | 'SUCCEEDED' | 'FAILED' | 'SKIPPED' | 'REUSED') => void;
  onChangeRecordSearch: (val: string) => void;
  onOpenFolder: (report: boolean) => void;
  onNewBatchStep?: (step: BatchWizardStep) => void;
}) {
  return (
    <PanelCard
      title={result.state.replaceAll('_', ' ')}
      subtitle={`${result.succeeded} succeeded · ${result.failed} failed · ${result.skipped} skipped · ${result.reused} reused · ${result.elapsed_s} s`}
      rightSlot={
        onNewBatchStep && (
          <ActionButton variant="ghost" size="sm" onClick={() => onNewBatchStep(3)}>
            Review Mappings
          </ActionButton>
        )
      }
    >
      <ExportArtifactPanel
        title="Batch Output Directory"
        paths={[{ label: 'Batch Output Root', path: result.path }]}
      />

      <div className="my-3 rounded-lg border border-[var(--status-warning)]/40 bg-[var(--status-warning-bg)]/45 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--status-warning)]">
        <strong>Next scientific gate:</strong>{' '}
        {result.succeeded > 0
          ? `Batch processing completed for ${result.succeeded} recording(s). COMPLETED indicates worker execution finished — human QC approval in Research Workbench is still required before statistics/exports, and verified condition labels are required before supervised ML.`
          : 'No recordings succeeded. Inspect FAILED or SKIPPED entries below before retrying.'}
      </div>

      {linkedLookup && (
        <div
          role="status"
          className="mb-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]"
        >
          {linkedLookup.valid_matches.length === 1 && (
            <span>
              <strong className="text-[var(--status-success)]">Linked Research Workspace found:</strong>{' '}
              <span className="font-mono-tech text-[var(--text-primary)]">{linkedLookup.valid_matches[0].workspace_id}</span> — Continue Research will reopen it directly.
            </span>
          )}
          {linkedLookup.valid_matches.length > 1 && (
            <span>
              <strong className="text-[var(--status-success)]">{linkedLookup.valid_matches.length} linked Research Workspaces found:</strong>{' '}
              Continue Research will let you choose which workspace to reopen.
            </span>
          )}
          {linkedLookup.valid_matches.length === 0 && linkedLookup.recovery_matches.length > 0 && (
            <span className="text-[var(--status-warning)]">
              <strong>Workspace recovery needed ({linkedLookup.recovery_matches[0].status}):</strong>{' '}
              {linkedLookup.recovery_matches[0].reason} Click Continue Research to locate or recreate.
            </span>
          )}
          {linkedLookup.valid_matches.length === 0 && linkedLookup.recovery_matches.length === 0 && (
            <span>
              <strong className="text-[var(--text-primary)]">Ready for Research Workbench:</strong>{' '}
              Continue Research carries this batch folder automatically and suggests{' '}
              <span className="font-mono-tech">{linkedLookup.default_destination}</span>.
            </span>
          )}
        </div>
      )}

      <div className="my-3 flex flex-wrap items-center gap-2">
        {openQeeg && result.succeeded > 0 && (
          <div className="inline-block" data-onboarding-target="batch-open-qeeg">
            <ActionButton
              variant="secondary"
              icon={<Sparkles className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />}
              onClick={() => openQeeg(result.path)}
              className="min-h-11"
            >
              View Batch Brain Maps (QEEG)
            </ActionButton>
          </div>
        )}
        {onInterpretBatch && result.succeeded > 0 && (
          <ActionButton
            variant="secondary"
            icon={<Sparkles className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />}
            onClick={() => onInterpretBatch(result.path)}
            className="min-h-11"
          >
            Interpret Batch Results
          </ActionButton>
        )}
        {openResearch && result.succeeded > 0 && (
          <div className="inline-block" data-onboarding-target="batch-continue-research">
            <ActionButton
              variant="primary"
              icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              onClick={() =>
                openResearch(
                  result.path,
                  reviewSources,
                  linkedLookup?.valid_matches.length === 1
                    ? linkedLookup.valid_matches[0].workspace_path
                    : undefined,
                )
              }
              className="min-h-11"
            >
              {linkedLookup?.valid_matches.length === 1
                ? `Continue Research · Open ${linkedLookup.valid_matches[0].workspace_id}`
                : 'Continue Research'}
            </ActionButton>
          </div>
        )}
        {result.skipped > 0 && (
          <ActionButton
            variant="secondary"
            size="sm"
            onClick={() => {
              onChangeRecordFilter('SKIPPED');
              recordsSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
            }}
          >
            Inspect {result.skipped} skipped recordings
          </ActionButton>
        )}
        {result.failed > 0 && (
          <ActionButton
            variant="danger"
            size="sm"
            onClick={() => {
              onChangeRecordFilter('FAILED');
              recordsSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
            }}
          >
            Inspect {result.failed} failed recordings
          </ActionButton>
        )}
        <button className={button} type="button" onClick={() => onOpenFolder(false)}>
          Open output folder
        </button>
        <button className={button} type="button" onClick={() => onOpenFolder(true)}>
          Open batch report
        </button>
      </div>

      {result.statistics && (
        <p className="text-sm">
          Study tests {result.statistics.status.replaceAll('_', ' ')}. {result.statistics.reason}
        </p>
      )}
      {result.cross_participant_waveform && (
        <p className="text-sm">
          Cross-participant waveform correlation {result.cross_participant_waveform.status.replaceAll('_', ' ')}.{' '}
          {result.cross_participant_waveform.reason}
        </p>
      )}
      {result.supervised_ml && (
        <p className="text-sm">
          Supervised ML {result.supervised_ml.status.replaceAll('_', ' ')}. {result.supervised_ml.reason}
        </p>
      )}

      {result.records.length > 0 && (
        <div ref={recordsSectionRef} className="mt-4 space-y-2 border-t border-[var(--border-default)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'REUSED'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  aria-pressed={recordFilter === st}
                  onClick={() => onChangeRecordFilter(st)}
                  className={`ws-btn min-h-8 rounded-md border px-2.5 font-medium ${
                    recordFilter === st
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--text-primary)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]'
                  }`}
                >
                  {st === 'all' ? `All (${result.records.length})` : st}
                </button>
              ))}
            </div>
            <input
              aria-label="Filter batch records"
              value={recordSearch}
              onChange={(e) => onChangeRecordSearch(e.target.value)}
              placeholder="Filter participant or status..."
              className="h-8 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 text-xs text-[var(--text-primary)]"
            />
          </div>
          {filteredRecords.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No batch records match this filter.</p>
          ) : (
            <ul className="max-h-72 divide-y divide-[var(--border-default)] overflow-y-auto text-sm">
              {filteredRecords.map((row) => (
                <li className="break-words py-2" key={row.recording_id}>
                  {row.participant_id} · {row.session_id} · {row.status}
                  {row.detail && ` · ${row.detail}`}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </PanelCard>
  );
}
