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
  RefreshCw,
  Send,
  ShieldAlert,
  Square,
  Trash2,
} from 'lucide-react';
import { useToast } from '../components/ToastProvider';
import { ExportArtifactPanel } from '../components/UiControls';
import { PanelCard, QCNotice } from '../components/WorkstationPrimitives';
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
  OllamaRuntimeStatus,
  RetrievedKbBundle,
  RouteId,
  StructuredAssistantPayload,
} from '../types/eeg';

export interface AssistantScreenProps {
  onNavigate: (route: RouteId) => void;
  activeContext?: AssistantContextSeed | null;
  initialPrompt?: string;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'completed' | 'validation_failed' | 'canceled' | 'error' | string;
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

const QUICK_STARTERS: Array<{ label: string; prompt: string }> = [
  { label: 'Explain this brain map', prompt: 'Explain this brain map spectral band power distribution and cite verified EV-* and KB source IDs.' },
  { label: 'Compare two sessions', prompt: 'Compare session conditions and statistical findings with sample sizes and limitations.' },
  { label: 'Check signal quality', prompt: 'Check signal quality, rejected segments, bad channels, and passband limits for this recording.' },
  { label: 'Explore health research findings', prompt: 'Summarize relevant research literature caveats and classifier applicability without clinical diagnosis.' },
];

export function AssistantScreen(props: AssistantScreenProps) {
  const { pushToast } = useToast();
  const [runtime, setRuntime] = useState<OllamaRuntimeStatus | null>(null);
  const [selectedModel, setSelectedModel] = useState('');
  const [contextSeed, setContextSeed] = useState<AssistantContextSeed | null>(props.activeContext ?? null);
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
  const [errorMsg, setErrorMsg] = useState('');
  const [exportedPaths, setExportedPaths] = useState<Array<{ label: string; path: string }>>([]);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [evidenceTableOpen, setEvidenceTableOpen] = useState(false);
  const [methodOpen, setMethodOpen] = useState(false);
  const activeReqId = useRef('');

  useEffect(() => {
    if (props.activeContext) {
      setContextSeed(props.activeContext);
      if (props.activeContext.autoPrompt) {
        setDraft(props.activeContext.autoPrompt);
      }
      setStaleRevision(null);
    }
  }, [props.activeContext]);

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
            qeeg_summary: seed.qeegSummary ?? null,
            statistics_bundle: seed.statisticsBundle ?? null,
            eda_summary: seed.edaSummary ?? null,
            feature_summary: seed.featureSummary ?? null,
            ml_metrics: seed.mlMetrics ?? null,
          }
        : { scope_key: 'workspace:latest', stage: 'preprocessed', analysis_kind: 'workspace_summary' };
      const res = await buildAiEvidencePacket(scopePayload);
      setPacket(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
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
    setErrorMsg('');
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
      setErrorMsg(err instanceof Error ? err.message : String(err));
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
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }

  function handleNewChat() {
    setActiveSessionId('');
    setTurns([]);
    setStreamingText('');
    setStaleRevision(null);
    setErrorMsg('');
    setExportedPaths([]);
  }

