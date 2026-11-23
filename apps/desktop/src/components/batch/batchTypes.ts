export type SourceIntegrityStatus = 'VALID' | 'HEADER_COUNT_MISMATCH' | 'RECOVERABLE_PARTIAL' | 'CORRUPT_UNSUPPORTED';

export interface ReviewAlternative {
  ref: string;
  path: string;
  bytes: number;
  integrity_status?: SourceIntegrityStatus;
  declared_duration_s?: number | null;
  available_duration_s?: number | null;
  integrity_reason?: string;
}

export interface ReviewRow {
  id: string;
  folder: string;
  source_name?: string | null;
  stem: string;
  participant: string;
  selected: string | null;
  alternatives: ReviewAlternative[];
  excluded?: boolean;
  study_group?: string;
  visit?: 'pre' | 'post' | '';
  customSource?: boolean;
  customMeta?: boolean;
}

export interface BatchReview {
  sources: string[];
  signature: string;
  member_count: number;
  expanded_bytes: number;
  ignored: Record<string, number>;
  groups: ReviewRow[];
}

export interface StudyOverviewRecording {
  recording_id: string;
  verified: boolean;
  duration_s?: number;
  sfreq_hz?: number;
  channels?: string[];
  reason?: string;
  integrity_status?: SourceIntegrityStatus;
  declared_duration_s?: number | null;
  available_duration_s?: number | null;
  missing_interval_s?: [number, number];
}

export interface StudyOverviewWorkbook {
  name: string;
  worksheets: number;
  interval_rows: number;
  unique_candidates: number;
  ambiguous: number;
  unmatched: number;
  phases: string[];
  reason?: string;
}

export interface StudyOverview {
  signature: string;
  validated_recordings: number;
  duration_s: number;
  channels: string[];
  source_folders: Record<string, number>;
  recordings: StudyOverviewRecording[];
  workbooks: StudyOverviewWorkbook[];
}

export interface BatchRecordSummary {
  recording_id: string;
  participant_id: string;
  session_id: string;
  status: string;
  detail?: string;
}

export interface BatchResult {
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
  records: BatchRecordSummary[];
}

export type BatchWizardStep = 1 | 2 | 3 | 4 | 5;
export type MappingFilter = 'all' | 'unresolved' | 'included' | 'excluded' | 'issues';
export type RowStatusKind = 'ready' | 'unresolved' | 'invalid' | 'excluded';

export interface BatchBlocker {
  id: string;
  label: string;
  step: BatchWizardStep;
  actionLabel: string;
  filter?: MappingFilter;
  openAdvanced?: boolean;
  focusId?: string;
}

export const PSEUDONYM_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/i;

export const folderKey = (row: ReviewRow): string =>
  [row.source_name, row.folder.split('/')[0]].filter(Boolean).join(' / ');

export const isValidPseudonym = (val: string): boolean => PSEUDONYM_RE.test(val.trim());

export const isIncompleteGroupVisit = (row: ReviewRow): boolean =>
  !row.excluded &&
  Boolean(row.study_group || row.visit) &&
  !(PSEUDONYM_RE.test((row.study_group ?? '').trim()) && Boolean(row.visit));

export function formatAlternativeLabel(entry: ReviewAlternative): string {
  if (entry.integrity_status === 'HEADER_COUNT_MISMATCH') {
    const avail = entry.available_duration_s ?? '?';
    const decl = entry.declared_duration_s ?? '?';
    return `${entry.path} · ${avail}/${decl}s`;
  }
  if (entry.integrity_status === 'RECOVERABLE_PARTIAL') {
    const avail = entry.available_duration_s ?? '?';
    const decl = entry.declared_duration_s ?? '?';
    return `${entry.path} · ${avail}/${decl}s Truncated`;
  }
  if (entry.integrity_status === 'CORRUPT_UNSUPPORTED') {
    return `${entry.path} · CORRUPT`;
  }
  return entry.path;
}

function selectedIntegrityStatus(
  row: ReviewRow,
  studyRec?: StudyOverviewRecording,
): SourceIntegrityStatus | undefined {
  if (row.excluded || !row.selected) return undefined;
  return row.alternatives.find((entry) => entry.ref === row.selected)?.integrity_status ?? studyRec?.integrity_status;
}

export function isPartialSelectionRow(
  row: ReviewRow,
  studyRec?: StudyOverviewRecording,
): boolean {
  return selectedIntegrityStatus(row, studyRec) === 'RECOVERABLE_PARTIAL';
}

export function countPartialSelections(
  review: BatchReview | null,
  study: StudyOverview | null,
): number {
  if (!review) return 0;
  const studyMap = new Map(study?.recordings.map((r) => [r.recording_id, r]) ?? []);
  return review.groups.filter((row) => isPartialSelectionRow(row, studyMap.get(row.id))).length;
}

