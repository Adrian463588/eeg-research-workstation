import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Bot,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  FileSpreadsheet,
  History,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useToast } from '../components/ToastProvider';
import { AssistantMessageView } from '../components/AssistantMessageView';
import { ExportArtifactPanel } from '../components/UiControls';
import { PanelCard } from '../components/WorkstationPrimitives';
import { formatUserError } from '../lib/formatError';
import {
  buildAiEvidencePacket,
  cancelAiChat,
  deleteAiSession,
  exportAiSession,
  isTauriRuntime,
  listAiSessions,
  listenAiTokens,
  loadAiSession,
  probeOllamaRuntime,
  runAiAssistantChat,
} from '../lib/ipc';
import type {
  AiSessionRow,
  AssistantContextSeed,
  EvidencePacketDto,
  EvidenceRefItem,
  OllamaRuntimeStatus,
  RecordingListRow,
  RecordingSession,
  RetrievedKbBundle,
  RouteId,
  StructuredAssistantPayload,
} from '../types/eeg';

export interface AssistantScreenProps {
  onNavigate: (route: RouteId) => void;
  activeContext?: AssistantContextSeed | null;
  initialPrompt?: string;
  session?: RecordingSession | null;
  recordingsList?: RecordingListRow[];
  onSelectRecording?: (recordingId: string) => void;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'completed' | 'validation_failed' | 'canceled' | 'error' | string;
  technicalDetail?: string;
  citedIds?: string[];
  citedSourceIds?: string[];
  structured?: StructuredAssistantPayload;
  retrievedKb?: RetrievedKbBundle;
  fallbackUsed?: boolean;
  modelDigest?: string | null;
  violations?: Array<{ kind: string; detail: string }>;
  repairRetried?: boolean;
  retryPrompt?: string;
}

const SINGLE_STARTERS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Explain this brain map',
    prompt: 'Explain the EEG brain map and spectral band power patterns measured in this recording.',
  },
  {
    label: 'Compare EEG frequency bands',
    prompt: 'Compare delta, theta, alpha, and beta band power and highlight any notable hemispheric patterns and limitations.',
  },
  {
    label: 'Check signal quality',
    prompt: 'Review signal quality, usable duration, rejected channels or segments, and passband settings for this recording.',
  },
  {
    label: 'Explain findings in a psychology context',
    prompt: 'Explain how these EEG spectral and asymmetry patterns relate to psychological research literature, noting study limitations without clinical diagnosis.',
  },
];

const BATCH_STARTERS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Summarize cohort brain map findings',
    prompt: 'Summarize batch QEEG cohort averages, participant differences, excluded recordings, and methodological limitations.',
  },
  ...SINGLE_STARTERS.slice(1),
];

const SECTION_LABELS: Record<string, string> = {
  raw: 'Signal quality',
  qeeg: 'EEG brain maps',
  features: 'Feature metrics',
  stats: 'Statistical tests',
  statistics: 'Statistical tests',
  eda: 'Exploratory statistics',
  models: 'Trained models',
};

const METRIC_LABELS: Record<string, string> = {
  'EV-RAW-RMS': 'Global RMS',
  'EV-RAW-PTP': 'Peak-to-peak',
  'EV-RAW-USABLE-S': 'Usable signal',
  'EV-RAW-BAD-CH': 'Flagged channels',
  'EV-QEEG-DELTA-ABS': 'Delta power',
  'EV-QEEG-DELTA-REL': 'Relative delta',
  'EV-QEEG-THETA-ABS': 'Theta power',
  'EV-QEEG-THETA-REL': 'Relative theta',
  'EV-QEEG-ALPHA-ABS': 'Alpha power',
  'EV-QEEG-ALPHA-REL': 'Relative alpha',
  'EV-QEEG-BETA-ABS': 'Beta power',
  'EV-QEEG-BETA-REL': 'Relative beta',
  'EV-QEEG-GAMMA-ABS': 'Gamma power',
  'EV-QEEG-GAMMA-REL': 'Relative gamma',
  'EV-QEEG-THETA-ALPHA': 'Theta/Alpha ratio',
  'EV-QEEG-THETA-BETA': 'Theta/Beta ratio',
  'EV-QEEG-FAA': 'Frontal asymmetry',
  'EV-PSD-DELTA-ABS': 'Delta PSD',
  'EV-PSD-THETA-ABS': 'Theta PSD',
  'EV-PSD-ALPHA-ABS': 'Alpha PSD',
  'EV-PSD-BETA-ABS': 'Beta PSD',
  'EV-PSD-GAMMA-ABS': 'Gamma PSD',
  'EV-PSD-DELTA-REL': 'Relative delta',
  'EV-PSD-THETA-REL': 'Relative theta',
  'EV-PSD-ALPHA-REL': 'Relative alpha',
  'EV-PSD-BETA-REL': 'Relative beta',
  'EV-PSD-GAMMA-REL': 'Relative gamma',
  'EV-BATCH-POOLED-N': 'Included subjects',
  'EV-BATCH-EXCLUDED-N': 'Excluded recordings',
  'EV-BATCH-ALPHA-MEAN': 'Cohort alpha mean',
  'EV-BATCH-THETA-MEAN': 'Cohort theta mean',
  'EV-BATCH-BETA-MEAN': 'Cohort beta mean',
  'EV-STAT-N': 'Participants',
  'EV-STAT-STATISTIC': 'Test statistic',
  'EV-STAT-P-RAW': 'P-value',
  'EV-STAT-P-ADJ': 'Adjusted p-value',
};

