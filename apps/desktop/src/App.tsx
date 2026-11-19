import { useState } from 'react';
import {
  Activity,
  BarChart3,
  Cpu,
  Database,
  FileUp,
  FolderKanban,
  Layers,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { INITIAL_PIPELINE_STEPS, INITIAL_RECORDING, NAV_ITEMS } from './data/fixtures';
import { isTauriRuntime } from './lib/ipc';
import { FeatureExplorerScreen, DatasetsLabelsScreen } from './screens/FeatureDatasetScreens';
import { ImportScreen, OverviewScreen } from './screens/ImportOverviewScreens';
import { ModelsWorkbenchScreen, ResultsOnnxScreen, SettingsScreen } from './screens/ModelsResultsSettingsScreens';
import { PreprocessingScreen, SignalExplorerScreen } from './screens/SignalPreprocessScreens';
import type { NavGroup, PipelineStepItem, RecordingSession, RouteId } from './types/eeg';

const ROUTE_ICONS: Record<RouteId, typeof Activity> = {
  import: FileUp,
  overview: FolderKanban,
  explorer: Activity,
  preprocess: Layers,
  features: BarChart3,
  datasets: Database,
  models: Cpu,
  results: ShieldCheck,
  settings: Settings,
};

export default function App(props: { initialEmpty?: boolean }) {
  const [activeRoute, setActiveRoute] = useState<RouteId>('overview');
  const [session, setSession] = useState<RecordingSession | null>(props.initialEmpty ? null : INITIAL_RECORDING);
  const [steps, setSteps] = useState<PipelineStepItem[]>(INITIAL_PIPELINE_STEPS);

  function toggleBadChannel(name: string) {
    setSession((prev) =>
      prev
        ? {
            ...prev,
            channels: prev.channels.map((ch) => (ch.name === name ? { ...ch, isBad: !ch.isBad } : ch)),
          }
        : prev,
    );
  }

  function toggleVisibleChannel(name: string) {
    setSession((prev) =>
      prev
        ? {
            ...prev,
            channels: prev.channels.map((ch) => (ch.name === name ? { ...ch, visible: !ch.visible } : ch)),
          }
        : prev,
    );
  }

  function addAnnotation(
    label: 'Baseline' | 'Task' | 'Eye blink' | 'Recovery',
    onsetS: number,
    durationS: number = 2.0,
  ) {
    setSession((prev) =>
      prev
        ? {
            ...prev,
            events: [
              ...prev.events,
              { id: `ev-${prev.events.length + 1}`, onsetS, durationS, label, color: '#E5484D' },
            ],
          }
        : prev,
    );
  }

  function togglePipelineStep(id: string) {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)));
  }

  const groups: NavGroup[] = ['Workspace', 'Research & AI', 'System'];
  const tauriActive = isTauriRuntime();

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#0B0C0F] text-[#F5F5F6]">
      <aside className="flex w-52 shrink-0 flex-col border-r border-[#30333C] bg-[#111216] lg:w-56">
        <div className="flex h-16 items-center gap-2.5 border-b border-[#30333C] px-4">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E5484D]/15 text-[#E5484D]">
            <Activity className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-[#F5F5F6]">EEG Workstation</p>
            <p className="text-[11px] text-[#80848E]">Offline Research v0.1</p>
          </div>
        </div>

        <nav aria-label="Primary Navigation" className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
          {groups.map((group) => (
            <div key={group}>
              <p className="mb-1.5 px-2.5 text-[11px] font-medium tracking-wider text-[#80848E] uppercase">
                {group}
              </p>
              <div className="space-y-1">
                {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                  const Icon = ROUTE_ICONS[item.id];
                  const active = activeRoute === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => setActiveRoute(item.id)}
                      className={`relative flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[12px] font-medium transition ${
                        active
                          ? 'bg-[#302024] text-[#F5F5F6]'
                          : 'text-[#A5A8B1] hover:bg-[#202229] hover:text-[#F5F5F6]'
                      }`}
                    >
                      {active && (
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
        <header className="flex h-16 items-center justify-between gap-4 border-b border-[#30333C] bg-[#111216] px-6 text-[12px]">
          <div className="flex min-w-0 items-center gap-3">
            <span className="font-mono-tech truncate text-[#F5F5F6]">
              {session ? session.fileName : 'No active EEG file'}
            </span>
            <span className="hidden rounded-full border border-[#30333C] bg-[#202229] px-2.5 py-0.5 text-[11px] text-[#A5A8B1] sm:inline-flex">
              {tauriActive ? 'Tauri Desktop IPC Connected' : 'Offline Local Preview Adapter'}
            </span>
          </div>
          <span className="tnum shrink-0 text-[11px] text-[#80848E]">
            Windows Offline · Non-Diagnostic Research Scope
          </span>
        </header>

        <main className="min-w-0 flex-1 p-5">
          {activeRoute === 'import' && (
            <ImportScreen
              session={session}
              onImportComplete={(rec) => setSession(rec)}
              onNavigate={setActiveRoute}
            />
          )}
          {activeRoute === 'overview' && (
            <OverviewScreen
              session={session}
              onClearSession={() => setSession(null)}
              onNavigate={setActiveRoute}
            />
          )}
          {activeRoute === 'explorer' && (
            <SignalExplorerScreen
              session={session}
              onToggleChannelBad={toggleBadChannel}
              onToggleChannelVisible={toggleVisibleChannel}
              onAddAnnotation={addAnnotation}
              onNavigate={setActiveRoute}
            />
          )}
          {activeRoute === 'preprocess' && (
            <PreprocessingScreen
              session={session}
              steps={steps}
              onToggleStep={togglePipelineStep}
              onResetDefaults={() => setSteps(INITIAL_PIPELINE_STEPS)}
              onNavigate={setActiveRoute}
            />
          )}
          {activeRoute === 'features' && <FeatureExplorerScreen onNavigate={setActiveRoute} />}
          {activeRoute === 'datasets' && <DatasetsLabelsScreen onNavigate={setActiveRoute} />}
          {activeRoute === 'models' && <ModelsWorkbenchScreen onNavigate={setActiveRoute} />}
          {activeRoute === 'results' && <ResultsOnnxScreen />}
          {activeRoute === 'settings' && <SettingsScreen />}
        </main>
      </div>
    </div>
  );
}
