import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, UploadCloud } from 'lucide-react';
import { FieldRequirementBadge } from '../components/OnboardingPrimitives';
import { useToast } from '../components/ToastProvider';
import {
  ActionButton,
  ExportArtifactPanel,
  InfoTooltip,
  TableSkeleton,
} from '../components/UiControls';
import { JobProgress, PanelCard, QCNotice, SessionHeader } from '../components/WorkstationPrimitives';
import {
  cancelJob,
  findLinkedResearchWorkspaces,
  invokeBackend,
  isTauriRuntime,
  trackJobProgress,
} from '../lib/ipc';
import type { BatchSummaryForOnboarding } from '../lib/onboarding';
import {
  loadBatchWorkspaceLinks,
  loadRecentStudies,
  type ReportJobStateFn,
} from '../lib/workspaceCache';
import type {
  JobAccepted,
  LinkedWorkspaceLookupResult,
  OperationStatus,
  RecentStudyItem,
} from '../types/eeg';

interface ReviewRow {
  id: string;
  folder: string;
  source_name?: string | null;
  stem: string;
  participant: string;
  selected: string | null;
  alternatives: { ref: string; path: string; bytes: number }[];
  excluded?: boolean;
  study_group?: string;
  visit?: 'pre' | 'post' | '';
}

interface BatchReview {
  sources: string[];
  signature: string;
  member_count: number;
  expanded_bytes: number;
  ignored: Record<string, number>;
  groups: ReviewRow[];
}

interface BatchResult {
  path: string;
  state: string;
  elapsed_s: number;
  succeeded: number;
  failed: number;
  skipped: number;
  reused: number;
  statistics?: { status: string; reason?: string };
  cross_participant_waveform?: { status: string; reason?: string };
  supervised_ml?: { status: string; reason: string };
  records: { recording_id: string; participant_id: string; session_id: string; status: string; detail?: string }[];
}

const field = 'min-h-11 w-full rounded-lg border border-[#434754] bg-[#202229] px-3 text-sm text-[#F5F5F6] placeholder:text-[#8E939E]';
const button = 'ws-btn min-h-11 rounded-lg border border-[#434754] bg-[#202229] px-3 text-sm font-medium text-[#F5F5F6] hover:bg-[#272A34] active:bg-[#191B21] disabled:cursor-not-allowed disabled:opacity-50';
const folderKey = (row: ReviewRow) => [row.source_name, row.folder.split('/')[0]].filter(Boolean).join(' / ');

interface StudyOverview {
  signature: string;
  validated_recordings: number;
  duration_s: number;
  channels: string[];
  source_folders: Record<string, number>;
  recordings: { recording_id: string; verified: boolean; duration_s?: number; sfreq_hz?: number; channels?: string[]; reason?: string }[];
  workbooks: { name: string; worksheets: number; interval_rows: number; unique_candidates: number; ambiguous: number;
    unmatched: number; phases: string[]; reason?: string }[];
}

const PAGE_SIZE = 25;

