import { useEffect, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, FolderOpen, Lock } from 'lucide-react';
import { CHANNEL_PALETTE } from '../data/fixtures';
import { ConfirmationDialog } from '../components/WorkstationModals';
import { EmptyState, MetricCard, PanelCard, QCNotice, SessionHeader, SignalWaveformSvg } from '../components/WorkstationPrimitives';
import {
  extractA1Rar,
  generateSampleFile,
  importRecording,
  isTauriRuntime,
  pickEegFile,
  probeFile,
  readSignalWindow,
} from '../lib/ipc';
import type {
  ChannelState,
  CsvMappingDraft,
  EventMarkerItem,
  PreprocessingOutcome,
  ProbeResult,
  RarExtractResult,
  RecordingListRow,
  RecordingSession,
  RouteId,
  WaveformWindowPayload,
} from '../types/eeg';

function eventColorFor(desc: string): string {
  const lower = desc.toLowerCase();
  if (lower.includes('task') || lower.includes('stress')) return '#E5484D';
  if (lower.includes('blink')) return '#E0AF5A';
  if (lower.includes('recover')) return '#7DC8F0';
  return '#45B692';
}

function fileNameFromPath(path: string) {
  return path.split(/[\\/]/).pop() || path;
}

export function buildSessionFromBackendPayload(raw: Record<string, unknown>, readOnlyLocked = true): RecordingSession {
  const rawSummary = (raw.summary as Record<string, unknown> | undefined) ?? raw;
  const recId = String(rawSummary.recording_id ?? raw.recording_id ?? '');
  const rawChannels = (raw.channels as Array<Record<string, unknown>> | undefined) ?? [];
  const rawEvents = (raw.events as Array<Record<string, unknown>> | undefined) ?? [];
  const latestRun = raw.latest_run as Record<string, unknown> | null | undefined;
  const latestFeat = raw.latest_feature as Record<string, unknown> | null | undefined;

  const rawPath = String(rawSummary.raw_rel_path ?? raw.raw_copy_path ?? recId);
  const fileName = fileNameFromPath(rawPath);

  const channels: ChannelState[] = rawChannels.map((c, idx) => ({
    index: Number(c.ch_index ?? c.index ?? idx),
    name: String(c.name ?? `CH${idx + 1}`),
    type: String(c.ch_type ?? 'unknown').toUpperCase(),
    isBad: Boolean(c.is_bad),
    visible: true,
    color: CHANNEL_PALETTE[idx % CHANNEL_PALETTE.length],
  }));

  const events: EventMarkerItem[] = rawEvents.map((ev, idx) => {
    const desc = String(ev.description ?? ev.code ?? 'Event');
    return {
      id: String(ev.id ?? `ev-${idx}`),
      onsetS: Number(ev.onset_s ?? 0),
      durationS: Number(ev.duration_s ?? 1),
      label: desc,
      color: eventColorFor(desc),
    };
  });

  return {
    recordingId: recId,
    fileName,
    participantId: String(rawSummary.participant_id ?? raw.participant_id ?? 'sub-001'),
    consentRef: String(rawSummary.consent_ref ?? raw.consent_ref ?? ''),
    protocolName: String(rawSummary.protocol_name ?? raw.protocol_name ?? 'EEG Study'),
    format: String(rawSummary.format ?? raw.format ?? 'edf'),
    sha256: String(rawSummary.sha256 ?? raw.sha256 ?? ''),
    canonicalRawPath: String(raw.canonical_raw_path ?? ''),
    sfreqHz: Number(rawSummary.sfreq_hz ?? raw.sfreq_hz ?? 256),
    durationS: Number(rawSummary.duration_s ?? raw.duration_s ?? 0),
    flaggedIntervalsCount: events.length,
    flaggedDurationS: Math.round(events.reduce((acc, e) => acc + e.durationS, 0) * 10) / 10,
    qcReviewed: Boolean(latestRun),
    readOnlyLocked,
    channels,
    events,
    processingRunId: latestRun ? String(latestRun.id) : undefined,
    epochsFifPath: latestRun ? String(latestRun.output_path) : undefined,
    preprocessingOutcome: (raw.preprocessing as PreprocessingOutcome | null | undefined) ?? undefined,
    parquetPath: latestFeat && latestRun && latestFeat.processing_run_id === latestRun.id
      ? String(latestFeat.parquet_path) : undefined,
  };
}

