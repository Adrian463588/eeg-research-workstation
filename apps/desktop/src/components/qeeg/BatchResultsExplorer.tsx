import { useMemo, useState } from 'react';
import { CheckCircle2, Download, Eye, Filter, RefreshCw, Search, Sparkles, XCircle } from 'lucide-react';
import { ACTION_CLS, PRIMARY_CLS, type Result } from './qeegTypes';

export interface BatchItemSummary {
  item: number;
  label: string;
  status: string;
  issue: string | null;
  spatial_mode?: string;
  channels_count?: number;
}

export interface BatchResultsExplorerProps {
  result: Result;
  activeItem: number | null;
  busy: boolean;
  onSelectPreview: (item: number) => void;
  onOpenExportModal: (scope: 'all' | 'selected') => void;
  selectedItems: number[];
  onToggleSelectItem: (item: number) => void;
  onToggleSelectAll: () => void;
  onRetryItem?: (item: number) => void;
  onInterpretBatch?: () => void;
}

export function BatchResultsExplorer({
  result,
  activeItem,
  busy,
  onSelectPreview,
  onOpenExportModal,
  selectedItems,
  onToggleSelectItem,
  onToggleSelectAll,
  onRetryItem,
  onInterpretBatch,
}: BatchResultsExplorerProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'MAPPED' | 'FAILED' | 'OTHER'>('all');

  const items = result.items as BatchItemSummary[];

  // Counters
  const totalCount = items.length;
  const mappedCount = items.filter((i) => i.status === 'MAPPED').length;
  const failedCount = items.filter((i) => i.status === 'FAILED').length;
  const otherCount = totalCount - mappedCount - failedCount;

  // Filtered rows
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (statusFilter === 'MAPPED' && item.status !== 'MAPPED') return false;
      if (statusFilter === 'FAILED' && item.status !== 'FAILED') return false;
      if (statusFilter === 'OTHER' && (item.status === 'MAPPED' || item.status === 'FAILED')) return false;

      if (search.trim()) {
        const query = search.toLowerCase();
        const matchesLabel = item.label.toLowerCase().includes(query);
        const matchesIssue = item.issue ? item.issue.toLowerCase().includes(query) : false;
        if (!matchesLabel && !matchesIssue) return false;
      }
      return true;
    });
  }, [items, search, statusFilter]);

  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every((i) => selectedItems.includes(i.item));

  return (
    <section
      aria-label="Batch QEEG Results Explorer"
      className="rounded-xl border border-[#30333C] bg-[#17191E] p-4 text-[#F5F5F6]"
    >
      {/* Header and Summary Counters */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#30333C] pb-3">
        <div>
          <h2 className="text-base font-semibold">Batch QEEG Results Explorer</h2>
          <p className="text-xs text-[#A5A8B1]">
            Multi-participant spectral power maps, regional metrics, and research deliverables.
          </p>
        </div>

        {/* Export action buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {selectedItems.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onOpenExportModal('selected')}
              className={ACTION_CLS + ' !min-h-8 !py-1 text-xs flex items-center gap-1.5'}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export Selected ({selectedItems.length})</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy || mappedCount === 0}
            onClick={() => onOpenExportModal('all')}
            className={PRIMARY_CLS + ' !min-h-8 !py-1 text-xs flex items-center gap-1.5'}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export All ({mappedCount} Mapped)</span>
          </button>
          {onInterpretBatch && mappedCount > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={onInterpretBatch}
              className={ACTION_CLS + ' !min-h-8 !py-1 text-xs flex items-center gap-1.5'}
            >
              <Sparkles className="h-3.5 w-3.5 text-[#E5484D]" aria-hidden="true" />
              <span>Interpret Batch Results</span>
            </button>
          )}
        </div>
      </div>

      {/* Metric Counters Strip */}
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-[#30333C] bg-[#111216] p-2.5 text-center">
          <dt className="text-[11px] font-medium text-[#A5A8B1]">Total Processed</dt>
          <dd className="text-lg font-bold text-[#F5F5F6]">{totalCount}</dd>
        </div>
        <div className="rounded-lg border border-[#45B692]/30 bg-[#45B692]/10 p-2.5 text-center">
          <dt className="text-[11px] font-medium text-[#45B692]">Maps Generated</dt>
          <dd className="text-lg font-bold text-[#45B692]">{mappedCount}</dd>
        </div>
        <div className="rounded-lg border border-[#E0AF5A]/30 bg-[#E0AF5A]/10 p-2.5 text-center">
          <dt className="text-[11px] font-medium text-[#E0AF5A]">Needs Review</dt>
          <dd className="text-lg font-bold text-[#E0AF5A]">{otherCount}</dd>
        </div>
        <div className="rounded-lg border border-[#E5484D]/30 bg-[#E5484D]/10 p-2.5 text-center">
          <dt className="text-[11px] font-medium text-[#E5484D]">Failed / Skipped</dt>
          <dd className="text-lg font-bold text-[#E5484D]">{failedCount}</dd>
        </div>
      </dl>

      {/* Toolbar: Search & Filter */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-1 items-center gap-2 min-w-[200px]">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#717684]" />
            <input
              type="search"
              aria-label="Search batch results"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search participant, session, recording..."
              className="min-h-9 w-full rounded-lg border border-[#434754] bg-[#111216] pl-8 pr-3 text-xs text-[#F5F5F6] focus-visible:outline-[#F25F63]"
            />
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <Filter className="h-3.5 w-3.5 text-[#A5A8B1]" />
            <select
              aria-label="Filter participants by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="min-h-9 rounded-lg border border-[#434754] bg-[#111216] px-2.5 text-xs text-[#F5F5F6]"
            >
              <option value="all">All Statuses ({totalCount})</option>
              <option value="MAPPED">Mapped Only ({mappedCount})</option>
              <option value="OTHER">Needs Review ({otherCount})</option>
              <option value="FAILED">Failed Only ({failedCount})</option>
            </select>
          </div>
        </div>

        {/* Bulk select toggle */}
        <button
          type="button"
          onClick={onToggleSelectAll}
          className="text-xs text-[#A5A8B1] hover:text-[#F5F5F6] underline"
        >
          {allFilteredSelected ? 'Deselect All' : 'Select All Filtered'}
        </button>
      </div>

      {/* Participants Table */}
      <div className="mt-3 max-h-[360px] overflow-y-auto rounded-lg border border-[#30333C] bg-[#111216]">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="sticky top-0 bg-[#202229] text-[#A5A8B1] border-b border-[#30333C]">
            <tr>
              <th className="py-2.5 pl-3 pr-1 w-8">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={onToggleSelectAll}
                  aria-label="Select all visible participants"
                  className="accent-[#E5484D]"
                />
              </th>
              <th className="py-2.5 px-3">Participant & Session</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3">Details / Issue</th>
              <th className="py-2.5 pr-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#30333C]">
            {filteredItems.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-[#717684]">
                  No participants matched current filter criteria.
                </td>
              </tr>
            ) : (
              filteredItems.map((item) => {
                const isSelected = selectedItems.includes(item.item);
                const isActive = activeItem === item.item;

                return (
                  <tr
                    key={item.item}
                    className={`hover:bg-[#1E2027] transition-colors ${
                      isActive ? 'bg-[#2A2325] border-l-2 border-l-[#E5484D]' : ''
                    }`}
                  >
                    <td className="py-2 pl-3 pr-1">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelectItem(item.item)}
                        aria-label={`Select ${item.label}`}
                        className="accent-[#E5484D]"
                      />
                    </td>
                    <td className="py-2 px-3 font-medium">
                      <span>{item.label}</span>
                    </td>
                    <td className="py-2 px-3">
                      {item.status === 'MAPPED' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#45B692]/15 px-2 py-0.5 text-[11px] font-medium text-[#45B692]">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>MAPPED</span>
                        </span>
                      ) : item.status === 'FAILED' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E5484D]/15 px-2 py-0.5 text-[11px] font-medium text-[#E5484D]">
                          <XCircle className="h-3 w-3" />
                          <span>FAILED</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E0AF5A]/15 px-2 py-0.5 text-[11px] font-medium text-[#E0AF5A]">
                          <span>{item.status}</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-[#A5A8B1] max-w-xs truncate" title={item.issue || undefined}>
                      {item.status === 'MAPPED' ? 'Topomaps & power tables ready' : item.issue || '—'}
                    </td>
                    <td className="py-2 pr-3 text-right">
                      {item.status !== 'FAILED' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onSelectPreview(item.item)}
                          className={`min-h-7 rounded px-2.5 py-1 text-xs font-medium ${
                            isActive
                              ? 'bg-[#E5484D] text-white'
                              : 'border border-[#434754] bg-[#202229] text-[#F5F5F6] hover:bg-[#272A34]'
                          }`}
                        >
                          <span className="flex items-center gap-1">
                            <Eye className="h-3 w-3" />
                            <span>{isActive ? 'Viewing' : 'View Maps'}</span>
                          </span>
                        </button>
                      ) : onRetryItem ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onRetryItem(item.item)}
                          className="min-h-7 rounded border border-[#434754] bg-[#202229] px-2.5 py-1 text-xs text-[#F5F5F6] hover:bg-[#272A34]"
                        >
                          <span className="flex items-center gap-1">
                            <RefreshCw className="h-3 w-3" />
                            <span>Retry</span>
                          </span>
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
