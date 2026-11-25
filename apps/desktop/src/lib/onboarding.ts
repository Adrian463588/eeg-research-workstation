import type {
  DatasetSnapshotOutcome,
  DerivedWorkflowState,
  HelpTopicId,
  OnboardingGoal,
  OnboardingPreferences,
  PersistedModelRow,
  RecordingListRow,
  RecordingSession,
  RouteId,
  SpotlightStepSpec,
  StudySubjectRow,
} from '../types/eeg';

export const ONBOARDING_PREFS_KEY = 'eeg_ws_onboarding_prefs_v1';

export const DEFAULT_ONBOARDING_PREFS: OnboardingPreferences = {
  onboarding_version: '1.0.0',
  selected_goal: null,
  goal_dismissed: false,
  dismissed_guides: [],
  completed_guides: [],
  last_help_topic: 'batch',
  checklist_collapsed: true,
};

export function loadOnboardingPrefs(): OnboardingPreferences {
  try {
    const raw = window.localStorage.getItem(ONBOARDING_PREFS_KEY);
    if (!raw) return DEFAULT_ONBOARDING_PREFS;
    const parsed = JSON.parse(raw) as Partial<OnboardingPreferences>;
    return {
      onboarding_version: '1.0.0',
      selected_goal:
        parsed.selected_goal === 'single' || parsed.selected_goal === 'batch' || parsed.selected_goal === 'continue'
          ? parsed.selected_goal
          : null,
      goal_dismissed: Boolean(parsed.goal_dismissed),
      dismissed_guides: Array.isArray(parsed.dismissed_guides)
        ? parsed.dismissed_guides.filter((x): x is string => typeof x === 'string').slice(0, 40)
        : [],
      completed_guides: Array.isArray(parsed.completed_guides)
        ? parsed.completed_guides.filter((x): x is string => typeof x === 'string').slice(0, 40)
        : [],
      last_help_topic:
        parsed.last_help_topic &&
        ['single', 'batch', 'research', 'timeline', 'stats_ml', 'troubleshooting'].includes(parsed.last_help_topic)
          ? parsed.last_help_topic
          : 'batch',
      checklist_collapsed: typeof parsed.checklist_collapsed === 'boolean' ? parsed.checklist_collapsed : true,
    };
  } catch {
    return DEFAULT_ONBOARDING_PREFS;
  }
}

export function saveOnboardingPrefs(prefs: OnboardingPreferences): OnboardingPreferences {
  const safe: OnboardingPreferences = {
    onboarding_version: '1.0.0',
    selected_goal: prefs.selected_goal,
    goal_dismissed: prefs.goal_dismissed,
    dismissed_guides: [...new Set(prefs.dismissed_guides)].slice(0, 40),
    completed_guides: [...new Set(prefs.completed_guides)].slice(0, 40),
    last_help_topic: prefs.last_help_topic,
    checklist_collapsed: prefs.checklist_collapsed,
  };
  try {
    window.localStorage.setItem(ONBOARDING_PREFS_KEY, JSON.stringify(safe));
  } catch {
    // ignore storage errors in locked browser sandboxes
  }
  return safe;
}

export function selectOnboardingGoal(
  prefs: OnboardingPreferences,
  goal: OnboardingGoal | null,
  dismissed = false,
): OnboardingPreferences {
  return saveOnboardingPrefs({
    ...prefs,
    selected_goal: goal,
    goal_dismissed: dismissed || prefs.goal_dismissed,
  });
}

export function dismissOnboardingGuide(prefs: OnboardingPreferences, guideId: string): OnboardingPreferences {
  return saveOnboardingPrefs({
    ...prefs,
    dismissed_guides: [...prefs.dismissed_guides, guideId],
  });
}

export function completeOnboardingGuide(prefs: OnboardingPreferences, guideId: string): OnboardingPreferences {
  return saveOnboardingPrefs({
    ...prefs,
    completed_guides: [...prefs.completed_guides, guideId],
  });
}

export function resetOnboardingGuidance(prefs: OnboardingPreferences): OnboardingPreferences {
  return saveOnboardingPrefs({
    ...DEFAULT_ONBOARDING_PREFS,
    selected_goal: prefs.selected_goal,
    goal_dismissed: false,
    dismissed_guides: [],
    completed_guides: [],
    last_help_topic: prefs.last_help_topic,
    checklist_collapsed: false,
  });
}

