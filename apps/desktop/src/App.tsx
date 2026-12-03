import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  BookOpen,
  ChevronRight,
  Cpu,
  Database,
  FileUp,
  FolderKanban,
  LineChart,
  MessageSquare,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AnchoredSpotlightPopover,
  DockableTaskChecklist,
  OfflineHelpHub,
} from './components/OnboardingPrimitives';
import { ToastProvider } from './components/ToastProvider';
import { INITIAL_PIPELINE_STEPS, NAV_ITEMS } from './data/fixtures';
import {
  addEventAnnotation,
  isTauriRuntime,
  loadLatestDatasetSnapshot,
  listModels,
  listRecordings,
  listStudySubjects,
  loadRecordingSession,
  setChannelBad,
} from './lib/ipc';
import {
  completeOnboardingGuide,
  deriveWorkflowState,
  dismissOnboardingGuide,
  loadOnboardingPrefs,
  resetOnboardingGuidance,
  saveOnboardingPrefs,
  selectActiveSpotlight,
  selectOnboardingGoal,
  type BatchSummaryForOnboarding,
  type ResearchSummaryForOnboarding,
} from './lib/onboarding';
import {
  loadPersistedRoute,
  loadRecentStudies,
  savePersistedRoute,
  saveRecentStudy,
  type ActiveJobSummary,
  type PsdCacheMap,
  type SignalViewCache,
  type StatsCacheMap,
  type StatsSessionCache,
} from './lib/workspaceCache';
import { FeatureExplorerScreen, DatasetsLabelsScreen } from './screens/FeatureDatasetScreens';
import { BatchScreen } from './screens/BatchScreen';
import { ResearchWorkbenchScreen } from './screens/ResearchWorkbenchScreen';
import type { QeegSeed } from './screens/QeegScreen';
import {
  buildSessionFromBackendPayload,
  ImportScreen,
  OverviewScreen,
} from './screens/ImportOverviewScreens';
import {
  ModelsWorkbenchScreen,
  ResultsOnnxScreen,
  SettingsScreen,
} from './screens/ModelsResultsSettingsScreens';
import { SignalExplorerScreen, PreprocessingScreen } from './screens/SignalPreprocessScreens';
import { StatisticsEdaScreen } from './screens/StatisticsEdaScreen';
import { AssistantScreen } from './screens/AssistantScreen';
import type {
  AssistantContextSeed,
  DatasetSnapshotOutcome,
  EventMarkerItem,
  FeatureExtractionOutcome,
  HelpTopicId,
  OnboardingGoal,
  OnboardingPreferences,
  PersistedModelRow,
  PipelineStepItem,
  RecentStudyItem,
  RecordingListRow,
  RecordingSession,
  ResearchSeed,
  RouteId,
  StudySubjectRow,
  WelchPsdPayload,
} from './types/eeg';

const ROUTE_ICONS = {
  import: FileUp,
  batch: FolderKanban,
  overview: FolderKanban,
  explorer: Activity,
  preprocess: SlidersHorizontal,
  features: LineChart,
  statistics: BarChart3,
  research: BarChart3,
  qeeg: Activity,
  datasets: Database,
  models: Cpu,
  results: ShieldCheck,
  assistant: MessageSquare,
  settings: Settings,
} as const;

const ALL_ROUTE_IDS = NAV_ITEMS.map((item) => item.id);
const QeegScreen = lazy(() => import('./screens/QeegScreen').then(({ QeegScreen }) => ({ default: QeegScreen })));