  async function submitPrompt(promptText: string) {
    const clean = promptText.trim();
    if (!clean || sending) return;
    if (!packet) {
      setErrorMsg('Load or select a verified research context before messaging the assistant.');
      return;
    }
    if (!selectedModel) {
      setErrorMsg('Select a local or consented cloud model first (configure in Settings).');
      return;
    }
    if (activeMode === 'cloud' && !cloudConsent) {
      setErrorMsg('Cloud models require ticking the de-identified EvidencePacket consent checkbox.');
      return;
    }

    const reqId = `req-${Date.now()}`;
    activeReqId.current = reqId;
    setErrorMsg('');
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
              ? res.draft_rejected_reason || 'Draft rejected by post-generation validation.'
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
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      setTurns((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'assistant', content: msg, status: 'error', retryPrompt: clean },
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
      setErrorMsg('Send or load a session before exporting.');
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
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }

  function navigateForEvidenceId(evId: string) {
    if (evId.startsWith('EV-RAW')) props.onNavigate('explorer');
    else if (evId.startsWith('EV-QEEG')) props.onNavigate('qeeg');
    else if (evId.startsWith('EV-STAT') || evId.startsWith('EV-EDA')) props.onNavigate('statistics');
    else if (evId.startsWith('EV-FEAT') || evId.startsWith('EV-PSD')) props.onNavigate('features');
    else if (evId.startsWith('EV-ML')) props.onNavigate('results');
  }

  const refList = packet?.refs ?? packet?.features ?? [];
  const refCount = refList.length;
  const activeKb = [...turns].reverse().find((t) => Boolean(t.retrievedKb))?.retrievedKb ?? packet?.retrieved_kb ?? null;

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#30333C] pb-3">
        <div>
          <h1 className="text-[20px] font-bold tracking-tight text-[#F5F5F6]">AI Research Assistant</h1>
          <p className="text-[12px] text-[#A5A8B1]">
            GelombangAI · Ask your EEG data. See the evidence. (Non-diagnostic research scope)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-lg border border-[#30333C] bg-[#17191E] px-3 py-1.5 text-[12px] text-[#F5F5F6]">
            <Cpu className="h-3.5 w-3.5 text-[#A5A8B1]" aria-hidden="true" />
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
              className="bg-transparent text-[12px] font-medium text-[#F5F5F6] focus:outline-none"
            >
              {allModels.length === 0 ? (
                <option value="" className="bg-[#17191E] text-[#F5F5F6]">
                  No model available
                </option>
              ) : (
                allModels.map((m) => (
                  <option key={m.name} value={m.name} className="bg-[#17191E] text-[#F5F5F6]">
                    [{m.runtime === 'cloud' ? 'Cloud' : 'Local'}] {m.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              activeMode === 'cloud'
                ? 'border-[#E0AF5A]/50 bg-[#2E2618] text-[#E0AF5A]'
                : 'border-[#30333C] bg-[#17191E] text-[#A5A8B1]'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${activeMode === 'cloud' ? 'bg-[#E0AF5A]' : 'bg-[#45B692]'}`} aria-hidden="true" />
            {activeMode === 'cloud' ? 'Cloud · Consent Required' : `Local${runtime?.version ? ` v${runtime.version}` : ''}`}
          </span>

          <button
            type="button"
            onClick={() => setSourcesOpen((v) => !v)}
            aria-expanded={sourcesOpen}
            className="ws-btn inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[12px] font-medium text-[#F5F5F6] hover:border-[#434754]"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#E0AF5A]" aria-hidden="true" />
            <span>Sources ({activeKb?.cited_sources.length ?? 0})</span>
          </button>

          <button
            type="button"
            onClick={handleNewChat}
            className="ws-btn inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[12px] font-medium text-[#F5F5F6] hover:border-[#434754] hover:bg-[#272A34]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5 text-[#E5484D]" aria-hidden="true" />
            <span>New chat</span>
          </button>

          <button
            type="button"
            onClick={() => { void handleExportChat(); }}
            disabled={!activeSessionId && sessions.length === 0}
            className="ws-btn inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[12px] font-medium text-[#F5F5F6] hover:border-[#434754] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-[#45B692]" aria-hidden="true" />
            <span>Export Chat</span>
          </button>

          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className="ws-btn inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#30333C] bg-[#17191E] px-2.5 text-[12px] text-[#A5A8B1] hover:text-[#F5F5F6]"
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sessions ({sessions.length})</span>
          </button>
        </div>
      </div>

      {errorMsg && <QCNotice tone="error" title="AI Research Assistant Notice" detail={errorMsg} />}

      {staleRevision && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-[#E0AF5A]/50 bg-[#2E2618] px-4 py-2.5 text-[12px] text-[#E0AF5A]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Stale analysis revision detected: loaded session was generated on revision{' '}
            <code className="font-mono-tech">{staleRevision.slice(0, 10)}</code>, which differs from the active analysis. Start a new turn to refresh metrics.
          </span>
        </div>
      )}

      <PanelCard
        title="Research context"
        subtitle={
          contextSeed?.label
            ? `Active scope: ${contextSeed.label} (${refCount} verified refs)`
            : `Workspace summary (${refCount} verified refs)`
        }
        rightSlot={
          <button
            type="button"
            onClick={() => { void loadContextPacket(contextSeed); }}
            disabled={loadingContext || !isTauriRuntime()}
            className="ws-btn inline-flex min-h-8 items-center gap-1 rounded-md border border-[#E5484D]/50 bg-[#302024] px-2.5 text-[11px] font-semibold text-[#F36C70] hover:bg-[#42272D]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{loadingContext ? 'Refreshing...' : 'Refresh analysis'}</span>
          </button>
        }
      >
        {packet && refList.length > 0 ? (
          <div className="space-y-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {packet.stage && (
                <span
                  className={`rounded-full border px-2 py-0.5 font-semibold uppercase ${
                    packet.stage === 'raw'
                      ? 'border-[#E0AF5A]/50 bg-[#2E2618] text-[#E0AF5A]'
                      : 'border-[#45B692]/50 bg-[#182B26] text-[#45B692]'
                  }`}
                >
                  {packet.stage === 'raw' ? 'Raw Uncleaned' : packet.stage}
                </span>
              )}
              {packet.protocol && (
                <span className="font-mono-tech text-[#A5A8B1]">
                  {packet.protocol.sampling_hz} Hz · {packet.protocol.reference}
                  {packet.protocol.window_seconds ? ` · ${packet.protocol.window_seconds[0]}–${packet.protocol.window_seconds[1]}s` : ''}
                </span>
              )}
              <button
                type="button"
                onClick={() => setEvidenceTableOpen((v) => !v)}
                className="ml-auto inline-flex items-center gap-1 text-[#A5A8B1] hover:text-[#F5F5F6]"
              >
                <span>Evidence table ({refList.length})</span>
                {evidenceTableOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {refList.slice(0, 12).map((refItem) => (
                <button
                  key={refItem.id}
                  type="button"
                  onClick={() => navigateForEvidenceId(refItem.id)}
                  className="inline-flex items-center gap-1 rounded border border-[#30333C] bg-[#111216] px-2 py-1 text-[11px] text-[#F5F5F6] hover:border-[#45B692]"
                >
                  <span className="font-mono-tech text-[#45B692]">{refItem.id}</span>
                  <span className="tnum text-[#A5A8B1]">
                    {refItem.value} {refItem.unit}
                  </span>
                </button>
              ))}
            </div>
            {evidenceTableOpen && (
              <div className="max-h-48 overflow-auto rounded-lg border border-[#30333C] bg-[#111216] p-2">
                <table className="w-full text-left text-[11px]">
                  <thead className="text-[#8E939E]">
                    <tr>
                      <th className="px-2 py-1">ID</th>
                      <th className="px-2 py-1">Metric</th>
                      <th className="px-2 py-1">Value</th>
                      <th className="px-2 py-1">Unit</th>
                      <th className="px-2 py-1">Artifact</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#30333C]/60 font-mono-tech">
                    {refList.map((r) => (
                      <tr key={r.id}>
                        <td className="px-2 py-1 text-[#45B692]">
                          <button type="button" onClick={() => navigateForEvidenceId(r.id)} className="hover:underline">
                            {r.id}
                          </button>
                        </td>
                        <td className="px-2 py-1 text-[#F5F5F6]">{r.name ?? r.metric}</td>
                        <td className="px-2 py-1 tnum text-[#F5F5F6]">{String(r.value ?? 'null')}</td>
                        <td className="px-2 py-1 text-[#A5A8B1]">{r.unit}</td>
                        <td className="px-2 py-1 text-[#8E939E]">{r.artifact_ref ?? r.source_artifact}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {packet.unavailable_sections.length > 0 && (
              <p className="text-[11px] text-[#8E939E]">
                Unavailable sections (never inferred): {packet.unavailable_sections.join(', ')}
              </p>
            )}
          </div>
        ) : (
          <p className="text-[12px] text-[#A5A8B1]">
            Select a recording to begin — run Signal Explorer, QEEG, Statistics & EDA, or Model Training, then click Refresh analysis.
          </p>
        )}
      </PanelCard>

      {sourcesOpen && activeKb && (
        <PanelCard
          title="Retrieved Scientific Knowledge Sources"
          subtitle={`Engine: ${activeKb.retrieval_engine ?? 'sqlite_fts5_bm25'} · KB SHA-256: ${activeKb.kb_sha256.slice(0, 12)}`}
        >
          <div className="space-y-2 text-[12px]">
            {activeKb.pending_review_present && (
              <div className="rounded-lg border border-[#E0AF5A]/50 bg-[#2E2618] px-3 py-2 text-[11px] text-[#E0AF5A]">
                Seed Knowledge Bank cards carry <span className="font-semibold">Pending Domain Review</span> — use strictly for research context alongside verified numbers.
              </div>
            )}
            <div className="grid gap-2 md:grid-cols-2">
              {activeKb.cards.map((card) => (
                <div key={card.id} className="rounded-lg border border-[#30333C] bg-[#111216] p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#F5F5F6]">
                      [{card.id}] {card.title}
                    </span>
                    <span className="font-mono-tech text-[10px] text-[#E0AF5A]">{card.review_status}</span>
                  </div>
                  <p className="text-[11px] text-[#A5A8B1]">{card.text_id}</p>
                  <p className="text-[11px] text-[#8E939E]">Limitation: {card.limitations_id}</p>
                </div>
              ))}
            </div>
            {activeKb.cited_sources.length > 0 && (
              <ul className="space-y-1 pt-1 text-[11px] text-[#A5A8B1]">
                {activeKb.cited_sources.map((src) => (
                  <li key={src.id} className="break-all">
                    <span className="font-mono-tech font-semibold text-[#45B692]">{src.id}</span> · {src.title} —{' '}
                    <span className="font-mono-tech text-[#8E939E]">{src.url}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </PanelCard>
      )}

      {activeMode === 'cloud' && (
        <div className="rounded-xl border border-[#E0AF5A]/50 bg-[#2E2618] p-3 text-[12px] text-[#F5F5F6] space-y-2">
          <div className="flex items-center gap-2 font-semibold text-[#E0AF5A]">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Opt-In Cloud Transmission Disclosure</span>
          </div>
          <p className="text-[11px] text-[#A5A8B1]">
            Only the de-identified EvidencePacket JSON (local file paths and usernames redacted) and your prompt will be sent to Ollama Cloud using your DPAPI-encrypted key.
          </p>
          <label className="flex items-center gap-2 text-[12px] font-medium">
            <input
              type="checkbox"
              checked={cloudConsent}
              onChange={(e) => setCloudConsent(e.target.checked)}
              className="h-4 w-4 accent-[#E5484D]"
            />
            <span>I consent to send this de-identified EvidencePacket to external Ollama Cloud</span>
          </label>
        </div>
      )}

      <div className={`grid flex-1 gap-4 ${historyOpen ? 'lg:grid-cols-12' : 'grid-cols-1'}`}>
        {historyOpen && (
          <aside className="rounded-xl border border-[#30333C] bg-[#111216] p-3 lg:col-span-4 space-y-2">
            <p className="text-[11px] font-semibold tracking-wider text-[#A5A8B1] uppercase">Saved Sessions</p>
            {sessions.length === 0 ? (
              <p className="text-[11px] text-[#8E939E]">No persisted sessions yet.</p>
            ) : (
              <ul className="space-y-1.5 max-h-80 overflow-y-auto">
                {sessions.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-1.5 rounded-lg border border-[#30333C] bg-[#17191E] p-2">
                    <button
                      type="button"
                      onClick={() => { void handleSelectSession(s); }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-[12px] font-medium text-[#F5F5F6]">{s.title}</p>
                      <p className="truncate text-[10px] text-[#8E939E]">
                        {s.model_name} · {s.execution_mode}
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete session ${s.title}`}
                      onClick={() => { void handleDeleteSession(s.id); }}
                      className="ws-btn rounded p-1.5 text-[#8E939E] hover:bg-[#351B1E] hover:text-[#F36C70]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        )}

        <div className={`flex flex-col rounded-xl border border-[#30333C] bg-[#17191E]/60 p-4 ${historyOpen ? 'lg:col-span-8' : ''}`}>
          {turns.length === 0 && !streamingText ? (
            <div className="flex flex-1 flex-col items-center justify-center py-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#30333C] bg-[#202229] text-[#E5484D]">
                <Bot className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="mt-3 text-[16px] font-semibold text-[#F5F5F6]">Explore your EEG results</h2>
              <p className="mt-1 text-center text-[12px] text-[#A5A8B1]">
                Answers are grounded strictly in verified EV-* references with post-generation numeric validation.
              </p>
              <div className="mt-4 grid w-full max-w-xl gap-2">
                {QUICK_STARTERS.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    onClick={() => setDraft(starter.prompt)}
                    className="ws-btn flex min-h-10 items-center justify-between rounded-lg border border-[#30333C] bg-[#111216] px-4 py-2 text-left text-[12px] font-medium text-[#F5F5F6] hover:border-[#E5484D]/60 hover:bg-[#202229]"
                  >
                    <span>{starter.label}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[#8E939E]" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex-1 space-y-3 overflow-y-auto max-h-96 pr-1">
              {turns.map((turn) => (
                <div
                  key={turn.id}
                  className={`rounded-xl border p-3 text-[12px] ${
                    turn.role === 'user'
                      ? 'ml-auto max-w-[85%] border-[#434754] bg-[#202229] text-[#F5F5F6]'
                      : turn.status === 'validation_failed' || turn.status === 'error'
                        ? 'border-[#F36C70]/50 bg-[#351B1E] text-[#F5F5F6]'
                        : 'border-[#30333C] bg-[#111216] text-[#F5F5F6]'
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{turn.content}</p>
                  {turn.fallbackUsed && (
                    <p className="mt-1.5 text-[11px] text-[#E0AF5A]">
                      Deterministic evidence-only summary active (local Ollama unavailable or unverified output replaced cleanly).
                    </p>
                  )}
                  {turn.citedIds && turn.citedIds.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {turn.citedIds.map((cid) => (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => navigateForEvidenceId(cid)}
                          className="font-mono-tech rounded border border-[#45B692]/40 bg-[#182B26] px-1.5 py-0.5 text-[10px] text-[#45B692] hover:border-[#45B692]"
                        >
                          {cid}
                        </button>
                      ))}
                      {(turn.citedSourceIds ?? []).map((sid) => (
                        <button
                          key={sid}
                          type="button"
                          onClick={() => setSourcesOpen(true)}
                          className="font-mono-tech rounded border border-[#E0AF5A]/40 bg-[#2E2618] px-1.5 py-0.5 text-[10px] text-[#E0AF5A]"
                        >
                          {sid}
                        </button>
                      ))}
                    </div>
                  )}
                  {turn.role === 'assistant' && packet && (
                    <div className="mt-2">
                      <button
                        type="button"
                        onClick={() => setMethodOpen((v) => !v)}
                        aria-expanded={methodOpen}
                        className="inline-flex items-center gap-1 text-[10px] text-[#8E939E] hover:text-[#F5F5F6]"
                      >
                        <span>Method &amp; provenance details</span>
                        {methodOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                      </button>
                      {methodOpen && (
                        <div className="mt-1 rounded border border-[#30333C] bg-[#17191E] p-2 font-mono-tech text-[10px] text-[#A5A8B1] break-all space-y-0.5">
                          <div>snapshot_sha256: {packet.snapshot_sha256 ?? packet.evidence_packet_sha256}</div>
                          {turn.modelDigest && <div>model_digest: {turn.modelDigest}</div>}
                          {turn.retrievedKb?.kb_sha256 && <div>kb_sha256: {turn.retrievedKb.kb_sha256}</div>}
                        </div>
                      )}
                    </div>
                  )}
                  {turn.repairRetried && turn.status === 'completed' && (
                    <p className="mt-1 text-[10px] text-[#45B692]">Verified after 1 automatic citation/numeric repair pass.</p>
                  )}
                  {turn.retryPrompt && (turn.status === 'validation_failed' || turn.status === 'error' || turn.status === 'canceled') && (
                    <button
                      type="button"
                      onClick={() => { void submitPrompt(turn.retryPrompt!); }}
                      className="ws-btn mt-2 inline-flex items-center gap-1 rounded border border-[#434754] bg-[#202229] px-2 py-1 text-[11px] text-[#F5F5F6]"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              ))}
              {sending && !streamingText && (
                <div role="status" className="rounded-xl border border-[#30333C] bg-[#111216] p-3 text-[12px] text-[#A5A8B1]">
                  Checking recording, finding relevant references, and preparing explanation...
                </div>
              )}
              {streamingText && (
                <div className="rounded-xl border border-[#30333C] bg-[#111216] p-3 text-[12px] text-[#F5F5F6]">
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
            className="mt-3 rounded-xl border border-[#30333C] bg-[#111216] p-2.5"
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
              placeholder="Ask about your research..."
              className="w-full resize-none bg-transparent px-2 py-1 text-[13px] text-[#F5F5F6] placeholder-[#8E939E] focus:outline-none"
            />
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#8E939E]">
                {activeMode === 'cloud' ? 'Cloud mode · Redacted EvidencePacket only' : 'Offline localhost · Zero external calls'}
              </span>
              <div className="flex items-center gap-2">
                {sending && (
                  <button
                    type="button"
                    aria-label="Stop generation"
                    onClick={() => { void handleStop(); }}
                    className="ws-btn inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E5484D]/50 bg-[#302024] px-3 text-[12px] font-semibold text-[#F36C70]"
                  >
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                )}
                <button
                  type="submit"
                  aria-label="Send message"
                  disabled={!draft.trim() || sending}
                  className="ws-btn inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#C63338] text-white hover:bg-[#D63E43] disabled:cursor-not-allowed disabled:bg-[#272124] disabled:text-[#8E939E]"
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