export function countHeaderMismatchSelections(
  review: BatchReview | null,
  study: StudyOverview | null,
): number {
  if (!review) return 0;
  const studyMap = new Map(study?.recordings.map((r) => [r.recording_id, r]) ?? []);
  return review.groups.filter((row) => selectedIntegrityStatus(row, studyMap.get(row.id)) === 'HEADER_COUNT_MISMATCH').length;
}

export function getRowStatus(
  row: ReviewRow,
  studyRec?: StudyOverviewRecording,
): { kind: RowStatusKind; label: string; reason?: string } {
  if (row.excluded) {
    return { kind: 'excluded', label: 'Excluded' };
  }
  if (!isValidPseudonym(row.participant)) {
    return { kind: 'invalid', label: 'Invalid ID', reason: 'Use 1–32 letters, numbers, _ or -.' };
  }
  if (isIncompleteGroupVisit(row)) {
    return {
      kind: 'invalid',
      label: 'Incomplete Group/Visit',
      reason: 'Provide both a valid Study group and Pre/Post visit, or clear both.',
    };
  }
  const alt = row.alternatives.find((entry) => entry.ref === row.selected);
  if (alt?.integrity_status === 'CORRUPT_UNSUPPORTED') {
    return {
      kind: 'invalid',
      label: 'Corrupt File',
      reason: alt.integrity_reason || 'Corrupt or unreadable EDF/BDF header.',
    };
  }
  if (studyRec && !studyRec.verified && !alt?.integrity_status) {
    return {
      kind: 'invalid',
      label: 'Invalid File',
      reason: studyRec.reason || 'Header verification failed.',
    };
  }
  if (!row.selected) {
    return {
      kind: 'unresolved',
      label: 'Review Pair',
      reason: 'Select either BDF or EDF before processing.',
    };
  }
  const status = selectedIntegrityStatus(row, studyRec);
  if (status === 'HEADER_COUNT_MISMATCH') {
    return {
      kind: 'ready',
      label: 'Ready · Header Notice',
      reason: alt?.integrity_reason || 'Header declares more records than payload (0 trailing bytes); verified whole records will import directly.',
    };
  }
  if (status === 'RECOVERABLE_PARTIAL') {
    return {
      kind: 'ready',
      label: 'Partial Ready',
      reason: alt?.integrity_reason || 'Mid-record truncation detected; requires Step 5 partial review approval.',
    };
  }
  return { kind: 'ready', label: 'Ready' };
}

export function applyBulkFormat(
  groups: ReviewRow[],
  ext: 'BDF' | 'EDF',
  overwriteCustom = false,
): { nextGroups: ReviewRow[]; updatedCount: number; preservedCount: number } {
  let updatedCount = 0;
  let preservedCount = 0;
  const suffix = `.${ext}`;

  const nextGroups = groups.map((row) => {
    if (row.excluded) return row;
    const matching = row.alternatives.filter(
      (entry) =>
        entry.path.toUpperCase().endsWith(suffix) &&
        entry.integrity_status !== 'CORRUPT_UNSUPPORTED',
    );
    if (matching.length !== 1) return row;

    if (row.customSource && !overwriteCustom) {
      if (row.selected !== matching[0].ref) preservedCount += 1;
      return row;
    }

    if (!row.selected || overwriteCustom) {
      if (row.selected !== matching[0].ref) {
        updatedCount += 1;
        return { ...row, selected: matching[0].ref, customSource: false };
      }
    }
    return row;
  });

  return { nextGroups, updatedCount, preservedCount };
}

export function applyBulkGroupVisit(
  groups: ReviewRow[],
  options: {
    selectedIds?: Set<string>;
    scopeFolder?: string;
    studyGroup: string;
    visit: 'pre' | 'post' | '';
    overwriteCustom?: boolean;
  },
): { nextGroups: ReviewRow[]; updatedCount: number; preservedCount: number } {
  const { selectedIds, scopeFolder, studyGroup, visit, overwriteCustom = false } = options;
  const useSelection = Boolean(selectedIds && selectedIds.size > 0);
  let updatedCount = 0;
  let preservedCount = 0;

  const nextGroups = groups.map((row) => {
    if (row.excluded) return row;
    const inScope = useSelection
      ? Boolean(selectedIds?.has(row.id))
      : Boolean(scopeFolder && folderKey(row) === scopeFolder);
    if (!inScope) return row;

    if (row.customMeta && !overwriteCustom) {
      preservedCount += 1;
      return row;
    }

    updatedCount += 1;
    return { ...row, study_group: studyGroup.trim(), visit, customMeta: false };
  });

  return { nextGroups, updatedCount, preservedCount };
}