export function BatchScreen({
  openResearch,
  initialSource,
  onRecordRecentStudy,
  onStateChange,
  reportJobState,
}: {
  openResearch?: (batch: string, sources: string[], linkedWorkspacePath?: string) => void;
  initialSource?: string;
  onRecordRecentStudy?: (item: RecentStudyItem) => void;
  onStateChange?: (state: BatchSummaryForOnboarding) => void;
  reportJobState?: ReportJobStateFn;
}) {
  const { pushToast } = useToast();
  const [source, setSource] = useState(initialSource ?? '');
  const [picked, setPicked] = useState<string[]>([]);
  const [review, setReview] = useState<BatchReview | null>(null);
  const [study, setStudy] = useState<StudyOverview | null>(null);
  const [scopeFolder, setScopeFolder] = useState('');
  const [scopeGroup, setScopeGroup] = useState('');
  const [scopeVisit, setScopeVisit] = useState<ReviewRow['visit']>('');
  const [output, setOutput] = useState('');
  const [preset, setPreset] = useState('research');
  const [seconds, setSeconds] = useState('2');
  const [overlap, setOverlap] = useState('50');
  const [labels, setLabels] = useState('');
  const [design, setDesign] = useState('');
  const [feature, setFeature] = useState('rms_uv');
  const [reference, setReference] = useState('');
  const [approved, setApproved] = useState(false);
  const [working, setWorking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [measuringStudy, setMeasuringStudy] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [jobId, setJobId] = useState('');
  const [jobStatus, setJobStatus] = useState<OperationStatus>('IDLE');
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<BatchResult | null>(null);
  const [lastRequest, setLastRequest] = useState<Record<string, unknown> | null>(null);

  const [groupSearch, setGroupSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'all' | 'unresolved' | 'included' | 'excluded'>('all');
  const [page, setPage] = useState(0);
  const [showAllGroups, setShowAllGroups] = useState(false);
  const [recordFilter, setRecordFilter] = useState<'all' | 'SUCCEEDED' | 'FAILED' | 'SKIPPED' | 'REUSED'>('all');
  const [recordSearch, setRecordSearch] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [linkedLookup, setLinkedLookup] = useState<LinkedWorkspaceLookupResult | null>(null);

  const inFlightRef = useRef(false);
  const recordsSectionRef = useRef<HTMLDivElement | null>(null);
  const desktop = isTauriRuntime();
  const busy = scanning || working;

  useEffect(() => {
    if (initialSource && initialSource !== source) {
      setSource(initialSource);
      setPicked([]);
      setReview(null);
      setStudy(null);
      setApproved(false);
      setResult(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSource]);

  const invalidateReview = () => {
    setReview(null);
    setStudy(null);
    setApproved(false);
    setResult(null);
    setLinkedLookup(null);
    setPage(0);
  };

  useEffect(() => {
    if (!result?.path || !desktop) {
      setLinkedLookup(null);
      return;
    }
    let active = true;
    const batchFolderName = result.path.split(/[\\/]/).pop() || '';
    const linkKnown = loadBatchWorkspaceLinks()
      .filter((entry) => entry.batchId === batchFolderName || entry.batchPath === result.path)
      .map((entry) => entry.workspacePath);
    const recentKnown = loadRecentStudies()
      .filter((item) => item.kind === 'research' && (!item.batchPath || item.batchPath === result.path))
      .map((item) => item.path);
    const known = [...new Set([...linkKnown, ...recentKnown])];
    void findLinkedResearchWorkspaces(result.path, known)
      .then((res) => {
        if (active) setLinkedLookup(res);
      })
      .catch(() => {
        if (active) setLinkedLookup(null);
      });
    return () => {
      active = false;
    };
  }, [result?.path, desktop]);

  const batchStatusSummary: BatchSummaryForOnboarding['status'] = working
    ? 'RUNNING'
    : jobStatus === 'CANCELLED'
      ? 'CANCELLED'
      : jobStatus === 'FAILED'
        ? 'FAILED'
        : result
          ? result.state === 'COMPLETED_WITH_ERRORS'
            ? 'COMPLETED_WITH_ERRORS'
            : result.state === 'FAILED'
              ? 'FAILED'
              : 'COMPLETED'
          : 'NOT_STARTED';

  useEffect(() => {
    const validMatches = linkedLookup?.valid_matches ?? [];
    const recMatches = linkedLookup?.recovery_matches ?? [];
    const lookupStatus: BatchSummaryForOnboarding['workspaceLookupStatus'] = !linkedLookup
      ? 'NONE'
      : validMatches.length === 1
        ? 'VALID'
        : validMatches.length > 1
          ? 'MULTIPLE'
          : recMatches[0]?.status ?? 'NONE';
    onStateChange?.({
      batchPath: result?.path,
      batchId: linkedLookup?.batch_id ?? (result?.path ? result.path.split(/[\\/]/).pop() : undefined),
      scanned: Boolean(review && review.groups.length > 0),
      unresolvedPairs: review?.groups.filter((r) => !r.excluded && !r.selected).length ?? 0,
      outputSelected: Boolean(output.trim()),
      approved,
      status: batchStatusSummary,
      succeeded: result?.succeeded ?? 0,
      skipped: result?.skipped ?? 0,
      failed: result?.failed ?? 0,
      workspaceLookupStatus: lookupStatus,
      linkedWorkspaceId: validMatches.length === 1 ? validMatches[0].workspace_id : undefined,
    });
  }, [result, review, output, approved, linkedLookup, batchStatusSummary, onStateChange]);
  const pick = (kind: 'folder' | 'sources' | 'labels') => invokeBackend<string[]>('pick_batch_paths', { kind });
  const showError = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  async function browseSource(kind: 'folder' | 'sources') {
    if (inFlightRef.current) return;
    try {
      const paths = await pick(kind);
      if (!paths.length) return;
      const combined = [...new Set([...picked, ...paths])];
      setPicked(combined);
      setSource(combined.length === 1 ? combined[0] : '');
      invalidateReview();
    } catch (err) {
      showError(err);
    }
  }

  async function scan() {
    if (inFlightRef.current || busy) return;
    inFlightRef.current = true;
    setScanning(true);
    setError('');
    invalidateReview();
    try {
      const sources = picked.length ? picked : [source.trim().replace(/^['"]|['"]$/g, '')];
      const inventory = await invokeBackend<BatchReview>('scan_batch_sources', { sources });
      setReview(inventory);
      if (inventory.groups.length) {
        inFlightRef.current = false;
        await measureStudy(inventory);
      }
    } catch (err) {
      showError(err);
    } finally {
      setScanning(false);
      inFlightRef.current = false;
    }
  }

  function amend(groupId: string, values: Partial<ReviewRow>) {
    setReview((current) =>
      current && {
        ...current,
        groups: current.groups.map((row) => (row.id === groupId ? { ...row, ...values } : row)),
      },
    );
    setApproved(false);
  }

  async function run(request: Record<string, unknown>) {
    if (inFlightRef.current || working) return;
    inFlightRef.current = true;
    setLastRequest(request);
    setWorking(true);
    setCanceling(false);
    setError('');
    setResult(null);
    setJobStatus('QUEUED');
    setProgressPct(null);
    setProgress('Starting background worker…');
    reportJobState?.('batch', {
      jobId: 'pending',
      route: 'batch',
      label: 'Batch EEG',
      status: 'QUEUED',
      pct: null,
      indeterminate: true,
    });
    try {
      const accepted = await invokeBackend<JobAccepted>('start_batch_job', { request });
      setJobId(accepted.job_id);
      const outcome = await trackJobProgress(accepted.job_id, (pct, message, detail) => {
        setProgressPct(pct);
        setProgress(message);
        const status = detail?.status ?? 'RUNNING';
        setJobStatus(status);
        reportJobState?.('batch', {
          jobId: accepted.job_id,
          route: 'batch',
          label: 'Batch EEG',
          status,
          pct,
          indeterminate: detail?.indeterminate,
        });
      }).promise;
      const res = outcome.result as unknown as BatchResult;
      setResult(res);
      setJobStatus('COMPLETED');
      setProgress('');
      setProgressPct(null);
      if (res?.path) {
        onRecordRecentStudy?.({
          path: res.path,
          kind: 'batch',
          label: res.path.split(/[\\/]/).pop() || res.path,
          updatedAt: new Date().toISOString(),
        });
      }
      pushToast({
        tone: res.failed > 0 ? 'warning' : 'success',
        title: `Batch ${res.state.replaceAll('_', ' ')}`,
        detail: `Batch outputs saved (${res.succeeded} ok, ${res.failed} err, ${res.reused} cached).`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/cancel/i.test(message)) {
        setJobStatus('CANCELLED');
        setProgress('Batch canceled. Resume from its saved output folder.');
      } else {
        setJobStatus('FAILED');
        setProgress('');
        showError(err);
      }
    } finally {
      reportJobState?.('batch', null);
      setJobId('');
      setCanceling(false);
      setWorking(false);
      inFlightRef.current = false;
    }
  }

  async function measureStudy(inventory = review) {
    if (!inventory || inFlightRef.current) return;
    inFlightRef.current = true;
    setWorking(true);
    setMeasuringStudy(true);
    setCanceling(false);
    setError('');
    setJobStatus('QUEUED');
    setProgressPct(null);
    setProgress('Reading research sources…');
    try {
      const job = await invokeBackend<JobAccepted>('start_research_job', {
        request: { action: 'experiment_overview', sources: inventory.sources },
      });
      setJobId(job.job_id);
      const response = await trackJobProgress(job.job_id, (pct, message, detail) => {
        setProgressPct(pct);
        setProgress(message);
        setJobStatus(detail?.status ?? 'RUNNING');
      }).promise;
      const value = response.result as unknown as StudyOverview;
      if (value.signature !== inventory.signature) throw new Error('The source inventory changed. Scan it again.');
      setStudy(value);
      setJobStatus('COMPLETED');
    } catch (err) {
      setJobStatus('FAILED');
      showError(err);
    } finally {
      setWorking(false);
      setMeasuringStudy(false);
      setJobId('');
      setProgress('');
      setProgressPct(null);
      setCanceling(false);
      inFlightRef.current = false;
    }
  }

  async function browseRunFolder(resume: boolean) {
    if (inFlightRef.current) return;
    try {
      const [folder] = await pick('folder');
      if (!folder) return;
      if (resume) await run({ resume: folder });
      else {
        setOutput(folder);
        setApproved(false);
      }
    } catch (err) {
      showError(err);
    }
  }

  const unresolvedCount = review?.groups.filter((row) => !row.excluded && !row.selected).length ?? 0;
  const invalidParticipantCount =
    review?.groups.filter((row) => !/^[a-z0-9][a-z0-9_-]{0,31}$/i.test(row.participant)).length ?? 0;
  const invalidGroupPairCount =
    review?.groups.filter(
      (row) =>
        !row.excluded &&
        Boolean(row.study_group || row.visit) &&
        !(/^[a-z0-9][a-z0-9_-]{0,31}$/.test(row.study_group ?? '') && Boolean(row.visit)),
    ).length ?? 0;
  const includedCount = review?.groups.filter((row) => !row.excluded).length ?? 0;
  const secondsNum = Number(seconds);
  const overlapNum = Number(overlap);
  const boundsValid = secondsNum >= 1 && secondsNum <= 30 && overlapNum >= 0 && overlapNum <= 75;
  const refValid = design !== 'one_sample_t' || reference.trim() !== '';

  const blockers: string[] = [];
  if (includedCount === 0) blockers.push('Include at least 1 recording');
  if (unresolvedCount > 0) blockers.push(`${unresolvedCount} unresolved EDF/BDF pair(s)`);
  if (invalidParticipantCount > 0) blockers.push(`${invalidParticipantCount} invalid participant pseudonym(s)`);
  if (invalidGroupPairCount > 0) blockers.push(`${invalidGroupPairCount} incomplete study group/visit pair(s)`);
  if (!output.trim()) blockers.push('Select an output folder');
  if (!boundsValid) blockers.push('Epoch duration (1–30s) or overlap (0–75%) out of bounds');
  if (!refValid) blockers.push('Reference mean required for one-sample t-test');
  if (!approved) blockers.push('Confirm approval checkbox');

  const ready = blockers.length === 0;

  const start = () => {
    if (!ready || !review || busy || inFlightRef.current) return;
    void run({
      sources: review.sources,
      signature: review.signature,
      output,
      preset,
      labels_path: labels,
      selections: review.groups.map(({ id, participant, selected, excluded, study_group, visit }) => ({
        id,
        participant,
        selected,
        excluded,
        study_group,
        visit,
      })),
      epoch_duration_s: secondsNum,
      epoch_overlap: overlapNum / 100,
      statistics: { design, feature, reference_mean: Number(reference) },
    });
  };

  const open = (report: boolean) => {
    if (result) void invokeBackend('open_batch_result', { folder: result.path, report }).catch(showError);
  };

  const filteredGroups = useMemo(() => {
    const groups = review?.groups ?? [];
    const q = groupSearch.trim().toLowerCase();
    return groups.filter((row) => {
      if (groupFilter === 'unresolved' && (row.excluded || Boolean(row.selected))) return false;
      if (groupFilter === 'included' && row.excluded) return false;
      if (groupFilter === 'excluded' && !row.excluded) return false;
      if (!q) return true;
      return (
        row.id.toLowerCase().includes(q) ||
        row.participant.toLowerCase().includes(q) ||
        row.folder.toLowerCase().includes(q) ||
        row.stem.toLowerCase().includes(q) ||
        (row.study_group ?? '').toLowerCase().includes(q)
      );
    });
  }, [review?.groups, groupSearch, groupFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredGroups.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const displayedGroups = showAllGroups
    ? filteredGroups
    : filteredGroups.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const filteredRecords = useMemo(() => {
    const records = result?.records ?? [];
    const q = recordSearch.trim().toLowerCase();
    return records.filter((row) => {
      if (recordFilter !== 'all' && row.status !== recordFilter) return false;
      if (!q) return true;
      return (
        row.participant_id.toLowerCase().includes(q) ||
        row.recording_id.toLowerCase().includes(q) ||
        (row.detail ?? '').toLowerCase().includes(q)
      );
    });
  }, [result?.records, recordFilter, recordSearch]);

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Batch EEG"
        subtitle="Review local recordings and process each acquisition independently."
        statusBadge={
          working
            ? { label: jobStatus, tone: 'warning' }
            : result
              ? { label: result.state.replaceAll('_', ' '), tone: result.failed > 0 ? 'warning' : 'success' }
              : undefined
        }
        secondaryActions={[
          {
            label: 'Resume saved batch',
            disabled: !desktop || busy,
            onClick: () => { void browseRunFolder(true); },
          },
        ]}
      />
      {!desktop && <p role="status" className="text-sm text-[#A5A8B1]">Open the Windows app to scan and run a batch.</p>}
      {error && (
        <QCNotice
          tone="error"
          title="Batch action failed"
          detail={error}
          actionLabel={lastRequest && !busy ? 'Retry Batch' : undefined}
          onAction={lastRequest && !busy ? () => { void run(lastRequest); } : undefined}
        />
      )}
      {jobStatus === 'CANCELLED' && !working && (
        <QCNotice
          tone="warning"
          title="Batch canceled"
          detail="Worker stopped cleanly. Resume from the saved output folder or retry."
          actionLabel={lastRequest && !busy ? 'Retry Batch' : undefined}
          onAction={lastRequest && !busy ? () => { void run(lastRequest); } : undefined}
        />
      )}

      <PanelCard
        title="Source folders and archives"
        subtitle="Drag and drop a folder, ZIP, RAR, or EEG file, or browse locally."
      >
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (busy) return;
            const files = Array.from(e.dataTransfer?.files ?? []) as Array<File & { path?: string }>;
            const paths = files.map((f) => f.path).filter((p): p is string => Boolean(p));
            if (paths.length) {
              setPicked(paths);
              setSource(paths.length === 1 ? paths[0] : '');
              invalidateReview();
            } else {
              const textPath = e.dataTransfer?.getData('text/plain')?.trim();
              if (textPath) {
                setSource(textPath);
                setPicked([]);
                invalidateReview();
              }
            }
          }}
          className={`ws-btn rounded-xl border border-dashed p-3 ${
            dragActive ? 'border-[#E5484D] bg-[#302024]/40' : 'border-transparent p-0'
          }`}
        >
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 basis-full text-sm text-[#A5A8B1] lg:flex-1">
              <span className="inline-flex items-center gap-1.5">
                <UploadCloud className="h-3.5 w-3.5 text-[#E5484D]" aria-hidden="true" />
                Local source path
                <FieldRequirementBadge kind="required" />
              </span>
              <input
                className={`${field} mt-1`}
                value={source}
                disabled={busy}
                placeholder="Folder, ZIP, RAR, or EEG file"
                onChange={(event) => {
                  setSource(event.target.value);
                  setPicked([]);
                  invalidateReview();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && desktop && !busy && (source.trim() || picked.length)) {
                    void scan();
                  }
                }}
              />
            </label>
            <button className={button} type="button" disabled={!desktop || busy} onClick={() => { void browseSource('sources'); }}>
              Browse recordings or archive
            </button>
            <button className={button} type="button" disabled={!desktop || busy} onClick={() => { void browseSource('folder'); }}>
              Browse folder
            </button>
            <ActionButton
              variant="primary"
              loading={scanning}
              loadingLabel="Scanning..."
              disabled={!desktop || busy || (!source.trim() && !picked.length)}
              onClick={() => { void scan(); }}
              className="min-h-11"
            >
              Scan sources
            </ActionButton>
          </div>
          {picked.length > 1 && (
            <div className="mt-2 flex items-center gap-2 text-sm">
              <p className="text-[#A5A8B1]">{picked.length} local sources selected.</p>
              <button
                type="button"
                className={button}
                disabled={busy}
                onClick={() => {
                  setPicked([]);
                  setSource('');
                  invalidateReview();
                }}
              >
                Clear selected sources
              </button>
            </div>
          )}
          {scanning && (
            <div className="mt-3 space-y-2" role="status">
              <p className="text-sm text-[#A5A8B1]">Reading source inventory…</p>
              <TableSkeleton rows={3} />
            </div>
          )}
        </div>
      </PanelCard>

      {(working || progress) && (
        <JobProgress
          title={measuringStudy ? 'Measuring Research Overview' : 'Running Batch EEG Pipeline'}
          activeStep={canceling ? 'Waiting for cancellation…' : progress || 'Processing recordings…'}
          progressPct={progressPct}
          indeterminate={progressPct === null}
          status={jobStatus}
          jobId={jobId || undefined}
          canceling={canceling}
          cancelDisabled={!jobId || canceling}
          onCancel={
            working
              ? () => {
                  setCanceling(true);
                  void cancelJob(jobId).catch((err: unknown) => {
                    showError(err);
                    setCanceling(false);
                  });
                }
              : undefined
          }
        />
      )}

      {review && (
        <PanelCard
          title="Review recording sources"
          subtitle={`${review.member_count} files · ${(review.expanded_bytes / 1024 ** 2).toFixed(1)} MiB declared · ${review.groups.length} acquisitions`}
          rightSlot={
            <InfoTooltip
              label="Batch disambiguation policy"
              content="Duplicate EDF/BDF pairs for the same acquisition require selecting one authoritative source before batch processing."
            />
          }
        >
          {Object.entries(review.ignored).map(([type, count]) => (
            <p key={type} className="text-sm text-[#A5A8B1]">
              {count} {type.replaceAll('_', ' ')} entries skipped.
            </p>
          ))}
          {!review.groups.length && (
            <p role="status" className="text-sm text-[#A5A8B1]">
              No supported recordings found. Select a folder or archive containing EDF, BDF or FIF recordings.
            </p>
          )}
          {review.groups.some((row) => row.alternatives.length > 1) && (
            <div className="my-3 flex flex-wrap items-center gap-2">
              {['BDF', 'EDF'].map((ext) => (
                <button
                  key={ext}
                  type="button"
                  data-onboarding-target={ext === 'BDF' ? 'batch-choose-bdf' : undefined}
                  className={button}
                  disabled={busy}
                  onClick={() => {
                    setReview({
                      ...review,
                      groups: review.groups.map((row) => {
                        const matching = row.alternatives.filter((entry) =>
                          entry.path.toUpperCase().endsWith(`.${ext}`),
                        );
                        return !row.selected && matching.length === 1 ? { ...row, selected: matching[0].ref } : row;
                      }),
                    });
                    setApproved(false);
                  }}
                >
                  Choose {ext} for unresolved pairs
                </button>
              ))}
              <InfoTooltip
                label="About EDF vs BDF pairs"
                content="Folders containing both .BDF (24-bit precision) and .EDF (16-bit precision) require picking one format per participant. Click Choose BDF once to resolve all paired acquisitions safely."
              />
            </div>
          )}
          <div className="grid gap-2 pb-3">
            <ActionButton
              variant="secondary"
              size="sm"
              loading={measuringStudy}
              loadingLabel="Measuring..."
              disabled={busy}
              onClick={() => { void measureStudy(); }}
              className="justify-self-start"
            >
              Measure research overview
            </ActionButton>
            {study && (
              <div className="grid gap-2 rounded-lg border border-[#30333C] bg-[#111216] p-3 text-sm">
                <p className="font-medium text-[#45B692]">
                  {study.validated_recordings} / {study.recordings.length} valid recording headers · {study.channels.length} EEG channel labels · {(study.duration_s / 60).toFixed(1)} acquisition minutes
                </p>
                <p className="break-words text-[#A5A8B1]">
                  {Object.entries(study.source_folders)
                    .map(([name, count]) => name + ' · ' + count)
                    .join(' | ')}
                </p>
                <ul className="divide-y divide-[#30333C]">
                  {study.workbooks.map((book) => (
                    <li className="break-words py-2 text-[#F5F5F6]" key={book.name}>
                      {book.name} · {book.worksheets} sheets · {book.interval_rows} remark rows · {book.unique_candidates} unique candidates · {book.ambiguous} ambiguous · {book.unmatched} unmatched
                      {book.reason && <p className="text-xs text-[#E0AF5A]">{book.reason}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="flex flex-wrap items-center gap-1.5 text-sm text-[#A5A8B1]">
              <span>
                Multi-group / pre-post study assignment (leave empty when processing a single cohort folder):
              </span>
              <FieldRequirementBadge kind="optional" />
              <InfoTooltip
                label="About study group and visit"
                content="Group and visit labels are never inferred from folder names. Only fill both Folder study group and Folder visit when combining multiple groups/visits in one batch."
              />
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-sm text-[#A5A8B1]">
                Source folder
                <select className={field} disabled={busy} value={scopeFolder} onChange={(e) => setScopeFolder(e.target.value)}>
                  <option value="">Choose a folder</option>
                  {[...new Set(review.groups.map(folderKey))].map((key) => (
                    <option value={key} key={key}>
                      {key}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm text-[#A5A8B1]">
                Folder study group
                <input className={field} disabled={busy} value={scopeGroup} onChange={(e) => setScopeGroup(e.target.value)} />
              </label>
              <label className="grid gap-1 text-sm text-[#A5A8B1]">
                Folder visit
                <select className={field} disabled={busy} value={scopeVisit} onChange={(e) => setScopeVisit(e.target.value as ReviewRow['visit'])}>
                  <option value="">Choose visit</option>
                  <option value="pre">Pre</option>
                  <option value="post">Post</option>
                </select>
              </label>
              <button
                type="button"
                className={button}
                disabled={busy || !scopeFolder || !scopeVisit || !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(scopeGroup)}
                onClick={() => {
                  setReview((current) =>
                    current && {
                      ...current,
                      groups: current.groups.map((row) =>
                        folderKey(row) === scopeFolder && !row.excluded
                          ? { ...row, study_group: scopeGroup, visit: scopeVisit }
                          : row,
                      ),
                    },
                  );
                  setApproved(false);
                }}
              >
                Assign group and visit to folder
              </button>
            </div>
          </div>

          {review.groups.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-y border-[#30333C] py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `All (${review.groups.length})` },
                    { id: 'unresolved', label: `Unresolved pairs (${unresolvedCount})` },
                    { id: 'included', label: `Included (${includedCount})` },
                    { id: 'excluded', label: `Excluded (${review.groups.length - includedCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={groupFilter === tab.id}
                    onClick={() => {
                      setGroupFilter(tab.id);
                      setPage(0);
                    }}
                    className={`ws-btn min-h-8 rounded-md border px-2.5 font-medium ${
                      groupFilter === tab.id
                        ? 'border-[#E5484D] bg-[#302024] text-[#F5F5F6]'
                        : 'border-[#30333C] bg-[#202229] text-[#A5A8B1] hover:text-[#F5F5F6]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <input
                aria-label="Filter acquisitions"
                value={groupSearch}
                onChange={(e) => {
                  setGroupSearch(e.target.value);
                  setPage(0);
                }}
                placeholder="Search participant, folder, stem..."
                className="h-9 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-xs text-[#F5F5F6] placeholder:text-[#8E939E]"
              />
            </div>
          )}

          {filteredGroups.length === 0 && review.groups.length > 0 ? (
            <div className="flex items-center justify-between rounded-lg border border-[#30333C] bg-[#111216] p-3 text-sm">
              <span className="text-[#A5A8B1]">No acquisitions match the current filter.</span>
              <ActionButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setGroupFilter('all');
                  setGroupSearch('');
                }}
              >
                Reset Filter
              </ActionButton>
            </div>
          ) : (
            <ul className="divide-y divide-[#30333C]">
              {displayedGroups.map((row) => (
                <li
                  key={row.id}
                  className="grid items-end gap-2 py-3 text-sm md:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_minmax(0,2fr)_auto]"
                >
                  <p className="break-all">
                    {row.id} · {row.source_name && `${row.source_name} · `}
                    {row.folder} · {row.stem}
                  </p>
                  <label>
                    Participant
                    <input
                      className={field}
                      disabled={busy}
                      value={row.participant}
                      onChange={(e) => amend(row.id, { participant: e.target.value })}
                    />
                  </label>
                  <label>
                    Recording source
                    <select
                      className={field}
                      disabled={busy || row.excluded}
                      value={row.selected ?? ''}
                      onChange={(e) => amend(row.id, { selected: e.target.value || null })}
                    >
                      <option value="">Choose one source</option>
                      {row.alternatives.map((entry) => (
                        <option key={entry.ref} value={entry.ref}>
                          {entry.path}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex min-h-11 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(row.excluded)}
                      disabled={busy}
                      onChange={(e) => amend(row.id, { excluded: e.target.checked })}
                    />
                    Exclude
                  </label>
                  <label>
                    Study group
                    <input
                      className={field}
                      disabled={busy || row.excluded}
                      value={row.study_group ?? ''}
                      onChange={(e) => amend(row.id, { study_group: e.target.value })}
                    />
                  </label>
                  <label>
                    Measurement visit
                    <select
                      className={field}
                      disabled={busy || row.excluded}
                      value={row.visit ?? ''}
                      onChange={(e) => amend(row.id, { visit: e.target.value as ReviewRow['visit'] })}
                    >
                      <option value="">Unassigned</option>
                      <option value="pre">Pre</option>
                      <option value="post">Post</option>
                    </select>
                  </label>
                  {study?.recordings
                    .filter((recording) => recording.recording_id === row.id)
                    .map((recording) => (
                      <p key={recording.recording_id} className="break-words text-xs text-[#A5A8B1]">
                        {recording.reason ??
                          [recording.channels?.length + ' ch', recording.sfreq_hz + ' Hz', recording.duration_s?.toFixed(1) + ' s'].join(' · ')}
                      </p>
                    ))}
                </li>
              ))}
            </ul>
          )}

          {filteredGroups.length > PAGE_SIZE && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#30333C] pt-3 text-xs text-[#A5A8B1]">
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
                      onClick={() => setPage((p) => Math.max(0, p - 1))}
                    >
                      Previous
                    </ActionButton>
                    <ActionButton
                      variant="secondary"
                      size="sm"
                      disabled={safePage + 1 >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    >
                      Next
                    </ActionButton>
                  </>
                )}
                <ActionButton
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowAllGroups((v) => !v)}
                >
                  {showAllGroups ? 'Paginate (25/page)' : 'Show all'}
                </ActionButton>
              </div>
            </div>
          )}
        </PanelCard>
      )}

      {review && review.groups.length > 0 && (
        <PanelCard title="Output and processing">
          <fieldset disabled={busy} className="space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 basis-full text-sm lg:flex-1">
                <div className="mb-1 flex items-center gap-1">
                  <label htmlFor="batch-output-folder" className="text-[#F5F5F6]">
                    Output folder
                    <FieldRequirementBadge kind="required" />
                  </label>
                  <InfoTooltip
                    label="Destination guidance"
                    content="Must be a separate folder outside your EEG source directory. Cleaned FIF/NPY epochs, Parquet features, and cohort statistics are written here."
                  />
                </div>
                <input
                  id="batch-output-folder"
                  className={field}
                  value={output}
                  placeholder="Select folder outside source directory..."
                  onChange={(e) => {
                    setOutput(e.target.value);
                    setApproved(false);
                  }}
                />
              </div>
              <button type="button" className={button} onClick={() => { void browseRunFolder(false); }}>
                Choose output folder
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <div>
                <div className="mb-1 flex items-center gap-1 text-sm">
                  <label htmlFor="batch-cleaning-preset">
                    Cleaning preset
                    <FieldRequirementBadge kind="optional" />
                  </label>
                  <InfoTooltip
                    label="About cleaning presets"
                    content="Research default uses 500 µV clipping and 0.1 µV flatline thresholds; Strict amplitude QC tightens to 250 µV / 0.5 µV."
                  />
                </div>
                <select
                  id="batch-cleaning-preset"
                  className={field}
                  value={preset}
                  onChange={(e) => {
                    setPreset(e.target.value);
                    setApproved(false);
                  }}
                >
                  <option value="research">Research default</option>
                  <option value="strict">Strict amplitude QC</option>
                </select>
              </div>
              <label>
                Epoch duration (seconds)
                <input
                  className={field}
                  type="number"
                  min="1"
                  max="30"
                  value={seconds}
                  onChange={(e) => {
                    setSeconds(e.target.value);
                    setApproved(false);
                  }}
                />
              </label>
              <div>
                <div className="mb-1 flex items-center gap-1 text-sm">
                  <label htmlFor="batch-epoch-overlap">Epoch overlap (%)</label>
                  <InfoTooltip
                    label="About epoch overlap"
                    content="50% overlap creates sliding windows every half-duration without crossing subject boundaries during ML splits."
                  />
                </div>
                <input
                  id="batch-epoch-overlap"
                  className={field}
                  type="number"
                  min="0"
                  max="75"
                  value={overlap}
                  onChange={(e) => {
                    setOverlap(e.target.value);
                    setApproved(false);
                  }}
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
                    content="Use only a flat table with columns participant_id, recording_id, condition. Multi-sheet Excel Time Frame - TM - *.xlsx workbooks belong later in Research Workbench -> Timeline."
                  />
                </div>
                <input
                  id="batch-condition-mapping"
                  className={field}
                  value={labels}
                  placeholder="Optional flat condition table (leave empty for Excel Time Frame workbooks)"
                  onChange={(e) => {
                    setLabels(e.target.value);
                    setApproved(false);
                  }}
                />
              </div>
              <button
                type="button"
                className={button}
                onClick={() => {
                  void pick('labels')
                    .then(([path]) => {
                      if (path) {
                        setLabels(path);
                        setApproved(false);
                      }
                    })
                    .catch(showError);
                }}
              >
                Browse mapping
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <label>
                <span className="inline-flex items-center gap-1">
                  Study test
                  <FieldRequirementBadge kind="optional" />
                </span>
                <select
                  className={field}
                  value={design}
                  onChange={(e) => {
                    setDesign(e.target.value);
                    setApproved(false);
                  }}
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
                <label>
                  Feature
                  <select
                    className={field}
                    value={feature}
                    onChange={(e) => {
                      setFeature(e.target.value);
                      setApproved(false);
                    }}
                  >
                    <option value="rms_uv">RMS</option>
                    <option value="mean_uv">Mean amplitude</option>
                    <option value="alpha_abs_uv2">Alpha power</option>
                  </select>
                </label>
              )}
              {design === 'one_sample_t' && (
                <label>
                  Reference mean
                  <input
                    className={field}
                    type="number"
                    step="any"
                    value={reference}
                    onChange={(e) => {
                      setReference(e.target.value);
                      setApproved(false);
                    }}
                  />
                </label>
              )}
            </div>

            {blockers.length > 0 && (
              <div className="rounded-lg border border-[#E0AF5A]/40 bg-[#2E2618]/50 px-3 py-2 text-xs text-[#E0AF5A]">
                <strong>Approval requirements remaining:</strong> {blockers.join(' · ')}
              </div>
            )}

            <label className="flex min-h-11 cursor-pointer items-center gap-2">
              <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
              <span>Approve participant mappings, sources and processing settings</span>
              <FieldRequirementBadge kind="review" />
            </label>
            <div className="inline-block" data-onboarding-target="batch-run-approved">
              <ActionButton
                variant="primary"
                loading={working && !measuringStudy}
                loadingLabel="Running batch..."
                disabled={!ready || busy}
                disabledReason={blockers[0]}
                onClick={start}
                className="min-h-11"
              >
                Run approved batch
              </ActionButton>
            </div>
          </fieldset>
        </PanelCard>
      )}

      {result && (
        <PanelCard
          title={result.state.replaceAll('_', ' ')}
          subtitle={`${result.succeeded} succeeded · ${result.failed} failed · ${result.skipped} skipped · ${result.reused} reused · ${result.elapsed_s} s`}
        >
          <ExportArtifactPanel
            title="Batch Output Directory"
            paths={[{ label: 'Batch Output Root', path: result.path }]}
          />

          <div className="my-3 rounded-lg border border-[#E0AF5A]/40 bg-[#2E2618]/45 px-3.5 py-2.5 text-xs leading-relaxed text-[#E0AF5A]">
            <strong>Next scientific gate:</strong>{' '}
            {result.succeeded > 0
              ? `Batch processing completed for ${result.succeeded} recording(s). COMPLETED indicates worker execution finished — human QC approval in Research Workbench is still required before statistics/exports, and verified condition labels are required before supervised ML.`
              : 'No recordings succeeded. Inspect FAILED or SKIPPED entries below before retrying.'}
          </div>

          {linkedLookup && (
            <div
              role="status"
              className="mb-3 rounded-lg border border-[#30333C] bg-[#111216] px-3.5 py-2.5 text-xs text-[#A5A8B1]"
            >
              {linkedLookup.valid_matches.length === 1 && (
                <span>
                  <strong className="text-[#45B692]">Linked Research Workspace found:</strong>{' '}
                  <span className="font-mono-tech text-[#F5F5F6]">{linkedLookup.valid_matches[0].workspace_id}</span> — Continue Research will reopen it directly.
                </span>
              )}
              {linkedLookup.valid_matches.length > 1 && (
                <span>
                  <strong className="text-[#45B692]">{linkedLookup.valid_matches.length} linked Research Workspaces found:</strong>{' '}
                  Continue Research will let you choose which workspace to reopen.
                </span>
              )}
              {linkedLookup.valid_matches.length === 0 && linkedLookup.recovery_matches.length > 0 && (
                <span className="text-[#E0AF5A]">
                  <strong>Workspace recovery needed ({linkedLookup.recovery_matches[0].status}):</strong>{' '}
                  {linkedLookup.recovery_matches[0].reason} Click Continue Research to locate or recreate.
                </span>
              )}
              {linkedLookup.valid_matches.length === 0 && linkedLookup.recovery_matches.length === 0 && (
                <span>
                  <strong className="text-[#F5F5F6]">Ready for Research Workbench:</strong>{' '}
                  Continue Research carries this batch folder automatically and suggests{' '}
                  <span className="font-mono-tech">{linkedLookup.default_destination}</span>.
                </span>
              )}
            </div>
          )}

          <div className="my-3 flex flex-wrap items-center gap-2">
            {openResearch && result.succeeded > 0 && (
              <div className="inline-block" data-onboarding-target="batch-continue-research">
                <ActionButton
                  variant="primary"
                  icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                  onClick={() =>
                    openResearch(
                      result.path,
                      review?.sources ?? [],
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
                  setRecordFilter('SKIPPED');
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
                  setRecordFilter('FAILED');
                  recordsSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
                }}
              >
                Inspect {result.failed} failed recordings
              </ActionButton>
            )}
            <button className={button} type="button" onClick={() => open(false)}>
              Open output folder
            </button>
            <button className={button} type="button" onClick={() => open(true)}>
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
            <div ref={recordsSectionRef} className="mt-4 space-y-2 border-t border-[#30333C] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap gap-1.5">
                  {(['all', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'REUSED'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      aria-pressed={recordFilter === st}
                      onClick={() => setRecordFilter(st)}
                      className={`ws-btn min-h-8 rounded-md border px-2.5 font-medium ${
                        recordFilter === st
                          ? 'border-[#E5484D] bg-[#302024] text-[#F5F5F6]'
                          : 'border-[#30333C] bg-[#202229] text-[#A5A8B1]'
                      }`}
                    >
                      {st === 'all' ? `All (${result.records.length})` : st}
                    </button>
                  ))}
                </div>
                <input
                  aria-label="Filter batch records"
                  value={recordSearch}
                  onChange={(e) => setRecordSearch(e.target.value)}
                  placeholder="Filter participant or status..."
                  className="h-8 rounded-lg border border-[#30333C] bg-[#202229] px-2.5 text-xs text-[#F5F5F6]"
                />
              </div>
              {filteredRecords.length === 0 ? (
                <p className="text-xs text-[#8E939E]">No batch records match this filter.</p>
              ) : (
                <ul className="max-h-72 divide-y divide-[#30333C] overflow-y-auto text-sm">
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
      )}
    </div>
  );
}