const QUICK_PRIORITY_IDS: string[] = [
  'EV-BATCH-POOLED-N',
  'EV-BATCH-ALPHA-MEAN',
  'EV-BATCH-THETA-MEAN',
  'EV-BATCH-BETA-MEAN',
  'EV-QEEG-ALPHA-ABS',
  'EV-QEEG-THETA-ABS',
  'EV-QEEG-BETA-ABS',
  'EV-QEEG-DELTA-ABS',
  'EV-QEEG-THETA-ALPHA',
  'EV-QEEG-FAA',
  'EV-PSD-ALPHA-ABS',
  'EV-PSD-THETA-ABS',
  'EV-PSD-BETA-ABS',
  'EV-PSD-DELTA-ABS',
  'EV-STAT-P-RAW',
  'EV-STAT-N',
  'EV-RAW-RMS',
  'EV-RAW-USABLE-S',
];

function quickChipRank(refItem: EvidenceRefItem): number {
  const idx = QUICK_PRIORITY_IDS.indexOf(refItem.id);
  if (idx !== -1) return idx;
  if (refItem.id.startsWith('EV-ML-')) return 20;
  if (refItem.id.startsWith('EV-FEAT-')) return 30;
  if (refItem.id.startsWith('EV-QEEG-')) return 40;
  if (refItem.id.startsWith('EV-PSD-')) return 50;
  return 90;
}

