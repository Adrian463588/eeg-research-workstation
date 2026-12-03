import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { BatchStepper, type StepIndicatorState } from '../components/batch/BatchStepper';
import {
  BatchCompletedPanel,
  BatchConfigStep,
  BatchMappingTableStep,
  BatchOverviewStep,
  BatchReviewStartStep,
  BatchSourceStep,
} from '../components/batch/BatchStepPanels';
import {
  applyBulkFormat,
  applyBulkGroupVisit,
  computeBatchBlockers,
  countHeaderMismatchSelections,
  countPartialSelections,
  getRowStatus,
  type BatchBlocker,
  type BatchResult,
  type BatchReview,
  type BatchWizardStep,
  type MappingFilter,
  type ReviewRow,
  type StudyOverview,
} from '../components/batch/batchTypes';
import { useToast } from '../components/ToastProvider';
import { JobProgress, QCNotice, SessionHeader } from '../components/WorkstationPrimitives';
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

const MAX_UNDO_DEPTH = 20;

export function BatchScreen({
  openResearch,
  openQeeg,
  onInterpretBatch,
  initialSource,
  onRecordRecentStudy,
  onStateChange,
  reportJobState,
}: {
  openResearch?: (batch: string, sources: string[], linkedWorkspacePath?: string) => void;
  openQeeg?: (batchPath: string) => void;
  onInterpretBatch?: (batchPath: string) => void;
  initialSource?: string;
  onRecordRecentStudy?: (item: RecentStudyItem) => void;
  onStateChange?: (state: BatchSummaryForOnboarding) => void;
  reportJobState?: ReportJobStateFn;
}) {
  const { pushToast } = useToast();
  const [activeStep, setActiveStep] = useState<BatchWizardStep>(1);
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
  const [enableQeeg, setEnableQeeg] = useState(true);
  const [qeegPreset, setQeegPreset] = useState('research');
  const [qeegMetric, setQeegMetric] = useState('absolute_uv2');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [approved, setApproved] = useState(false);
  const [partialApproved, setPartialApproved] = useState(false);
  const [partialReviewer, setPartialReviewer] = useState('');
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
  const [groupFilter, setGroupFilter] = useState<MappingFilter>('all');
  const [page, setPage] = useState(0);
  const [showAllGroups, setShowAllGroups] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [undoStack, setUndoStack] = useState<ReviewRow[][]>([]);
  const [overwriteCustomSources, setOverwriteCustomSources] = useState(false);
  const [overwriteCustomMeta, setOverwriteCustomMeta] = useState(false);
  const [pendingFocusId, setPendingFocusId] = useState<string | null>(null);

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
      invalidateReview();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSource]);

  const invalidateReview = () => {
    setReview(null);
    setStudy(null);
    setApproved(false);
    setPartialApproved(false);
    setResult(null);
    setLinkedLookup(null);
    setPage(0);
    setGroupFilter('all');
    setGroupSearch('');
    setSelectedIds(new Set());
    setUndoStack([]);
    setActiveStep(1);
  };

  useEffect(() => {
    if (!pendingFocusId) return;
    const frame = window.requestAnimationFrame(() => {
      const el = document.getElementById(pendingFocusId);
      if (el) {
        if (typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        el.focus();
      }
      setPendingFocusId(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeStep, advancedOpen, pendingFocusId]);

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
    const recoveryMatches = linkedLookup?.recovery_matches ?? [];
    const lookupStatus: BatchSummaryForOnboarding['workspaceLookupStatus'] =
      validMatches.length === 1
        ? 'VALID'
        : validMatches.length > 1
          ? 'MULTIPLE'
          : recoveryMatches[0]?.status ?? 'NONE';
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
  }, [onStateChange, result, linkedLookup, review, output, approved, batchStatusSummary]);

  const pick = (kind: 'folder' | 'sources' | 'labels') => invokeBackend<string[]>('pick_batch_paths', { kind });
  const showError = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  function pushUndoSnapshot(groups: ReviewRow[]) {
    const copy = groups.map((row) => ({ ...row }));
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_DEPTH - 1)), copy]);
  }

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

  function handleDropFiles(e: DragEvent<HTMLDivElement>) {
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
      if (inventory.groups.length > 0) {
        setActiveStep(2);
        inFlightRef.current = false;
        await measureStudy(inventory);
      } else {
        setError('No supported EDF/BDF recordings were found in the selected source.');
      }
    } catch (err) {
      showError(err);
    } finally {
      setScanning(false);
      inFlightRef.current = false;
    }
  }

  function amend(groupId: string, values: Partial<ReviewRow>) {
    if (!review) return;
    const isDiscreteEdit = 'selected' in values || 'excluded' in values || 'visit' in values;
    if (isDiscreteEdit) {
      pushUndoSnapshot(review.groups);
    }
    const enriched: Partial<ReviewRow> = { ...values };
    if ('selected' in values && values.customSource === undefined) {
      enriched.customSource = Boolean(values.selected);
    }
    if (('study_group' in values || 'visit' in values) && values.customMeta === undefined) {
      enriched.customMeta = true;
    }
    setReview((current) =>
      current && {
        ...current,
        groups: current.groups.map((row) => (row.id === groupId ? { ...row, ...enriched } : row)),
      },
    );
    setApproved(false);
  }

  function handleBulkResolveFormat(ext: 'BDF' | 'EDF') {
    if (!review || busy) return;
    const { nextGroups, updatedCount, preservedCount } = applyBulkFormat(
      review.groups,
      ext,
      overwriteCustomSources,
    );
    if (updatedCount > 0) {
      pushUndoSnapshot(review.groups);
      setReview({ ...review, groups: nextGroups });
      setApproved(false);
      pushToast({
        tone: 'success',
        title: `${ext} selected for ${updatedCount} recording(s)`,
        detail:
          preservedCount > 0
            ? `${preservedCount} manual override(s) preserved. Use Undo to revert.`
            : 'Bulk source choice applied. Use Undo to revert.',
      });
    } else {
      pushToast({
        tone: 'info',
        title: 'No recordings updated',
        detail:
          preservedCount > 0
            ? `${preservedCount} manual override(s) preserved. Enable overwrite to replace them.`
            : `No unresolved ${ext} pairs remaining.`,
      });
    }
  }

  function handleBulkApplyGroupVisit() {
    if (!review || busy) return;
    const { nextGroups, updatedCount, preservedCount } = applyBulkGroupVisit(review.groups, {
      selectedIds,
      scopeFolder,
      studyGroup: scopeGroup,
      visit: scopeVisit ?? '',
      overwriteCustom: overwriteCustomMeta,
    });
    if (updatedCount > 0) {
      pushUndoSnapshot(review.groups);
      setReview({ ...review, groups: nextGroups });
      setApproved(false);
      pushToast({
        tone: 'success',
        title: `Assigned ${scopeGroup.trim()} (${scopeVisit}) to ${updatedCount} recording(s)`,
        detail:
          preservedCount > 0
            ? `${preservedCount} manual edit(s) preserved. Use Undo to revert.`
            : 'Metadata updated. Use Undo to revert.',
      });
    } else {
      pushToast({
        tone: 'info',
        title: 'No rows updated',
        detail:
          preservedCount > 0
            ? `${preservedCount} manual edit(s) preserved. Enable overwrite to replace them.`
            : 'No eligible included rows matched the selected scope.',
      });
    }
  }

  function handleUndo() {
    if (!review || undoStack.length === 0 || busy) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setReview({ ...review, groups: previous });
    setApproved(false);
    pushToast({
      tone: 'info',
      title: 'Reverted last mapping change',
      detail: 'Participant source and metadata edits were restored.',
    });
  }

  function handleToggleRowSelected(rowId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  }

  function handleSelectAllVisible(rowIds: string[]) {
    setSelectedIds((prev) => {
      const allSelected = rowIds.length > 0 && rowIds.every((id) => prev.has(id));
      const next = new Set(prev);
      if (allSelected) {
        rowIds.forEach((id) => next.delete(id));
      } else {
        rowIds.forEach((id) => next.add(id));
      }
      return next;
    });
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
      if (review) setActiveStep(5);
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

  async function browseLabels() {
    if (inFlightRef.current) return;
    try {
      const [path] = await pick('labels');
      if (path) {
        setLabels(path);
        setApproved(false);
      }
    } catch (err) {
      showError(err);
    }
  }

  const partialCount = useMemo(() => countPartialSelections(review, study), [review, study]);
  const headerMismatchCount = useMemo(() => countHeaderMismatchSelections(review, study), [review, study]);
  const isArchiveSource = useMemo(
    () => (review?.sources ?? []).some((item) => /\.(zip|rar)$/i.test(item.trim())),
    [review],
  );

  const blockerState = useMemo(
    () =>
      computeBatchBlockers({
        review,
        output,
        seconds,
        overlap,
        design,
        reference,
        approved,
        partialCount,
        partialApproved,
        partialReviewer,
      }),
    [review, output, seconds, overlap, design, reference, approved, partialCount, partialApproved, partialReviewer],
  );

  const {
    blockers,
    preApprovalBlockers,
    includedCount,
    unresolvedCount,
    boundsValid,
    refValid,
  } = blockerState;

  const ready = Boolean(review) && blockers.length === 0;

  const issuesCount = useMemo(() => {
    if (!review) return 0;
    const studyMap = new Map(study?.recordings.map((r) => [r.recording_id, r]) ?? []);
    return review.groups.filter((row) => getRowStatus(row, studyMap.get(row.id)).kind === 'invalid').length;
  }, [review, study]);

  const invalidHeadersCount = useMemo(
    () => study?.recordings.filter((rec) => !rec.verified).length ?? 0,
    [study],
  );

  function handleResolveBlocker(blocker: BatchBlocker) {
    setActiveStep(blocker.step);
    if (blocker.filter) {
      setGroupFilter(blocker.filter);
      setPage(0);
    }
    if (blocker.openAdvanced) {
      setAdvancedOpen(true);
    }
    if (blocker.focusId) {
      setPendingFocusId(blocker.focusId);
    }
  }

  const start = () => {
    if (!review || !ready || inFlightRef.current) return;
    const secondsNum = Number(seconds);
    const overlapNum = Number(overlap);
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
      ...(partialApproved
        ? { partial_review: { approved: true, reviewer: partialReviewer.trim() } }
        : {}),
      statistics: { design, feature, reference_mean: Number(reference) },
    });
  };

  const open = (report: boolean) => {
    if (result) void invokeBackend('open_batch_result', { folder: result.path, report }).catch(showError);
  };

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

  const steps: StepIndicatorState[] = useMemo(() => {
    const hasReview = Boolean(review && review.groups.length > 0);
    const step1Status: StepIndicatorState['status'] =
      activeStep === 1 ? 'current' : hasReview ? 'complete' : 'available';
    const step2Status: StepIndicatorState['status'] = !hasReview
      ? 'locked'
      : activeStep === 2
        ? 'current'
        : study
          ? invalidHeadersCount > 0
            ? 'warning'
            : 'complete'
          : 'available';
    const step3Status: StepIndicatorState['status'] = !hasReview
      ? 'locked'
      : activeStep === 3
        ? 'current'
        : unresolvedCount > 0 || issuesCount > 0 || includedCount === 0
          ? 'warning'
          : 'complete';
    const step4Status: StepIndicatorState['status'] = !hasReview
      ? 'locked'
      : activeStep === 4
        ? 'current'
        : output.trim() && boundsValid && refValid
          ? 'complete'
          : 'warning';
    const step5Status: StepIndicatorState['status'] = !hasReview
      ? 'locked'
      : activeStep === 5
        ? 'current'
        : result
          ? 'complete'
          : preApprovalBlockers.length > 0
            ? 'warning'
            : approved
              ? 'complete'
              : 'available';

    return [
      {
        step: 1,
        title: 'Step 1 — Select Research Source',
        shortLabel: 'Source',
        status: step1Status,
        badgeText: hasReview && review ? `${review.groups.length}` : undefined,
      },
      {
        step: 2,
        title: 'Step 2 — Research Overview',
        shortLabel: 'Overview',
        status: step2Status,
        badgeText: hasReview && study && review ? `${study.validated_recordings}/${review.groups.length}` : undefined,
      },
      {
        step: 3,
        title: 'Step 3 — Review Participants & Sources',
        shortLabel: 'Participants',
        status: step3Status,
        badgeText: !hasReview
          ? undefined
          : unresolvedCount > 0
            ? `${unresolvedCount} pair`
            : issuesCount > 0
              ? `${issuesCount} issue`
              : `${includedCount}`,
      },
      {
        step: 4,
        title: 'Step 4 — Processing Configuration',
        shortLabel: 'Configure',
        status: step4Status,
        badgeText: hasReview && !output.trim() ? 'Req' : undefined,
      },
      {
        step: 5,
        title: 'Step 5 — Review & Start',
        shortLabel: 'Review & Start',
        status: step5Status,
        badgeText: result ? 'Done' : hasReview && preApprovalBlockers.length > 0 ? `${preApprovalBlockers.length}` : undefined,
      },
    ];
  }, [
    activeStep,
    review,
    study,
    invalidHeadersCount,
    unresolvedCount,
    issuesCount,
    includedCount,
    output,
    boundsValid,
    refValid,
    result,
    preApprovalBlockers.length,
    approved,
  ]);

  const showCompletedPanel = Boolean(result) && (activeStep === 5 || !review);

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Batch EEG"
        subtitle="Guided 5-step batch workflow for scanning, reviewing, configuring, and running multi-participant offline EEG pipelines."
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
            onClick: () => {
              void browseRunFolder(true);
            },
          },
        ]}
      />

      <BatchStepper
        steps={steps}
        activeStep={activeStep}
        onSelectStep={setActiveStep}
        disabled={working && !measuringStudy}
      />

      {!desktop && (
        <p role="status" className="text-sm text-[#A5A8B1]">
          Open the Windows app to scan and run a batch.
        </p>
      )}

      {error && (
        <QCNotice
          tone="error"
          title="Batch action failed"
          detail={error}
          actionLabel={lastRequest && !busy ? 'Retry Batch' : undefined}
          onAction={
            lastRequest && !busy
              ? () => {
                  void run(lastRequest);
                }
              : undefined
          }
        />
      )}

      {jobStatus === 'CANCELLED' && !working && (
        <QCNotice
          tone="warning"
          title="Batch canceled"
          detail="Worker stopped cleanly. Resume from the saved output folder or retry."
          actionLabel={lastRequest && !busy ? 'Retry Batch' : undefined}
          onAction={
            lastRequest && !busy
              ? () => {
                  void run(lastRequest);
                }
              : undefined
          }
        />
      )}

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

      {showCompletedPanel && result && (
        <BatchCompletedPanel
          result={result}
          linkedLookup={linkedLookup}
          reviewSources={review?.sources ?? []}
          recordFilter={recordFilter}
          recordSearch={recordSearch}
          filteredRecords={filteredRecords}
          recordsSectionRef={recordsSectionRef}
          openResearch={openResearch}
          openQeeg={openQeeg}
          onInterpretBatch={onInterpretBatch}
          onChangeRecordFilter={setRecordFilter}
          onChangeRecordSearch={setRecordSearch}
          onOpenFolder={open}
          onNewBatchStep={review ? setActiveStep : undefined}
        />
      )}

      {activeStep === 1 && !showCompletedPanel && (
        <BatchSourceStep
          source={source}
          picked={picked}
          desktop={desktop}
          busy={busy}
          scanning={scanning}
          dragActive={dragActive}
          review={review}
          onChangeSource={(val) => {
            setSource(val);
            setPicked([]);
            if (review) invalidateReview();
          }}
          onClearPicked={() => {
            setPicked([]);
            setSource('');
            invalidateReview();
          }}
          onDragState={setDragActive}
          onDropFiles={handleDropFiles}
          onBrowse={(kind) => {
            void browseSource(kind);
          }}
          onScan={() => {
            void scan();
          }}
          onGoStep2={() => setActiveStep(2)}
        />
      )}

      {activeStep === 2 && review && (
        <BatchOverviewStep
          review={review}
          study={study}
          measuringStudy={measuringStudy}
          busy={busy}
          unresolvedCount={unresolvedCount}
          onRemeasure={() => {
            void measureStudy();
          }}
          onBack={() => setActiveStep(1)}
          onNext={() => setActiveStep(3)}
        />
      )}

      {activeStep === 3 && review && (
        <BatchMappingTableStep
          review={review}
          study={study}
          busy={busy}
          unresolvedCount={unresolvedCount}
          includedCount={includedCount}
          issuesCount={issuesCount}
          scopeFolder={scopeFolder}
          scopeGroup={scopeGroup}
          scopeVisit={scopeVisit}
          groupSearch={groupSearch}
          groupFilter={groupFilter}
          page={page}
          showAllGroups={showAllGroups}
          selectedIds={selectedIds}
          canUndo={undoStack.length > 0}
          undoCount={undoStack.length}
          overwriteCustomSources={overwriteCustomSources}
          overwriteCustomMeta={overwriteCustomMeta}
          onChangeScopeFolder={setScopeFolder}
          onChangeScopeGroup={setScopeGroup}
          onChangeScopeVisit={setScopeVisit}
          onChangeSearch={(val) => {
            setGroupSearch(val);
            setPage(0);
          }}
          onChangeFilter={(nextFilter) => {
            setGroupFilter(nextFilter);
            setPage(0);
          }}
          onChangePage={setPage}
          onToggleShowAll={() => setShowAllGroups((v) => !v)}
          onToggleOverwriteSources={setOverwriteCustomSources}
          onToggleOverwriteMeta={setOverwriteCustomMeta}
          onBulkResolveFormat={handleBulkResolveFormat}
          onBulkApplyGroupVisit={handleBulkApplyGroupVisit}
          onUndo={handleUndo}
          onToggleRowSelected={handleToggleRowSelected}
          onSelectAllVisible={handleSelectAllVisible}
          onClearSelection={() => setSelectedIds(new Set())}
          onAmendRow={amend}
          onBack={() => setActiveStep(2)}
          onNext={() => setActiveStep(4)}
        />
      )}

      {activeStep === 4 && review && (
        <BatchConfigStep
          output={output}
          preset={preset}
          seconds={seconds}
          overlap={overlap}
          labels={labels}
          design={design}
          feature={feature}
          reference={reference}
          advancedOpen={advancedOpen}
          busy={busy}
          preApprovalBlockers={preApprovalBlockers}
          enableQeeg={enableQeeg}
          onChangeEnableQeeg={setEnableQeeg}
          qeegPreset={qeegPreset}
          onChangeQeegPreset={setQeegPreset}
          qeegMetric={qeegMetric}
          onChangeQeegMetric={setQeegMetric}
          onChangeOutput={(val) => {
            setOutput(val);
            setApproved(false);
          }}
          onBrowseOutput={() => {
            void browseRunFolder(false);
          }}
          onChangePreset={(val) => {
            setPreset(val);
            setApproved(false);
          }}
          onToggleAdvanced={() => setAdvancedOpen((v) => !v)}
          onChangeSeconds={(val) => {
            setSeconds(val);
            setApproved(false);
          }}
          onChangeOverlap={(val) => {
            setOverlap(val);
            setApproved(false);
          }}
          onChangeLabels={(val) => {
            setLabels(val);
            setApproved(false);
          }}
          onBrowseLabels={() => {
            void browseLabels();
          }}
          onChangeDesign={(val) => {
            setDesign(val);
            setApproved(false);
          }}
          onChangeFeature={(val) => {
            setFeature(val);
            setApproved(false);
          }}
          onChangeReference={(val) => {
            setReference(val);
            setApproved(false);
          }}
          onResolveBlocker={handleResolveBlocker}
          onBack={() => setActiveStep(3)}
          onNext={() => setActiveStep(5)}
        />
      )}

      {activeStep === 5 && review && !showCompletedPanel && (
        <BatchReviewStartStep
          review={review}
          includedCount={includedCount}
          unresolvedCount={unresolvedCount}
          output={output}
          preset={preset}
          seconds={seconds}
          overlap={overlap}
          labels={labels}
          approved={approved}
          partialCount={partialCount}
          headerMismatchCount={headerMismatchCount}
          isArchiveSource={isArchiveSource}
          partialApproved={partialApproved}
          partialReviewer={partialReviewer}
          busy={busy}
          working={working}
          measuringStudy={measuringStudy}
          ready={ready}
          blockers={blockers}
          preApprovalBlockers={preApprovalBlockers}
          enableQeeg={enableQeeg}
          qeegPreset={qeegPreset}
          qeegMetric={qeegMetric}
          onToggleApproved={setApproved}
          onTogglePartialApproved={setPartialApproved}
          onChangePartialReviewer={setPartialReviewer}
          onResolveBlocker={handleResolveBlocker}
          onBack={() => setActiveStep(4)}
          onStart={start}
        />
      )}
    </div>
  );
}
