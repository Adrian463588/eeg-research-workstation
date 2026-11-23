import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, FileSpreadsheet, FolderOpen, History, Lock, UploadCloud } from 'lucide-react';
import { CHANNEL_PALETTE } from '../data/fixtures';
import { FieldRequirementBadge, WelcomeGoalSelector } from '../components/OnboardingPrimitives';
import { useToast } from '../components/ToastProvider';
import {
  ActionButton,
  ChartSkeleton,
  InfoTooltip,
  OverviewSkeleton,
  SkeletonBlock,
} from '../components/UiControls';
import { ConfirmationDialog } from '../components/WorkstationModals';
import { EmptyState, MetricCard, PanelCard, QCNotice, SessionHeader, SignalWaveformSvg } from '../components/WorkstationPrimitives';
import {
  generateSampleFile,
  hasTauriEventPlugin,
  importRecording,
  isTauriRuntime,
  openLocalFolder,
  pickEegFile,
  probeFile,
  readSignalWindow,
  savePartialRecording,
  stageRecordingArchive,
} from '../lib/ipc';
import type {
  ArchiveStageResult,
  ChannelState,
  CsvMappingDraft,
  EventMarkerItem,
  OnboardingGoal,
  PreprocessingOutcome,
  ProbeResult,
  RecentStudyItem,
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
  onOpenInBatch?: (sourcePath: string) => void;
}) {
  const { pushToast } = useToast();
  const [sourcePath, setSourcePath] = useState('');
  const [lastInspectedRoot, setLastInspectedRoot] = useState('');
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [generatingKind, setGeneratingKind] = useState<'edf' | 'csv' | 'unknown_dat' | null>(null);
  const [importError, setImportError] = useState('');
  const [partialReview, setPartialReview] = useState(false);
  const [partialReviewer, setPartialReviewer] = useState('');
  const [partialApproved, setPartialApproved] = useState(false);
  const [partialSaving, setPartialSaving] = useState(false);
  const [partialFolder, setPartialFolder] = useState('');
  const [readOnlyCopy, setReadOnlyCopy] = useState(true);
  const [confirmUnlockOpen, setConfirmUnlockOpen] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [archiveStage, setArchiveStage] = useState<ArchiveStageResult | null>(null);
  const [folderFiles, setFolderFiles] = useState<ProbeResult['recording_files']>([]);
  const [dragActive, setDragActive] = useState(false);
  const inFlightRef = useRef(false);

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
    if (!cleaned || inFlightRef.current) return;
    inFlightRef.current = true;
    setSourcePath(cleaned);
    if (!keepFileList) {
      setLastInspectedRoot(cleaned);
      setArchiveStage(null);
      setFolderFiles([]);
    }
    setProbe(null);
    setPartialReview(false);
    setPartialApproved(false);
    setPartialFolder('');
    setShowPreview(false);
    setImportError('');
    setProbing(true);
    try {
      if (/\.(rar|zip)$/i.test(cleaned)) {
        setArchiveStage(await stageRecordingArchive(cleaned));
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
      inFlightRef.current = false;
    }
  }

  useEffect(() => {
    if (!hasTauriEventPlugin()) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<{ paths?: string[] }>('tauri://drag-drop', (event) => {
          if (!active) return;
          const dropped = event.payload?.paths?.[0];
          setDragActive(false);
          if (dropped) void inspectLocalPath(dropped);
        }),
      )
      .then((fn) => {
        if (active) unlisten = fn;
        else void Promise.resolve(fn()).catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      if (unlisten) void Promise.resolve(unlisten()).catch(() => undefined);
    };
  }, []);

  async function handleBrowseNative() {
    if (inFlightRef.current) return;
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
    if (inFlightRef.current || probing || importing) return;
    setImportError('');
    setGeneratingKind(kind);
    try {
      const res = await generateSampleFile(kind);
      setSourcePath(res.path);
      await inspectLocalPath(res.path);
      pushToast({
        tone: 'info',
        title: `Sample ${kind.toUpperCase()} generated`,
        detail: fileNameFromPath(res.path),
      });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setGeneratingKind(null);
    }
  }

  const isTabular = Boolean(probe?.requires_mapping);
  const sfreqNum = Number(csvDraft.sfreqHz);
  const sfreqInvalid = isTabular && (!csvDraft.sfreqHz.trim() || !Number.isFinite(sfreqNum) || sfreqNum <= 0);
  const unitInvalid = isTabular && csvDraft.unit === '';
  const channelsInvalid = isTabular && csvDraft.channelColumns.length === 0;
  const csvValid = !isTabular || (!sfreqInvalid && !unitInvalid && !channelsInvalid);
  const busy = probing || importing || partialSaving || Boolean(generatingKind);
  const isBlocked = !probe?.supported || !csvValid || busy;

  const integrity = probe?.source_integrity;
  const headerMismatch = Boolean(probe?.supported && integrity?.status === 'HEADER_COUNT_MISMATCH');
  const recoverable = integrity?.status === 'RECOVERABLE_PARTIAL' && Boolean(probe?.sha256);
  const probeError =
    probe && !probe.supported
      ? {
          title: recoverable ? 'Incomplete recording · researcher review required' : `${probe.error_code ?? 'UNSUPPORTED_FORMAT'} (${probe.format})`,
          detail: `${probe.message ?? 'File rejected.'} ${probe.remediation ?? ''}`.trim(),
        }
      : probe && isTabular && !csvValid
        ? {
            title: 'Missing CSV/Tabular time-series mapping',
            detail: 'Sampling rate (Hz > 0), amplitude unit, and >= 1 EEG channel column are required before import.',
          }
        : null;

  async function handleSavePartial() {
    if (!recoverable || !probe?.sha256 || !partialApproved || !partialReviewer.trim() || busy || inFlightRef.current) return;
    inFlightRef.current = true;
    setImportError('');
    setPartialSaving(true);
    try {
      const result = await savePartialRecording(sourcePath, probe.sha256, partialReviewer.trim());
      setPartialFolder(result.folder);
      setPartialReview(false);
      setPartialApproved(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setPartialSaving(false);
      inFlightRef.current = false;
    }
  }

  async function handleImportPartial() {
    if (!recoverable || !probe?.sha256 || !partialApproved || !partialReviewer.trim() || busy || inFlightRef.current) return;
    inFlightRef.current = true;
    setImportError('');
    setImporting(true);
    try {
      const payload = await importRecording({
        sourcePath: sourcePath.trim(),
        participantId: csvDraft.participantId.trim() || 'sub-001',
        consentRef: csvDraft.consentRef.trim(),
        allowPartial: true,
        partialReviewer: partialReviewer.trim(),
        expectedSha256: probe.sha256,
      });
      const imported = buildSessionFromBackendPayload(payload, readOnlyCopy);
      pushToast({
        tone: 'info',
        title: 'Approved partial prefix imported (incomplete source)',
        detail: `${imported.fileName} · ${integrity?.validated_duration_s ?? imported.durationS} s verified of ${integrity?.declared_duration_s ?? '?'} s declared`,
      });
      props.onImportComplete(imported);
      props.onNavigate('overview');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
      inFlightRef.current = false;
    }
  }

  async function handleValidateAndImport() {
    if (isBlocked || inFlightRef.current) return;
    inFlightRef.current = true;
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

      const imported = buildSessionFromBackendPayload(payload, readOnlyCopy);
      pushToast({
        tone: 'success',
        title: 'Recording ingested (SHA-256 locked)',
        detail: `${imported.fileName} · ${imported.channels.length} ch · ${imported.sfreqHz} Hz`,
      });
      props.onImportComplete(imported);
      props.onNavigate('overview');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
      inFlightRef.current = false;
    }
  }

  const candidateName = sourcePath.trim() ? sourcePath.trim().split(/[\\/]/).pop() : 'None selected';
  const previewRows = probe?.preview_rows ?? [];
  const previewCols = probe?.columns ?? [];
  const recordingFiles = archiveStage?.extracted_files ?? folderFiles ?? [];
  const batchTargetPath = lastInspectedRoot || sourcePath.trim();

  return (
    <div className="space-y-4">
      <SessionHeader
        title="Import EEG Recording"
        subtitle="Ingest native EDF/BDF/BrainVision/EEGLAB/FIF files or convert tabular CSV/Excel rows into canonical SI-Volt time series."
        statusBadge={
          probeError || importError
            ? { label: 'Validation Blocked', tone: 'error' }
            : headerMismatch
              ? { label: 'Header Notice · Ready to Import', tone: 'warning' }
              : probe?.supported
                ? { label: 'Probe Verified · Ready to Import', tone: 'success' }
                : { label: 'Immutable Raw Policy ON', tone: 'neutral' }
        }
        secondaryActions={[
          {
            label: generatingKind === 'edf' ? 'Generating .edf...' : 'Generate Synthetic Sample (.edf)',
            onClick: () => { void handleGenerateDemoSample('edf'); },
            disabled: busy,
            loading: generatingKind === 'edf',
          },
          {
            label: generatingKind === 'csv' ? 'Generating .csv...' : 'Generate Synthetic Sample (.csv)',
            onClick: () => { void handleGenerateDemoSample('csv'); },
            disabled: busy,
            loading: generatingKind === 'csv',
          },
          {
            label: generatingKind === 'unknown_dat' ? 'Generating .dat...' : 'Test Unknown .dat Binary',
            onClick: () => { void handleGenerateDemoSample('unknown_dat'); },
            disabled: busy,
            loading: generatingKind === 'unknown_dat',
          },
        ]}
        primaryAction={{
          label: importing ? 'Importing...' : 'Validate & Import',
          onClick: () => { void handleValidateAndImport(); },
          disabled: isBlocked,
          loading: importing,
          disabledReason: !probe
            ? 'Probe a supported EEG file first.'
            : !probe.supported
              ? 'Selected file failed validation.'
              : !csvValid
                ? 'Complete tabular column, unit, and sampling rate mapping.'
                : undefined,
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

      {importError && (
        <QCNotice
          tone="error"
          title="Import Failed"
          detail={importError}
          actionLabel={probe?.supported ? 'Retry Import' : undefined}
          onAction={probe?.supported ? () => { void handleValidateAndImport(); } : undefined}
        />
      )}
      {headerMismatch && (
        <QCNotice
          tone="warning"
          title="EDF/BDF Header Record Count Notice (Non-Blocking)"
          detail={`Header declares ${integrity?.declared_records ?? '?'} data records (${integrity?.declared_duration_s ?? '?'} s), while payload contains ${integrity?.records ?? '?'} complete records (${integrity?.validated_duration_s ?? '?'} s) and 0 trailing bytes. Click Validate & Import to process all verified complete records without modifying the original file.`}
        />
      )}
      {probeError && <QCNotice tone="error" title={probeError.title} detail={probeError.detail} />}
      {integrity && probe && <section className="rounded-xl border border-[#30333C] bg-[#17191E] p-4" aria-label="Recording integrity">
        <h2 className="font-semibold">{candidateName} <span className="text-sm font-normal text-[#A5A8B1]">· {probe.format.toUpperCase()} · {integrity.status}</span></h2>
        <p className="mt-1 break-all text-sm text-[#A5A8B1]">{sourcePath}</p>
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <div><dt className="text-[#A5A8B1]">Declared duration</dt><dd>{integrity.declared_duration_s == null ? 'Unavailable' : `${integrity.declared_duration_s} s`}</dd></div>
          <div><dt className="text-[#A5A8B1]">Available validated duration</dt><dd>{integrity.validated_duration_s == null ? 'Unavailable' : `${integrity.validated_duration_s} s`}</dd></div>
          {integrity.missing_interval_s && <div><dt className="text-[#A5A8B1]">Declared interval absent from the payload</dt><dd>{integrity.missing_interval_s.join('–')} s</dd></div>}
        </dl>
        <details className="mt-3 text-sm">
          <summary className="min-h-11 cursor-pointer py-3 focus-visible:outline-[#F25F63]">Inspect File Details</summary>
          <p>Records in header {integrity.declared_records === -1 ? 'unknown' : integrity.declared_records ?? 'unavailable'} · Whole records {integrity.records ?? 'unavailable'} · Trailing bytes {integrity.trailing_bytes ?? 'unavailable'}</p>
          {probe.sha256 && <p className="mt-1 break-all font-mono text-[#A5A8B1]">SHA-256 {probe.sha256}</p>}
        </details>
        {!probe.supported && <div className="flex flex-wrap gap-2">
          <ActionButton disabled={busy} onClick={() => void handleBrowseNative()}>Choose Alternative Recording</ActionButton>
          <ActionButton disabled={busy} onClick={() => void inspectLocalPath(sourcePath, true)}>Retry Validation</ActionButton>
          {recoverable && !partialReview && <ActionButton disabled={busy} onClick={() => setPartialReview(true)}>Review Partial Import</ActionButton>}
        </div>}
        {partialReview && recoverable && <div className="mt-3 grid gap-2 border-t border-[#30333C] pt-3 text-sm">
          <p>Approve importing only the verified complete prefix ({integrity.validated_duration_s ?? '?'} s of {integrity.declared_duration_s ?? '?'} s declared) into the research workspace, or save a separate standalone FIF.</p>
          <label className="grid max-w-sm gap-1">Researcher name<input className="min-h-11 rounded-lg border border-[#434754] bg-[#202229] px-3 focus-visible:outline-[#F25F63]" maxLength={100} value={partialReviewer} disabled={partialSaving || importing} onChange={(event) => setPartialReviewer(event.target.value)} /></label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={partialApproved} disabled={partialSaving || importing} onChange={(event) => setPartialApproved(event.target.checked)} /> I approve saving only the verified available samples.</label>
          <div className="flex flex-wrap gap-2">
            <ActionButton variant="primary" disabled={busy || !partialApproved || !partialReviewer.trim()} loading={importing} loadingLabel="Importing verified prefix…" onClick={() => void handleImportPartial()}>Import Verified Partial Prefix</ActionButton>
            <ActionButton disabled={busy || !partialApproved || !partialReviewer.trim()} onClick={() => void handleSavePartial()}>{partialSaving ? 'Verifying and saving…' : 'Save Partial Recording'}</ActionButton>
            <ActionButton disabled={busy} onClick={() => { setPartialReview(false); setPartialApproved(false); }}>Cancel review</ActionButton>
          </div>
        </div>}
        {partialFolder && <div className="mt-3 flex flex-wrap items-center gap-3 text-sm" role="status">
          <span>Incomplete recording saved separately.</span>
          <ActionButton onClick={() => void openLocalFolder(partialFolder).catch((err) => setImportError(String(err)))}>Open partial export</ActionButton>
        </div>}
      </section>}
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
            rightSlot={
              <InfoTooltip
                label="Raw file immutability policy"
                content="INV-01 copies source files into data/raw/ with read-only permissions and records their SHA-256 digest before parsing."
              />
            }
          >
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!busy) setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                if (busy) return;
                const file = e.dataTransfer?.files?.[0] as (File & { path?: string }) | undefined;
                const droppedPath = file?.path || e.dataTransfer?.getData('text/plain')?.trim();
                if (droppedPath) {
                  void inspectLocalPath(droppedPath);
                } else if (file?.name) {
                  setImportError(`Browser drop only exposed filename "${file.name}". Use Browse Native File or paste the local full path.`);
                }
              }}
              className={`ws-btn flex flex-col gap-3 rounded-xl border border-dashed p-5 ${
                dragActive
                  ? 'border-[#E5484D] bg-[#302024]/45'
                  : 'border-[#434754] bg-[#0B0C0F]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UploadCloud className="h-4 w-4 text-[#E5484D]" aria-hidden="true" />
                  <span className="text-[13px] font-semibold text-[#F5F5F6]">
                    Local EEG File, Folder, or Drop Here
                  </span>
                  <FieldRequirementBadge kind="required" />
                </div>
                <div className="inline-block" data-onboarding-target="import-browse-file">
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    onClick={() => { void handleBrowseNative(); }}
                    disabled={busy}
                    icon={<FolderOpen className="h-4 w-4 text-[#E5484D]" aria-hidden="true" />}
                  >
                    Browse Native File...
                  </ActionButton>
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  aria-label="Local EEG file path"
                  placeholder="Drop an EEG file or paste a local file, ZIP, RAR, or folder path..."
                  value={sourcePath}
                  disabled={busy}
                  onChange={(e) => {
                    setSourcePath(e.target.value);
                    setProbe(null);
                    setArchiveStage(null);
                    setFolderFiles([]);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void inspectLocalPath(sourcePath);
                  }}
                  className="font-mono-tech h-10 flex-1 rounded-lg border border-[#30333C] bg-[#17191E] px-3 text-[12px] text-[#F5F5F6] placeholder:text-[#8E939E]"
                />
                <ActionButton
                  variant="secondary"
                  size="md"
                  loading={probing}
                  loadingLabel="Probing..."
                  onClick={() => { void inspectLocalPath(sourcePath); }}
                  disabled={!sourcePath.trim() || busy}
                  disabledReason="Enter or browse a local path first."
                >
                  Probe
                </ActionButton>
              </div>
            </div>

            {recordingFiles.length > 0 && (
              <div className="mt-3 rounded-lg border border-[#30333C] bg-[#202229] p-3 text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium text-[#F5F5F6]">
                    Select a recording to probe ({recordingFiles.length} found)
                  </p>
                  {recordingFiles.length > 1 && props.onOpenInBatch && batchTargetPath && (
                    <ActionButton
                      variant="primary"
                      size="sm"
                      onClick={() => props.onOpenInBatch?.(batchTargetPath)}
                      icon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      Open All in Batch EEG
                    </ActionButton>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {recordingFiles.map((item) => (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => { void inspectLocalPath(item.path, true); }}
                      disabled={busy}
                      className={`ws-btn min-h-10 rounded-lg border px-2.5 font-mono-tech text-[11px] ${
                        sourcePath === item.path
                          ? 'border-[#E5484D] bg-[#302024] text-[#F5F5F6]'
                          : 'border-[#30333C] bg-[#17191E] text-[#A5A8B1] hover:border-[#434754] hover:text-[#F5F5F6]'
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
                <span className="text-[#8E939E]">Active Candidate</span>
                <p className="font-mono-tech mt-0.5 truncate text-[#F5F5F6]">{candidateName}</p>
              </div>
              <div>
                <span className="text-[#8E939E]">Detected Signature / Metadata</span>
                {probing ? (
                  <SkeletonBlock className="mt-1 h-4 w-48 bg-[#272A34]" />
                ) : (
                  <p className="font-mono-tech mt-0.5 text-[#F5F5F6]">
                    {!probe
                      ? 'Awaiting file probe'
                      : !probe.supported
                        ? `REJECTED (${probe.error_code ?? probe.format})`
                        : probe.requires_mapping
                          ? `Tabular ${probe.format.toUpperCase()} (${probe.columns?.length ?? 0} cols)`
                          : `${probe.format.toUpperCase()} · ${probe.n_channels ?? '?'} ch · ${probe.sfreq_hz ?? '?'} Hz · ${probe.duration_s ?? '?'} s`}
                  </p>
                )}
              </div>
              <div className="sm:col-span-2">
                <span className="text-[#8E939E]">SHA-256 Digest (Pre-Ingest)</span>
                {probing ? (
                  <SkeletonBlock className="mt-1 h-4 w-72 bg-[#272A34]" />
                ) : (
                  <p className="font-mono-tech mt-0.5 truncate text-[#A5A8B1]">
                    {probe?.sha256 ?? 'Not computed yet'}
                  </p>
                )}
              </div>
            </div>

            <label className="mt-3 flex min-h-10 cursor-pointer items-center gap-2.5 text-[12px] text-[#A5A8B1]">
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
                        aria-invalid={sfreqInvalid}
                        aria-describedby={sfreqInvalid ? 'csv-sfreq-err' : undefined}
                        onChange={(e) => setCsvDraft((p) => ({ ...p, sfreqHz: e.target.value }))}
                        className={`tnum mt-1 h-10 w-full rounded-lg border px-3 text-[#F5F5F6] ${
                          sfreqInvalid ? 'border-[#F36C70] bg-[#351B1E]' : 'border-[#30333C] bg-[#202229]'
                        }`}
                      />
                      {sfreqInvalid && (
                        <p id="csv-sfreq-err" className="mt-1 text-[11px] text-[#F36C70]">
                          Enter sampling rate &gt; 0 Hz.
                        </p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="csv-unit" className="block font-medium text-[#A5A8B1]">
                        Amplitude Unit
                      </label>
                      <select
                        id="csv-unit"
                        value={csvDraft.unit}
                        aria-invalid={unitInvalid}
                        aria-describedby={unitInvalid ? 'csv-unit-err' : undefined}
                        onChange={(e) => setCsvDraft((p) => ({ ...p, unit: e.target.value as CsvMappingDraft['unit'] }))}
                        className={`mt-1 h-10 w-full rounded-lg border px-3 text-[#F5F5F6] ${
                          unitInvalid ? 'border-[#F36C70] bg-[#351B1E]' : 'border-[#30333C] bg-[#202229]'
                        }`}
                      >
                        <option value="">-- Select Unit --</option>
                        <option value="uV">µV (microvolts)</option>
                        <option value="mV">mV (millivolts)</option>
                        <option value="V">V (volts SI)</option>
                      </select>
                      {unitInvalid && (
                        <p id="csv-unit-err" className="mt-1 text-[11px] text-[#F36C70]">
                          Select an amplitude unit.
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="csv-channels" className="block font-medium text-[#A5A8B1]">
                      EEG Channel Columns (comma-separated)
                    </label>
                    <input
                      id="csv-channels"
                      value={csvDraft.channelColumns.join(', ')}
                      aria-invalid={channelsInvalid}
                      aria-describedby={channelsInvalid ? 'csv-channels-err' : undefined}
                      onChange={(e) =>
                        setCsvDraft((p) => ({
                          ...p,
                          channelColumns: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                        }))
                      }
                      className={`font-mono-tech mt-1 h-10 w-full rounded-lg border px-3 text-[#F5F5F6] ${
                        channelsInvalid ? 'border-[#F36C70] bg-[#351B1E]' : 'border-[#30333C] bg-[#202229]'
                      }`}
                    />
                    {channelsInvalid && (
                      <p id="csv-channels-err" className="mt-1 text-[11px] text-[#F36C70]">
                        Provide at least one EEG channel column.
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <ActionButton
                      variant="secondary"
                      size="sm"
                      disabled={previewRows.length === 0}
                      onClick={() => setShowPreview((v) => !v)}
                    >
                      Preview First 50 Rows ({previewRows.length})
                    </ActionButton>
                    <ActionButton
                      variant="secondary"
                      size="sm"
                      disabled={previewCols.length === 0}
                      onClick={() => {
                        const tCol = previewCols.find((c) => /time|sample/i.test(c)) ?? previewCols[0] ?? 'time_s';
                        const chs = previewCols.filter((c) => c !== tCol && !/trigger|marker|label/i.test(c));
                        setCsvDraft((p) => ({ ...p, timeColumn: tCol, channelColumns: chs, unit: 'uV' }));
                      }}
                    >
                      Auto-Map CSV Columns
                    </ActionButton>
                  </div>

                  {showPreview && previewRows.length > 0 && (
                    <div className="max-h-44 overflow-auto rounded-lg border border-[#30333C] bg-[#0B0C0F] p-2.5 text-[11px]">
                      <p className="mb-1.5 font-semibold text-[#A5A8B1]">Tabular File Preview ({previewRows.length} rows)</p>
                      <table className="font-mono-tech w-full border-collapse text-left text-[#F5F5F6]">
                        <thead>
                          <tr className="border-b border-[#30333C] text-[#8E939E]">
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
  bootLoading?: boolean;
  recordingError: string;
  recentStudies?: RecentStudyItem[];
  selectedGoal?: OnboardingGoal | null;
  goalDismissed?: boolean;
  onSelectGoal?: (goal: OnboardingGoal) => void;
  onDismissGoal?: () => void;
  onOpenHelp?: () => void;
  onRetryBoot?: () => void;
  onOpenRecentStudy?: (item: RecentStudyItem) => void;
  onSelectRecording: (recordingId: string) => void;
  onClearSession: () => void;
  onNavigate: (route: RouteId) => void;
}) {
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [previewWindow, setPreviewWindow] = useState<WaveformWindowPayload | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewRefreshKey, setPreviewRefreshKey] = useState(0);
  const [highlightedChannel, setHighlightedChannel] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const canon = props.session?.canonicalRawPath;
    if (!canon || !isTauriRuntime()) {
      setPreviewWindow(null);
      setPreviewLoading(false);
      return;
    }
    setPreviewError('');
    setPreviewLoading(true);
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
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [props.session?.recordingId, props.session?.canonicalRawPath, props.session?.durationS, previewRefreshKey]);

  if ((props.bootLoading || props.openingRecording) && !props.session) {
    return <OverviewSkeleton />;
  }

  if (!props.session) {
    return (
      <div className="space-y-4">
        {!props.goalDismissed && props.onSelectGoal && props.onDismissGoal && (
          <WelcomeGoalSelector
            selectedGoal={props.selectedGoal ?? null}
            onSelectGoal={props.onSelectGoal}
            onDismiss={props.onDismissGoal}
          />
        )}
        {props.recordingError && (
          <QCNotice
            tone="error"
            title="Cannot Open Recording"
            detail={props.recordingError}
            actionLabel={props.onRetryBoot ? 'Retry Load' : undefined}
            onAction={props.onRetryBoot}
          />
        )}
        {props.recordingsList.length > 0 && (
          <PanelCard title="Saved SQLite Recordings" subtitle="Reopen an existing offline workspace recording">
            <div className="flex flex-wrap gap-2">
              {props.recordingsList.map((r) => (
                <ActionButton
                  key={r.recording_id}
                  variant="secondary"
                  size="sm"
                  disabled={props.openingRecording}
                  onClick={() => props.onSelectRecording(r.recording_id)}
                >
                  {fileNameFromPath(r.raw_rel_path)} · {r.participant_id}
                </ActionButton>
              ))}
            </div>
          </PanelCard>
        )}
        {props.recentStudies && props.recentStudies.length > 0 && props.onOpenRecentStudy && (
          <PanelCard
            title="Recent Batch & Research Workspaces"
            subtitle="Reopen a saved study or linked Research Workspace in 1 click"
            rightSlot={<History className="h-4 w-4 text-[#A5A8B1]" aria-hidden="true" />}
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {props.recentStudies.map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => props.onOpenRecentStudy?.(item)}
                  className="ws-btn flex min-h-11 flex-col items-start justify-center rounded-lg border border-[#30333C] bg-[#202229] px-3 py-2 text-left hover:border-[#E5484D] hover:bg-[#272A34]"
                >
                  <span className="text-[12px] font-semibold text-[#F5F5F6]">
                    {item.kind === 'research' ? 'Research Workspace' : 'Batch Output'} · {item.label}
                  </span>
                  <span className="font-mono-tech mt-0.5 max-w-full truncate text-[11px] text-[#8E939E]">
                    {item.path}
                  </span>
                </button>
              ))}
            </div>
          </PanelCard>
        )}
        <EmptyState
          onGoImport={() => props.onNavigate('import')}
          onGoBatch={() => props.onNavigate('batch')}
          onOpenHelp={props.onOpenHelp}
        />
      </div>
    );
  }

  const eegChannels = props.session.channels.filter((c) => c.type === 'EEG');
  const unflaggedCount = eegChannels.filter((c) => !c.isBad).length;
  const wholeSeconds = Math.round(props.session.durationS);
  const durationMins = Math.floor(wholeSeconds / 60);
  const durationRem = wholeSeconds % 60;

  const stageItems: Array<{ label: string; ready: boolean; route: RouteId }> = [
    { label: '1. Raw Ingested', ready: Boolean(props.session), route: 'import' },
    { label: '2. Signal Read', ready: Boolean(previewWindow), route: 'explorer' },
    { label: '3. Epochs Saved', ready: Boolean(props.session.epochsFifPath), route: 'preprocess' },
    { label: '4. EDA Features', ready: Boolean(props.session.parquetPath), route: 'features' },
  ];

  const nextAction: { message: string; buttonLabel: string; route: RouteId } = !props.session.epochsFifPath
    ? {
        message: 'Raw recording verified. Clean & epoch channels in Preprocessing next.',
        buttonLabel: 'Open Preprocessing',
        route: 'preprocess',
      }
    : !props.session.parquetPath
      ? {
          message: 'Cleaned epochs saved. Extract Welch PSD & Parquet features next.',
          buttonLabel: 'Open Feature Explorer',
          route: 'features',
        }
      : {
          message: 'Features extracted. Inspect 32-channel EDA, correlations, and guarded tests.',
          buttonLabel: 'Open Statistics & EDA',
          route: 'statistics',
        };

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
          {props.openingRecording && <span role="status" className="text-[#A5A8B1]">Opening selected recording…</span>}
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

      {previewError && (
        <QCNotice
          tone="error"
          title="Signal Preview Error"
          detail={previewError}
          actionLabel="Retry Preview"
          onAction={() => setPreviewRefreshKey((k) => k + 1)}
        />
      )}
      {props.recordingError && <QCNotice tone="error" title="Cannot Open Recording" detail={props.recordingError} />}

      <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#30333C] bg-[#17191E] p-3 text-[11px] md:grid-cols-4">
        {stageItems.map((step) => (
          <button
            key={step.label}
            type="button"
            onClick={() => props.onNavigate(step.route)}
            className={`ws-btn min-h-9 rounded-lg border px-2.5 py-2 text-left font-medium ${
              step.ready
                ? 'border-[#45B692]/35 bg-[#182B26] text-[#45B692] hover:bg-[#1E3730]'
                : 'border-[#30333C] bg-[#202229] text-[#A5A8B1] hover:border-[#434754] hover:text-[#F5F5F6]'
            }`}
          >
            {step.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#45B692]/35 bg-[#182B26]/70 px-4 py-2.5 text-[12px]">
        <span className="text-[#F5F5F6]">
          <strong className="text-[#45B692]">Recommended Next Step:</strong> {nextAction.message}
        </span>
        <ActionButton
          variant="secondary"
          size="sm"
          onClick={() => props.onNavigate(nextAction.route)}
          icon={<ArrowRight className="h-3.5 w-3.5 text-[#45B692]" aria-hidden="true" />}
        >
          {nextAction.buttonLabel}
        </ActionButton>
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
          tooltip="Nyquist frequency equals half of the sampling rate; spectral analysis caps below Nyquist."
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
              <ActionButton
                variant="secondary"
                size="sm"
                onClick={() => props.onNavigate('explorer')}
              >
                Inspect Full Signal →
              </ActionButton>
            }
          >
            {previewLoading && !previewWindow ? (
              <ChartSkeleton heightClass="h-64" />
            ) : (
              <SignalWaveformSvg
                channels={props.session.channels.slice(0, 4)}
                traces={previewWindow?.traces.slice(0, 4)}
                events={props.session.events}
                gainUv={50}
                offsetS={previewWindow?.start_s ?? 0}
                windowDurationS={previewWindow ? previewWindow.end_s - previewWindow.start_s : 10}
                height={260}
                highlightedChannel={highlightedChannel}
                emptyMessage={previewError ? 'Signal preview unavailable.' : 'Reading the selected recording…'}
              />
            )}
          </PanelCard>
        </div>

        <div className="space-y-4 lg:col-span-4">
          <PanelCard title="Channel Inventory" subtitle="RMS (µV) in the displayed raw window">
            <div className="space-y-2">
              {props.session.channels.slice(0, 6).map((ch) => {
                const liveTrace = previewWindow?.traces.find((t) => t.channel === ch.name);
                const rms = previewLoading && !liveTrace ? 'Loading...' : liveTrace ? `${liveTrace.rms_uv.toFixed(1)} µV` : '—';
                return (
                  <div
                    key={ch.name}
                    onMouseEnter={() => setHighlightedChannel(ch.name)}
                    onMouseLeave={() => setHighlightedChannel(null)}
                    className={`ws-btn flex items-center justify-between rounded-lg border px-3 py-2 text-[12px] ${
                      highlightedChannel === ch.name
                        ? 'border-[#E5484D] bg-[#302024]'
                        : 'border-[#30333C] bg-[#202229]'
                    }`}
                  >
                    <span className="font-mono-tech text-[#F5F5F6]">{ch.name}</span>
                    <span className={`tnum ${ch.isBad ? 'text-[#F36C70]' : 'text-[#45B692]'}`}>{rms}</span>
                  </div>
                );
              })}
            </div>
          </PanelCard>

          <PanelCard title="Annotations Timeline" subtitle="Synchronized protocol markers">
            {props.session.events.length === 0 ? (
              <p className="text-[12px] text-[#8E939E]">No markers stored in file/database yet.</p>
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
