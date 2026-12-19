import {
  useEffect,
  useId,
  useMemo,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  FolderOpen,
  HelpCircle,
  Loader2,
  Search,
} from 'lucide-react';
import { isTauriRuntime, openLocalFolder } from '../lib/ipc';
import type { OperationStatus } from '../types/eeg';
import { useToast } from './ToastProvider';

export function useDelayedFlag(active: boolean, delayMs = 120): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [active, delayMs]);

  return visible;
}

export interface ActionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
  loading?: boolean;
  loadingLabel?: string;
  disabledReason?: string;
  icon?: ReactNode;
}

export function ActionButton({
  variant = 'secondary',
  size = 'md',
  loading = false,
  loadingLabel,
  disabledReason,
  icon,
  disabled,
  className = '',
  children,
  title,
  type = 'button',
  ...rest
}: ActionButtonProps) {
  const isDisabled = Boolean(disabled || loading);
  const variantClass = {
    primary:
      'bg-[var(--accent-cta)] text-white border border-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] hover:border-[var(--accent-cta-hover)] active:bg-[var(--accent-cta-active)] disabled:bg-[var(--bg-surface-raised)] disabled:border-[var(--border-default)] disabled:text-[var(--text-muted)]',
    secondary:
      'border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] text-[var(--text-primary)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-surface)] disabled:border-[var(--border-default)] disabled:bg-[var(--bg-surface)] disabled:text-[var(--text-muted)]',
    danger:
      'border border-[var(--status-error)]/55 bg-[var(--status-error-bg)] text-[var(--status-error)] hover:opacity-90 disabled:opacity-55',
    ghost:
      'border border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface-raised)] hover:text-[var(--text-primary)] disabled:opacity-50',
  }[variant];

  const sizeClass =
    size === 'sm'
      ? 'min-h-9 px-3 text-[12px]'
      : 'min-h-10 px-4 text-[13px]';

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      title={isDisabled && disabledReason ? disabledReason : title}
      className={`ws-btn inline-flex items-center justify-center gap-2 rounded-lg font-semibold disabled:cursor-not-allowed ${variantClass} ${sizeClass} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        icon
      )}
      <span>{loading && loadingLabel ? loadingLabel : children}</span>
    </button>
  );
}

export function InfoTooltip({
  label,
  content,
  align = 'center',
}: {
  label: string;
  content: string;
  align?: 'center' | 'right' | 'left';
}) {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  const posClass =
    align === 'right'
      ? 'right-0'
      : align === 'left'
        ? 'left-0'
        : 'left-1/2 -translate-x-1/2';

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-describedby={open ? tipId : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
        className="ws-btn inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open && (
        <span
          id={tipId}
          role="tooltip"
          className={`pointer-events-none absolute top-full z-[var(--z-tooltip)] mt-1.5 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-raised)] p-2.5 text-left text-[11px] font-normal leading-relaxed text-[var(--text-primary)] shadow-xl ${posClass}`}
        >
          {content}
        </span>
      )}
    </span>
  );
}

const OP_STATUS_STYLE: Record<OperationStatus, string> = {
  IDLE: 'border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]',
  QUEUED: 'border-[var(--status-warning)]/45 bg-[var(--status-warning-bg)] text-[var(--status-warning)]',
  RUNNING: 'border-[var(--accent-primary)]/55 bg-[var(--accent-subtle)] text-[var(--text-primary)]',
  COMPLETED: 'border-[var(--status-success)]/45 bg-[var(--status-success-bg)] text-[var(--status-success)]',
  FAILED: 'border-[var(--status-error)]/55 bg-[var(--status-error-bg)] text-[var(--status-error)]',
  CANCELLED: 'border-[var(--status-warning)]/45 bg-[var(--status-warning-bg)] text-[var(--status-warning)]',
  REVIEW_REQUIRED: 'border-[var(--status-warning)]/55 bg-[var(--status-warning-bg)] text-[var(--status-warning)]',
};

export function OperationStatusBadge({ status }: { status: OperationStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono-tech text-[11px] font-semibold ${OP_STATUS_STYLE[status]}`}
    >
      {status}
    </span>
  );
}

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`ws-skeleton rounded-lg bg-[var(--bg-surface-raised)] ${className}`}
    />
  );
}

