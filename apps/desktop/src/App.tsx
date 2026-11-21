import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Cpu,
  Database,
  FileUp,
  FolderKanban,
  LineChart,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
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
import { FeatureExplorerScreen, DatasetsLabelsScreen } from './screens/FeatureDatasetScreens';
import { BatchScreen } from './screens/BatchScreen';
import { ResearchWorkbenchScreen } from './screens/ResearchWorkbenchScreen';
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
import type {
  DatasetSnapshotOutcome,
  EventMarkerItem,
  FeatureExtractionOutcome,
  PersistedModelRow,
  PipelineStepItem,
  RecordingListRow,
  RecordingSession,
  RouteId,
  StudySubjectRow,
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
  datasets: Database,
  models: Cpu,
  results: ShieldCheck,
  settings: Settings,
} as const;

export default function App() {
  const [activeRoute, setActiveRoute] = useState<RouteId>('overview');
  const [researchSeed, setResearchSeed] = useState<{ batch: string; sources: string[] }>();
  const [session, setSession] = useState<RecordingSession | null>(null);
  const [recordingsList, setRecordingsList] = useState<RecordingListRow[]>([]);
  const [studySubjects, setStudySubjects] = useState<StudySubjectRow[]>([]);
  const [models, setModels] = useState<PersistedModelRow[]>([]);
  const [steps, setSteps] = useState<PipelineStepItem[]>(INITIAL_PIPELINE_STEPS);
  const [featureOutcome, setFeatureOutcome] = useState<FeatureExtractionOutcome | null>(null);
  const [datasetSnapshot, setDatasetSnapshot] = useState<DatasetSnapshotOutcome | null>(null);
  const [openingRecording, setOpeningRecording] = useState(false);
  const [recordingError, setRecordingError] = useState('');
  const selectionVersion = useRef(0);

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
    if (!isTauriRuntime()) return;
    let active = true;
    const initialSelection = selectionVersion.current;
    (async () => {
      try {
        const [recs, subs, mdls, snapshot] = await Promise.all([
          listRecordings().catch(() => [] as RecordingListRow[]),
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
      } catch {
        // Leave cleanly empty on boot errors
      }
    })();
    return () => {
      active = false;
    };
  }, []);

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
  const tauriConnected = isTauriRuntime();

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#0B0C0F] text-[#F5F5F6]">
      <aside className="flex w-52 shrink-0 flex-col border-r border-[#30333C] bg-[#111216] lg:w-56">
        <div className="flex h-16 items-center gap-2.5 border-b border-[#30333C] px-4">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E5484D]/15 text-[#E5484D]">
            <Activity className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-[#F5F5F6]">EEG Workstation</p>
            <p className="text-[11px] text-[#80848E]">Offline Research</p>
          </div>
        </div>

        <nav aria-label="Primary Navigation" className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
          {groups.map((grp) => (
            <div key={grp}>
              <p className="mb-1.5 px-2.5 text-[11px] font-medium tracking-wider text-[#80848E] uppercase">{grp}</p>
              <div className="space-y-1">
                {NAV_ITEMS.filter((n) => n.group === grp).map((item) => {
                  const Icon = ROUTE_ICONS[item.id];
                  const isActive = activeRoute === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveRoute(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`relative flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[12px] font-medium transition ${
                        isActive ? 'bg-[#302024] text-[#F5F5F6]' : 'text-[#A5A8B1] hover:bg-[#202229] hover:text-[#F5F5F6]'
                      }`}
                    >
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute top-1.5 bottom-1.5 left-0 w-1 rounded-r bg-[#E5484D]"
                        />
                      )}
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#30333C] bg-[#111216] px-5 text-[12px]">
          <div className="flex items-center gap-3 truncate">
            <span className="font-mono-tech text-[#F5F5F6]">
              {session ? session.fileName : 'No active EEG file'}
            </span>
            <span className="rounded-full border border-[#30333C] bg-[#202229] px-2.5 py-0.5 text-[11px] text-[#A5A8B1]">
              {tauriConnected ? 'Tauri Desktop IPC Connected' : 'Standalone Preview (Tauri IPC Offline)'}
            </span>
          </div>
          <span className="hidden text-[11px] text-[#80848E] sm:inline">
            Windows Offline · Non-Diagnostic Research Scope
          </span>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 p-5 lg:p-6">
          <div hidden={activeRoute !== 'batch'}><BatchScreen openResearch={(batch, sources) => {
            setResearchSeed({ batch, sources }); setActiveRoute('research');
          }} /></div>
          <div hidden={activeRoute !== 'research'}><ResearchWorkbenchScreen key={researchSeed?.batch} seed={researchSeed} openModels={(snapshot) => {
            setDatasetSnapshot(snapshot); setActiveRoute('models');
          }} /></div>
          {activeRoute === 'import' && (
            <ImportScreen
              session={session}
              onImportComplete={(rec) => {
                selectionVersion.current += 1;
                setOpeningRecording(false);
                setRecordingError('');
                setSession(rec);
                setFeatureOutcome(null);
                void refreshWorkspace();
              }}
              onNavigate={setActiveRoute}
            />
          )}
          {activeRoute === 'overview' && (
            <OverviewScreen
              key={session?.recordingId}
              session={session}
              recordingsList={recordingsList}
              openingRecording={openingRecording}
              recordingError={recordingError}
              onSelectRecording={(id) => { void selectRecordingById(id); }}
              onClearSession={() => {
                selectionVersion.current += 1;
                setOpeningRecording(false);
                setRecordingError('');
                setSession(null);
                setFeatureOutcome(null);
              }}
              onNavigate={setActiveRoute}
            />
          )}
          {activeRoute === 'explorer' && (
            <SignalExplorerScreen
              key={session?.recordingId}
              session={session}
              onToggleChannelBad={toggleChannelBad}
              onToggleChannelVisible={toggleChannelVisible}
              onAddAnnotation={addAnnotation}
              onNavigate={setActiveRoute}
            />
          )}
          {(session || activeRoute === 'preprocess') && (
            <div hidden={activeRoute !== 'preprocess'}>
              <PreprocessingScreen
                key={session?.recordingId}
                session={session}
                steps={steps}
                prepOutcome={session?.preprocessingOutcome ?? null}
                onToggleStep={toggleStep}
                onResetDefaults={() => setSteps(INITIAL_PIPELINE_STEPS)}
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
                onNavigate={setActiveRoute}
              />
            </div>
          )}
          {activeRoute === 'features' && (
            <FeatureExplorerScreen
              key={`${session?.recordingId ?? ''}:${session?.processingRunId ?? ''}`}
              session={session}
              featureOutcome={featureOutcome}
              onFeaturesComplete={(out, runId) => {
                setFeatureOutcome(out);
                setSession((prev) => (prev && prev.processingRunId === runId ? { ...prev, parquetPath: out.parquet_path } : prev));
                void refreshWorkspace();
              }}
              onNavigate={setActiveRoute}
            />
          )}
          {activeRoute === 'statistics' && (
            <StatisticsEdaScreen
              session={session}
              studySubjects={studySubjects}
              onNavigate={setActiveRoute}
            />
          )}
          {activeRoute === 'datasets' && (
            <DatasetsLabelsScreen
              subjects={studySubjects}
              datasetSnapshot={datasetSnapshot}
              onRefreshWorkspace={refreshWorkspace}
              onDatasetBuilt={setDatasetSnapshot}
              onNavigate={setActiveRoute}
            />
          )}
          {activeRoute === 'models' && (
            <ModelsWorkbenchScreen
              datasetSnapshot={datasetSnapshot}
              models={models}
              onRefreshModels={refreshWorkspace}
              onNavigate={setActiveRoute}
            />
          )}
          {activeRoute === 'results' && (
            <ResultsOnnxScreen
              models={models}
              onNavigate={setActiveRoute}
            />
          )}
          {activeRoute === 'settings' && <SettingsScreen />}
        </main>
      </div>
    </div>
  );
}
