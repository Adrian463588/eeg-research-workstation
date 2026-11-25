import { useState } from 'react';
import { Archive, Download, FileSpreadsheet, FileText, X } from 'lucide-react';
import { ACTION_CLS, PRIMARY_CLS } from './qeegTypes';

export interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  runId: string;
  totalItems: number;
  selectedCount: number;
  defaultScope?: 'all' | 'selected';
  onExport: (options: {
    formats: string[];
    asZip: boolean;
    exportDir?: string;
    scope: 'all' | 'selected';
    studyName: string;
  }) => Promise<void>;
  busy: boolean;
}

export function ExportModal({
  open,
  onClose,
  runId: _runId,
  totalItems,
  selectedCount,
  defaultScope = 'all',
  onExport,
  busy,
}: ExportModalProps) {
  const [formats, setFormats] = useState<string[]>(['png', 'pdf', 'csv', 'parquet']);
  const [asZip, setAsZip] = useState(true);
  const [scope, setScope] = useState<'all' | 'selected'>(defaultScope);
  const [studyName, setStudyName] = useState('QEEG_Study');

  if (!open) return null;

  const toggleFormat = (fmt: string) => {
    setFormats((prev) => (prev.includes(fmt) ? prev.filter((f) => f !== fmt) : [...prev, fmt]));
  };

  const handleExport = async () => {
    await onExport({
      formats,
      asZip,
      scope,
      studyName: studyName.trim() || 'QEEG_Study',
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-xl rounded-xl border border-[#30333C] bg-[#17191E] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#30333C] pb-3">
          <div className="flex items-center gap-2">
            <Download className="h-5 w-5 text-[#E5484D]" aria-hidden="true" />
            <h2 id="export-modal-title" className="text-base font-semibold text-[#F5F5F6]">
              Bulk Export QEEG Research Deliverables
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close dialog"
            className="rounded p-1 text-[#A5A8B1] hover:text-[#F5F5F6] focus-visible:outline-[#F25F63]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-sm">
          {/* Scope selection */}
          <div>
            <label className="block text-xs font-medium text-[#A5A8B1]">Export Scope</label>
            <div className="mt-1 flex gap-3">
              <label className="flex items-center gap-2 cursor-pointer text-xs">
                <input
                  type="radio"
                  name="export-scope"
                  checked={scope === 'all'}
                  onChange={() => setScope('all')}
                  className="accent-[#E5484D]"
                />
                <span>All Completed Recordings ({totalItems})</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-xs">
                <input
                  type="radio"
                  name="export-scope"
                  checked={scope === 'selected'}
                  onChange={() => setScope('selected')}
                  disabled={selectedCount === 0}
                  className="accent-[#E5484D]"
                />
                <span className={selectedCount === 0 ? 'text-[#717684]' : ''}>
                  Selected Recordings ({selectedCount})
                </span>
              </label>
            </div>
          </div>

          {/* Formats */}
          <div>
            <label className="block text-xs font-medium text-[#A5A8B1]">File Formats to Include</label>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {[
                { id: 'png', label: 'PNG Figures', icon: <FileText className="h-3.5 w-3.5 text-[#7DC8F0]" /> },
                { id: 'svg', label: 'SVG Vectors', icon: <FileText className="h-3.5 w-3.5 text-[#E0AF5A]" /> },
                { id: 'pdf', label: 'PDF Reports', icon: <FileText className="h-3.5 w-3.5 text-[#E5484D]" /> },
                { id: 'csv', label: 'CSV Tables', icon: <FileSpreadsheet className="h-3.5 w-3.5 text-[#45B692]" /> },
                { id: 'parquet', label: 'Parquet Tensors', icon: <FileSpreadsheet className="h-3.5 w-3.5 text-[#45B692]" /> },
                { id: 'json', label: 'JSON Manifests', icon: <FileText className="h-3.5 w-3.5 text-[#A5A8B1]" /> },
              ].map((fmt) => (
                <label
                  key={fmt.id}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                    formats.includes(fmt.id)
                      ? 'border-[#E5484D]/60 bg-[#E5484D]/10 text-[#F5F5F6]'
                      : 'border-[#30333C] bg-[#111216] text-[#A5A8B1]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={formats.includes(fmt.id)}
                    onChange={() => toggleFormat(fmt.id)}
                    className="accent-[#E5484D]"
                  />
                  {fmt.icon}
                  <span>{fmt.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Study name */}
          <div>
            <label htmlFor="export-study-name" className="block text-xs font-medium text-[#A5A8B1]">
              Study / Project Name
            </label>
            <input
              id="export-study-name"
              type="text"
              value={studyName}
              onChange={(e) => setStudyName(e.target.value)}
              placeholder="e.g. POST_KONTROL"
              className="mt-1 min-h-10 w-full rounded-lg border border-[#434754] bg-[#111216] px-3 py-1.5 text-xs text-[#F5F5F6] focus-visible:outline-[#F25F63]"
            />
          </div>

          {/* Deliverables options */}
          <div className="space-y-2 rounded-lg border border-[#30333C] bg-[#111216] p-3 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={asZip}
                onChange={(e) => setAsZip(e.target.checked)}
                className="accent-[#E5484D]"
              />
              <Archive className="h-4 w-4 text-[#E0AF5A]" aria-hidden="true" />
              <span>Package complete output directory as a single ZIP research archive</span>
            </label>
            <p className="text-[#717684] pl-6 text-[11px]">
              Generates a BIDS-inspired folder hierarchy: participants, cohort grand averages, summary tables, and multi-page PDF.
            </p>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2 border-t border-[#30333C] pt-3">
          <button type="button" onClick={onClose} disabled={busy} className={ACTION_CLS + ' text-xs'}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={busy || formats.length === 0}
            className={PRIMARY_CLS + ' text-xs flex items-center gap-1.5'}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? 'Exporting Deliverables…' : 'Start Bulk Export'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