export function OverviewSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading workspace overview" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div className="space-y-2">
          <SkeletonBlock className="h-7 w-72" />
          <SkeletonBlock className="h-4 w-96 max-w-full" />
        </div>
        <div className="flex gap-2">
          <SkeletonBlock className="h-10 w-28" />
          <SkeletonBlock className="h-10 w-40" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <SkeletonBlock key={i} className="h-9" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <SkeletonBlock key={i} className="h-24" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <SkeletonBlock className="h-72 lg:col-span-8" />
        <SkeletonBlock className="h-72 lg:col-span-4" />
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading table rows" className="space-y-2">
      <SkeletonBlock className="h-9 w-full bg-[var(--bg-hover)]" />
      {Array.from({ length: rows }, (_, i) => (
        <SkeletonBlock key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

export function ChartSkeleton({ heightClass = 'h-64' }: { heightClass?: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading chart"
      className={`flex items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4 ${heightClass}`}
    >
      <div className="w-full space-y-3">
        <SkeletonBlock className="h-4 w-48" />
        <SkeletonBlock className="h-36 w-full" />
      </div>
    </div>
  );
}

export interface VirtualColumn<T> {
  key: string;
  label: string;
  sortable?: boolean;
  align?: 'left' | 'right';
  sortValue?: (row: T) => string | number;
  render: (row: T) => ReactNode;
}

export function VirtualizedDataTable<T extends Record<string, unknown>>({
  label,
  rows,
  columns,
  rowKey,
  searchPlaceholder = 'Filter rows...',
  searchFilter,
  emptyTitle = 'No data available yet.',
  emptyDetail,
  emptyActionLabel,
  onEmptyAction,
  selectedKey,
  onSelectRow,
  loading = false,
  rowHeight = 40,
  viewportHeight = 360,
  virtualizeThreshold = 50,
}: {
  label: string;
  rows: T[];
  columns: VirtualColumn<T>[];
  rowKey: (row: T, index: number) => string;
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  emptyTitle?: string;
  emptyDetail?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  selectedKey?: string;
  onSelectRow?: (row: T) => void;
  loading?: boolean;
  rowHeight?: number;
  viewportHeight?: number;
  virtualizeThreshold?: number;
}) {
  const [query, setQuery] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [scrollTop, setScrollTop] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    if (searchFilter) return rows.filter((row) => searchFilter(row, q));
    return rows.filter((row) =>
      columns.some((col) => {
        const raw = col.sortValue ? col.sortValue(row) : row[col.key];
        return String(raw ?? '').toLowerCase().includes(q);
      }),
    );
  }, [rows, query, searchFilter, columns]);

  const sorted = useMemo(() => {
    if (!sortCol) return filtered;
    const col = columns.find((c) => c.key === sortCol);
    if (!col) return filtered;
    const copy = filtered.slice();
    copy.sort((a, b) => {
      const av = col.sortValue ? col.sortValue(a) : a[col.key];
      const bv = col.sortValue ? col.sortValue(b) : b[col.key];
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      const sa = String(av ?? '');
      const sb = String(bv ?? '');
      return sortDir === 'asc' ? sa.localeCompare(sb) : sb.localeCompare(sa);
    });
    return copy;
  }, [filtered, sortCol, sortDir, columns]);

  const shouldVirtualize = sorted.length > virtualizeThreshold;
  const visibleCount = Math.ceil(viewportHeight / rowHeight);
  const startIdx = shouldVirtualize ? Math.max(0, Math.floor(scrollTop / rowHeight) - 6) : 0;
  const endIdx = shouldVirtualize ? Math.min(sorted.length, startIdx + visibleCount + 12) : sorted.length;
  const visibleRows = sorted.slice(startIdx, endIdx);
  const topPad = shouldVirtualize ? startIdx * rowHeight : 0;
  const bottomPad = shouldVirtualize ? Math.max(0, (sorted.length - endIdx) * rowHeight) : 0;

  function toggleSort(key: string) {
    if (sortCol === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(key);
      setSortDir('asc');
    }
  }

  if (loading) {
    return <TableSkeleton rows={6} />;
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas)] p-5 text-center text-[12px]">
        <p className="font-semibold text-[var(--text-primary)]">{emptyTitle}</p>
        {emptyDetail && <p className="mt-1 text-[var(--text-secondary)]">{emptyDetail}</p>}
        {emptyActionLabel && onEmptyAction && (
          <ActionButton variant="secondary" size="sm" onClick={onEmptyAction} className="mt-3">
            {emptyActionLabel}
          </ActionButton>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            aria-label={`Filter ${label}`}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setScrollTop(0);
            }}
            placeholder={searchPlaceholder}
            className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-raised)] pr-3 pl-8 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
        </div>
        <span className="tnum text-[11px] text-[var(--text-muted)]">
          Showing {sorted.length} of {rows.length} rows
          {shouldVirtualize ? ' (virtualized)' : ''}
        </span>
      </div>

      {sorted.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4 text-[12px]">
          <span className="text-[var(--text-secondary)]">No rows match "{query.trim()}".</span>
          <ActionButton variant="secondary" size="sm" onClick={() => setQuery('')}>
            Clear Filter
          </ActionButton>
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label={label}
          onScroll={(e) => {
            if (shouldVirtualize) setScrollTop(e.currentTarget.scrollTop);
          }}
          style={{ maxHeight: `${viewportHeight}px` }}
          className="max-w-full overflow-auto rounded-lg border border-[var(--border-default)]"
        >
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="sticky top-0 z-10 border-b border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]">
              <tr>
                {columns.map((col) => {
                  const isSorted = sortCol === col.key;
                  const ariaSort = col.sortable
                    ? isSorted
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                    : undefined;
                  return (
                    <th
                      key={col.key}
                      scope="col"
                      aria-sort={ariaSort}
                      className={`px-3 py-2 font-medium ${col.align === 'right' ? 'text-right' : ''}`}
                    >
                      {col.sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className="ws-btn inline-flex items-center gap-1 rounded px-1 py-0.5 text-left hover:text-[var(--text-primary)]"
                        >
                          <span>{col.label}</span>
                          {isSorted ? (
                            sortDir === 'asc' ? (
                              <ArrowUp className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
                          )}
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {topPad > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={columns.length} style={{ height: `${topPad}px`, padding: 0 }} />
                </tr>
              )}
              {visibleRows.map((row, localIdx) => {
                const idx = startIdx + localIdx;
                const key = rowKey(row, idx);
                const selected = selectedKey === key;
                return (
                  <tr
                    key={key}
                    onClick={onSelectRow ? () => onSelectRow(row) : undefined}
                    className={`${onSelectRow ? 'cursor-pointer' : ''} ${
                      selected ? 'bg-[var(--accent-subtle)]' : 'hover:bg-[var(--bg-surface-raised)]/70'
                    }`}
                  >
                    {columns.map((col, colIdx) => (
                      <td
                        key={col.key}
                        className={`px-3 py-2 ${col.align === 'right' ? 'text-right' : ''}`}
                      >
                        {colIdx === 0 && onSelectRow ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectRow(row);
                            }}
                            aria-pressed={selected}
                            className="ws-btn text-left font-medium text-[var(--text-primary)] underline-offset-2 hover:text-[var(--focus-ring)] hover:underline"
                          >
                            {col.render(row)}
                          </button>
                        ) : (
                          col.render(row)
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
              {bottomPad > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={columns.length} style={{ height: `${bottomPad}px`, padding: 0 }} />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ExportArtifactPanel({
  title = 'Saved Offline Artifacts',
  paths,
  note,
}: {
  title?: string;
  paths: Array<{ label: string; path: string }>;
  note?: string;
}) {
  const { pushToast } = useToast();
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [opening, setOpening] = useState(false);
  const desktop = isTauriRuntime();

  if (paths.length === 0) return null;

  async function handleCopy(path: string, idx: number) {
    try {
      await navigator.clipboard?.writeText(path);
      setCopiedIdx(idx);
      pushToast({ tone: 'info', title: 'Path copied', detail: path });
      window.setTimeout(() => setCopiedIdx(null), 1800);
    } catch {
      pushToast({ tone: 'warning', title: 'Copy unavailable', detail: path });
    }
  }

  async function handleOpenFolder(targetPath: string) {
    if (!desktop || opening) return;
    setOpening(true);
    try {
      await openLocalFolder(targetPath);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Cannot open output folder',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setOpening(false);
    }
  }

  return (
    <div className="rounded-xl border border-[var(--status-success)]/35 bg-[var(--bg-canvas)] p-3.5 text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-[var(--text-primary)]">{title}</p>
        {desktop && (
          <ActionButton
            variant="secondary"
            size="sm"
            loading={opening}
            loadingLabel="Opening..."
            icon={<FolderOpen className="h-3.5 w-3.5 text-[var(--status-success)]" aria-hidden="true" />}
            onClick={() => { void handleOpenFolder(paths[0].path); }}
          >
            Open Folder
          </ActionButton>
        )}
      </div>
      {note && <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{note}</p>}
      <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {paths.map((item, idx) => (
          <div
            key={`${item.label}-${item.path}`}
            className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2"
          >
            <div className="min-w-0">
              <span className="block text-[11px] text-[var(--text-muted)]">{item.label}</span>
              <span className="font-mono-tech block truncate text-[11px] text-[var(--status-success)]" title={item.path}>
                {item.path}
              </span>
            </div>
            <button
              type="button"
              aria-label={`Copy ${item.label} path`}
              onClick={() => { void handleCopy(item.path, idx); }}
              className="ws-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-raised)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              {copiedIdx === idx ? (
                <Check className="h-3.5 w-3.5 text-[var(--status-success)]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
