import type {
  CorrelationOutcome,
  EdaOutcome,
  OperationStatus,
  RecentStudyItem,
  RouteId,
  StatisticalTestOutcome,
  WelchPsdPayload,
} from '../types/eeg';

const ROUTE_KEY = 'eeg_ws_active_route_v1';
const RECENT_STUDIES_KEY = 'eeg_ws_recent_studies_v1';
const ACTIVE_RESEARCH_WS_KEY = 'eeg_ws_active_research_workspace_v1';
const BATCH_WORKSPACE_LINKS_KEY = 'eeg_ws_batch_workspace_links_v1';

export interface BatchWorkspaceLinkRecord {
  batchId: string;
  batchPath: string;
  workspacePath: string;
  updatedAt: string;
}

export interface SignalViewCache {
  offsetS: number;
  gainUv: number;
  montage: string;
  windowDurationS: number;
}

export interface StatsSessionCache {
  runId: string;
  eda: EdaOutcome | null;
  correlation: CorrelationOutcome | null;
  testResult: StatisticalTestOutcome | null;
  activeTab: 'overview' | 'descriptives' | 'correlation' | 'tests' | 'export';
  corrMethod: 'pearson' | 'spearman';
  channelQuery: string;
}

export interface ActiveJobSummary {
  jobId: string;
  route: RouteId;
  label: string;
  status: OperationStatus;
  pct: number | null;
  indeterminate?: boolean;
}

export type ReportJobStateFn = (slotKey: string, summary: ActiveJobSummary | null) => void;

export function loadPersistedRoute(validRoutes: readonly RouteId[]): RouteId | null {
  try {
    const raw = window.localStorage.getItem(ROUTE_KEY);
    if (raw && validRoutes.includes(raw as RouteId)) {
      return raw as RouteId;
    }
  } catch {
    // ignore storage errors in restricted environments
  }
  return null;
}

export function savePersistedRoute(route: RouteId): void {
  try {
    window.localStorage.setItem(ROUTE_KEY, route);
  } catch {
    // ignore
  }
}

export function loadRecentStudies(): RecentStudyItem[] {
  try {
    const raw = window.localStorage.getItem(RECENT_STUDIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentStudyItem =>
        Boolean(item && typeof item.path === 'string' && typeof item.kind === 'string' && typeof item.label === 'string'),
    );
  } catch {
    return [];
  }
}

export function saveRecentStudy(item: RecentStudyItem): RecentStudyItem[] {
  const existing = loadRecentStudies();
  const next = [item, ...existing.filter((entry) => entry.path !== item.path)].slice(0, 6);
  try {
    window.localStorage.setItem(RECENT_STUDIES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearRecentStudiesStorage(): void {
  try {
    window.localStorage.removeItem(RECENT_STUDIES_KEY);
  } catch {
    // ignore
  }
}

export function loadActiveResearchWorkspace(): string | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_RESEARCH_WS_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function saveActiveResearchWorkspace(workspacePath: string | null): void {
  try {
    if (workspacePath && workspacePath.trim()) {
      window.localStorage.setItem(ACTIVE_RESEARCH_WS_KEY, workspacePath.trim());
    } else {
      window.localStorage.removeItem(ACTIVE_RESEARCH_WS_KEY);
    }
  } catch {
    // ignore
  }
}

export function loadBatchWorkspaceLinks(): BatchWorkspaceLinkRecord[] {
  try {
    const raw = window.localStorage.getItem(BATCH_WORKSPACE_LINKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is BatchWorkspaceLinkRecord =>
        Boolean(item && typeof item.batchPath === 'string' && typeof item.workspacePath === 'string'),
    );
  } catch {
    return [];
  }
}

export function saveBatchWorkspaceLink(batchId: string, batchPath: string, workspacePath: string): BatchWorkspaceLinkRecord[] {
  const existing = loadBatchWorkspaceLinks();
  const entry: BatchWorkspaceLinkRecord = {
    batchId,
    batchPath,
    workspacePath,
    updatedAt: new Date().toISOString(),
  };
  const next = [entry, ...existing.filter((item) => item.workspacePath !== workspacePath)].slice(0, 20);
  try {
    window.localStorage.setItem(BATCH_WORKSPACE_LINKS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export type PsdCacheMap = Record<string, WelchPsdPayload>;
export type StatsCacheMap = Record<string, StatsSessionCache>;