export default function App() {
  const [activeRoute, setActiveRouteState] = useState<RouteId>(() =>
    isTauriRuntime() ? loadPersistedRoute(ALL_ROUTE_IDS) ?? 'overview' : 'overview',
  );
  const [routeHistory, setRouteHistory] = useState<RouteId[]>([]);
  const [batchSeed, setBatchSeed] = useState<{ source: string; key: number }>();
  const [researchSeed, setResearchSeed] = useState<ResearchSeed>();
  const [qeegSeed, setQeegSeed] = useState<QeegSeed>();
  const [qeegOpened, setQeegOpened] = useState(activeRoute === 'qeeg');
  useEffect(() => {
    if (activeRoute === 'qeeg') setQeegOpened(true);
  }, [activeRoute]);
  const [requestedResearchTab, setRequestedResearchTab] = useState<
    'Overview' | 'Timeline' | 'Metadata' | 'QC Review' | 'Features' | 'Statistics' | 'Figures & Tables' | 'Report' | null
  >(null);
  const [onboardingPrefs, setOnboardingPrefs] = useState<OnboardingPreferences>(() => loadOnboardingPrefs());
  const [helpOpen, setHelpOpen] = useState(false);
  const [batchOnboarding, setBatchOnboarding] = useState<BatchSummaryForOnboarding>({
    scanned: false,
    unresolvedPairs: 0,
    outputSelected: false,
    approved: false,
    status: 'NOT_STARTED',
    succeeded: 0,
    skipped: 0,
    failed: 0,
    workspaceLookupStatus: 'NONE',
  });
  const [researchOnboarding, setResearchOnboarding] = useState<ResearchSummaryForOnboarding>({
    discoveredCount: 0,
    qcPassedCount: 0,
    includedCount: 0,
    unreviewedCount: 0,
    approvedConditionsCount: 0,
    timelineReviewedCount: 0,
    featuresCount: 0,
    runsCount: 0,
  });
  const [recentStudies, setRecentStudies] = useState<RecentStudyItem[]>(() => loadRecentStudies());
  const [session, setSession] = useState<RecordingSession | null>(null);
  const [recordingsList, setRecordingsList] = useState<RecordingListRow[]>([]);
  const [studySubjects, setStudySubjects] = useState<StudySubjectRow[]>([]);
  const [models, setModels] = useState<PersistedModelRow[]>([]);
  const [steps, setSteps] = useState<PipelineStepItem[]>(INITIAL_PIPELINE_STEPS);
  const [featureOutcome, setFeatureOutcome] = useState<FeatureExtractionOutcome | null>(null);
  const [datasetSnapshot, setDatasetSnapshot] = useState<DatasetSnapshotOutcome | null>(null);
  const [bootLoading, setBootLoading] = useState<boolean>(() => isTauriRuntime());
  const [bootRetryTick, setBootRetryTick] = useState(0);
  const [openingRecording, setOpeningRecording] = useState(false);
  const [recordingError, setRecordingError] = useState('');

  // Session-scoped frontend caches so tab switches never wipe filters/results or re-run expensive Python jobs
  const [psdCache, setPsdCache] = useState<PsdCacheMap>({});
  const [statsCache, setStatsCache] = useState<StatsCacheMap>({});
  const [signalView, setSignalView] = useState<SignalViewCache>({
    offsetS: 0,
    gainUv: 50,
    montage: 'As recorded',
    windowDurationS: 10,
  });
  const [featureTab, setFeatureTab] = useState<'psd' | 'time' | 'schema'>('psd');
  const [featureUnitMode, setFeatureUnitMode] = useState<'abs' | 'rel'>('abs');
  const [selectedResultModelId, setSelectedResultModelId] = useState('');
  const [assistantContext, setAssistantContext] = useState<AssistantContextSeed | null>(null);
  const [activeJobs, setActiveJobs] = useState<Record<string, ActiveJobSummary>>({});

  const selectionVersion = useRef(0);

  const navigateTo = useCallback((nextRoute: RouteId) => {
    setActiveRouteState((current) => {
      if (current === nextRoute) return current;
      setRouteHistory((hist) => [...hist.slice(-19), current]);
      if (isTauriRuntime()) {
        savePersistedRoute(nextRoute);
      }
      return nextRoute;
    });
  }, []);

  const goBack = useCallback(() => {
    setRouteHistory((hist) => {
      if (hist.length === 0) return hist;
      const prev = hist[hist.length - 1];
      setActiveRouteState(prev);
      if (isTauriRuntime()) {
        savePersistedRoute(prev);
      }
      return hist.slice(0, -1);
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        goBack();
      } else if (e.key === 'F1') {
        e.preventDefault();
        setHelpOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goBack]);

  useEffect(() => {
    if (typeof window !== 'undefined' && !/jsdom/i.test(navigator.userAgent)) {
      window.scrollTo(0, 0);
    }
  }, [activeRoute]);

  const reportJobState = useCallback((slotKey: string, summary: ActiveJobSummary | null) => {
    setActiveJobs((prev) => {
      if (!summary) {
        if (!(slotKey in prev)) return prev;
        const next = { ...prev };
        delete next[slotKey];
        return next;
      }
      return { ...prev, [slotKey]: summary };
    });
  }, []);

  const recordRecentStudy = useCallback((item: RecentStudyItem) => {
    setRecentStudies(saveRecentStudy(item));
  }, []);

  const handleCachePsd = useCallback((fifPath: string, data: WelchPsdPayload) => {
    setPsdCache((prev) => ({ ...prev, [fifPath]: data }));
  }, []);

  const handleSaveStatsCache = useCallback((recId: string, state: StatsSessionCache) => {
    setStatsCache((prev) => ({ ...prev, [recId]: state }));
  }, []);

  const selectRecordingById = useCallback(async (recordingId: string) => {
    if (!isTauriRuntime()) return;
    const request = ++selectionVersion.current;
    setOpeningRecording(true);
    setRecordingError('');
    try {
      const bundle = await loadRecordingSession(recordingId);
      if (request !== selectionVersion.current) return;
      setSession(buildSessionFromBackendPayload(bundle));
      setFeatureOutcome(null);
      setSignalView((v) => ({ ...v, offsetS: 0 }));
    } catch (err) {
      if (request === selectionVersion.current) setRecordingError(String(err));
    } finally {
      if (request === selectionVersion.current) setOpeningRecording(false);
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!isTauriRuntime()) return;
    const [recs, subs, mdls] = await Promise.all([
      listRecordings().catch(() => [] as RecordingListRow[]),
      listStudySubjects().catch(() => [] as StudySubjectRow[]),
      listModels().catch(() => [] as PersistedModelRow[]),
    ]);
    setRecordingsList(recs);
    setStudySubjects(subs);
    setModels(mdls);
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) {
      setBootLoading(false);
      return;
    }
    let active = true;
    const initialSelection = selectionVersion.current;
    setBootLoading(true);
    setRecordingError('');
    (async () => {
      try {
        const [recs, subs, mdls, snapshot] = await Promise.all([
          listRecordings(),
          listStudySubjects().catch(() => [] as StudySubjectRow[]),
          listModels().catch(() => [] as PersistedModelRow[]),
          loadLatestDatasetSnapshot().catch(() => null),
        ]);
        if (!active) return;
        setRecordingsList(recs);
        setStudySubjects(subs);
        setModels(mdls);
        if (snapshot?.manifest_path) setDatasetSnapshot(snapshot);
        if (recs.length > 0) {
          const bundle = await loadRecordingSession(recs[0].recording_id);
          if (active && initialSelection === selectionVersion.current) {
            setSession((current) => current ?? buildSessionFromBackendPayload(bundle));
          }
        }
      } catch (err) {
        if (active) setRecordingError(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) setBootLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [bootRetryTick]);

  function toggleChannelBad(name: string) {
    setSession((prev) => {
      if (!prev) return prev;
      const target = prev.channels.find((c) => c.name === name);
      if (target && isTauriRuntime()) {
        void setChannelBad(prev.recordingId, name, !target.isBad);
      }
      return {
        ...prev,
        channels: prev.channels.map((c) => (c.name === name ? { ...c, isBad: !c.isBad } : c)),
      };
    });
  }

  function toggleChannelVisible(name: string) {
    setSession((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        channels: prev.channels.map((c) => (c.name === name ? { ...c, visible: !c.visible } : c)),
      };
    });
  }

  function addAnnotation(label: EventMarkerItem['label'], onsetS: number, durationS = 2) {
    setSession((prev) => {
      if (!prev) return prev;
      const color =
        label === 'Task' ? '#E5484D' : label === 'Eye blink' ? '#E0AF5A' : label === 'Recovery' ? '#7DC8F0' : '#45B692';
      if (isTauriRuntime()) {
        void addEventAnnotation({
          recordingId: prev.recordingId,
          onsetS,
          durationS,
          code: label,
          description: label,
        });
      }
      return {
        ...prev,
        flaggedIntervalsCount: prev.flaggedIntervalsCount + 1,
        events: [
          ...prev.events,
          { id: `ev-${Date.now()}`, onsetS, durationS, label, color },
        ],
      };
    });
  }

  function toggleStep(id: string) {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)));
  }

  const groups: Array<'Workspace' | 'Research & AI' | 'System'> = ['Workspace', 'Research & AI', 'System'];
  const activeNavItem = useMemo(() => NAV_ITEMS.find((item) => item.id === activeRoute) ?? NAV_ITEMS[0], [activeRoute]);
  const runningJobsList = Object.values(activeJobs);

  const workflowState = useMemo(
    () =>
      deriveWorkflowState({
        activeRoute,
        selectedGoal: onboardingPrefs.selected_goal,
        session,
        recordingsList,
        batch: batchOnboarding,
        research: researchOnboarding,
        studySubjects,
        datasetSnapshot,
        models,
      }),
    [
      activeRoute,
      onboardingPrefs.selected_goal,
      session,
      recordingsList,
      batchOnboarding,
      researchOnboarding,
      studySubjects,
      datasetSnapshot,
      models,
    ],
  );

  // Advance completed contextual guide steps strictly when real persisted conditions hold
  useEffect(() => {
    const nextDone: string[] = [];
    if (batchOnboarding.scanned && batchOnboarding.unresolvedPairs === 0) {
      nextDone.push('batch-step-1-resolve');
    }
    if (batchOnboarding.status === 'COMPLETED' || batchOnboarding.status === 'COMPLETED_WITH_ERRORS') {
      nextDone.push('batch-step-1-resolve', 'batch-step-2-run');
    }
    if (researchOnboarding.workspacePath) {
      nextDone.push('batch-step-3-continue');
    }
    if (researchOnboarding.workspacePath && researchOnboarding.includedCount > 0 && researchOnboarding.unreviewedCount === 0) {
      nextDone.push('rw-step-1-qc');
    }
    if (session) {
      nextDone.push('single-step-1-import');
    }
    const missing = nextDone.filter((id) => !onboardingPrefs.completed_guides.includes(id));
    if (missing.length > 0) {
      let updated = onboardingPrefs;
      for (const id of missing) {
        updated = completeOnboardingGuide(updated, id);
      }
      setOnboardingPrefs(updated);
    }
  }, [batchOnboarding, researchOnboarding, session, onboardingPrefs]);

  const activeSpotlight = useMemo(
    () => selectActiveSpotlight(workflowState, activeRoute, onboardingPrefs),
    [workflowState, activeRoute, onboardingPrefs],
  );

  const defaultHelpTopic: HelpTopicId =
    activeRoute === 'batch'
      ? 'batch'
      : activeRoute === 'research'
        ? 'research'
        : activeRoute === 'statistics' || activeRoute === 'datasets' || activeRoute === 'models' || activeRoute === 'results'
          ? 'stats_ml'
          : 'single';

  const handleSelectGoal = useCallback(
    (goal: OnboardingGoal) => {
      setOnboardingPrefs((prev) => selectOnboardingGoal(prev, goal, true));
      if (goal === 'single') {
        navigateTo('import');
      } else if (goal === 'batch') {
        navigateTo('batch');
      } else if (goal === 'continue') {
        const latestResearch = recentStudies.find((r) => r.kind === 'research');
        const latestBatch = recentStudies.find((r) => r.kind === 'batch');
        if (latestResearch) {
          setResearchSeed({
            batch: latestResearch.batchPath ?? '',
            workspace: latestResearch.path,
            sources: [],
            autoAction: 'reopen',
            nonce: Date.now(),
          });
          navigateTo('research');
        } else if (latestBatch) {
          setBatchSeed({ source: latestBatch.path, key: Date.now() });
          navigateTo('batch');
        } else if (recordingsList.length > 0) {
          void selectRecordingById(recordingsList[0].recording_id);
        } else {
          navigateTo('research');
        }
      }
    },
    [navigateTo, recentStudies, recordingsList, selectRecordingById],
  );

  const showChecklist =
    ['import', 'batch', 'overview', 'explorer', 'preprocess', 'features', 'statistics', 'research'].includes(activeRoute) &&
    Boolean(
      session ||
        batchOnboarding.scanned ||
        batchOnboarding.batchPath ||
        researchOnboarding.workspacePath ||
        onboardingPrefs.selected_goal !== null,
    );

  return (
    <ToastProvider>
      <div className="flex min-h-screen w-full overflow-x-hidden bg-[#0B0C0F] text-[#F5F5F6]">
        <aside className="flex w-44 shrink-0 flex-col border-r border-[#30333C] bg-[#111216] md:w-48 lg:w-56">
          <div className="flex h-16 items-center gap-2.5 border-b border-[#30333C] px-4">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E5484D]/15 text-[#E5484D]">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-[#F5F5F6]">EEG Workstation</p>
              <p className="text-[11px] text-[#8E939E]">Offline Research</p>
            </div>
          </div>

          <nav aria-label="Primary Navigation" className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
            {groups.map((grp) => (
              <div key={grp}>
                <p className="mb-1.5 px-2.5 text-[11px] font-medium tracking-wider text-[#8E939E] uppercase">{grp}</p>
                <div className="space-y-1">
                  {NAV_ITEMS.filter((n) => n.group === grp).map((item) => {
                    const Icon = ROUTE_ICONS[item.id];
                    const isActive = activeRoute === item.id;
                    const isAssistant = item.id === 'assistant';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigateTo(item.id)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`ws-btn relative flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[12px] font-medium ${
                          isActive
                            ? 'bg-[#302024] text-[#F5F5F6]'
                            : isAssistant
                              ? 'text-[#F5F5F6] hover:bg-[#302024]/50'
                              : 'text-[#A5A8B1] hover:bg-[#202229] hover:text-[#F5F5F6]'
                        }`}
                      >
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="absolute top-1.5 bottom-1.5 left-0 w-1 rounded-r bg-[#E5484D]"
                          />
                        )}
                        <Icon className={`h-4 w-4 shrink-0 ${isActive || isAssistant ? 'text-[#E5484D]' : ''}`} aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                  {grp === 'System' && (
                    <button
                      type="button"
                      aria-label="Help & Manual"
                      title="Open Offline Help Center & PDF User Manual (F1)"
                      onClick={() => {
                        setOnboardingPrefs((p) => saveOnboardingPrefs({ ...p, last_help_topic: defaultHelpTopic }));
                        setHelpOpen(true);
                      }}
                      className="ws-btn relative flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[12px] font-medium text-[#A5A8B1] hover:bg-[#202229] hover:text-[#F5F5F6]"
                    >
                      <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">Help &amp; Manual</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#30333C] bg-[#111216] px-5 py-1.5 text-[12px]">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                aria-label="Go back"
                title="Back (Alt+Left)"
                disabled={routeHistory.length === 0}
                onClick={goBack}
                className="ws-btn inline-flex h-8 items-center gap-1 rounded-md border border-[#30333C] bg-[#202229] px-2 text-[11px] text-[#F5F5F6] hover:border-[#434754] hover:bg-[#272A34] disabled:cursor-not-allowed disabled:border-[#2A2D36] disabled:bg-[#15171C] disabled:text-[#8E939E]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Back</span>
              </button>

              <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-[11px] text-[#A5A8B1]">
                <span className="hidden text-[#8E939E] md:inline">{activeNavItem.group}</span>
                <ChevronRight className="hidden h-3 w-3 text-[#8E939E] md:inline" aria-hidden="true" />
                <span className="font-semibold text-[#F5F5F6]">{activeNavItem.label}</span>
                <ChevronRight className="h-3 w-3 text-[#8E939E]" aria-hidden="true" />
                <span className="font-mono-tech truncate text-[#F5F5F6]">
                  {session ? session.fileName : 'No active EEG file'}
                </span>
              </nav>
            </div>

            <div className="flex items-center gap-2.5">
              {runningJobsList.slice(0, 2).map((job) => {
                const statusWord =
                  job.status === 'RUNNING'
                    ? 'Active'
                    : job.status === 'QUEUED'
                      ? 'Queued'
                      : job.status === 'REVIEW_REQUIRED'
                        ? 'Review'
                        : job.status;
                return (
                  <button
                    key={job.jobId}
                    type="button"
                    title={`Background job status: ${job.status}`}
                    onClick={() => navigateTo(job.route)}
                    className="ws-btn inline-flex h-7 items-center gap-1.5 rounded-full border border-[#E5484D]/60 bg-[#302024] px-2.5 text-[11px] font-semibold text-[#F5F5F6] hover:bg-[#42272D]"
                  >
                    <span>{statusWord} · {job.label}</span>
                    {job.pct !== null && <span className="tnum">({job.pct}%)</span>}
                  </button>
                );
              })}
              <span className="hidden text-[11px] text-[#8E939E] sm:inline">
                Windows Offline · Non-Diagnostic Research Scope
              </span>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1440px] flex-1 p-5 lg:p-6">
            {showChecklist && (
              <DockableTaskChecklist
                workflowState={workflowState}
                collapsed={onboardingPrefs.checklist_collapsed}
                onToggleCollapsed={() =>
                  setOnboardingPrefs((p) =>
                    saveOnboardingPrefs({ ...p, checklist_collapsed: !p.checklist_collapsed }),
                  )
                }
                onNavigateStep={(route, tab) => {
                  if (route === 'research' && tab) {
                    setRequestedResearchTab(tab as NonNullable<typeof requestedResearchTab>);
                  }
                  navigateTo(route);
                }}
                onOpenHelp={() => {
                  setOnboardingPrefs((p) => saveOnboardingPrefs({ ...p, last_help_topic: defaultHelpTopic }));
                  setHelpOpen(true);
                }}
              />
            )}
            <div hidden={activeRoute !== 'batch'}>
              <BatchScreen
                initialSource={batchSeed?.source}
                onRecordRecentStudy={recordRecentStudy}
                onStateChange={setBatchOnboarding}
                reportJobState={reportJobState}
                openQeeg={(batchPath) => {
                  setQeegSeed({ source: 'batch', path: batchPath, nonce: Date.now() });
                  navigateTo('qeeg');
                }}
                onInterpretBatch={(batchPath) => {
                  const batchLabel = batchPath.split(/[/\\]/).filter(Boolean).pop() || 'latest';
                  setAssistantContext({
                    scopeKey: `batch_qeeg:${batchLabel}`,
                    batchMode: true,
                    analysisKind: 'batch_qeeg',
                    label: `Batch Cohort (${batchLabel})`,
                    autoPrompt:
                      'Summarize cohort brain maps, participant differences, excluded recordings, and limitations.',
                    nonce: Date.now(),
                  });
                  navigateTo('assistant');
                }}
                openResearch={(batch, sources, linkedWorkspacePath) => {
                  setResearchSeed({
                    batch,
                    workspace: linkedWorkspacePath,
                    sources,
                    autoAction: linkedWorkspacePath ? 'reopen' : 'create',
                    nonce: Date.now(),
                  });
                  navigateTo('research');
                }}
              />
            </div>
            <div hidden={activeRoute !== 'research'}>
              <ResearchWorkbenchScreen
                seed={researchSeed}
                requestedTab={requestedResearchTab}
                onClearRequestedTab={() => setRequestedResearchTab(null)}
                recentStudies={recentStudies}
                onRecordRecentStudy={recordRecentStudy}
                onStateChange={setResearchOnboarding}
                reportJobState={reportJobState}
                openQeeg={(path) => {
                  setQeegSeed({ source: 'workspace', path, nonce: Date.now() });
                  navigateTo('qeeg');
                }}
                openModels={(snapshot) => {
                  setDatasetSnapshot(snapshot);
                  navigateTo('models');
                }}
                onInterpretResults={(ctxSeed) => {
                  setAssistantContext(ctxSeed);
                  navigateTo('assistant');
                }}
              />
            </div>
            {qeegOpened && (
              <div hidden={activeRoute !== 'qeeg'}>
                <Suspense fallback={<p role="status">Opening QEEG Brain Mapping</p>}>
                  <QeegScreen
                    recordingId={session?.processingRunId && ['edf', 'bdf'].includes(session.format) ? session.recordingId : undefined}
                    seed={qeegSeed}
                    reportJobState={reportJobState}
                    onInterpretResults={(ctxSeed) => {
                      setAssistantContext(ctxSeed);
                      navigateTo('assistant');
                    }}
                  />
                </Suspense>
              </div>
            )}
            {activeRoute === 'import' && (
              <ImportScreen
                session={session}
                onImportComplete={(rec) => {
                  selectionVersion.current += 1;
                  setOpeningRecording(false);
                  setRecordingError('');
                  setSession(rec);
                  setFeatureOutcome(null);
                  setSignalView((v) => ({ ...v, offsetS: 0 }));
                  void refreshWorkspace();
                }}
                onOpenInBatch={(src) => {
                  setBatchSeed({ source: src, key: Date.now() });
                  navigateTo('batch');
                }}
                onNavigate={navigateTo}
              />
            )}
            {activeRoute === 'overview' && (
              <OverviewScreen
                key={session?.recordingId}
                session={session}
                recordingsList={recordingsList}
                openingRecording={openingRecording}
                bootLoading={bootLoading}
                recordingError={recordingError}
                recentStudies={recentStudies}
                selectedGoal={onboardingPrefs.selected_goal}
                goalDismissed={onboardingPrefs.goal_dismissed}
                onSelectGoal={handleSelectGoal}
                onDismissGoal={() =>
                  setOnboardingPrefs((p) => saveOnboardingPrefs({ ...p, goal_dismissed: true }))
                }
                onOpenHelp={() => {
                  setOnboardingPrefs((p) => saveOnboardingPrefs({ ...p, last_help_topic: defaultHelpTopic }));
                  setHelpOpen(true);
                }}
                onRetryBoot={() => setBootRetryTick((t) => t + 1)}
                onOpenRecentStudy={(item) => {
                  if (item.kind === 'batch') {
                    setBatchSeed({ source: item.path, key: Date.now() });
                    navigateTo('batch');
                  } else {
                    setResearchSeed({
                      batch: item.batchPath ?? '',
                      workspace: item.path,
                      sources: [],
                      autoAction: 'reopen',
                      nonce: Date.now(),
                    });
                    navigateTo('research');
                  }
                }}
                onSelectRecording={(id) => {
                  void selectRecordingById(id);
                }}
                onClearSession={() => {
                  selectionVersion.current += 1;
                  setOpeningRecording(false);
                  setRecordingError('');
                  setSession(null);
                  setFeatureOutcome(null);
                }}
                onNavigate={navigateTo}
              />
            )}
            {activeRoute === 'explorer' && (
              <SignalExplorerScreen
                key={session?.recordingId}
                session={session}
                signalView={signalView}
                onChangeSignalView={setSignalView}
                onToggleChannelBad={toggleChannelBad}
                onToggleChannelVisible={toggleChannelVisible}
                onAddAnnotation={addAnnotation}
                onInterpretResults={(ctxSeed) => {
                  setAssistantContext(ctxSeed);
                  navigateTo('assistant');
                }}
                onNavigate={navigateTo}
              />
            )}
            {(session || activeRoute === 'preprocess') && (
              <div hidden={activeRoute !== 'preprocess'}>
                <PreprocessingScreen
                  key={session?.recordingId}
                  session={session}
                  steps={steps}
                  prepOutcome={session?.preprocessingOutcome ?? null}
                  reportJobState={reportJobState}
                  onToggleStep={toggleStep}
                  onResetDefaults={() => setSteps(INITIAL_PIPELINE_STEPS)}
                  onInterpretResults={(ctxSeed) => {
                    setAssistantContext(ctxSeed);
                    navigateTo('assistant');
                  }}
                  onPreprocessComplete={(out) => {
                    setFeatureOutcome(null);
                    setSession((prev) =>
                      prev && prev.recordingId === out.recording_id
                        ? {
                            ...prev,
                            qcReviewed: true,
                            processingRunId: out.processing_run_id,
                            epochsFifPath: out.epochs_fif_path,
                            epochsNpyPath: out.epochs_npy_path,
                            preprocessingOutcome: out,
                            parquetPath: undefined,
                          }
                        : prev,
                    );
                    void refreshWorkspace();
                  }}
                  onNavigate={navigateTo}
                />
              </div>
            )}
            {activeRoute === 'features' && (
              <FeatureExplorerScreen
                key={`${session?.recordingId ?? ''}:${session?.processingRunId ?? ''}`}
                session={session}
                featureOutcome={featureOutcome}
                cachedPsd={psdCache}
                onCachePsd={handleCachePsd}
                activeTab={featureTab}
                onChangeTab={setFeatureTab}
                unitMode={featureUnitMode}
                onChangeUnitMode={setFeatureUnitMode}
                reportJobState={reportJobState}
                onFeaturesComplete={(out, runId) => {
                  setFeatureOutcome(out);
                  setSession((prev) =>
                    prev && prev.processingRunId === runId ? { ...prev, parquetPath: out.parquet_path } : prev,
                  );
                  void refreshWorkspace();
                }}
                onInterpretResults={(ctxSeed) => {
                  setAssistantContext(ctxSeed);
                  navigateTo('assistant');
                }}
                onNavigate={navigateTo}
              />
            )}
            {activeRoute === 'statistics' && (
              <StatisticsEdaScreen
                session={session}
                studySubjects={studySubjects}
                statsCache={statsCache}
                onSaveCache={handleSaveStatsCache}
                reportJobState={reportJobState}
                onInterpretResults={(ctxSeed) => {
                  setAssistantContext(ctxSeed);
                  navigateTo('assistant');
                }}
                onNavigate={navigateTo}
              />
            )}
            {activeRoute === 'datasets' && (
              <DatasetsLabelsScreen
                subjects={studySubjects}
                datasetSnapshot={datasetSnapshot}
                reportJobState={reportJobState}
                onRefreshWorkspace={refreshWorkspace}
                onDatasetBuilt={setDatasetSnapshot}
                onNavigate={navigateTo}
              />
            )}
            {activeRoute === 'models' && (
              <ModelsWorkbenchScreen
                datasetSnapshot={datasetSnapshot}
                models={models}
                reportJobState={reportJobState}
                onRefreshModels={refreshWorkspace}
                onInspectModel={(modelId) => {
                  setSelectedResultModelId(modelId);
                  navigateTo('results');
                }}
                onNavigate={navigateTo}
              />
            )}
            {activeRoute === 'results' && (
              <ResultsOnnxScreen
                models={models}
                selectedModelId={selectedResultModelId}
                onSelectModelId={setSelectedResultModelId}
                onInterpretResults={(ctxSeed) => {
                  setAssistantContext(ctxSeed);
                  navigateTo('assistant');
                }}
                onNavigate={navigateTo}
              />
            )}
            {activeRoute === 'assistant' && (
              <AssistantScreen
                onNavigate={navigateTo}
                activeContext={assistantContext}
                session={session}
                recordingsList={recordingsList}
                onSelectRecording={(id) => {
                  void selectRecordingById(id);
                }}
              />
            )}
            {activeRoute === 'settings' && (
              <SettingsScreen
                onOpenHelp={() => {
                  setOnboardingPrefs((p) => saveOnboardingPrefs({ ...p, last_help_topic: defaultHelpTopic }));
                  setHelpOpen(true);
                }}
                onRestartGuidance={() => setOnboardingPrefs((p) => resetOnboardingGuidance(p))}
              />
            )}
          </main>
        </div>
      </div>

      <AnchoredSpotlightPopover
        step={activeSpotlight}
        onBack={
          activeSpotlight?.prevStepId
            ? () =>
                setOnboardingPrefs((p) =>
                  saveOnboardingPrefs({
                    ...p,
                    dismissed_guides: p.dismissed_guides.filter((id) => id !== activeSpotlight.prevStepId),
                    completed_guides: p.completed_guides.filter((id) => id !== activeSpotlight.prevStepId),
                  }),
                )
            : undefined
        }
        onDismissStep={(stepId) => setOnboardingPrefs((p) => dismissOnboardingGuide(p, stepId))}
        onMaybeLater={() => {
          if (activeSpotlight) {
            setOnboardingPrefs((p) => dismissOnboardingGuide(p, activeSpotlight.id));
          }
        }}
      />

      <OfflineHelpHub
        open={helpOpen}
        initialTopic={onboardingPrefs.last_help_topic}
        selectedGoal={onboardingPrefs.selected_goal}
        onSelectGoal={handleSelectGoal}
        onChangeTopic={(topic) =>
          setOnboardingPrefs((p) => saveOnboardingPrefs({ ...p, last_help_topic: topic }))
        }
        onRestartGuidance={() => setOnboardingPrefs((p) => resetOnboardingGuidance(p))}
        onClose={() => setHelpOpen(false)}
      />
    </ToastProvider>
  );
}