export interface BatchSummaryForOnboarding {
  batchPath?: string;
  batchId?: string;
  scanned: boolean;
  unresolvedPairs: number;
  outputSelected: boolean;
  approved: boolean;
  status: 'NOT_STARTED' | 'RUNNING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'FAILED' | 'CANCELLED';
  succeeded: number;
  skipped: number;
  failed: number;
  workspaceLookupStatus: 'NONE' | 'VALID' | 'MULTIPLE' | 'MISSING' | 'STALE' | 'CORRUPT';
  linkedWorkspaceId?: string;
}

export interface ResearchSummaryForOnboarding {
  workspacePath?: string;
  batchId?: string;
  discoveredCount: number;
  qcPassedCount: number;
  includedCount: number;
  unreviewedCount: number;
  approvedConditionsCount: number;
  timelineReviewedCount: number;
  featuresCount: number;
  runsCount: number;
}

export interface DeriveWorkflowInputs {
  activeRoute: RouteId;
  selectedGoal: OnboardingGoal | null;
  session: RecordingSession | null;
  recordingsList: RecordingListRow[];
  batch: BatchSummaryForOnboarding;
  research: ResearchSummaryForOnboarding;
  studySubjects: StudySubjectRow[];
  datasetSnapshot: DatasetSnapshotOutcome | null;
  models: PersistedModelRow[];
}

