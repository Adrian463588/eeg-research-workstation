import { BookOpen, ChevronDown, RefreshCw } from 'lucide-react';
import type {
  EvidencePacketDto,
  EvidenceRefItem,
  RetrievedKbBundle,
  StructuredAssistantPayload,
} from '../types/eeg';

export interface AssistantRenderTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: string;
  technicalDetail?: string;
  citedIds?: string[];
  citedSourceIds?: string[];
  structured?: StructuredAssistantPayload;
  retrievedKb?: RetrievedKbBundle;
  fallbackUsed?: boolean;
  modelDigest?: string | null;
  repairRetried?: boolean;
  retryPrompt?: string;
}

const EV_INLINE_RE = /\s*[\[(]?\bEV-[A-Z0-9-]+\b[\])]?/g;
const SRC_BRACKET_RE = /\s*\[(R\d+(?:\s*,\s*R\d+)*)\]/g;

export function sanitizeAssistantProse(raw: string): string {
  return String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(EV_INLINE_RE, '')
    .replace(SRC_BRACKET_RE, '')
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-z]*\n?/gi, '').replace(/```/g, ''))
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function formatReadableUnit(unit: string): string {
  const clean = (unit || '').trim();
  if (clean === 'uV^2') return 'µV²';
  if (clean === 'uV') return 'µV';
  if (clean === 's') return 's';
  return clean;
}

function shortRefTitle(title: string): string {
  const clean = title.trim();
  if (clean.length <= 36) return clean;
  return `${clean.slice(0, 34).trim()}…`;
}

export function AssistantMessageView({
  turn,
  packet,
  humanMetricLabel,
  onNavigateEvidence,
  onOpenSources,
  onRetry,
}: {
  turn: AssistantRenderTurn;
  packet: EvidencePacketDto | null;
  humanMetricLabel: (refItem: EvidenceRefItem) => string;
  onNavigateEvidence: (evId: string) => void;
  onOpenSources: () => void;
  onRetry?: (prompt: string) => void;
}) {
  if (turn.role === 'user') {
    return (
      <div className="ml-auto max-w-[82%] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-4 py-2.5 text-[14px] leading-relaxed text-[var(--text-primary)]">
        <p className="whitespace-pre-wrap">{turn.content}</p>
      </div>
    );
  }

  if (turn.status === 'validation_failed' || turn.status === 'error') {
    return (
      <div
        role="alert"
        className="rounded-xl border border-[var(--status-error)]/45 bg-[var(--status-error-bg)] px-4 py-3 text-[14px] text-[var(--text-primary)]"
      >
        <p className="leading-relaxed">{sanitizeAssistantProse(turn.content)}</p>
        {turn.technicalDetail && (
          <details className="mt-2 text-[12px] text-[var(--text-secondary)]">
            <summary className="cursor-pointer font-medium hover:underline">Technical details</summary>
            <pre className="mt-1.5 max-h-36 overflow-auto rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2 font-mono-tech text-[11px] whitespace-pre-wrap">
              {turn.technicalDetail}
            </pre>
          </details>
        )}
        {turn.retryPrompt && onRetry && (
          <button
            type="button"
            onClick={() => onRetry(turn.retryPrompt!)}
            className="ws-btn mt-2.5 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        )}
      </div>
    );
  }

  const struct = turn.structured;
  const allRefs = (packet?.refs && packet.refs.length > 0 ? packet.refs : packet?.features) ?? [];
  const citedMetrics = (turn.citedIds ?? [])
    .map((id) => allRefs.find((r) => r.id === id))
    .filter((item): item is EvidenceRefItem => Boolean(item && item.value !== null && item.value !== undefined && String(item.value).toLowerCase() !== 'unavailable'))
    .slice(0, 4);

  const sources = (turn.retrievedKb?.cited_sources ?? []).filter((src) =>
    (turn.citedSourceIds ?? []).length === 0 ? true : (turn.citedSourceIds ?? []).includes(src.id),
  );

  // Legacy plain/markdown string fallback formatted into clean JSX paragraphs & bullets
  const legacyLines = !struct
    ? sanitizeAssistantProse(turn.content)
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
    : [];

  return (
    <article className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-[14px] text-[var(--text-primary)]">
      {struct ? (
        <>
          <div className="space-y-1">
            <p className="text-[12px] font-medium text-[var(--text-muted)]">Summary</p>
            <p className="leading-relaxed text-[var(--text-primary)]">
              {sanitizeAssistantProse(struct.summary)}
            </p>
          </div>

          {citedMetrics.length > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {citedMetrics.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onNavigateEvidence(m.id)}
                  title="Open related analysis view"
                  className="ws-btn flex flex-col items-start rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 py-2 text-left hover:border-[var(--accent-primary)]"
                >
                  <span className="text-[12px] text-[var(--text-secondary)]">{humanMetricLabel(m)}</span>
                  <span className="tnum mt-0.5 text-[16px] font-semibold text-[var(--text-primary)]">
                    {String(m.value)}{' '}
                    <span className="text-[12px] font-normal text-[var(--text-muted)]">
                      {formatReadableUnit(m.unit)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {struct.findings && struct.findings.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[12px] font-medium text-[var(--text-muted)]">Key observations</p>
              <ul className="list-disc space-y-1 pl-5 text-[14px] leading-relaxed text-[var(--text-primary)]">
                {struct.findings.map((item, idx) => (
                  <li key={`${turn.id}-f-${idx}`}>{sanitizeAssistantProse(item.text)}</li>
                ))}
              </ul>
            </div>
          )}

          {(struct.limitations?.length || struct.next_research_steps?.length) ? (
            <div className="space-y-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-3 py-2.5 text-[13px] text-[var(--text-secondary)]">
              {struct.next_research_steps && struct.next_research_steps.length > 0 && (
                <p>
                  <span className="font-semibold text-[var(--text-primary)]">Next step: </span>
                  {struct.next_research_steps.map(sanitizeAssistantProse).join(' ')}
                </p>
              )}
              {struct.limitations && struct.limitations.length > 0 && (
                <p>
                  <span className="font-semibold text-[var(--text-primary)]">Limitation: </span>
                  {sanitizeAssistantProse(struct.limitations[0])}
                </p>
              )}
              <p className="text-[12px] text-[var(--text-muted)]">
                Research interpretation, not a clinical diagnosis.
              </p>
            </div>
          ) : null}
        </>
      ) : (
        <div className="space-y-2 leading-relaxed">
          {legacyLines.map((line, i) =>
            line.startsWith('- ') ? (
              <p key={i} className="pl-3 text-[14px]">
                • {line.slice(2)}
              </p>
            ) : (
              <p key={i} className="text-[14px]">
                {line}
              </p>
            ),
          )}
        </div>
      )}

      {turn.fallbackUsed && (
        <p className="text-[12px] text-[var(--status-warning)]">
          Prepared directly from saved EEG measurements (local AI model unavailable or verification replaced draft).
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {sources.map((src) => (
            <button
              key={src.id}
              type="button"
              onClick={onOpenSources}
              title={src.url}
              className="ws-btn inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-raised)] px-2.5 py-1 text-[12px] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
            >
              <BookOpen className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
              <span>Reference: {shortRefTitle(src.title)}</span>
            </button>
          ))}
        </div>

        {packet && (
          <details className="text-[11px] text-[var(--text-muted)]">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 hover:text-[var(--text-primary)]">
              <span>Analysis details</span>
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            </summary>
            <div className="mt-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2 font-mono-tech text-[10px] text-[var(--text-secondary)] break-all space-y-0.5">
              <div>snapshot_sha256: {packet.snapshot_sha256 ?? packet.evidence_packet_sha256}</div>
              {turn.modelDigest && <div>model_digest: {turn.modelDigest}</div>}
              {turn.retrievedKb?.kb_sha256 && <div>kb_sha256: {turn.retrievedKb.kb_sha256}</div>}
              {turn.citedIds && turn.citedIds.length > 0 && (
                <div>verified_metrics: {turn.citedIds.join(', ')}</div>
              )}
              {turn.repairRetried && <div>citation_check: passed after automatic repair</div>}
            </div>
          </details>
        )}
      </div>

      {turn.retryPrompt && turn.status === 'canceled' && onRetry && (
        <button
          type="button"
          onClick={() => onRetry(turn.retryPrompt!)}
          className="ws-btn inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          <span>Retry</span>
        </button>
      )}
    </article>
  );
}