export function ImportScreen(props: {
  session: RecordingSession | null;
  onImportComplete: (rec: RecordingSession) => void;
  onNavigate: (route: RouteId) => void;
}) {
  const [sourcePath, setSourcePath] = useState('');
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [readOnlyCopy, setReadOnlyCopy] = useState(true);
  const [confirmUnlockOpen, setConfirmUnlockOpen] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [rarExtract, setRarExtract] = useState<RarExtractResult | null>(null);
  const [folderFiles, setFolderFiles] = useState<ProbeResult['recording_files']>([]);

  const [csvDraft, setCsvDraft] = useState<CsvMappingDraft>({
    sourcePath: '',
    fileName: '',
    detectedColumns: [],
    timeColumn: 'time_s',
    channelColumns: [],
    unit: 'uV',
    sfreqHz: '256',
    headerRows: '1',
    participantId: 'sub-001',
    consentRef: '',
  });

  async function inspectLocalPath(targetPath: string, keepFileList = false) {
    const cleaned = targetPath.trim().replace(/^(["'])(.*)\1$/, '$2').trim();
    if (!cleaned) return;
    setSourcePath(cleaned);
    setProbe(null);
    setShowPreview(false);
    setImportError('');
    if (!keepFileList) {
      setRarExtract(null);
      setFolderFiles([]);
    }
    setProbing(true);
    try {
      if (cleaned.toLowerCase().endsWith('.rar')) {
        const extracted = await extractA1Rar(cleaned);
        setRarExtract(extracted);
        if (extracted.extracted_files.length === 0) {
          throw new Error('Archive extracted but no .EDF/.BDF files were found.');
        }
        return;
      }
      const res = await probeFile(cleaned);
      if (res.recording_files?.length) {
        setFolderFiles(res.recording_files);
        return;
      }
      setProbe(res);
      const fname = cleaned.split(/[\\/]/).pop() ?? cleaned;
      if (res.requires_mapping && res.columns) {
        const timeGuess = res.columns.find((c) => /time|timestamp|sample/i.test(c)) ?? res.columns[0] ?? 'time_s';
        const chGuess = res.columns.filter((c) => c !== timeGuess && !/trigger|marker|label/i.test(c));
        setCsvDraft((prev) => ({
          ...prev,
          sourcePath: cleaned,
          fileName: fname,
          detectedColumns: res.columns ?? [],
          timeColumn: timeGuess,
          channelColumns: chGuess,
        }));
      }
    } catch (err) {
      setProbe(null);
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setProbing(false);
    }
  }

  async function handleBrowseNative() {
    if (!isTauriRuntime()) {
      setImportError('Tauri desktop runtime is required to browse and ingest local OS files.');
      return;
    }
    try {
      const picked = await pickEegFile();
      if (picked) {
        setSourcePath(picked);
        await inspectLocalPath(picked);
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleGenerateDemoSample(kind: 'edf' | 'csv' | 'unknown_dat') {
    setImportError('');
    try {
      const res = await generateSampleFile(kind);
      setSourcePath(res.path);
      await inspectLocalPath(res.path);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  }

  const isTabular = Boolean(probe?.requires_mapping);
  const csvValid =
    !isTabular ||
    (csvDraft.channelColumns.length > 0 &&
      csvDraft.unit !== '' &&
      Number(csvDraft.sfreqHz) > 0 &&
      Number.isFinite(Number(csvDraft.sfreqHz)));
  const isBlocked = !probe?.supported || !csvValid || probing || importing;

  const probeError =
    probe && !probe.supported
      ? {
          title: `${probe.error_code ?? 'UNSUPPORTED_FORMAT'} (${probe.format})`,
          detail: `${probe.message ?? 'File rejected.'} ${probe.remediation ?? ''}`.trim(),
        }
      : probe && isTabular && !csvValid
        ? {
            title: 'Missing CSV/Tabular time-series mapping',
            detail: 'Sampling rate (Hz > 0), amplitude unit, and >= 1 EEG channel column are required before import.',
          }
        : null;

  async function handleValidateAndImport() {
    if (isBlocked) return;
    setImportError('');
    setImporting(true);
    try {
      const mapping = isTabular
        ? JSON.stringify({
            time_column: csvDraft.timeColumn,
            channel_columns: csvDraft.channelColumns,
            unit: csvDraft.unit,
            sfreq_hz: Number(csvDraft.sfreqHz),
            header_rows: Number(csvDraft.headerRows) || 1,
          })
        : undefined;

      const payload = await importRecording({
        sourcePath: sourcePath.trim(),
        participantId: csvDraft.participantId.trim() || 'sub-001',
        consentRef: csvDraft.consentRef.trim(),
        mappingJson: mapping,
      });

      const session = buildSessionFromBackendPayload(payload, readOnlyCopy);
      props.onImportComplete(session);
      props.onNavigate('overview');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  }

  const candidateName = sourcePath.trim() ? sourcePath.trim().split(/[\\/]/).pop() : 'None selected';
  const previewRows = probe?.preview_rows ?? [];
  const previewCols = probe?.columns ?? [];
  const recordingFiles = rarExtract?.extracted_files ?? folderFiles ?? [];

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Import EEG Recording"
        subtitle="Ingest native EDF/BDF/BrainVision/EEGLAB/FIF files or convert tabular CSV/Excel rows into canonical SI-Volt time series."
        statusBadge={
          probeError || importError
            ? { label: 'Validation Blocked', tone: 'error' }
            : probe?.supported
              ? { label: 'Probe Verified · Ready to Import', tone: 'success' }
              : { label: 'Immutable Raw Policy ON', tone: 'neutral' }
        }
        secondaryActions={[
          { label: 'Generate Synthetic Sample (.edf)', onClick: () => { void handleGenerateDemoSample('edf'); }, disabled: importing || probing },
          { label: 'Generate Synthetic Sample (.csv)', onClick: () => { void handleGenerateDemoSample('csv'); }, disabled: importing || probing },
          { label: 'Test Unknown .dat Binary', onClick: () => { void handleGenerateDemoSample('unknown_dat'); }, disabled: importing || probing },
        ]}
        primaryAction={{
          label: importing ? 'Importing...' : 'Validate & Import',
          onClick: () => { void handleValidateAndImport(); },
          disabled: isBlocked,
        }}
      />

      <ConfirmationDialog
        open={confirmUnlockOpen}
        title="Raw Read-Only Protection Safeguard (INV-01)"
        description="Unchecking read-only protection weakens immutability checks on source EEG files. Recommended to keep read-only copy ON."
        confirmLabel="Disable Read-Only"
        onCancel={() => setConfirmUnlockOpen(false)}
        onConfirm={() => {
          setReadOnlyCopy(false);
          setConfirmUnlockOpen(false);
        }}
      />

      {importError && <QCNotice tone="error" title="Import Failed" detail={importError} />}
      {probeError && <QCNotice tone="error" title={probeError.title} detail={probeError.detail} />}
      {probe?.parser_warnings?.map((warning) => (
        <QCNotice
          key={warning}
          tone="warning"
          title="Recording Header Notice"
          detail={warning}
        />
      ))}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <PanelCard
            title="Raw File Staging & Checksum Verification"
            subtitle="Files are probed locally without modification; validated copies are locked in data/raw/ read-only."
          >
            <div className="flex flex-col gap-3 rounded-xl border border-dashed border-[#434754] bg-[#0B0C0F] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-[#F5F5F6]">
                  Local EEG File or Folder
                </span>
                <button
                  type="button"
                  onClick={() => { void handleBrowseNative(); }}
                  disabled={probing || importing}
                  className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-[#434754] bg-[#202229] px-3 text-[12px] font-medium text-[#F5F5F6] hover:bg-[#272A34] disabled:opacity-50"
                >
                  <FolderOpen className="h-4 w-4 text-[#E5484D]" aria-hidden="true" />
                  Browse Native File...
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  aria-label="Local EEG file path"
                  placeholder="Select a file or paste a file or folder path..."
                  value={sourcePath}
                  disabled={importing || probing}
                  onChange={(e) => {
                    setSourcePath(e.target.value);
                    setProbe(null);
                    setRarExtract(null);
                    setFolderFiles([]);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void inspectLocalPath(sourcePath);
                  }}
                  className="font-mono-tech h-10 flex-1 rounded-lg border border-[#30333C] bg-[#17191E] px-3 text-[12px] text-[#F5F5F6]"
                />
                <button
                  type="button"
                  onClick={() => { void inspectLocalPath(sourcePath); }}
                  disabled={!sourcePath.trim() || probing || importing}
                  className="min-h-10 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[12px] font-medium text-[#F5F5F6] hover:bg-[#272A34] disabled:opacity-50"
                >
                  {probing ? 'Probing...' : 'Probe'}
                </button>
              </div>
            </div>

            {recordingFiles.length > 0 && (
              <div className="mt-3 rounded-lg border border-[#30333C] bg-[#202229] p-3 text-[12px]">
                <p className="font-medium text-[#F5F5F6]">
                  Select a recording to probe
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {recordingFiles.map((item) => (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => { void inspectLocalPath(item.path, true); }}
                      disabled={probing || importing}
                      className={`min-h-11 rounded-lg border px-2.5 font-mono-tech text-[11px] ${
                        sourcePath === item.path
                          ? 'border-[#E5484D] bg-[#302024] text-[#F5F5F6]'
                          : 'border-[#30333C] bg-[#17191E] text-[#A5A8B1]'
                      }`}
                    >
                      {item.relative_entry} ({item.format.toUpperCase()})
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-[#30333C] bg-[#202229] p-3 text-[12px] sm:grid-cols-2">
              <div>
                <span className="text-[#80848E]">Active Candidate</span>
                <p className="font-mono-tech mt-0.5 truncate text-[#F5F5F6]">{candidateName}</p>
              </div>
              <div>
                <span className="text-[#80848E]">Detected Signature / Metadata</span>
                <p className="font-mono-tech mt-0.5 text-[#F5F5F6]">
                  {!probe
                    ? 'Awaiting file probe'
                    : !probe.supported
                      ? `REJECTED (${probe.error_code ?? probe.format})`
                      : probe.requires_mapping
                        ? `Tabular ${probe.format.toUpperCase()} (${probe.columns?.length ?? 0} cols)`
                        : `${probe.format.toUpperCase()} · ${probe.n_channels ?? '?'} ch · ${probe.sfreq_hz ?? '?'} Hz · ${probe.duration_s ?? '?'} s`}
                </p>
              </div>
              <div className="sm:col-span-2">
                <span className="text-[#80848E]">SHA-256 Digest (Pre-Ingest)</span>
                <p className="font-mono-tech mt-0.5 truncate text-[#A5A8B1]">
                  {probe?.sha256 ?? 'Not computed yet'}
                </p>
              </div>
            </div>

            <label className="mt-3 flex min-h-10 items-center gap-2.5 text-[12px] text-[#A5A8B1]">
              <input
                type="checkbox"
                checked={readOnlyCopy}
                onChange={(e) => {
                  if (!e.target.checked) {
                    setConfirmUnlockOpen(true);
                  } else {
                    setReadOnlyCopy(true);
                  }
                }}
                className="h-4 w-4 accent-[#E5484D]"
              />
              <Lock className="h-3.5 w-3.5 text-[#45B692]" aria-hidden="true" />
              <span>Copy raw source to data/raw/ with read-only permissions (INV-01)</span>
            </label>
          </PanelCard>

          <PanelCard title="Format Capability Registry" subtitle="Clean adapter routing without silent header guessing">
            <div className="grid grid-cols-2 gap-2 text-[12px] sm:grid-cols-3">
              {['EDF / EDF+', 'BDF (BioSemi)', 'BrainVision (.vhdr)', 'EEGLAB (.set)', 'MNE FIF (.fif)', 'Mapped CSV / XLSX'].map((fmt) => (
                <div key={fmt} className="flex items-center gap-2 rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#45B692]" aria-hidden="true" />
                  <span>{fmt}</span>
                </div>
              ))}
            </div>
          </PanelCard>
        </div>

        <div className="lg:col-span-5">
          <PanelCard
            title={isTabular ? 'Metadata & Tabular Mapping' : 'Recording Metadata'}
            subtitle={isTabular ? 'Assign a participant pseudonym, consent reference, and tabular column units.' : 'Assign a participant pseudonym and consent reference.'}
            rightSlot={<FileSpreadsheet className="h-4 w-4 text-[#A5A8B1]" aria-hidden="true" />}
          >
            <div className="space-y-3 text-[12px]">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="csv-part" className="block font-medium text-[#A5A8B1]">
                    Participant Pseudonym
                  </label>
                  <input
                    id="csv-part"
                    value={csvDraft.participantId}
                    onChange={(e) => setCsvDraft((p) => ({ ...p, participantId: e.target.value }))}
                    className="font-mono-tech mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                  />
                </div>
                <div>
                  <label htmlFor="csv-consent" className="block font-medium text-[#A5A8B1]">
                    Consent / IRB Ref
                  </label>
                  <input
                    id="csv-consent"
                    value={csvDraft.consentRef}
                    onChange={(e) => setCsvDraft((p) => ({ ...p, consentRef: e.target.value }))}
                    className="font-mono-tech mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                  />
                </div>
              </div>

              {isTabular && (
                <div className="space-y-3">
                  <div>
                    <label htmlFor="csv-time-col" className="block font-medium text-[#A5A8B1]">
                      Timestamp / Sample Index Column (Tabular)
                    </label>
                    <input
                      id="csv-time-col"
                      value={csvDraft.timeColumn}
                      onChange={(e) => setCsvDraft((p) => ({ ...p, timeColumn: e.target.value }))}
                      className="font-mono-tech mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="csv-sfreq" className="block font-medium text-[#A5A8B1]">
                        Sampling Rate (Hz)
                      </label>
                      <input
                        id="csv-sfreq"
                        type="number"
                        min={1}
                        value={csvDraft.sfreqHz}
                        onChange={(e) => setCsvDraft((p) => ({ ...p, sfreqHz: e.target.value }))}
                        className="tnum mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                      />
                    </div>
                    <div>
                      <label htmlFor="csv-unit" className="block font-medium text-[#A5A8B1]">
                        Amplitude Unit
                      </label>
                      <select
                        id="csv-unit"
                        value={csvDraft.unit}
                        onChange={(e) => setCsvDraft((p) => ({ ...p, unit: e.target.value as CsvMappingDraft['unit'] }))}
                        className="mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                      >
                        <option value="">-- Select Unit --</option>
                        <option value="uV">µV (microvolts)</option>
                        <option value="mV">mV (millivolts)</option>
                        <option value="V">V (volts SI)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="csv-channels" className="block font-medium text-[#A5A8B1]">
                      EEG Channel Columns (comma-separated)
                    </label>
                    <input
                      id="csv-channels"
                      value={csvDraft.channelColumns.join(', ')}
                      onChange={(e) =>
                        setCsvDraft((p) => ({
                          ...p,
                          channelColumns: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                        }))
                      }
                      className="font-mono-tech mt-1 h-10 w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={previewRows.length === 0}
                      onClick={() => setShowPreview((v) => !v)}
                      className="min-h-9 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[12px] font-medium text-[#F5F5F6] hover:bg-[#272A34] disabled:opacity-50"
                    >
                      Preview First 50 Rows ({previewRows.length})
                    </button>
                    <button
                      type="button"
                      disabled={previewCols.length === 0}
                      onClick={() => {
                        const tCol = previewCols.find((c) => /time|sample/i.test(c)) ?? previewCols[0] ?? 'time_s';
                        const chs = previewCols.filter((c) => c !== tCol && !/trigger|marker|label/i.test(c));
                        setCsvDraft((p) => ({ ...p, timeColumn: tCol, channelColumns: chs, unit: 'uV' }));
                      }}
                      className="min-h-9 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[12px] font-medium text-[#A5A8B1] hover:bg-[#272A34] disabled:opacity-50"
                    >
                      Auto-Map CSV Columns
                    </button>
                  </div>

                  {showPreview && previewRows.length > 0 && (
                    <div className="max-h-44 overflow-auto rounded-lg border border-[#30333C] bg-[#0B0C0F] p-2.5 text-[11px]">
                      <p className="mb-1.5 font-semibold text-[#A5A8B1]">Tabular File Preview ({previewRows.length} rows)</p>
                      <table className="font-mono-tech w-full border-collapse text-left text-[#F5F5F6]">
                        <thead>
                          <tr className="border-b border-[#30333C] text-[#80848E]">
                            {previewCols.slice(0, 6).map((c) => (
                              <th key={c} className="px-2 py-1">{c}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {previewRows.slice(0, 15).map((r, rIdx) => (
                            <tr key={rIdx} className="border-b border-[#1C1F26]">
                              {previewCols.slice(0, 6).map((c) => (
                                <td key={c} className="px-2 py-1">{String(r[c] ?? '')}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          </PanelCard>
        </div>
      </div>
    </div>
  );
}

export function OverviewScreen(props: {
  session: RecordingSession | null;
  recordingsList: RecordingListRow[];
  openingRecording: boolean;
  recordingError: string;
  onSelectRecording: (recordingId: string) => void;
  onClearSession: () => void;
  onNavigate: (route: RouteId) => void;
}) {
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [previewWindow, setPreviewWindow] = useState<WaveformWindowPayload | null>(null);
  const [previewError, setPreviewError] = useState('');

  useEffect(() => {
    let active = true;
    const canon = props.session?.canonicalRawPath;
    if (!canon || !isTauriRuntime()) {
      setPreviewWindow(null);
      return;
    }
    setPreviewError('');
    readSignalWindow({
      fifPath: canon,
      startS: 0,
      durationS: Math.min(10, Math.max(1, props.session?.durationS || 10)),
      montage: 'As recorded',
      badChannels: props.session?.channels.filter((c) => c.isBad).map((c) => c.name) ?? [],
    })
      .then((res) => {
        if (active) setPreviewWindow(res);
      })
      .catch((err) => {
        if (active) setPreviewError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [props.session?.recordingId, props.session?.canonicalRawPath, props.session?.durationS]);

  if (!props.session) {
    return (
      <div className="space-y-4">
        {props.recordingError && <QCNotice tone="error" title="Cannot Open Recording" detail={props.recordingError} />}
        {props.recordingsList.length > 0 && (
          <PanelCard title="Saved SQLite Recordings" subtitle="Reopen an existing offline workspace recording">
            <div className="flex flex-wrap gap-2">
              {props.recordingsList.map((r) => (
                <button
                  key={r.recording_id}
                  type="button"
                  disabled={props.openingRecording}
                  onClick={() => props.onSelectRecording(r.recording_id)}
                  className="min-h-9 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[12px] text-[#F5F5F6] hover:border-[#E5484D]"
                >
                  {fileNameFromPath(r.raw_rel_path)} · {r.participant_id}
                </button>
              ))}
            </div>
          </PanelCard>
        )}
        <EmptyState onGoImport={() => props.onNavigate('import')} />
      </div>
    );
  }

  const eegChannels = props.session.channels.filter((c) => c.type === 'EEG');
  const unflaggedCount = eegChannels.filter((c) => !c.isBad).length;
  const wholeSeconds = Math.round(props.session.durationS);
  const durationMins = Math.floor(wholeSeconds / 60);
  const durationRem = wholeSeconds % 60;

  const stageReady = [
    Boolean(props.session),
    Boolean(previewWindow),
    Boolean(props.session.epochsFifPath),
    Boolean(props.session.parquetPath),
  ];
  const stageLabels = [
    '1. Raw Ingested',
    '2. Signal Read',
    '3. Epochs Saved',
    '4. EDA Features',
  ];

  return (
    <div className="space-y-4">
      <SessionHeader
        title={`Session Overview · ${props.session.fileName}`}
        subtitle={`Participant ${props.session.participantId} · ${props.session.protocolName} · SHA-256 ${props.session.sha256.slice(0, 12)}...`}
        statusBadge={{
          label: props.session.epochsFifPath ? 'Cleaned Epochs Persisted' : 'Raw Imported',
          tone: props.session.epochsFifPath ? 'success' : 'neutral',
        }}
        secondaryActions={[
          { label: 'Clear Session', onClick: () => setConfirmClearOpen(true) },
          { label: 'Switch File', onClick: () => props.onNavigate('import') },
        ]}
        primaryAction={{
          label: 'Open Signal Explorer',
          onClick: () => props.onNavigate('explorer'),
        }}
      />

      {props.recordingsList.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 text-[12px]">
          <label htmlFor="saved-recording" className="text-[#A5A8B1]">Saved recordings ({props.recordingsList.length})</label>
          <select
            id="saved-recording"
            aria-label="Switch saved recording"
            value={props.session.recordingId}
            onChange={(e) => props.onSelectRecording(e.target.value)}
            disabled={props.openingRecording}
            className="min-h-11 max-w-full rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[#F5F5F6]"
          >
            {props.recordingsList.map((r) => (
              <option key={r.recording_id} value={r.recording_id}>
                {fileNameFromPath(r.raw_rel_path)} · {r.participant_id} · {r.duration_s.toFixed(1)} s
              </option>
            ))}
          </select>
          {props.openingRecording && <span role="status">Opening selected recording…</span>}
        </div>
      )}

      <ConfirmationDialog
        open={confirmClearOpen}
        title="Clear active session?"
        description="Clearing the loaded view resets workspace navigation to Empty State without deleting saved SQLite records or data/raw files."
        confirmLabel="Confirm Clear"
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          setConfirmClearOpen(false);
          props.onClearSession();
        }}
      />

      {previewError && <QCNotice tone="error" title="Signal Preview Error" detail={previewError} />}
      {props.recordingError && <QCNotice tone="error" title="Cannot Open Recording" detail={props.recordingError} />}

      <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#30333C] bg-[#17191E] p-3 text-[11px] md:grid-cols-4">
        {stageLabels.map((step, idx) => (
          <div
            key={step}
            className={`rounded-lg border px-2.5 py-2 font-medium ${
              stageReady[idx]
                ? 'border-[#45B692]/35 bg-[#182B26] text-[#45B692]'
                : 'border-[#30333C] bg-[#202229] text-[#A5A8B1]'
            }`}
          >
            {step}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Recording length"
          value={`${durationMins}m ${durationRem.toString().padStart(2, '0')}s`}
          sublabel={`${props.session.durationS.toFixed(1)} s continuous`}
        />
        <MetricCard
          label="Sampling rate"
          value={`${props.session.sfreqHz}`}
          unit="Hz"
          sublabel={`Nyquist ${(props.session.sfreqHz / 2).toFixed(1)} Hz`}
        />
        <MetricCard
          label="EEG channels"
          value={`${unflaggedCount} / ${eegChannels.length}`}
          unit="unflagged"
          sublabel="Recorded channel labels"
          accent="success"
        />
        <MetricCard
          label="Events Logged"
          value={`${props.session.events.length}`}
          sublabel="SQLite protocol markers"
          accent={props.session.events.length > 0 ? 'default' : 'warning'}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <PanelCard
            title="Multichannel EEG Preview (µV)"
            subtitle="Recorded signal · Min–max envelope"
            rightSlot={
              <button
                type="button"
                onClick={() => props.onNavigate('explorer')}
                className="min-h-8 rounded-lg border border-[#30333C] bg-[#202229] px-3 text-[12px] text-[#F5F5F6] hover:bg-[#272A34]"
              >
                Inspect Full Signal →
              </button>
            }
          >
            <SignalWaveformSvg
              channels={props.session.channels.slice(0, 4)}
              traces={previewWindow?.traces.slice(0, 4)}
              events={props.session.events}
              gainUv={50}
              offsetS={previewWindow?.start_s ?? 0}
              windowDurationS={previewWindow ? previewWindow.end_s - previewWindow.start_s : 10}
              height={260}
              emptyMessage={previewError ? 'Signal preview unavailable.' : 'Reading the selected recording…'}
            />
          </PanelCard>
        </div>

        <div className="space-y-4 lg:col-span-4">
          <PanelCard title="Channel Inventory" subtitle="RMS (µV) in the displayed raw window">
            <div className="space-y-2">
              {props.session.channels.slice(0, 6).map((ch) => {
                const liveTrace = previewWindow?.traces.find((t) => t.channel === ch.name);
                const rms = liveTrace ? `${liveTrace.rms_uv.toFixed(1)} µV` : '—';
                return (
                  <div key={ch.name} className="flex items-center justify-between rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2 text-[12px]">
                    <span className="font-mono-tech text-[#F5F5F6]">{ch.name}</span>
                    <span className={`tnum ${ch.isBad ? 'text-[#F36C70]' : 'text-[#45B692]'}`}>{rms}</span>
                  </div>
                );
              })}
            </div>
          </PanelCard>

          <PanelCard title="Annotations Timeline" subtitle="Synchronized protocol markers">
            {props.session.events.length === 0 ? (
              <p className="text-[12px] text-[#80848E]">No markers stored in file/database yet.</p>
            ) : (
              <ul className="space-y-2 text-[12px]">
                {props.session.events.map((ev) => (
                  <li key={ev.id} className="flex items-center justify-between rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2">
                    <span className="font-mono-tech text-[#A5A8B1]">{ev.onsetS.toFixed(1)} s</span>
                    <span className="font-medium text-[#F5F5F6]">{ev.label}</span>
                  </li>
                ))}
              </ul>
            )}
          </PanelCard>
        </div>
      </div>
    </div>
  );
}
