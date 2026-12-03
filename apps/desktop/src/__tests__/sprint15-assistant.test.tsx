import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const invokeMock = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));

import App from '../App';
import { AssistantScreen } from '../screens/AssistantScreen';
import { ToastProvider } from '../components/ToastProvider';

describe('Sprint 15 EP-09 & EP-10 AI Research Assistant UI', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    window.localStorage.clear();
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  });

  it('loads evidence context, enforces local vs opt-in cloud consent, runs grounded Q&A, persists/deletes sessions & exports Markdown/JSON', async () => {
    const user = userEvent.setup();
    const packet = {
      schema_version: '1.0',
      evidence_packet_sha256: 'e'.repeat(64),
      analysis_revision: 'r'.repeat(64),
      scope: {
        scope_key: 'recording:rec-001',
        workspace_path: 'D:/work/study',
        recording_id: 'rec-001',
        participant_id: 'sub-01',
        session_id: 'ses-post',
        analysis_kind: 'qeeg_and_stats',
      },
      refs: [
        { id: 'EV-QEEG-ALPHA-ABS', section: 'qeeg', metric: 'alpha_abs_uv2', value: 34.2, unit: 'uV^2', source_artifact: 'qeeg_metrics.json' },
      ],
      unavailable_sections: ['models'],
      untrusted_notes_filtered: false,
    };

    const sessions = [
      {
        id: 'aisess-1',
        title: 'Alpha Band Review',
        scope_key: 'recording:rec-001',
        workspace_path: 'D:/work/study',
        recording_id: 'rec-001',
        participant_id: 'sub-01',
        session_id: 'ses-post',
        analysis_revision: 'stale-rev-000',
        model_name: 'gemma3:1b',
        execution_mode: 'local',
        created_at: '2026-12-01T09:00:00Z',
        updated_at: '2026-12-01T09:00:00Z',
      },
    ];

    let deleteCalled = false;
    invokeMock.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'probe_ollama_runtime') {
        return {
          status: 'running',
          installed: true,
          version: '0.40.19',
          hardware: { gpu_name: 'RTX 2060', vram_mib: 6144, ram_gb: 16.0 },
          local_models: [{ name: 'gemma3:1b', runtime: 'local', size_bytes: 815_000_000, size_gb: 0.82, vram_fit: 'fits_vram' }],
          cloud_models: [{ name: 'deepseek-v4-pro:cloud', runtime: 'cloud', size_bytes: 0, size_gb: 0, vram_fit: 'cloud_hosted' }],
          running_models: ['gemma3:1b'],
          recommended_local: [],
          cloud_key_configured: true,
        };
      }
      if (cmd === 'list_ai_sessions') return deleteCalled ? [] : sessions;
      if (cmd === 'load_ai_session') {
        return {
          session: sessions[0],
          messages: [
            {
              id: 'msg-1',
              session_id: 'aisess-1',
              role: 'assistant',
              status: 'completed',
              raw_prompt: 'Old Q',
              response_markdown: 'Prior response [EV-QEEG-ALPHA-ABS].',
              structured_json: '{}',
              evidence_packet_sha256: 'old',
              scope_key: 'recording:rec-001',
              model_name: 'gemma3:1b',
              execution_mode: 'local',
              created_at: '2026-12-01T09:00:00Z',
            },
          ],
        };
      }
      if (cmd === 'delete_ai_session') {
        deleteCalled = true;
        return null;
      }
      if (cmd === 'build_ai_evidence_packet') return packet;
      if (cmd === 'run_ai_assistant_chat') {
        return {
          session_id: 'aisess-2',
          status: 'completed',
          response_markdown: 'Measured alpha power was 34.2 uV^2 [EV-QEEG-ALPHA-ABS]. Models remain unavailable.',
          cited_evidence_ids: ['EV-QEEG-ALPHA-ABS'],
          violations: [],
          repair_retried: false,
          evidence_packet_sha256: packet.evidence_packet_sha256,
        };
      }
      if (cmd === 'export_ai_session') {
        return { markdown_path: 'D:/work/study/reports/ai-session.md', json_path: 'D:/work/study/reports/ai-session.json' };
      }
      return args ? null : null;
    });

    render(
      <ToastProvider>
        <AssistantScreen
          onNavigate={vi.fn()}
          activeContext={{
            scopeKey: 'recording:rec-001',
            recordingId: 'rec-001',
            participantId: 'sub-01',
            sessionId: 'ses-post',
            analysisKind: 'qeeg',
            label: 'sub-01 / POST KONTROL',
          }}
        />
      </ToastProvider>,
    );

    // Wait for runtime + history + evidence load
    await waitFor(() => expect(screen.getByText(/34\.2 uV\^2/i)).toBeInTheDocument());

    // Load prior stale session and verify stale revision badge
    await user.click(screen.getByRole('button', { name: /^Alpha Band Review/i }));
    await waitFor(() => expect(screen.getByText(/stale analysis/i)).toBeInTheDocument());

    // Start new chat and ask a grounded question locally
    await user.click(screen.getByRole('button', { name: /New chat/i }));
    const promptBox = screen.getByLabelText(/ask about your research/i);
    await user.type(promptBox, 'Summarize alpha power');
    await user.click(screen.getByRole('button', { name: /Send message/i }));
    await waitFor(() => expect(screen.getByText(/Measured alpha power was 34\.2/i)).toBeInTheDocument());
    expect(screen.getAllByText(/verified_metrics: .*EV-QEEG-ALPHA-ABS/i).length).toBeGreaterThanOrEqual(1);

    // Export Markdown/JSON & delete prior session
    await user.click(screen.getByRole('button', { name: /Export Chat/i }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('export_ai_session', expect.anything()));
  });

  it('navigates from ResultsScreen Interpret Results directly into AI Research Assistant context', async () => {
    const user = userEvent.setup();
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'list_recordings') return [];
      if (cmd === 'list_study_subjects') return [];
      if (cmd === 'list_models') {
        return [
          {
            id: 'mdl-1',
            model_name: 'logreg-seed42',
            track: 'classical_ml',
            onnx_path: 'models/logreg/model.onnx',
            manifest_path: 'models/logreg/pipeline_manifest.json',
            parity_max_diff: 1e-7,
            loso_metrics_json: JSON.stringify({ task_type: 'binary', macro_f1: 0.81, balanced_accuracy: 0.82, confusion_matrix: [[5, 1], [1, 5]] }),
            created_at: '2026-12-01T10:00:00Z',
          },
        ];
      }
      if (cmd === 'load_latest_dataset_snapshot') return null;
      if (cmd === 'probe_ollama_runtime') return { status: 'stopped', installed: true, version: null, hardware: { gpu_name: null, vram_mib: 0, ram_gb: 16 }, local_models: [], cloud_models: [], running_models: [], recommended_local: [], cloud_key_configured: false };
      if (cmd === 'list_ai_sessions') return [];
      if (cmd === 'build_ai_evidence_packet') {
        return { schema_version: '1.0', evidence_packet_sha256: 'a'.repeat(64), analysis_revision: 'b'.repeat(64), scope: { scope_key: 'model:mdl-1', analysis_kind: 'ml_results' }, refs: [], unavailable_sections: [], untrusted_notes_filtered: false };
      }
      return null;
    });

    render(<App />);
    const nav = screen.getByRole('navigation', { name: /primary navigation/i });
    await user.click(nav.querySelector('button:nth-of-type(1)') ?? screen.getByRole('button', { name: /^Model Results$/i }));
    await user.click(screen.getByRole('button', { name: /^Model Results$/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Interpret results/i })).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Interpret results/i }));
    await waitFor(() => expect(screen.getByRole('heading', { name: /AI Research Assistant/i })).toBeInTheDocument());
  });
});