export function deriveWorkflowState(input: DeriveWorkflowInputs): DerivedWorkflowState {
  const inBatchFlow =
    input.activeRoute === 'batch' ||
    input.activeRoute === 'research' ||
    input.selectedGoal === 'batch' ||
    input.selectedGoal === 'continue' ||
    Boolean(input.batch.batchPath || input.research.workspacePath);

  const hasBatch = Boolean(input.batch.batchPath || input.research.workspacePath);
  const participantMappingStatus: DerivedWorkflowState['participant_mapping_status'] = !input.batch.scanned
    ? 'UNSCANNED'
    : input.batch.unresolvedPairs > 0
      ? 'NEEDS_RESOLUTION'
      : input.batch.approved
        ? 'APPROVED'
        : 'READY';

  const qcReviewStatus: DerivedWorkflowState['qc_review_status'] =
    input.research.includedCount > 0 && input.research.unreviewedCount === 0
      ? 'COMPLETE'
      : input.research.includedCount > 0
        ? 'PARTIAL'
        : 'PENDING';

  const timelineStatus: DerivedWorkflowState['timeline_alignment_status'] =
    input.research.timelineReviewedCount >= input.research.includedCount && input.research.includedCount > 0
      ? 'APPROVED'
      : input.research.timelineReviewedCount > 0 || input.research.approvedConditionsCount > 0
        ? 'PARTIAL'
        : 'MISSING';

  const singleFeaturesReady = Boolean(input.session?.parquetPath);
  const featureStatus: DerivedWorkflowState['feature_artifact_status'] = inBatchFlow
    ? input.batch.succeeded > 0 || input.research.featuresCount > 0
      ? 'AVAILABLE'
      : 'PENDING'
    : singleFeaturesReady
      ? 'AVAILABLE'
      : 'PENDING';

  const statsReadiness: DerivedWorkflowState['statistics_readiness'] = inBatchFlow
    ? input.research.includedCount === 0
      ? 'BLOCKED'
      : input.research.approvedConditionsCount >= 2
        ? 'FULL_ELIGIBLE'
        : 'DESCRIPTIVE_ONLY'
    : !input.session
      ? 'BLOCKED'
      : input.studySubjects.filter((s) => s.label_value !== null).length >= 2
        ? 'FULL_ELIGIBLE'
        : 'DESCRIPTIVE_ONLY';

  const verifiedModels = input.models.filter((m) => m.parity_max_diff <= 1e-5);
  const modelReadiness: DerivedWorkflowState['model_readiness'] =
    verifiedModels.length > 0
      ? 'MODEL_VERIFIED'
      : input.datasetSnapshot?.audit.leakage_free
        ? 'SNAPSHOT_READY'
        : 'BLOCKED_LABELS_REQUIRED';

  const batchComplete =
    input.batch.status === 'COMPLETED' || input.batch.status === 'COMPLETED_WITH_ERRORS';

  if (inBatchFlow) {
    const importedDone = input.batch.scanned || hasBatch;
    const mappingDone = (input.batch.scanned && input.batch.unresolvedPairs === 0) || batchComplete || Boolean(input.research.workspacePath);
    const preprocessedDone = batchComplete || Boolean(input.research.workspacePath);
    const qcDone = Boolean(input.research.workspacePath && input.research.includedCount > 0 && input.research.unreviewedCount === 0);
    const analysisDone = input.research.runsCount > 0;

    let recommendedAction: DerivedWorkflowState['recommendedAction'] = null;
    if (!importedDone) {
      recommendedAction = {
        label: 'Scan EEG Folder or Archive',
        detail: 'Select a local study folder, ZIP, or RAR archive in Batch EEG to inventory participants.',
        route: 'batch',
      };
    } else if (input.batch.scanned && input.batch.unresolvedPairs > 0) {
      recommendedAction = {
        label: 'Resolve EDF/BDF Pairs',
        detail: `${input.batch.unresolvedPairs} acquisitions have paired EDF and BDF exports. Pick BDF or EDF in one click.`,
        route: 'batch',
      };
    } else if (!preprocessedDone) {
      recommendedAction = {
        label: 'Run Batch Preprocessing',
        detail: 'Choose a separate output folder, approve settings, and run batch cleaning + feature extraction.',
        route: 'batch',
      };
    } else if (!input.research.workspacePath) {
      recommendedAction = {
        label: 'Continue Research',
        detail: 'Open or create the linked Research Workspace directly from your completed batch.',
        route: batchComplete && input.activeRoute === 'batch' ? 'research' : 'research',
      };
    } else if (input.research.unreviewedCount > 0 || input.research.includedCount === 0) {
      recommendedAction = {
        label: 'Review QC Decisions',
        detail: `${input.research.unreviewedCount} QC-passing recordings await explicit Reviewer sign-off before inferential stats & exports.`,
        route: 'research',
        tab: 'QC Review',
      };
    } else if (input.research.runsCount === 0) {
      recommendedAction = {
        label: 'Run Descriptive EDA or Phase Tests',
        detail: 'All QC-passing recordings are included. Generate cohort statistics or import an Excel Time Frame workbook.',
        route: 'research',
        tab: 'Statistics',
      };
    } else {
      recommendedAction = {
        label: 'Export Verified Evidence Pack',
        detail: 'Review figures/tables and export signed SVG, PNG, XLSX, CSV, Parquet, and PDF bundles.',
        route: 'research',
        tab: 'Report',
      };
    }

    return {
      active_project_id: input.research.workspacePath ?? input.batch.batchId ?? null,
      batch_run_id: input.batch.batchId ?? input.research.batchId ?? null,
      batch_status: input.batch.status,
      batch_manifest_path: input.batch.batchPath ?? null,
      research_workspace_id: input.research.workspacePath ?? null,
      workspace_status: input.research.workspacePath ? 'VALID' : input.batch.workspaceLookupStatus,
      participant_mapping_status: participantMappingStatus,
      qc_review_status: qcReviewStatus,
      timeline_alignment_status: timelineStatus,
      feature_artifact_status: featureStatus,
      statistics_readiness: statsReadiness,
      model_readiness: modelReadiness,
      mode: 'batch',
      checklist: [
        { id: 'b-import', label: '1. Import & Scan Batch Sources', done: importedDone, route: 'batch' },
        {
          id: 'b-map',
          label: '2. Resolve EDF/BDF & Source Mapping',
          done: mappingDone,
          blockedReason: input.batch.unresolvedPairs > 0 ? `${input.batch.unresolvedPairs} unresolved EDF/BDF pairs.` : undefined,
          route: 'batch',
        },
        { id: 'b-prep', label: '3. Complete Batch Preprocessing', done: preprocessedDone, route: 'batch' },
        {
          id: 'b-qc',
          label: '4. Approve QC Review',
          done: qcDone,
          blockedReason: !input.research.workspacePath ? 'Open Research Workspace first.' : undefined,
          route: 'research',
          tab: 'QC Review',
        },
        {
          id: 'b-research',
          label: '5. Run Cohort Research Analysis',
          done: analysisDone,
          blockedReason: input.research.includedCount === 0 ? 'Include >= 1 QC-passing recording.' : undefined,
          route: 'research',
          tab: 'Statistics',
        },
      ],
      recommendedAction,
    };
  }

  // Single recording workflow checklist strictly tied to persisted SQLite + disk outputs
  const rawImported = Boolean(input.session);
  const preprocessed = Boolean(input.session?.epochsFifPath);
  const featuresExtracted = Boolean(input.session?.parquetPath);
  const datasetReady = Boolean(input.datasetSnapshot?.audit.leakage_free);
  const modelReady = verifiedModels.length > 0;

  let singleNext: DerivedWorkflowState['recommendedAction'] = null;
  if (!rawImported) {
    singleNext = {
      label: 'Import EEG Recording',
      detail: 'Start by importing a local EDF/BDF/FIF/CSV recording or research folder.',
      route: 'import',
    };
  } else if (!preprocessed) {
    singleNext = {
      label: 'Run Signal Cleaning & Epoching',
      detail: 'Inspect signals in Explorer or proceed directly to 04 Preprocessing.',
      route: 'preprocess',
    };
  } else if (!featuresExtracted) {
    singleNext = {
      label: 'Extract Welch PSD & Features',
      detail: 'Compute band powers, Hjorth, and FAA features in 05 Feature Explorer.',
      route: 'features',
    };
  } else {
    singleNext = {
      label: 'Explore 32-Ch EDA & Statistics',
      detail: 'Inspect descriptive distributions, 32x32 correlation matrices, or label datasets for ML.',
      route: 'statistics',
    };
  }

  return {
    active_project_id: input.session?.recordingId ?? input.recordingsList[0]?.recording_id ?? null,
    batch_run_id: null,
    batch_status: 'NOT_STARTED',
    batch_manifest_path: null,
    research_workspace_id: null,
    workspace_status: 'NONE',
    participant_mapping_status: rawImported ? 'APPROVED' : 'UNSCANNED',
    qc_review_status: input.session?.qcReviewed ? 'COMPLETE' : 'PENDING',
    timeline_alignment_status: (input.session?.events.length ?? 0) > 0 ? 'APPROVED' : 'MISSING',
    feature_artifact_status: featuresExtracted ? 'AVAILABLE' : 'PENDING',
    statistics_readiness: statsReadiness,
    model_readiness: modelReadiness,
    mode: 'single',
    checklist: [
      { id: 's-import', label: '1. Import & Validate Recording', done: rawImported, route: 'import' },
      { id: 's-prep', label: '2. Run MNE Cleaning & QC', done: preprocessed, route: 'preprocess' },
      { id: 's-feat', label: '3. Extract Spectral & EEG Features', done: featuresExtracted, route: 'features' },
      { id: 's-stats', label: '4. Label Dataset or Run EDA', done: datasetReady || featuresExtracted, route: 'statistics' },
      {
        id: 's-ml',
        label: '5. Verify ONNX Model (Optional)',
        done: modelReady,
        blockedReason: !datasetReady ? 'Requires subject-disjoint labeled snapshot.' : undefined,
        route: 'models',
      },
    ],
    recommendedAction: singleNext,
  };
}