function formatMetricLabel(refItem: EvidenceRefItem): string {
  const mapped = METRIC_LABELS[refItem.id];
  if (mapped) return mapped;
  const raw = (refItem.name || refItem.metric || refItem.id).trim();
  return raw
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function isAvailableValue(val: EvidenceRefItem['value']): boolean {
  if (val === null || val === undefined) return false;
  const s = String(val).trim().toLowerCase();
  return s !== '' && s !== 'null' && s !== 'none' && !s.includes('unavailable');
}

export function AssistantScreen(props: AssistantScreenProps) {
  const { pushToast } = useToast();
  const [runtime, setRuntime] = useState<OllamaRuntimeStatus | null>(null);
  const [selectedModel, setSelectedModel] = useState('');
  const [manualSeed, setManualSeed] = useState<AssistantContextSeed | null>(props.activeContext ?? null);
  const [packet, setPacket] = useState<EvidencePacketDto | null>(null);
  const [loadingContext, setLoadingContext] = useState(false);

  const [sessions, setSessions] = useState<AiSessionRow[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [staleRevision, setStaleRevision] = useState<string | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState(props.initialPrompt ?? props.activeContext?.autoPrompt ?? '');
  const [cloudConsent, setCloudConsent] = useState(false);

  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [errorInfo, setErrorInfo] = useState<{ summary: string; technicalDetail?: string } | null>(null);
  const [exportedPaths, setExportedPaths] = useState<Array<{ label: string; path: string }>>([]);
  const [historyToggle, setHistoryToggle] = useState<boolean | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [supportingDataOpen, setSupportingDataOpen] = useState(false);
  const activeReqId = useRef('');

  useEffect(() => {
    if (props.activeContext) {
      setManualSeed(props.activeContext);
      if (props.activeContext.autoPrompt) {
        setDraft(props.activeContext.autoPrompt);
      }
      setStaleRevision(null);
    }
  }, [props.activeContext]);

  const derivedSessionSeed = useMemo<AssistantContextSeed | null>(() => {
    if (!props.session) return null;
    return {
      scopeKey: `recording:${props.session.recordingId}`,
      recordingId: props.session.recordingId,
      participantId: props.session.participantId,
      sessionId: '',
      stage: props.session.processingRunId ? 'preprocessed' : 'raw',
      analysisKind: 'workspace_summary',
      label: props.session.fileName,
      recordingFileName: props.session.fileName,
    };
  }, [
    props.session?.recordingId,
    props.session?.participantId,
    props.session?.processingRunId,
    props.session?.fileName,
  ]);

  const contextSeed = manualSeed ?? derivedSessionSeed;

  const allModels = useMemo(() => {
    const local = (runtime?.local_models ?? []).map((m) => ({ ...m, tag: 'local' as const }));
    const cloud = (runtime?.cloud_models ?? []).map((m) => ({ ...m, tag: 'cloud' as const }));
    return [...local, ...cloud];
  }, [runtime]);

  const activeModelObj = useMemo(
    () => allModels.find((m) => m.name === selectedModel) ?? null,
    [allModels, selectedModel],
  );
  const activeMode: 'local' | 'cloud' = activeModelObj?.runtime === 'cloud' ? 'cloud' : 'local';

  const refreshRuntimeAndHistory = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const [rt, sess] = await Promise.all([probeOllamaRuntime(), listAiSessions()]);
      setRuntime(rt);
      setSessions(Array.isArray(sess) ? sess : []);
      if (!selectedModel && rt) {
        const firstLocal = rt.local_models?.[0]?.name ?? rt.cloud_models?.[0]?.name ?? '';
        if (firstLocal) setSelectedModel(firstLocal);
      }
    } catch {
      // Runtime errors surface explicitly when probing or sending
    }
  }, [selectedModel]);

  const loadContextPacket = useCallback(async (seed: AssistantContextSeed | null) => {
    if (!isTauriRuntime()) return;
    setLoadingContext(true);
    try {
      const scopePayload: Record<string, unknown> = seed
        ? {
            scope_key: seed.scopeKey,
            recording_id: seed.recordingId ?? '',
            participant_id: seed.participantId ?? '',
            session_id: seed.sessionId ?? '',
            model_id: seed.modelId ?? '',
            stage: seed.stage ?? 'preprocessed',
            window_seconds: seed.windowSeconds ?? null,
            analysis_kind: seed.analysisKind,
            batch_mode: Boolean(seed.batchMode),
            qeeg_run_id: seed.qeegRunId ?? '',
            qeeg_summary: seed.qeegSummary ?? null,
            statistics_bundle: seed.statisticsBundle ?? null,
            eda_summary: seed.edaSummary ?? null,
            feature_summary: seed.featureSummary ?? null,
            ml_metrics: seed.mlMetrics ?? null,
          }
        : { scope_key: 'workspace:latest', stage: 'preprocessed', analysis_kind: 'workspace_summary', batch_mode: false };
      const res = await buildAiEvidencePacket(scopePayload);
      setPacket(res);
    } catch (err) {
      setErrorInfo(formatUserError(err));
    } finally {
      setLoadingContext(false);
    }
  }, []);

  useEffect(() => {
    void refreshRuntimeAndHistory();
  }, [refreshRuntimeAndHistory]);

  useEffect(() => {
    void loadContextPacket(contextSeed);
  }, [contextSeed, loadContextPacket]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listenAiTokens((ev) => {
      if (ev.request_id === activeReqId.current) {
        setStreamingText((prev) => prev + ev.token);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  async function handleSelectSession(sess: AiSessionRow) {
    if (!isTauriRuntime()) return;
    setErrorInfo(null);
    try {
      const bundle = await loadAiSession(sess.id);
      if (!bundle) return;
      setActiveSessionId(bundle.session.id);
      setTurns(
        bundle.messages.map((m) => {
          let parsed: {
            cited_evidence_ids?: string[];
            cited_source_ids?: string[];
            structured?: StructuredAssistantPayload;
            retrieved_kb?: RetrievedKbBundle;
            fallback_used?: boolean;
            model_digest?: string | null;
            violations?: Array<{ kind: string; detail: string }>;
          } = {};
          try {
            parsed = JSON.parse(m.structured_json || '{}');
          } catch {
            parsed = {};
          }
          return {
            id: m.id,
            role: m.role === 'user' ? 'user' : 'assistant',
            content: m.response_markdown,
            status: m.status,
            citedIds: parsed.cited_evidence_ids,
            citedSourceIds: parsed.cited_source_ids,
            structured: parsed.structured,
            retrievedKb: parsed.retrieved_kb,
            fallbackUsed: parsed.fallback_used,
            modelDigest: parsed.model_digest,
            violations: parsed.violations,
          };
        }),
      );
      if (packet && sess.analysis_revision && packet.analysis_revision && sess.analysis_revision !== packet.analysis_revision) {
        setStaleRevision(sess.analysis_revision);
      } else {
        setStaleRevision(null);
      }
    } catch (err) {
      setErrorInfo(formatUserError(err));
    }
  }

  async function handleDeleteSession(id: string) {
    try {
      await deleteAiSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (activeSessionId === id) {
        handleNewChat();
      }
    } catch (err) {
      setErrorInfo(formatUserError(err));
    }
  }

  function handleNewChat() {
    setActiveSessionId('');
    setTurns([]);
    setStreamingText('');
    setStaleRevision(null);
    setErrorInfo(null);
    setExportedPaths([]);
  }

  function handleScopeSwitch(value: string) {
    setErrorInfo(null);
    if (value === '__batch__') {
      setManualSeed({
        scopeKey: 'batch_qeeg:latest',
        batchMode: true,
        analysisKind: 'batch_qeeg',
        label: 'Batch QEEG Cohort',
        nonce: Date.now(),
      });
      return;
    }
    if (value === '__workspace__') {
      setManualSeed({
        scopeKey: 'workspace:latest',
        analysisKind: 'workspace_summary',
        label: 'Workspace overview',
        nonce: Date.now(),
      });
      return;
    }
    const row = props.recordingsList?.find((r) => r.recording_id === value);
    props.onSelectRecording?.(value);
    setManualSeed({
      scopeKey: `recording:${value}`,
      recordingId: value,
      participantId: row?.participant_id ?? '',
      sessionId: row?.session_id ?? '',
      stage: 'preprocessed',
      analysisKind: 'workspace_summary',
      label: row ? `${row.participant_id} (${row.recording_id.slice(0, 8)})` : value,
      nonce: Date.now(),
    });
  }

  async function submitPrompt(promptText: string) {
    const clean = promptText.trim();
    if (!clean || sending) return;
    if (!packet) {
      setErrorInfo({ summary: 'Select or refresh research data before asking the assistant.' });
      return;
    }
    if (!selectedModel) {
      setErrorInfo({ summary: 'Select a local or consented cloud model first (configure in Settings).' });
      return;
    }
    if (activeMode === 'cloud' && !cloudConsent) {
      setErrorInfo({ summary: 'Cloud models require ticking the de-identified research data consent checkbox.' });
      return;
    }

    const reqId = `req-${Date.now()}`;
    activeReqId.current = reqId;
    setErrorInfo(null);
    setStreamingText('');
    setSending(true);
    const userTurn: ChatTurn = { id: `u-${Date.now()}`, role: 'user', content: clean, status: 'completed' };
    const priorHistory = turns
      .filter((t) => t.status === 'completed' && t.content)
      .map((t) => ({ role: t.role, content: t.content }));
    setTurns((prev) => [...prev, userTurn]);
    setDraft('');

    try {
      const res = await runAiAssistantChat({
        request_id: reqId,
        session_id: activeSessionId || undefined,
        title: contextSeed?.label || clean.slice(0, 40),
        prompt: clean,
        mode: activeMode,
        model: selectedModel,
        use_rag: Boolean(packet.snapshot_id),
        consent_approved: activeMode === 'cloud' ? cloudConsent : false,
        evidence_packet: packet,
        history: priorHistory,
      });
      setActiveSessionId(res.session_id);
      setStaleRevision(null);
      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content:
            res.status === 'validation_failed'
              ? res.draft_rejected_reason || 'Draft could not be verified against measured workspace numbers.'
              : res.response_markdown,
          status: res.status,
          citedIds: res.cited_evidence_ids,
          citedSourceIds: res.cited_source_ids,
          structured: res.structured,
          retrievedKb: res.retrieved_kb,
          fallbackUsed: res.fallback_used,
          modelDigest: res.model_digest,
          violations: res.violations,
          repairRetried: res.repair_retried,
          retryPrompt: clean,
        },
      ]);
      const updated = await listAiSessions();
      if (Array.isArray(updated)) setSessions(updated);
    } catch (err) {
      const parsed = formatUserError(err);
      setErrorInfo(parsed);
      setTurns((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: parsed.summary,
          technicalDetail: parsed.technicalDetail,
          status: 'error',
          retryPrompt: clean,
        },
      ]);
    } finally {
      activeReqId.current = '';
      setStreamingText('');
      setSending(false);
    }
  }

  async function handleStop() {
    try {
      await cancelAiChat();
    } catch {
      // Cancellation flag best-effort
    }
  }

  async function handleExportChat() {
    const sid = activeSessionId || sessions[0]?.id;
    if (!sid) {
      setErrorInfo({ summary: 'Send or load a conversation before exporting.' });
      return;
    }
    try {
      const out = await exportAiSession(sid);
      setExportedPaths([
        { label: 'AI Transcript (Markdown)', path: out.markdown_path },
        { label: 'AI Transcript & Citations (JSON)', path: out.json_path },
      ]);
      pushToast({ tone: 'success', title: 'Transcript Exported', detail: out.markdown_path });
    } catch (err) {
      setErrorInfo(formatUserError(err));
    }
  }

  function navigateForEvidenceId(evId: string) {
    if (evId.startsWith('EV-RAW')) props.onNavigate('explorer');
    else if (evId.startsWith('EV-QEEG')) props.onNavigate('qeeg');
    else if (evId.startsWith('EV-STAT') || evId.startsWith('EV-EDA')) props.onNavigate('statistics');
    else if (evId.startsWith('EV-FEAT') || evId.startsWith('EV-PSD')) props.onNavigate('features');
    else if (evId.startsWith('EV-ML')) props.onNavigate('results');
  }

  const refList = useMemo(
    () => (packet?.refs && packet.refs.length > 0 ? packet.refs : (packet?.features ?? [])),
    [packet?.refs, packet?.features],
  );
  const availableQuickRefs = useMemo(
    () =>
      refList
        .filter((item) => {
          if (!isAvailableValue(item.value)) return false;
          if (item.id === 'EV-RAW-BAD-CH' && Number(item.value) === 0) return false;
          if (item.id.startsWith('EV-QEEG-PASSBAND') || item.id === 'EV-QEEG-CHANNELS') return false;
          return true;
        })
        .sort((a, b) => quickChipRank(a) - quickChipRank(b)),
    [refList],
  );
  const activeKb = [...turns].reverse().find((t) => Boolean(t.retrievedKb))?.retrievedKb ?? packet?.retrieved_kb ?? null;
  const referenceCount = activeKb?.cited_sources.length ?? 0;
  const showHistory = historyToggle ?? sessions.length > 0;
  const isBatchContext = Boolean(contextSeed?.batchMode || packet?.scope?.batch_mode);
  const starters = isBatchContext ? BATCH_STARTERS : SINGLE_STARTERS;

  const missingLabels = useMemo(
    () =>
      (packet?.unavailable_sections ?? []).map(
        (sec) => SECTION_LABELS[sec.toLowerCase()] ?? sec,
      ),
    [packet?.unavailable_sections],
  );

  const selectedScopeValue = useMemo(() => {
    if (contextSeed?.batchMode) return '__batch__';
    if (contextSeed?.recordingId) return contextSeed.recordingId;
    if (packet?.scope?.recording_id) return packet.scope.recording_id;
    return '__workspace__';
  }, [contextSeed?.batchMode, contextSeed?.recordingId, packet?.scope?.recording_id]);

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-default)] pb-3">
        <div className="min-w-0">
          <h1 className="text-[24px] leading-8 font-semibold tracking-tight text-[var(--text-primary)]">AI Research Assistant</h1>
          <p className="mt-0.5 text-[14px] leading-5 text-[var(--text-secondary)]">
            GelombangAI · Ask your EEG data and inspect the supporting evidence.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)]">
            <Cpu className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
            <label htmlFor="ai-model-select" className="sr-only">
              Select model
            </label>
            <select
              id="ai-model-select"
              aria-label="Select model"
              value={selectedModel}
              onChange={(e) => {
                setSelectedModel(e.target.value);
                setCloudConsent(false);
              }}
              className="max-w-44 truncate bg-transparent text-[12px] font-medium text-[var(--text-primary)] focus:outline-none"
            >
              {allModels.length === 0 ? (
                <option value="" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                  No model available
                </option>
              ) : (
                allModels.map((m) => (
                  <option key={m.name} value={m.name} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                    [{m.runtime === 'cloud' ? 'Cloud' : 'Local'}] {m.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-medium ${
              activeMode === 'cloud'
                ? 'border-[var(--status-warning)]/50 bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${activeMode === 'cloud' ? 'bg-[var(--status-warning)]' : 'bg-[var(--status-success)]'}`} aria-hidden="true" />
            {activeMode === 'cloud' ? 'Cloud · Consent Required' : `Local${runtime?.version ? ` v${runtime.version}` : ''}`}
          </span>

          <button
            type="button"
            onClick={() => setSourcesOpen((v) => !v)}
            aria-expanded={sourcesOpen}
            className="ws-btn inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
          >
            <BookOpen className="h-3.5 w-3.5 text-[var(--status-warning)]" aria-hidden="true" />
            <span>References ({referenceCount})</span>
          </button>

          <button
            type="button"
            onClick={handleNewChat}
            className="ws-btn inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
            <span>New chat</span>
          </button>

          <button
            type="button"
            onClick={() => { void handleExportChat(); }}
            disabled={!activeSessionId && sessions.length === 0}
            className="ws-btn inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-[var(--status-success)]" aria-hidden="true" />
            <span>Export Chat</span>
          </button>

          {(sessions.length > 0 || showHistory) && (
            <button
              type="button"
              onClick={() => setHistoryToggle((prev) => !(prev ?? sessions.length > 0))}
              aria-expanded={showHistory}
              className="ws-btn inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sessions ({sessions.length})</span>
            </button>
          )}
        </div>
      </div>

      {errorInfo && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--status-error)]/50 bg-[var(--status-error-bg)] px-4 py-3 text-[12px] text-[var(--text-primary)]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="font-semibold text-[var(--status-error)]">Unable to respond</p>
              <p className="text-[var(--text-primary)]">{errorInfo.summary}</p>
              {errorInfo.technicalDetail && (
                <details className="pt-1 text-[11px] text-[var(--text-secondary)]">
                  <summary className="cursor-pointer font-medium hover:underline">Technical details</summary>
                  <pre className="mt-1.5 max-h-32 overflow-auto rounded border border-[var(--status-error)] bg-[var(--bg-canvas)] p-2 font-mono-tech text-[10px] whitespace-pre-wrap">
                    {errorInfo.technicalDetail}
                  </pre>
                </details>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss alert"
              onClick={() => setErrorInfo(null)}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--status-error-bg)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {staleRevision && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-[var(--status-warning)]/50 bg-[var(--status-warning-bg)] px-4 py-2.5 text-[12px] text-[var(--status-warning)]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Stale analysis revision detected: this conversation was recorded on revision{' '}
            <code className="font-mono-tech">{staleRevision.slice(0, 10)}</code>, which differs from your active research data. Ask a follow-up question to refresh.
          </span>
        </div>
      )}

      <PanelCard
        title="Research data"
        subtitle={
          packet?.scope?.participant_id
            ? `Participant ${packet.scope.participant_id} · ${availableQuickRefs.length} key metrics ready`
            : contextSeed?.label
              ? `${contextSeed.label} · ${availableQuickRefs.length} key metrics ready`
              : `Workspace results · ${availableQuickRefs.length} key metrics ready`
        }
        rightSlot={
          <div className="flex flex-wrap items-center gap-2">
            {(props.recordingsList?.length ?? 0) > 0 && (
              <div className="flex items-center rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--text-primary)]">
                <label htmlFor="ai-scope-select" className="sr-only">
                  Active research data
                </label>
                <select
                  id="ai-scope-select"
                  aria-label="Active research data"
                  value={selectedScopeValue}
                  onChange={(e) => handleScopeSwitch(e.target.value)}
                  className="max-w-52 bg-transparent text-[11px] font-medium text-[var(--text-primary)] focus:outline-none"
                >
                  <option value="__workspace__" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                    Latest Workspace Results
                  </option>
                  {props.recordingsList?.map((r) => (
                    <option key={r.recording_id} value={r.recording_id} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      {r.participant_id} · {r.raw_rel_path.split(/[/\\]/).pop() || r.recording_id.slice(0, 8)}
                    </option>
                  ))}
                  <option value="__batch__" className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                    Batch QEEG Cohort
                  </option>
                </select>
              </div>
            )}
            <button
              type="button"
              onClick={() => { void loadContextPacket(contextSeed); }}
              disabled={loadingContext || !isTauriRuntime()}
              className="ws-btn inline-flex min-h-8 items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
              <span>{loadingContext ? 'Refreshing...' : 'Refresh data'}</span>
            </button>
          </div>
        }
      >
        {packet && refList.length > 0 ? (
          <div className="space-y-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {(isBatchContext || packet.stage) && (
                <span
                  className={`rounded-full border px-2 py-0.5 font-semibold uppercase ${
                    packet.stage === 'raw' && !isBatchContext
                      ? 'border-[var(--status-warning)]/50 bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                      : 'border-[var(--status-success)]/50 bg-[var(--status-success-bg)] text-[var(--status-success)]'
                  }`}
                >
                  {isBatchContext
                    ? 'Batch Cohort'
                    : packet.stage === 'raw'
                      ? 'Raw Uncleaned'
                      : packet.stage}
                </span>
              )}
              {packet.protocol && packet.protocol.sampling_hz > 0 && (
                <span className="font-mono-tech text-[var(--text-secondary)]">
                  {packet.protocol.sampling_hz} Hz · {packet.protocol.reference}
                  {packet.protocol.window_seconds ? ` · ${packet.protocol.window_seconds[0]}–${packet.protocol.window_seconds[1]}s` : ''}
                </span>
              )}
              <button
                type="button"
                onClick={() => setSupportingDataOpen((v) => !v)}
                aria-expanded={supportingDataOpen}
                className="ml-auto inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>Supporting data ({refList.length})</span>
                {supportingDataOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
            </div>
            {availableQuickRefs.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {availableQuickRefs.slice(0, 8).map((refItem) => (
                  <button
                    key={refItem.id}
                    type="button"
                    title={`${formatMetricLabel(refItem)} (${refItem.id})`}
                    onClick={() => navigateForEvidenceId(refItem.id)}
                    className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] hover:border-[var(--status-success)]"
                  >
                    <span className="font-medium text-[var(--status-success)]">{formatMetricLabel(refItem)}</span>
                    <span className="tnum text-[var(--text-primary)]">
                      {refItem.value} {refItem.unit === 'uV^2' ? 'µV²' : refItem.unit === 'uV' ? 'µV' : refItem.unit}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {supportingDataOpen && (
              <div className="max-h-48 overflow-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2">
                <table className="w-full text-left text-[11px]">
                  <thead className="text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-2 py-1">ID</th>
                      <th className="px-2 py-1">Metric</th>
                      <th className="px-2 py-1">Value</th>
                      <th className="px-2 py-1">Unit</th>
                      <th className="px-2 py-1">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]/60 font-mono-tech">
                    {refList.map((r) => (
                      <tr key={r.id}>
                        <td className="px-2 py-1 text-[var(--status-success)]">
                          <button type="button" onClick={() => navigateForEvidenceId(r.id)} className="hover:underline">
                            {r.id}
                          </button>
                        </td>
                        <td className="px-2 py-1 text-[var(--text-primary)]">{r.name ?? r.metric}</td>
                        <td className="px-2 py-1 tnum text-[var(--text-primary)]">{String(r.value ?? 'not available')}</td>
                        <td className="px-2 py-1 text-[var(--text-secondary)]">{r.unit}</td>
                        <td className="px-2 py-1 text-[var(--text-secondary)]">{r.artifact_ref ?? r.source_artifact}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {missingLabels.length > 0 && (
              <p className="text-[11px] text-[var(--text-secondary)]">
                Not yet available for this recording: {missingLabels.join(', ')}.
              </p>
            )}
          </div>
        ) : (
          <p className="text-[12px] text-[var(--text-secondary)]">
            Import or select a recording, run QEEG Brain Mapping, Signal Explorer, or Statistics &amp; EDA, then click Refresh data.
          </p>
        )}
      </PanelCard>

      {sourcesOpen && activeKb && (
        <PanelCard
          title="Scientific Literature & Evidence Bank"
          subtitle={`${activeKb.cited_sources.length} cited source(s) · ${activeKb.cards.length} topic note(s)`}
        >
          <div className="space-y-2 text-[12px]">
            {activeKb.pending_review_present && (
              <div className="rounded-lg border border-[var(--status-warning)]/50 bg-[var(--status-warning-bg)] px-3 py-2 text-[11px] text-[var(--status-warning)]">
                Knowledge notes carry <span className="font-semibold">Pending Domain Review</span> — review alongside measured EEG values before reporting results.
              </div>
            )}
            <div className="grid gap-2 md:grid-cols-2">
              {activeKb.cards.map((card) => (
                <div key={card.id} className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      [{card.id}] {card.title}
                    </span>
                    <span className="font-mono-tech text-[10px] text-[var(--status-warning)]">{card.review_status}</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">{card.text_id}</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">Limitation: {card.limitations_id}</p>
                </div>
              ))}
            </div>
            {activeKb.cited_sources.length > 0 && (
              <ul className="space-y-1 pt-1 text-[11px] text-[var(--text-secondary)]">
                {activeKb.cited_sources.map((src) => (
                  <li key={src.id} className="break-all">
                    <span className="font-mono-tech font-semibold text-[var(--status-success)]">{src.id}</span> · {src.title} —{' '}
                    <span className="font-mono-tech text-[var(--text-secondary)]">{src.url}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </PanelCard>
      )}

      {activeMode === 'cloud' && (
        <div className="rounded-xl border border-[var(--status-warning)]/50 bg-[var(--status-warning-bg)] p-3 text-[12px] text-[var(--text-primary)] space-y-2">
          <div className="flex items-center gap-2 font-semibold text-[var(--status-warning)]">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Opt-In Cloud Transmission Disclosure</span>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Only de-identified summary metrics (local file paths and participant identifiers redacted) and your prompt will be sent to Ollama Cloud.
          </p>
          <label className="flex items-center gap-2 text-[12px] font-medium">
            <input
              type="checkbox"
              checked={cloudConsent}
              onChange={(e) => setCloudConsent(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent-primary)]"
            />
            <span>I consent to send this de-identified research summary to external Ollama Cloud</span>
          </label>
        </div>
      )}

      <div className={`grid flex-1 gap-4 ${showHistory ? 'lg:grid-cols-12' : 'grid-cols-1'}`}>
        {showHistory && (
          <aside className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 lg:col-span-4 space-y-2">
            <p className="text-[11px] font-semibold tracking-wider text-[var(--text-secondary)] uppercase">Saved Sessions</p>
            {sessions.length === 0 ? (
              <p className="text-[11px] text-[var(--text-secondary)]">No saved conversations yet.</p>
            ) : (
              <ul className="space-y-1.5 max-h-80 overflow-y-auto">
                {sessions.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2">
                    <button
                      type="button"
                      onClick={() => { void handleSelectSession(s); }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-[12px] font-medium text-[var(--text-primary)]">{s.title}</p>
                      <p className="truncate text-[10px] text-[var(--text-secondary)]">
                        {s.model_name} · {s.execution_mode}
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete session ${s.title}`}
                      onClick={() => { void handleDeleteSession(s.id); }}
                      className="ws-btn rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--status-error-bg)] hover:text-[var(--status-error)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        )}

        <div className={`flex flex-col rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]/60 p-4 ${showHistory ? 'lg:col-span-8' : ''}`}>
          {turns.length === 0 && !streamingText ? (
            <div className="flex flex-1 flex-col items-center justify-center py-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--accent-primary)]">
                <Bot className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="mt-3 text-[16px] font-semibold text-[var(--text-primary)]">Explore your EEG results</h2>
              <p className="mt-1 max-w-md text-center text-[12px] text-[var(--text-secondary)]">
                Responses stay grounded in your measured workspace values and cited EEG literature, with transparent limitations.
              </p>
              <div className="mt-4 grid w-full max-w-xl gap-2">
                {starters.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    onClick={() => {
                      if (packet && selectedModel && (activeMode !== 'cloud' || cloudConsent)) {
                        void submitPrompt(starter.prompt);
                      } else {
                        setDraft(starter.prompt);
                      }
                    }}
                    className="ws-btn flex min-h-10 items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2 text-left text-[13px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <span>{starter.label}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex-1 space-y-3 overflow-y-auto max-h-[540px] pr-1">
              {turns.map((turn) => (
                <AssistantMessageView
                  key={turn.id}
                  turn={turn}
                  packet={packet}
                  humanMetricLabel={formatMetricLabel}
                  onNavigateEvidence={navigateForEvidenceId}
                  onOpenSources={() => setSourcesOpen(true)}
                  onRetry={(p) => { void submitPrompt(p); }}
                />
              ))}
              {sending && !streamingText && (
                <div role="status" className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-[13px] text-[var(--text-secondary)]">
                  Checking recording, finding relevant references, and preparing explanation...
                </div>
              )}
              {streamingText && (
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-[13px] text-[var(--text-primary)]">
                  <p className="whitespace-pre-wrap leading-relaxed">{streamingText}</p>
                </div>
              )}
            </div>
          )}

          {exportedPaths.length > 0 && (
            <div className="mt-3">
              <ExportArtifactPanel title="Exported Assistant Transcript" paths={exportedPaths} />
            </div>
          )}

          <form
            className="mt-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              void submitPrompt(draft);
            }}
          >
            <label htmlFor="ai-chat-input" className="sr-only">
              Ask about your research
            </label>
            <textarea
              id="ai-chat-input"
              aria-label="Ask about your research"
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void submitPrompt(draft);
                }
              }}
              placeholder="Ask about your research..."
              className="w-full resize-none bg-transparent px-2 py-1 text-[13px] text-[var(--text-primary)] placeholder-[#A5A8B1] focus:outline-none"
            />
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--text-secondary)]">
                {activeMode === 'cloud' ? 'Cloud mode · Redacted research summary only' : 'Runs locally on this device'}
              </span>
              <div className="flex items-center gap-2">
                {sending && (
                  <button
                    type="button"
                    aria-label="Stop generation"
                    onClick={() => { void handleStop(); }}
                    className="ws-btn inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--accent-primary)]/50 bg-[var(--accent-subtle)] px-3 text-[12px] font-semibold text-[var(--status-error)]"
                  >
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                )}
                <button
                  type="submit"
                  aria-label="Send message"
                  disabled={!draft.trim() || sending}
                  className="ws-btn inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent-cta)] text-white hover:bg-[var(--accent-cta-hover)] disabled:cursor-not-allowed disabled:bg-[var(--accent-subtle)] disabled:text-[var(--text-secondary)]"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
