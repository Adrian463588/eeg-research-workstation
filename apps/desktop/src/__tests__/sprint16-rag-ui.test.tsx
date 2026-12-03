import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BatchResultsExplorer } from '../components/qeeg/BatchResultsExplorer';
import { ToastProvider } from '../components/ToastProvider';
import { AssistantScreen } from '../screens/AssistantScreen';
import { SignalExplorerScreen } from '../screens/SignalPreprocessScreens';
import type { AssistantContextSeed, RecordingSession } from '../types/eeg';

const invokeMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async () => () => {}),
}));

describe('Sprint 16 GelombangAI Evidence RAG UI & Raw/Cleaned Interpret Flow', () => {
  afterEach(() => {
    cleanup();
    invokeMock.mockReset();
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it('triggers Interpret results from raw Signal Explorer with raw stage & window bounds, and renders Evidence Table, Sources Drawer & Fallback Provenance', async () => {
    (window as unknown as { __TAURI_INTERNALS__: Record<string, unknown> }).__TAURI_INTERNALS__ = {
      invoke: invokeMock,
    };

    const navigateSpy = vi.fn();
    const capturedSeed: { current: AssistantContextSeed | null } = { current: null };

    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'read_signal_window') {
        return {
          recording_id: 'rec-raw-01',
          start_s: 0,
          end_s: 10,
          sfreq_hz: 200,
          montage: 'As recorded',
          unit: 'uV',
          traces: [
            { channel: 'Fp1', is_bad: false, rms_uv: 18.2, ptp_uv: 82.0, flatline: false, clipping: false, min_uv: [-20, -18], max_uv: [21, 19] },
          ],
          events: [],
        };
      }
      if (cmd === 'probe_ollama_runtime') {
        return {
          status: 'running',
          installed: true,
          version: '0.40.19',
          hardware: { gpu_name: 'NVIDIA GeForce RTX 2060', vram_mib: 6144, ram_gb: 39.4 },
          local_models: [{ name: 'gemma4:e2b', runtime: 'local', size_bytes: 4_590_000_000, size_gb: 4.59, vram_fit: 'fits_vram' }],
          cloud_models: [],
          running_models: [],
          recommended_local: [],
          cloud_key_configured: false,
        };
      }
      if (cmd === 'list_ai_sessions') return [];
      if (cmd === 'build_ai_evidence_packet') {
        return {
          schema_version: '1.0',
          snapshot_id: 'snap-raw-abc123',
          snapshot_sha256: 'a'.repeat(64),
          stage: 'raw',
          protocol: { sampling_hz: 200, reference: 'as_recorded', channels: ['Fp1'], condition: 'rest', window_seconds: [0, 10] },
          qc: { status: 'limited', usable_seconds: 10, warnings: ['Raw uncleaned signal'] },
          scope: { scope_key: 'raw:rec-raw-01', recording_id: 'rec-raw-01', participant_id: 'sub-00', session_id: 'ses-1' },
          refs: [
            { id: 'EV-RAW-RMS', section: 'raw', metric: 'global_rms_amplitude', value: 18.2, unit: 'uV', source_artifact: 'Subject00_1.edf' },
          ],
          retrieved_kb: {
            kb_sha256: 'b'.repeat(64),
            retrieval_engine: 'sqlite_fts5_bm25',
            sufficient_relevance: true,
            pending_review_present: true,
            cards: [
              { id: 'KB-001', topic: 'signal', title: 'Raw EEG', text_id: 'Inspect units and sampling rate first.', source_ids: ['R03'], limitations_id: 'Never diagnose from raw amplitude.', review_status: 'pending_domain_review' },
            ],
            cited_sources: [
              { id: 'R03', title: 'MNE overview', url: 'https://mne.tools/stable/auto_tutorials/intro/plot_10_overview.html' },
            ],
            cited_source_ids: ['R03'],
          },
          unavailable_sections: ['qeeg', 'models'],
          untrusted_notes_filtered: false,
          analysis_revision: 'rev-1',
          evidence_packet_sha256: 'a'.repeat(64),
        };
      }
      if (cmd === 'run_ai_assistant_chat') {
        return {
          session_id: 'aisess-16',
          status: 'completed',
          response_markdown: 'Raw EEG RMS 18.2 uV [EV-RAW-RMS] [R03].',
          cited_evidence_ids: ['EV-RAW-RMS'],
          cited_source_ids: ['R03'],
          fallback_used: true,
          model_digest: 'sha256:e2b111',
          violations: [],
          repair_retried: true,
          evidence_packet_sha256: 'a'.repeat(64),
        };
      }
      return null;
    });

    const sessionObj: RecordingSession = {
      recordingId: 'rec-raw-01',
      participantId: 'sub-00',
      consentRef: 'C1',
      protocolName: 'EEGMAT',
      fileName: 'Subject00_1.edf',
      canonicalRawPath: 'data/raw/Subject00_1.edf',
      format: 'edf',
      sha256: 'c'.repeat(64),
      sfreqHz: 200,
      durationS: 60,
      flaggedIntervalsCount: 0,
      flaggedDurationS: 0,
      qcReviewed: false,
      readOnlyLocked: true,
      channels: [{ index: 0, name: 'Fp1', type: 'eeg', isBad: false, visible: true, color: '#7DC8F0' }],
      events: [],
    };

    render(
      <ToastProvider>
        <SignalExplorerScreen
          session={sessionObj}
          onToggleChannelBad={() => {}}
          onToggleChannelVisible={() => {}}
          onAddAnnotation={() => {}}
          onInterpretResults={(seed) => {
            capturedSeed.current = seed;
          }}
          onNavigate={navigateSpy}
        />
      </ToastProvider>,
    );

    const interpBtn = await screen.findByRole('button', { name: 'Interpret results' });
    fireEvent.click(interpBtn);
    expect(capturedSeed.current).not.toBeNull();
    expect(capturedSeed.current?.stage).toBe('raw');
    expect(capturedSeed.current?.recordingId).toBe('rec-raw-01');

    cleanup();

    render(
      <ToastProvider>
        <AssistantScreen
          onNavigate={navigateSpy}
          activeContext={capturedSeed.current}
        />
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText(/Raw Uncleaned/i)).toBeInTheDocument());
    expect(screen.getByText(/GelombangAI · Ask your EEG data/i)).toBeInTheDocument();

    // Supporting data table, References drawer, and clean zero-session canvas render properly
    expect(screen.queryByText(/No persisted sessions yet/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Supporting data \(1\)/i }));
    expect(screen.getByText('global_rms_amplitude')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /References \(1\)/i }));
    expect(screen.getByText(/Pending Domain Review/i)).toBeInTheDocument();
    expect(screen.getByText(/MNE overview/i)).toBeInTheDocument();

    // Send prompt and verify fallback + Analysis details drawer + source navigation
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(screen.getByText(/Prepared directly from verified EEG measurements/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Analysis details/i }));
    expect(screen.getByText(/model_digest: sha256:e2b111/i)).toBeInTheDocument();
  });

  it('collapses Python tracebacks into concise Unable to respond alerts and triggers Interpret Batch Results', async () => {
    (window as unknown as { __TAURI_INTERNALS__: Record<string, unknown> }).__TAURI_INTERNALS__ = {
      invoke: invokeMock,
    };

    const interpretBatchSpy = vi.fn();
    render(
      <BatchResultsExplorer
        result={{
          items: [
            { item: 1, label: '0000325.BDF', status: 'MAPPED', issue: null },
            { item: 2, label: '0000888.EDF', status: 'MAPPED', issue: null },
          ],
          normative: 'none',
        }}
        activeItem={null}
        busy={false}
        onSelectPreview={() => {}}
        onOpenExportModal={() => {}}
        selectedItems={[]}
        onToggleSelectItem={() => {}}
        onToggleSelectAll={() => {}}
        onInterpretBatch={interpretBatchSpy}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Interpret Batch Results/i }));
    expect(interpretBatchSpy).toHaveBeenCalledTimes(1);

    cleanup();

    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'probe_ollama_runtime') {
        return {
          status: 'running',
          installed: true,
          version: '0.40.19',
          hardware: { gpu_name: 'RTX 2060', vram_mib: 6144, ram_gb: 32 },
          local_models: [{ name: 'gemma4:e2b', runtime: 'local', size_bytes: 4_590_000_000, size_gb: 4.59, vram_fit: 'fits_vram' }],
          cloud_models: [],
          running_models: [],
          recommended_local: [],
          cloud_key_configured: false,
        };
      }
      if (cmd === 'list_ai_sessions') return [];
      if (cmd === 'build_ai_evidence_packet') {
        return {
          schema_version: '1.0',
          snapshot_id: 'snap-batch-01',
          snapshot_sha256: 'd'.repeat(64),
          stage: 'preprocessed',
          scope: { scope_key: 'batch_qeeg:latest', analysis_kind: 'batch_qeeg', batch_mode: true },
          refs: [
            { id: 'EV-QEEG-ALPHA-ABS', section: 'qeeg', metric: 'alpha_abs_uv2', value: 12.4, unit: 'uV^2', source_artifact: 'batch_summary.csv' },
          ],
          unavailable_sections: [],
          untrusted_notes_filtered: false,
          analysis_revision: 'rev-batch',
          evidence_packet_sha256: 'd'.repeat(64),
        };
      }
      if (cmd === 'run_ai_assistant_chat') {
        throw new Error(
          'python sidecar exited with code 1: Traceback (most recent call last): File "cli.py", line 607 TypeError: boom',
        );
      }
      return null;
    });

    render(
      <ToastProvider>
        <AssistantScreen
          onNavigate={vi.fn()}
          activeContext={{
            scopeKey: 'batch_qeeg:latest',
            batchMode: true,
            analysisKind: 'batch_qeeg',
            label: 'Batch QEEG (2 participants)',
          }}
        />
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText(/Batch Cohort/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Summarize cohort brain map findings/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => expect(screen.getByText('Unable to respond')).toBeInTheDocument());
    expect(screen.getAllByText(/Technical details/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
  });
});