export function computeBatchBlockers(params: {
  review: BatchReview | null;
  output: string;
  seconds: string;
  overlap: string;
  design: string;
  reference: string;
  approved: boolean;
  partialCount?: number;
  partialApproved?: boolean;
  partialReviewer?: string;
}): {
  blockers: BatchBlocker[];
  preApprovalBlockers: BatchBlocker[];
  includedCount: number;
  unresolvedCount: number;
  invalidParticipantCount: number;
  invalidGroupPairCount: number;
  boundsValid: boolean;
  refValid: boolean;
} {
  const {
    review,
    output,
    seconds,
    overlap,
    design,
    reference,
    approved,
    partialCount = 0,
    partialApproved = false,
    partialReviewer = '',
  } = params;
  const groups = review?.groups ?? [];
  const unresolvedCount = groups.filter((row) => !row.excluded && !row.selected).length;
  const invalidParticipantCount = groups.filter((row) => !row.excluded && !isValidPseudonym(row.participant)).length;
  const invalidGroupPairCount = groups.filter((row) => isIncompleteGroupVisit(row)).length;
  const invalidSourceCount = groups.filter((row) => {
    if (row.excluded || !row.selected) return false;
    return row.alternatives.find((entry) => entry.ref === row.selected)?.integrity_status === 'CORRUPT_UNSUPPORTED';
  }).length;
  const includedCount = groups.filter((row) => !row.excluded).length;

  const secondsNum = Number(seconds);
  const overlapNum = Number(overlap);
  const boundsValid = Number.isFinite(secondsNum) && Number.isFinite(overlapNum) && secondsNum >= 1 && secondsNum <= 30 && overlapNum >= 0 && overlapNum <= 75;
  const refValid = design !== 'one_sample_t' || reference.trim() !== '';

  const preApprovalBlockers: BatchBlocker[] = [];
  if (includedCount === 0) {
    preApprovalBlockers.push({
      id: 'no-included',
      label: 'Include at least 1 recording',
      step: 3,
      actionLabel: 'Review exclusions',
      filter: 'all',
    });
  }
  if (unresolvedCount > 0) {
    preApprovalBlockers.push({
      id: 'unresolved-pairs',
      label: `${unresolvedCount} unresolved EDF/BDF pair(s)`,
      step: 3,
      actionLabel: `Resolve ${unresolvedCount} pair(s)`,
      filter: 'unresolved',
    });
  }
  if (invalidSourceCount > 0) {
    preApprovalBlockers.push({
      id: 'invalid-sources',
      label: `${invalidSourceCount} corrupt selected source file(s)`,
      step: 3,
      actionLabel: 'Review corrupt sources',
      filter: 'issues',
    });
  }
  if (invalidParticipantCount > 0) {
    preApprovalBlockers.push({
      id: 'invalid-participants',
      label: `${invalidParticipantCount} invalid participant pseudonym(s)`,
      step: 3,
      actionLabel: 'Fix participant IDs',
      filter: 'issues',
    });
  }
  if (invalidGroupPairCount > 0) {
    preApprovalBlockers.push({
      id: 'invalid-group-visit',
      label: `${invalidGroupPairCount} incomplete study group/visit pair(s)`,
      step: 3,
      actionLabel: 'Fix group/visit pairs',
      filter: 'issues',
    });
  }
  if (!output.trim()) {
    preApprovalBlockers.push({
      id: 'missing-output',
      label: 'Select an output folder',
      step: 4,
      actionLabel: 'Choose output folder',
      focusId: 'batch-output-folder',
    });
  }
  if (!boundsValid) {
    preApprovalBlockers.push({
      id: 'invalid-bounds',
      label: 'Epoch duration (1–30s) or overlap (0–75%) out of bounds',
      step: 4,
      actionLabel: 'Fix advanced settings',
      openAdvanced: true,
      focusId: 'batch-epoch-duration',
    });
  }
  if (!refValid) {
    preApprovalBlockers.push({
      id: 'missing-ref',
      label: 'Reference mean required for one-sample t-test',
      step: 4,
      actionLabel: 'Enter reference mean',
      openAdvanced: true,
      focusId: 'batch-reference-mean',
    });
  }

  const blockers = [...preApprovalBlockers];
  if ((partialCount > 0 && (!partialApproved || !partialReviewer.trim())) || (partialApproved && !partialReviewer.trim())) {
    blockers.push({
      id: 'missing-partial-review',
      label: partialCount > 0
        ? `Approve verified partial prefixes for ${partialCount} incomplete source(s) and enter reviewer name`
        : 'Enter reviewer name for partial EDF/BDF approval',
      step: 5,
      actionLabel: 'Complete partial review',
      focusId: 'batch-partial-reviewer',
    });
  }
  if (!approved) {
    blockers.push({
      id: 'missing-approval',
      label: 'Confirm approval checkbox',
      step: 5,
      actionLabel: 'Check approval above',
      focusId: 'batch-approval-checkbox',
    });
  }

  return {
    blockers,
    preApprovalBlockers,
    includedCount,
    unresolvedCount,
    invalidParticipantCount,
    invalidGroupPairCount,
    boundsValid,
    refValid,
  };
}