export function selectActiveSpotlight(
  state: DerivedWorkflowState,
  activeRoute: RouteId,
  prefs: OnboardingPreferences,
): SpotlightStepSpec | null {
  const isDoneOrDismissed = (id: string) =>
    prefs.dismissed_guides.includes(id) || prefs.completed_guides.includes(id);

  // Batch max 3 consecutive steps: 1) Resolve EDF/BDF pairs -> 2) Approve & Run -> 3) Continue Research
  if (activeRoute === 'batch') {
    if (
      state.participant_mapping_status === 'NEEDS_RESOLUTION' &&
      !isDoneOrDismissed('batch-step-1-resolve')
    ) {
      return {
        id: 'batch-step-1-resolve',
        guideGroup: 'batch',
        stepNumber: 1,
        totalSteps: 3,
        targetId: 'batch-choose-bdf',
        title: 'Pick one format for paired EDF/BDF files',
        description:
          'Folders with both .BDF and .EDF files require selecting one authoritative source (BDF preserves 24-bit precision). Click Choose BDF or Choose EDF once to resolve all unresolved rows.',
        nextPreview: 'Next: Choose an output folder outside your data directory and run the batch.',
        route: 'batch',
      };
    }
    if (
      (state.participant_mapping_status === 'READY' || state.participant_mapping_status === 'APPROVED') &&
      state.batch_status === 'NOT_STARTED' &&
      !isDoneOrDismissed('batch-step-2-run')
    ) {
      return {
        id: 'batch-step-2-run',
        guideGroup: 'batch',
        stepNumber: 2,
        totalSteps: 3,
        targetId: 'batch-run-approved',
        title: 'Choose output folder, approve, and run batch',
        description:
          'Select an Output folder outside your source folder in Step 4, then advance to Step 5 (Review & Start), check Approval, and click Start Batch Processing.',
        nextPreview: 'Next: Open your linked Research Workspace with 1 click upon completion.',
        route: 'batch',
        prevStepId: 'batch-step-1-resolve',
      };
    }
    if (
      (state.batch_status === 'COMPLETED' || state.batch_status === 'COMPLETED_WITH_ERRORS') &&
      !isDoneOrDismissed('batch-step-3-continue')
    ) {
      return {
        id: 'batch-step-3-continue',
        guideGroup: 'batch',
        stepNumber: 3,
        totalSteps: 3,
        targetId: 'batch-continue-research',
        title: 'Continue directly into Research Workbench',
        description:
          'Your batch path and workspace link are saved automatically. Click Continue Research to reopen your linked workspace immediately or create one without re-typing paths.',
        nextPreview: 'Next: Approve passing QC recordings in QC Review to unlock statistics and exports.',
        route: 'batch',
        prevStepId: 'batch-step-2-run',
      };
    }
  }

  // Research Workbench conditional 2-step guide
  if (activeRoute === 'research' && state.research_workspace_id && state.qc_review_status !== 'COMPLETE') {
    if (!isDoneOrDismissed('rw-step-1-qc')) {
      return {
        id: 'rw-step-1-qc',
        guideGroup: 'research',
        stepNumber: 1,
        totalSteps: 2,
        targetId: 'rw-recommended-cta',
        title: 'Sign off QC to unlock Cohort Statistics & Exports',
        description:
          'Processing completed successfully, but scientific integrity requires an explicit Reviewer sign-off in QC Review before running cohort inference or exporting cleaned intervals.',
        nextPreview: 'Optional later: Import multi-sheet Excel Time Frame workbooks in Timeline for phase tests & AI.',
        route: 'research',
      };
    }
  }

  // Single-recording gentle 2-step guide (only shown on Import if goal === 'single')
  if (activeRoute === 'import' && prefs.selected_goal === 'single' && !state.active_project_id) {
    if (!isDoneOrDismissed('single-step-1-import')) {
      return {
        id: 'single-step-1-import',
        guideGroup: 'single',
        stepNumber: 1,
        totalSteps: 2,
        targetId: 'import-browse-file',
        title: 'Import one EDF, BDF, FIF, or CSV file',
        description:
          'Drop or browse a single recording here for SHA-256 read-only archival. Have 2+ participant folders or ZIP/RAR bundles? Switch to Batch EEG instead.',
        nextPreview: 'Next: Inspect channels in Signal Explorer and run MNE cleaning.',
        route: 'import',
      };
    }
  }

  return null;
}

export interface HelpTopicContent {
  id: HelpTopicId;
  title: string;
  summary: string;
  steps: string[];
  notes: string[];
}

export const HELP_TOPICS: HelpTopicContent[] = [
  {
    id: 'single',
    title: 'Single Recording Guide (01–09)',
    summary: 'Analyze one EDF, BDF, VHDR, SET, FIF, CSV, or XLSX recording interactively.',
    steps: [
      '01 Import: Drag and drop a recording (or click Browse Native File) -> verify headers and SHA-256 lock -> click Validate & Import.',
      '02 Overview & 03 Signal Explorer: Inspect traces (µV), toggle bad channels, switch montage (CAR / Bipolar), or mark event intervals.',
      '04 Preprocessing: Run deterministic 7-step MNE cleaning (Auto-QC, 50 Hz notch, 1–40 Hz bandpass, CAR, EOG-gated FastICA, epoching).',
      '05 Feature Explorer & 06 Statistics: Compute Welch PSD, Apache Parquet features, 32x32 correlations, and eligible one-sample tests.',
      '07 Datasets -> 08 Models -> 09 Results: Label >= 2 participants (LOSO 0 shared subjects) to train SVM/RF/LDA/EEGNet and verify ONNX parity.',
    ],
    notes: [
      '02..07 screens read single recordings saved in the local SQLite database, separate from Batch outputs.',
    ],
  },
  {
    id: 'batch',
    title: 'Batch Research Guide (Multi-Participant)',
    summary: 'Process dozens of participant folders, ZIP, or RAR bundles in one reproducible pipeline.',
    steps: [
      'Step 1 (Source): Open Batch EEG -> Browse folder (e.g., Study_Cohort) or ZIP/RAR -> click Scan Recordings.',
      'Step 2 (Overview): Verify logical recording headers, channels/duration, and skipped companion entries -> click Review Recordings.',
      'Step 3 (Participants): Resolve duplicate .BDF/.EDF pairs once (manual row choices stay preserved) and optionally assign Study Group & Visit.',
      'Step 4 (Configure): Select an Output folder outside your source folder and keep Research default (or open Advanced Settings if needed).',
      'Step 5 (Review & Start): Fix any remaining blockers via jump links, check Approve, click Start Batch Processing, then click Continue Research.',
    ],
    notes: [
      'Leave "Verified condition mapping" empty when using multi-sheet Excel Time Frame files; load those later inside Research Workbench -> Timeline.',
    ],
  },
  {
    id: 'research',
    title: 'Research Workbench & Workspace Continuity',
    summary: 'Curate QC, inspect trajectories, run participant-level statistics, and export evidence.',
    steps: [
      'Continue Research automatically searches sibling Research folders and workspace_links.json for existing valid workspaces matching your batch SHA-256.',
      'QC Review (Required first): Open QC Review, enter Reviewer + Review reason, and include QC-passing recordings individually or in bulk.',
      'Features: Inspect retained-window feature trajectories per recording/channel alongside Welch PSD.',
      'Statistics & Report: Run participant-level Descriptives, t-tests, ANOVA, or correlations (Holm/FDR-BH) and export SVG/PNG/XLSX/CSV/Parquet/PDF packs.',
      'Overview Exports: Export unlabeled epoch tensors (.npy + .parquet), cleaned continuous EEG, or launch binary experimental-phase AI training.',
    ],
    notes: [
      'If a previously linked workspace folder was moved or edited externally, Research Workbench enters Recovery mode with Locate Existing or Create Fresh options.',
    ],
  },
  {
    id: 'timeline',
    title: 'Excel Time Frame & Condition Mapping',
    summary: 'Map EEG32 remark intervals (Closing eyes, Opening eyes, Routine) without guesswork.',
    steps: [
      'Open Research Workbench -> Timeline tab and add your Time Frame - TM - *.xlsx workbook.',
      'Click Discover project sources -> select Workbook -> Inspect workbook -> select a participant Worksheet -> Inspect worksheet cells.',
      'Match the sheet to its verified recording in Timeline recording (use Find exact participant matches).',
      'Click Use EEG32 sample positions to populate columns and labels -> enter Participant-to-recording evidence -> Preview alignment -> Approve alignment.',
    ],
    notes: [
      'Condition and group labels are never guessed automatically from folder names.',
    ],
  },
  {
    id: 'stats_ml',
    title: 'Statistics, ANOVA & ML/ONNX Prerequisites',
    summary: 'Scientific guardrails preventing pseudoreplication and label leakage.',
    steps: [
      'Descriptive Cohort EDA & Channel Correlations run as soon as >= 1 QC-passing recording is included in QC Review.',
      'Paired t-test, Welch t-test, and ANOVA require >= 2 approved condition labels (via Timeline or Metadata CSV/XLSX); unmapped designs return NOT_ESTIMABLE.',
      'All inference aggregates to participant_id before testing so epoch repetition never inflates degrees of freedom.',
      'Supervised Training requires verified participant-disjoint labels (LOSO / GroupKFold with 0 shared subjects) and ONNX parity max_abs_diff <= 1e-5.',
    ],
    notes: [
      'Research Classification Only — Not for clinical or medical diagnosis (INV-07).',
    ],
  },
  {
    id: 'troubleshooting',
    title: 'Troubleshooting & Glossary',
    summary: 'Quick answers for common batch, workspace, and QC states.',
    steps: [
      'Button "Run approved batch" stays disabled: Check the amber Approval requirements box (unresolved EDF/BDF pairs or missing output folder) and re-check the Approval checkbox.',
      'COMPLETED with Skipped items: Click "Inspect skipped recordings" — skipped means excluded during source review, not a crash.',
      'Cross-participant correlation or Supervised ML says BLOCKED: Normal safety gate until verified time alignment offsets or approved labels are supplied.',
      'Resume Interrupted Batch: Click "Resume saved batch" on Batch EEG and pick the batch-* output folder to reuse verified participant checkpoints.',
    ],
    notes: [
      'Glossary: F/EDF/BDF markers (recorded event triggers); NOT_ESTIMABLE (missing design prerequisites); ABSTAIN (ONNX guardrail triggered on bad QC or channel mismatch).',
    ],
  },
];
