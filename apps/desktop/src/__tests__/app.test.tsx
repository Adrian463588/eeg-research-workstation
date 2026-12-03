import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../App';
import { SignalWaveformSvg } from '../components/WorkstationPrimitives';

type MockTauriInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

function installMockTauri(handler: MockTauriInvoke) {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: handler,
    transformCallback: () => 0,
  };
}

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe('EEG Research Workstation Sprint 04 Anti-Dummy & Async IPC', () => {
  it('renders clean empty workspace by default without fake preloaded data or fabricated numbers', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: /primary navigation/i });
    expect(nav).toBeInTheDocument();

    // Must land on clean EmptyState rather than fake INITIAL_RECORDING sub-014_stress_01.edf
    expect(screen.getByText(/no eeg recording loaded/i)).toBeInTheDocument();
    const bodyText = document.body.textContent || '';
    expect(bodyText).not.toContain('sub-014_stress_01.edf');
    expect(bodyText).not.toContain('4f9b2c88d7e10b223a6f4d89e1c47b829d10fa68a1b7c3298c44e993b21c5e14');
  });

  it('never displays fake hardcoded preprocessing, feature, model, or ONNX metrics when unbuilt', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /^Preprocessing$/i }));
    expect(document.body.textContent).not.toContain('342 / 360 (95.0%)');
    expect(document.body.textContent).not.toContain('[342, 8, 1024]');
    expect(document.body.textContent).not.toContain('-41.8 dB');

    await user.click(screen.getByRole('button', { name: /^Model Training$/i }));
    expect(document.body.textContent).not.toContain('0.824');
    expect(screen.getByRole('button', { name: /^Train$/i })).toBeDisabled();

    await user.click(within(screen.getByRole('navigation', { name: /primary navigation/i })).getByRole('button', { name: /^Model Results$/i }));
    expect(document.body.textContent).not.toContain('83.1%');
    expect(document.body.textContent).not.toContain('3.2e-7');
    expect(screen.getByText(/Research classification only, not a clinical diagnosis\./i)).toBeInTheDocument();
  });

  it('probes local files, renders real CSV 50-row preview, rejects unknown binary, and imports via IPC', async () => {
    const user = userEvent.setup();
    const invokeCalls: string[] = [];
    const requestedOffsets: number[] = [];

    installMockTauri(async (cmd, args) => {
      invokeCalls.push(cmd);
      if (cmd === 'list_recordings' || cmd === 'list_study_subjects' || cmd === 'list_models') return [];
      if (cmd === 'generate_sample_file') {
        if (args?.kind === 'unknown_dat') return { path: 'data/samples/vendor_unknown.dat', kind: 'unknown_dat' };
        return { path: 'data/samples/sample_sub015_tabular.csv', kind: 'csv' };
      }
      if (cmd === 'probe_file') {
        const path = String(args?.sourcePath ?? '');
        if (path.endsWith('/A1')) {
          return {
            supported: false,
            format: 'directory',
            recording_files: [{ path: 'D:/A1/case/0000888.BDF', relative_entry: 'case/0000888.BDF', format: 'bdf' }],
          };
        }
        if (path.endsWith('.BDF')) return { supported: true, format: 'bdf', n_channels: 32, sfreq_hz: 200, duration_s: 638 };
        if (path.endsWith('.dat')) {
          return {
            supported: false,
            format: 'dat',
            error_code: 'UNSUPPORTED_FORMAT',
            message: 'Unsupported proprietary format .dat',
            remediation: 'Export EDF/FIF/CSV.',
          };
        }
        return {
          supported: true,
          format: 'csv',
          requires_mapping: true,
          sha256: 'deadbeef12345678',
          columns: ['time_s', 'Fp1', 'Fp2', 'F3', 'F4'],
          preview_rows: [
            { time_s: 0.0, Fp1: 11.2, Fp2: 9.4, F3: 7.1, F4: 6.5 },
            { time_s: 0.0039, Fp1: 12.8, Fp2: 10.1, F3: 7.9, F4: 7.2 },
          ],
        };
      }
      if (cmd === 'import_recording') {
        return {
          recording_id: 'rec-real-015',
          participant_id: 'sub-015',
          consent_ref: 'IRB-2026-015',
          protocol_name: 'Stroop Task',
          format: 'csv',
          sha256: 'deadbeef12345678',
          canonical_raw_path: 'data/processed/rec-real-015/canonical_raw.fif',
          sfreq_hz: 256,
          duration_s: 12,
          channels: [
            { index: 0, name: 'Fp1', ch_type: 'eeg', unit: 'uV', is_bad: false },
            { index: 1, name: 'Fp2', ch_type: 'eeg', unit: 'uV', is_bad: false },
            { index: 2, name: 'F3', ch_type: 'eeg', unit: 'uV', is_bad: false },
            { index: 3, name: 'F4', ch_type: 'eeg', unit: 'uV', is_bad: false },
          ],
          events: [],
        };
      }
      if (cmd === 'read_signal_window') {
        const start = Number(args?.startS);
        requestedOffsets.push(start);
        return {
          start_s: start,
          end_s: start + 10,
          total_duration_s: 12,
          sfreq_hz: 256,
          unit: 'uV',
          montage: String(args?.montage ?? '10-20 Standard'),
          traces: [
            { channel: 'Fp1', is_bad: false, rms_uv: 11.2, ptp_uv: 30, flatline: false, clipping: false, min_uv: [-12, -10, -8], max_uv: [12, 14, 10] },
            { channel: 'Fp2', is_bad: false, rms_uv: 9.4, ptp_uv: 24, flatline: false, clipping: false, min_uv: [-9, -8, -7], max_uv: [9, 10, 8] },
            { channel: 'F3', is_bad: false, rms_uv: 7.1, ptp_uv: 19, flatline: false, clipping: false, min_uv: [-7, -6, -5], max_uv: [7, 8, 6] },
            { channel: 'F4', is_bad: false, rms_uv: 6.5, ptp_uv: 18, flatline: false, clipping: false, min_uv: [-6, -5, -4], max_uv: [6, 7, 5] },
          ],
          events: [],
        };
      }
      return {};
    });

    render(<App />);
    await user.click(within(screen.getByRole('navigation', { name: /primary navigation/i })).getByRole('button', { name: /^Import EEG$/i }));
    const mainArea = screen.getByRole('main');

    await user.type(screen.getByRole('textbox', { name: /local eeg file path/i }), '"D:/A1"');
    await user.click(screen.getByRole('button', { name: /^probe$/i }));
    const recording = await screen.findByRole('button', { name: /0000888\.bdf/i });
    expect(within(mainArea).getByRole('button', { name: /^Import EEG$/i })).toBeDisabled();
    await user.click(recording);
    await waitFor(() => expect(within(mainArea).getByRole('button', { name: /^Import EEG$/i })).toBeEnabled());
    await user.type(screen.getByRole('textbox', { name: /local eeg file path/i }), 'x');
    expect(within(mainArea).getByRole('button', { name: /^Import EEG$/i })).toBeDisabled();

    // Negative unknown binary check via real probe
    const pathInput = screen.getByRole('textbox', { name: /local eeg file path/i });
    await user.clear(pathInput);
    await user.type(pathInput, 'D:/A1/case/unknown.dat');
    await user.click(screen.getByRole('button', { name: /^probe$/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/unsupported proprietary/i);
    });
    expect(within(mainArea).getByRole('button', { name: /^Import EEG$/i })).toBeDisabled();

    // Probe real tabular CSV -> inspects real rows & sha256
    await user.clear(pathInput);
    await user.type(pathInput, 'D:/A1/case/sample.csv');
    await user.click(screen.getByRole('button', { name: /^probe$/i }));
    await waitFor(() => {
      expect(screen.getByText(/deadbeef12345678/)).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /preview first 50 rows/i }));
    expect(screen.getByText(/11\.2/)).toBeInTheDocument();

    await user.click(within(mainArea).getByRole('button', { name: /^Import EEG$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Multichannel EEG Preview/i)).toBeInTheDocument();
    });
    expect(invokeCalls).toContain('import_recording');

    await waitFor(() => {
      expect(invokeCalls).toContain('read_signal_window');
    });
    const previewSvg = screen.getByRole('img', { name: /multichannel eeg trace amplitude/i });
    const tracePaths = Array.from(previewSvg.querySelectorAll('path'));
    expect(tracePaths.length).toBeGreaterThanOrEqual(4);
    for (const p of tracePaths) {
      expect(p).toHaveAttribute('fill', 'none');
      expect(p.getAttribute('d') || '').not.toMatch(/\bZ$/);
    }
    expect(screen.getByText(/4 \/ 4/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Signal Explorer$/i }));
    fireEvent.change(screen.getByRole('slider', { name: /timeline scrubber/i }), { target: { value: '2' } });
    await waitFor(() => expect(requestedOffsets).toContain(2));
    expect(await screen.findByText(/window: 2\.0 s – 12\.0 s/i)).toBeInTheDocument();
  });

  it('keeps preprocessing progress across navigation and waits for the worker to cancel before retrying', async () => {
    const user = userEvent.setup();
    let canceledJobId = '';
    let workerCanceled = false;
    let failMode = false;

    installMockTauri(async (cmd, args) => {
      if (cmd === 'list_recordings') {
        return [
          {
            recording_id: 'rec-live-1',
            participant_id: 'sub-001',
            consent_ref: 'IRB-1',
            session_id: 'ses-1',
            protocol_name: 'Stroop',
            raw_rel_path: 'data/raw/rec-live-1/test.edf',
            format: 'edf',
            sha256: 'abc123',
            sfreq_hz: 256,
            duration_s: 20,
            n_channels: 4,
            read_only_verified: true,
            created_at: '2026-11-20T00:00:00Z',
          },
        ];
      }
      if (cmd === 'load_recording_session') {
        return {
          summary: {
            recording_id: 'rec-live-1',
            participant_id: 'sub-001',
            consent_ref: 'IRB-1',
            session_id: 'ses-1',
            protocol_name: 'Stroop',
            raw_rel_path: 'data/raw/rec-live-1/test.edf',
            format: 'edf',
            sha256: 'abc123',
            sfreq_hz: 256,
            duration_s: 20,
            n_channels: 4,
            read_only_verified: true,
            created_at: '2026-11-20T00:00:00Z',
          },
          channels: [
            { id: 'c0', ch_index: 0, name: 'Fp1', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
            { id: 'c1', ch_index: 1, name: 'Fp2', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
            { id: 'c2', ch_index: 2, name: 'F3', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
            { id: 'c3', ch_index: 3, name: 'F4', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
          ],
          events: [],
          canonical_raw_path: 'data/processed/rec-live-1/canonical_raw.fif',
          latest_run: null,
          latest_feature: null,
        };
      }
      if (cmd === 'list_study_subjects' || cmd === 'list_models') return [];
      if (cmd === 'read_signal_window') {
        return {
          start_s: 0,
          end_s: 10,
          total_duration_s: 20,
          sfreq_hz: 256,
          unit: 'uV',
          traces: [
            { channel: 'Fp1', is_bad: false, rms_uv: 15, ptp_uv: 40, flatline: false, clipping: false, min_uv: [-15, -10], max_uv: [15, 10] },
            { channel: 'Fp2', is_bad: false, rms_uv: 14, ptp_uv: 38, flatline: false, clipping: false, min_uv: [-14, -9], max_uv: [14, 9] },
            { channel: 'F3', is_bad: false, rms_uv: 13, ptp_uv: 35, flatline: false, clipping: false, min_uv: [-13, -8], max_uv: [13, 8] },
            { channel: 'F4', is_bad: false, rms_uv: 12, ptp_uv: 32, flatline: false, clipping: false, min_uv: [-12, -7], max_uv: [12, 7] },
          ],
          events: [],
        };
      }
      if (cmd === 'start_preprocessing_job') {
        if (failMode) throw new Error('Corrupt channel tensor');
        return { job_id: 'job-00001', status: 'queued' };
      }
      if (cmd === 'get_job_status') {
        if (workerCanceled) {
          return { status: 'canceled', outcome: { status: 'canceled', error_code: 'CANCELED' } };
        }
        return {
          job_id: 'job-00001',
          kind: 'preprocess',
          status: 'running',
          progress: { job_id: 'job-00001', stage: 'bandpass', completed_units: 3, total_units: 7, message: 'Step 3 · Bandpass' },
          outcome: null,
        };
      }
      if (cmd === 'cancel_job') {
        canceledJobId = String(args?.jobId ?? '');
        return true;
      }
      return {};
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Multichannel EEG Preview/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^Preprocessing$/i }));
    await user.click(screen.getByRole('button', { name: /^Clean EEG$/i }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/step 3|bandpass|starting/i);
    });
    expect(document.body.textContent).not.toContain('68%');

    await user.click(screen.getByRole('button', { name: /^Overview$/i }));
    await user.click(screen.getByRole('button', { name: /^Preprocessing$/i }));
    expect(screen.getByRole('status')).toHaveTextContent('Step 3 · Bandpass');
    expect(screen.getByRole('button', { name: /cleaning\.\.\./i })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /cancel job/i }));
    expect(canceledJobId).toBe('job-00001');
    expect(screen.getByRole('status')).toHaveTextContent(/cancel/i);
    expect(screen.getByRole('button', { name: /cleaning\.\.\./i })).toBeDisabled();
    workerCanceled = true;
    await waitFor(() => {
      expect(screen.getByText(/pipeline job canceled/i)).toBeInTheDocument();
    });

    // Verify errors are NOT silently swallowed
    failMode = true;
    await user.click(screen.getByRole('button', { name: /^Clean EEG$/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/corrupt channel tensor/i);
    });
  });

  it('persists channel quality, annotations, models leaderboard, ONNX parity, ABSTAIN, and settings IPC', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];

    installMockTauri(async (cmd, args) => {
      calls.push(cmd);
      if (cmd === 'list_recordings') {
        return [{ recording_id: 'rec-2', participant_id: 'sub-002', consent_ref: 'IRB-2', session_id: 'ses-2', protocol_name: 'Task', raw_rel_path: 'r.edf', format: 'edf', sha256: 'abc', sfreq_hz: 256, duration_s: 20, n_channels: 4, read_only_verified: true, created_at: '2026-11-20' }];
      }
      if (cmd === 'load_recording_session') {
        return {
          summary: { recording_id: 'rec-2', participant_id: 'sub-002', consent_ref: 'IRB-2', session_id: 'ses-2', protocol_name: 'Task', raw_rel_path: 'r.edf', format: 'edf', sha256: 'abc', sfreq_hz: 256, duration_s: 20, n_channels: 4, read_only_verified: true, created_at: '2026-11-20' },
          channels: [
            { id: 'c0', ch_index: 0, name: 'Fp1', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
            { id: 'c1', ch_index: 1, name: 'Fp2', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
            { id: 'c2', ch_index: 2, name: 'F3', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
            { id: 'c3', ch_index: 3, name: 'F4', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
          ],
          events: [],
          canonical_raw_path: 'data/processed/rec-2/canonical_raw.fif',
          latest_run: null,
          latest_feature: null,
        };
      }
      if (cmd === 'list_study_subjects') return [];
      if (cmd === 'list_models') {
        return [
          {
            id: 'mdl-real-svm',
            model_name: 'svm_rbf-seed42',
            track: 'classical_ml',
            onnx_path: 'models/svm/onnx_bundle/model.onnx',
            manifest_path: 'models/svm/onnx_bundle/pipeline_manifest.json',
            parity_max_diff: 1.4e-7,
            loso_metrics_json: JSON.stringify({
              macro_f1: 0.912,
              balanced_accuracy: 0.915,
              ece: 0.029,
              confusion_matrix: [[12, 1], [1, 12]],
              inference_latency_ms: 1.1,
              device: 'cpu',
            }),
            created_at: '2026-11-20',
          },
        ];
      }
      if (cmd === 'infer_onnx_verify') {
        if (args?.simulateMismatch) {
          return {
            status: 'ABSTAIN',
            predicted_label: null,
            abstain_reason: 'Channel order mismatch',
            probabilities: {},
            disclaimer: 'RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS',
          };
        }
        return {
          status: 'PREDICTED',
          predicted_label: 'stress_task',
          abstain_reason: '',
          probabilities: { baseline: 0.1, stress_task: 0.9 },
          disclaimer: 'RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS',
        };
      }
      if (cmd === 'workspace_diagnostics') return { offlineMode: true, recordingsCount: 1 };
      if (cmd === 'sidecar_health') return { status: 'ok', python_version: '3.12.13' };
      if (cmd === 'backup_sqlite_db') return { backup_path: 'database/backups/b.sqlite', size_bytes: 1024 };
      return {
        start_s: 0, end_s: 10, total_duration_s: 20, sfreq_hz: 256, unit: 'uV',
        traces: [
          { channel: 'Fp1', is_bad: false, rms_uv: 15, ptp_uv: 30, flatline: false, clipping: false, min_uv: [-15], max_uv: [15] },
          { channel: 'Fp2', is_bad: false, rms_uv: 14, ptp_uv: 28, flatline: false, clipping: false, min_uv: [-14], max_uv: [14] },
          { channel: 'F3', is_bad: false, rms_uv: 13, ptp_uv: 26, flatline: false, clipping: false, min_uv: [-13], max_uv: [13] },
          { channel: 'F4', is_bad: false, rms_uv: 12, ptp_uv: 24, flatline: false, clipping: false, min_uv: [-12], max_uv: [12] },
        ],
        events: [],
      };
    });

    render(<App />);
    await waitFor(() => expect(screen.getByText(/Multichannel EEG Preview/i)).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /^Signal Explorer$/i }));
    await user.click(screen.getByRole('button', { name: /toggle f3 quality/i }));
    await waitFor(() => expect(calls).toContain('set_channel_bad'));

    await user.click(within(screen.getByRole('navigation', { name: /primary navigation/i })).getByRole('button', { name: /^Model Results$/i }));
    expect(screen.getByText('0.912')).toBeInTheDocument();
    await user.click(screen.getByText(/ONNX & offline inference verification/i));
    await user.click(screen.getByRole('button', { name: /simulate channel mismatch/i }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/ABSTAIN/));

    await user.click(screen.getByRole('button', { name: /^Settings$/i }));
    await user.click(screen.getByRole('button', { name: /^Storage$/i }));
    await user.click(screen.getByRole('button', { name: /^Backup database$/i }));
    await waitFor(() => expect(calls).toContain('backup_sqlite_db'));
  });

  it('computes real Welch PSD, extracts Parquet/CSV features, and builds subject-disjoint dataset snapshots', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    const psdSources: string[] = [];
    const summary = { recording_id: 'rec-f1', participant_id: 'sub-001', consent_ref: 'IRB', session_id: 'ses-1', protocol_name: 'Task', raw_rel_path: 'r.edf', format: 'edf', sha256: 'abc', sfreq_hz: 256, duration_s: 20, n_channels: 4, read_only_verified: true, created_at: '2026-11-20' };
    const rawSummary = { ...summary, recording_id: 'rec-raw', raw_rel_path: 'raw.edf' };

    installMockTauri(async (cmd, args) => {
      calls.push(cmd);
      if (cmd === 'list_recordings') {
        return [summary, rawSummary];
      }
      if (cmd === 'load_recording_session') {
        const isRaw = args?.recordingId === 'rec-raw';
        return {
          summary: isRaw ? rawSummary : summary,
          channels: [{ id: 'c0', ch_index: 0, name: 'Fp1', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false }],
          events: [],
          canonical_raw_path: 'data/processed/rec-f1/canonical_raw.fif',
          latest_run: isRaw ? null : { id: 'run-f1', output_path: 'data/processed/rec-f1/epochs_clean-epo.fif' },
          latest_feature: null,
        };
      }
      if (cmd === 'compute_psd') {
        psdSources.push(String(args?.fifPath));
        return {
          sfreq_hz: 256,
          nyquist_hz: 128,
          fmin_applied_hz: 1,
          fmax_applied_hz: 40,
          signal_source: 'retained_epochs',
          n_channels: 4,
          n_epochs: 4,
          excluded_channels: [],
          unit: 'uV^2/Hz',
          freqs_hz: [1, 5, 10, 20, 40],
          mean_psd_uv2_hz: [4.0, 6.0, 14.5, 3.2, 0.8],
          band_summary_uv2: { delta: 4.0, theta: 6.0, alpha: 14.5, beta: 3.2, gamma: 0.8 },
          band_summary_rel_pct: { alpha: 50.88 },
          band_ranges_hz: { delta: [1, 4], theta: [4, 8], alpha: [8, 13], beta: [13, 30], gamma: [30, 40] },
          total_power_uv2: 28.5,
        };
      }
      if (cmd === 'start_feature_extraction_job') {
        return { job_id: 'job-feat-1', status: 'queued' };
      }
      if (cmd === 'get_job_status') {
        return {
          job_id: 'job-feat-1',
          kind: 'features',
          status: 'completed',
          progress: { job_id: 'job-feat-1', stage: 'features', completed_units: 2, total_units: 2, message: 'Done' },
          outcome: {
            job_id: 'job-feat-1',
            status: 'completed',
            artifact_ids: ['feat-1'],
            checksums: {},
            error_code: null,
            diagnostics: null,
            result: {
              parquet_path: 'data/features/rec-f1.parquet',
              csv_path: 'data/features/rec-f1.csv',
              parquet_sha256: 'ff00',
              n_rows: 16,
              schema_columns: [{name: 'rms_uv', type: 'double'}],
              hrv_status: 'omitted_no_ecg_rr',
              faa_status: 'computed',
              summary_rows: [
                { metric: 'RMS Amplitude', column: 'rms_uv', unit: 'µV', category: 'Time-Domain', median: 14.142, min_val: 13.8, max_val: 14.4 },
                { metric: 'Hjorth Mobility', column: 'hjorth_mobility', unit: 'Hz-eq', category: 'Time-Domain', median: 0.245, min_val: 0.21, max_val: 0.28 },
              ],
            },
          },
        };
      }
      if (cmd === 'list_study_subjects') {
        return [
          { recording_id: 'rec-s1', participant_id: 'sub-demo-001', consent_ref: 'IRB-1', session_id: 's1', protocol_stage: 'Baseline', pss_score: 8, threshold_cutoff: 14, label_value: 0, n_epochs: 8, epochs_fif_path: 'e1.fif', epochs_npy_path: 'e1.npy', parquet_path: 'p1.pq' },
          { recording_id: 'rec-s2', participant_id: 'sub-demo-002', consent_ref: 'IRB-2', session_id: 's2', protocol_stage: 'Stressor', pss_score: 22, threshold_cutoff: 14, label_value: 1, n_epochs: 8, epochs_fif_path: 'e2.fif', epochs_npy_path: 'e2.npy', parquet_path: 'p2.pq' },
          { recording_id: 'rec-s3', participant_id: 'sub-demo-003', consent_ref: 'IRB-3', session_id: 's3', protocol_stage: 'Baseline', pss_score: 8, threshold_cutoff: 14, label_value: 0, n_epochs: 8, epochs_fif_path: 'e3.fif', epochs_npy_path: 'e3.npy', parquet_path: 'p3.pq' },
          { recording_id: 'rec-s4', participant_id: 'sub-demo-004', consent_ref: 'IRB-4', session_id: 's4', protocol_stage: 'Stressor', pss_score: 22, threshold_cutoff: 14, label_value: 1, n_epochs: 8, epochs_fif_path: 'e4.fif', epochs_npy_path: 'e4.npy', parquet_path: 'p4.pq' },
        ];
      }
      if (cmd === 'build_dataset_snapshot') {
        return {
          manifest_path: 'data/datasets/latest/dataset_manifest.json',
          features_table_path: 'data/datasets/latest/features_epoch_wide.parquet',
          epochs_tensor_path: 'data/datasets/latest/epochs_tensor.npy',
          dataset_sha256: 'abc123def456',
          n_folds: 4,
          n_subjects: 4,
          synthetic: false,
          split_strategy: 'loso',
          audit: { n_folds: 4, shared_subjects_count: 0, shared_sessions_count: 0, leakage_free: true },
        };
      }
      if (cmd === 'list_models') return [];
      return {
        start_s: 0, end_s: 10, total_duration_s: 20, sfreq_hz: 256, unit: 'uV',
        traces: [{ channel: 'Fp1', is_bad: false, rms_uv: 14.1, ptp_uv: 40, flatline: false, clipping: false, min_uv: [-14], max_uv: [14] }],
        events: [],
      };
    });

    render(<App />);
    await waitFor(() => expect(screen.getByText(/Multichannel EEG Preview/i)).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /^Feature Explorer$/i }));
    await waitFor(() => expect(calls).toContain('compute_psd'));
    expect(psdSources).toEqual(['data/processed/rec-f1/epochs_clean-epo.fif']);
    expect(screen.getByText(/14\.500 µV²/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Export Features$/i }));
    await waitFor(() => {
      expect(screen.getByText('14.142')).toBeInTheDocument();
      expect(screen.getByText(/hjorth mobility/i)).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /time-domain stats/i }));
    expect(screen.getByText('14.142')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Welch PSD Spectrum$/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /parquet schema/i }));
    expect(screen.getByText('rms_uv')).toBeInTheDocument();

    await user.click(within(screen.getByRole('navigation', { name: /primary navigation/i })).getByRole('button', { name: /^Datasets & Labels$/i }));
    await user.click(screen.getByRole('button', { name: /^Prepare dataset$/i }));
    await waitFor(() => {
      expect(calls).toContain('build_dataset_snapshot');
      expect(screen.getByText(/0 overlap across 4 folds/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^Model Training$/i }));
    expect(screen.getByRole('button', { name: /^Train$/i })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: /^Overview$/i }));
    await user.selectOptions(screen.getByRole('combobox', { name: /switch saved recording/i }), 'rec-raw');
    await screen.findByRole('heading', { name: /raw\.edf/i });
    await user.click(screen.getByRole('button', { name: /^Feature Explorer$/i }));
    expect(screen.getByRole('button', { name: /export features/i })).toBeDisabled();
    expect(screen.queryByRole('img', { name: /welch psd/i })).not.toBeInTheDocument();
    expect(psdSources).toEqual(['data/processed/rec-f1/epochs_clean-epo.fif']);
  });

  it('computes 32ch EDA & correlation matrix (496 pairs), blocks pseudoreplication, and exports CSV/XLSX/PDF/HTML', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    const ch32 = Array.from({ length: 32 }, (_, i) => (i < 16 ? `Ch${i + 1}-A1` : `Add_lead${i - 15}`));
    const corrMatrix = ch32.map((_, r) => ch32.map((__, c) => (r === c ? 1.0 : Number((0.45 - Math.abs(r - c) * 0.01).toFixed(4)))));
    const pairs = [] as Array<{ channel_a: string; channel_b: string; coefficient: number; n_valid: number; method: string; status: string }>;
    for (let i = 0; i < 32; i++) {
      for (let j = i + 1; j < 32; j++) {
        pairs.push({
          channel_a: ch32[i],
          channel_b: ch32[j],
          coefficient: corrMatrix[i][j],
          n_valid: 127600,
          method: 'pearson',
          status: 'ok',
        });
      }
    }

    installMockTauri(async (cmd) => {
      calls.push(cmd);
      if (cmd === 'list_recordings') {
        return [{
          recording_id: 'rec-888',
          participant_id: 'sub-0000888',
          consent_ref: 'LOCAL-IRB',
          session_id: 'ses-888',
          protocol_name: 'EEG32 Unlabeled',
          raw_rel_path: 'data/raw/rec-888/0000888.EDF',
          format: 'edf',
          sha256: 'ffab54b2f0a5',
          sfreq_hz: 200,
          duration_s: 638,
          n_channels: 32,
          read_only_verified: true,
          created_at: '2026-11-20',
        }];
      }
      if (cmd === 'load_recording_session') {
        return {
          summary: {
            recording_id: 'rec-888',
            participant_id: 'sub-0000888',
            consent_ref: 'LOCAL-IRB',
            session_id: 'ses-888',
            protocol_name: 'EEG32 Unlabeled',
            raw_rel_path: 'data/raw/rec-888/0000888.EDF',
            format: 'edf',
            sha256: 'ffab54b2f0a5',
            sfreq_hz: 200,
            duration_s: 638,
            n_channels: 32,
            read_only_verified: true,
            created_at: '2026-11-20',
          },
          channels: ch32.map((name, idx) => ({ id: `c${idx}`, ch_index: idx, name, ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false })),
          events: [],
          canonical_raw_path: 'data/processed/rec-888/canonical_raw.fif',
          latest_run: null,
          latest_feature: null,
        };
      }
      if (cmd === 'list_study_subjects' || cmd === 'list_models' || cmd === 'list_statistics_runs') return [];
      if (cmd === 'start_eda_correlation_job') return { job_id: 'job-eda-1', status: 'queued' };
      if (cmd === 'start_statistical_test_job') return { job_id: 'job-stat-1', status: 'queued' };
      if (cmd === 'get_job_status') {
        if (calls.includes('start_statistical_test_job')) {
          return {
            job_id: 'job-stat-1',
            kind: 'stat_test',
            status: 'completed',
            progress: { job_id: 'job-stat-1', stage: 'statistics', completed_units: 2, total_units: 2, message: 'Done' },
            outcome: {
              job_id: 'job-stat-1',
              status: 'completed',
              artifact_ids: ['stat-run-1'],
              checksums: {},
              error_code: null,
              diagnostics: null,
              result: {
                run_id: 'stat-run-1',
                test_result: {
                  status: 'NOT_ESTIMABLE',
                  design: 'welch_t',
                  test_name: 'welch_t',
                  reason: 'Only 1 participant/condition available; single unlabeled recording cannot estimate between-condition inference without pseudoreplication.',
                  effective_n: 1,
                  raw_observation_count: 1,
                  statistic: null,
                  df: null,
                  p_raw: null,
                  p_adjusted: null,
                  effect_size: null,
                  ci_low: null,
                  ci_high: null,
                  posthoc: [],
                  assumptions: { warnings: ['Unlabeled single recording'] },
                },
              },
            },
          };
        }
        return {
          job_id: 'job-eda-1',
          kind: 'eda_correlation',
          status: 'completed',
          progress: { job_id: 'job-eda-1', stage: 'correlation', completed_units: 3, total_units: 3, message: 'Done' },
          outcome: {
            job_id: 'job-eda-1',
            status: 'completed',
            artifact_ids: ['stat-run-1'],
            checksums: {},
            error_code: null,
            diagnostics: null,
            result: {
              run_id: 'stat-run-1',
              eda: {
                status: 'ok',
                n_channels: 32,
                sfreq_hz: 200,
                window_start_s: 0,
                window_end_s: 638,
                duration_analyzed_s: 638,
                unit: 'µV',
                terminology_note: 'EDA refers strictly to Exploratory Data Analysis (descriptive signal/feature distributions), NOT Electrodermal Activity.',
                channel_stats: ch32.map((c, idx) => ({
                  channel: c,
                  unit: 'µV',
                  is_bad: false,
                  n_total: 127600,
                  n_valid: 127600,
                  missing_count: 0,
                  missing_pct: 0,
                  mean: idx * 0.1,
                  sd: 14.2,
                  variance: 201.64,
                  min: -88,
                  max: 92,
                  median: 0.05,
                  q1: -7.5,
                  q3: 7.5,
                  iqr: 15.0,
                  histogram_counts: [10, 40, 80, 40, 10],
                  histogram_edges: [-90, -54, -18, 18, 54, 90],
                })),
                feature_summary: null,
              },
              correlation: {
                status: 'ok',
                n_channels: 32,
                n_pairs: 496,
                channels: ch32,
                method: 'pearson',
                sfreq_hz: 200,
                window_start_s: 0,
                window_end_s: 638,
                matrix: corrMatrix,
                pairs,
                excluded_or_bad_channels: [],
                p_value_policy: 'Descriptive sensor-space correlation only (sample-level p-values suppressed to avoid temporal-autocorrelation inflation).',
                caveat: 'Sensor-space EEG correlation is descriptive associative coupling and does not establish causal neural connectivity or brain-source directionality.',
              },
            },
          },
        };
      }
      if (cmd === 'export_statistics_report') {
        return {
          status: 'ok',
          csv_path: 'reports/stats/stat_descriptives.csv',
          xlsx_path: 'reports/stats/stat_report.xlsx',
          pdf_path: 'reports/stats/stat_report.pdf',
          html_path: 'reports/stats/stat_report.html',
        };
      }
      return {
        start_s: 0, end_s: 10, total_duration_s: 638, sfreq_hz: 200, unit: 'uV',
        traces: [{ channel: 'Ch1-A1', is_bad: false, rms_uv: 14.2, ptp_uv: 180, flatline: false, clipping: false, min_uv: [-88], max_uv: [92] }],
        events: [],
      };
    });

    render(<App />);
    await waitFor(() => expect(screen.getByText(/Multichannel EEG Preview/i)).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /^Statistics & EDA$/i }));
    await waitFor(() => expect(calls).toContain('start_eda_correlation_job'));
    expect(screen.getAllByText(/496 pairs/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Exploratory Data Analysis summarizes EEG signals/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /descriptive eda/i }));
    expect(screen.getByText('Ch1-A1')).toBeInTheDocument();
    expect(screen.getByText('Add_lead16')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /correlation matrix/i }));
    expect(screen.getByText(/Interactive 32x32 Correlation Heatmap/i)).toBeInTheDocument();
    expect(screen.getAllByText(/does not establish causal neural connectivity/i).length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: /statistical tests/i }));
    await user.click(screen.getByRole('button', { name: /run statistical test/i }));
    await waitFor(() => expect(screen.getAllByText(/NOT_ESTIMABLE/i).length).toBeGreaterThanOrEqual(1));

    await user.click(screen.getByRole('button', { name: /export & report/i }));
    await user.click(screen.getByRole('button', { name: /generate csv \/ xlsx \/ pdf \/ html/i }));
    await waitFor(() => {
      expect(calls).toContain('export_statistics_report');
      expect(screen.getByText(/stat_report\.xlsx/i)).toBeInTheDocument();
    });
  }, 15000);

  it('renders raw-vs-clean waveform traces as single open strokes without closed double polygons', () => {
    render(
      <SignalWaveformSvg
        channels={[
          {
            index: 0,
            name: 'Fp1-A1',
            type: 'EEG',
            isBad: false,
            visible: true,
            color: '#7DC8F0',
          },
        ]}
        traces={[
          { channel: 'Fp1-A1', is_bad: false, rms_uv: 11.2, ptp_uv: 28, flatline: false, clipping: false, min_uv: [-14, -8, -11], max_uv: [12, 10, 9] },
        ]}
        compareTraces={[
          { channel: 'Fp1-A1', is_bad: false, rms_uv: 14.7, ptp_uv: 40, flatline: false, clipping: false, min_uv: [-22, -16, -19], max_uv: [21, 18, 20] },
        ]}
        gainUv={50}
        offsetS={0}
        mode="raw-vs-clean"
      />,
    );

    const svg = screen.getByRole('img', { name: /multichannel eeg trace amplitude/i });
    const paths = Array.from(svg.querySelectorAll('path'));
    expect(paths).toHaveLength(2);
    for (const path of paths) {
      expect(path).toHaveAttribute('fill', 'none');
      expect(path.getAttribute('d') || '').not.toMatch(/\bZ$/);
    }
    expect(paths[0]).toHaveAttribute('stroke-dasharray', '3 2');
    expect(paths[1]).not.toHaveAttribute('stroke-dasharray');
  });

  it('enforces batch EDF/BDF disambiguation, approval gate, and honest result states on BatchScreen', async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];

    installMockTauri(async (cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === 'list_recordings' || cmd === 'list_study_subjects' || cmd === 'list_models') return [];
      if (cmd === 'pick_batch_paths') {
        if (args?.kind === 'folder') return ['D:/BatchOut'];
        return [];
      }
      if (cmd === 'scan_batch_sources') {
        return {
          sources: ['C:/study/cohort.zip'],
          signature: 'sig-cohort-1',
          member_count: 3,
          expanded_bytes: 2 * 1024 * 1024,
          ignored: { nested_archive: 1 },
          groups: [
            {
              id: 'rec-0001',
              folder: 'Study/A1',
              stem: '0001',
              participant: 'sub-0001',
              selected: null,
              alternatives: [
                { ref: '0:Study/A1/EEG32EDFCase/0001.EDF', path: 'Study/A1/EEG32EDFCase/0001.EDF', bytes: 1024 },
                { ref: '0:Study/A1/EEG32BDFCase/0001.BDF', path: 'Study/A1/EEG32BDFCase/0001.BDF', bytes: 1024 },
              ],
            },
          ],
        };
      }
      if (cmd === 'start_research_job') return { job_id: 'job-measure', status: 'queued' };
      if (cmd === 'get_job_status' && args?.jobId === 'job-measure') return {
        job_id: 'job-measure', kind: 'research', status: 'completed',
        outcome: { job_id: 'job-measure', status: 'completed', artifact_ids: [], result: {
          signature: 'sig-cohort-1', validated_recordings: 1, duration_s: 12, channels: ['Cz'],
          source_folders: { Study: 1 }, recordings: [{ recording_id: 'rec-0001', verified: true, sfreq_hz: 200, duration_s: 12, channels: ['Cz'] }],
          workbooks: [],
        } },
      };
      if (cmd === 'start_batch_job') return { job_id: 'job-batch-1', status: 'queued' };
      if (cmd === 'get_job_status') {
        return {
          job_id: 'job-batch-1',
          kind: 'batch',
          status: 'completed',
          progress: { job_id: 'job-batch-1', stage: 'recorded', completed_units: 1, total_units: 1, message: 'rec-0001 · SUCCEEDED' },
          outcome: {
            job_id: 'job-batch-1',
            status: 'completed',
            artifact_ids: [],
            checksums: {},
            error_code: null,
            diagnostics: null,
            result: {
              path: 'D:/BatchOut/batch-1',
              state: 'COMPLETED',
              elapsed_s: 1.4,
              succeeded: 1,
              failed: 0,
              skipped: 0,
              reused: 0,
              statistics: { status: 'BLOCKED', reason: 'Verified study conditions are required.' },
              supervised_ml: { status: 'BLOCKED', reason: 'Verified labels and subject-aware split validation are required before training.' },
              records: [{ recording_id: 'rec-0001', participant_id: 'sub-0001', session_id: 'ses-01', status: 'SUCCEEDED' }],
            },
          },
        };
      }
      if (cmd === 'open_batch_result') return null;
      return null;
    });

    render(<App />);
    await user.click(screen.getByRole('button', { name: /batch eeg/i }));

    await user.type(screen.getByLabelText(/local source path/i), 'C:/study/cohort.zip');
    await user.click(screen.getByRole('button', { name: /scan recordings/i }));

    await waitFor(() => expect(screen.getByText(/step 2 — research overview/i)).toBeInTheDocument());
    expect(await screen.findByText(/1 \/ 1 valid/i)).toBeInTheDocument();
    expect(screen.getByText(/1 nested archive entries skipped/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /review recordings/i }));
    await user.click(screen.getByRole('button', { name: /choose bdf for unresolved pairs/i }));
    await user.click(screen.getByRole('button', { name: /continue to configuration/i }));

    await user.click(screen.getByRole('button', { name: /choose output folder/i }));
    await waitFor(() => expect(screen.getByLabelText(/output folder/i)).toHaveValue('D:/BatchOut'));
    await user.click(screen.getByRole('button', { name: /^review & start$/i }));

    const runBtn = screen.getByRole('button', { name: /start batch processing/i });
    expect(runBtn).toBeDisabled();

    await user.click(screen.getByLabelText(/approve participant mappings, sources and processing settings/i));
    expect(runBtn).toBeEnabled();

    await user.click(runBtn);
    await waitFor(() => expect(screen.getByText(/1 succeeded · 0 failed/i)).toBeInTheDocument());
    expect(screen.getByText(/supervised ml blocked/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /open batch report/i }));
    expect(calls.some((c) => c.cmd === 'open_batch_result' && c.args?.report === true)).toBe(true);
  }, 15000);

  it('admits HEADER_COUNT_MISMATCH directly, gates mid-record RECOVERABLE_PARTIAL, and blocks CORRUPT_UNSUPPORTED', async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    let mode: 'header_mismatch' | 'partial' | 'corrupt' = 'header_mismatch';

    installMockTauri(async (cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === 'list_recordings' || cmd === 'list_study_subjects' || cmd === 'list_models') return [];
      if (cmd === 'load_latest_dataset_snapshot') return null;
      if (cmd === 'probe_file') {
        if (mode === 'corrupt') {
          return {
            supported: false,
            format: 'edf',
            requires_mapping: false,
            error_code: 'INVALID_EEG_FILE',
            message: 'The file contains only a fixed header and no signal data.',
            source_integrity: { status: 'CORRUPT_UNSUPPORTED', declared_duration_s: null, validated_duration_s: null },
          };
        }
        if (mode === 'header_mismatch') {
          return {
            supported: true,
            format: 'bdf',
            requires_mapping: false,
            sha256: 'sha-contec-bdf',
            n_channels: 32,
            sfreq_hz: 200,
            duration_s: 673,
            parser_warnings: [
              'Header declares 743 data records (743 s), but payload contains 673 complete whole records (673 s) with 0 trailing bytes. Importing verified complete records without altering source bytes.',
            ],
            source_integrity: {
              status: 'HEADER_COUNT_MISMATCH',
              declared_duration_s: 743,
              available_duration_s: 673,
              validated_duration_s: 673,
              missing_interval_s: [673, 743],
              declared_records: 743,
              records: 673,
              trailing_bytes: 0,
              incomplete: true,
              header_count_mismatch: true,
            },
          };
        }
        return {
          supported: false,
          format: 'bdf',
          requires_mapping: false,
          sha256: 'sha-partial-bdf',
          error_code: 'CORRUPT_SOURCE',
          message: 'Header declares 12 data records; payload contains 11 complete records and 320 trailing bytes.',
          source_integrity: {
            status: 'RECOVERABLE_PARTIAL',
            declared_duration_s: 12,
            available_duration_s: 11,
            validated_duration_s: 11,
            missing_interval_s: [11, 12],
            declared_records: 12,
            records: 11,
            trailing_bytes: 320,
          },
        };
      }
      if (cmd === 'import_recording') {
        const isPartial = Boolean(args?.allowPartial);
        return {
          recording_id: isPartial ? 'rec-partial-ui' : 'rec-contec-ui',
          participant_id: 'sub-001',
          format: 'bdf',
          sha256: isPartial ? 'sha-partial-bdf' : 'sha-contec-bdf',
          raw_copy_path: isPartial ? 'D:/ws/raw/trunc.bdf' : 'D:/ws/raw/0000361.BDF',
          canonical_raw_path: 'D:/ws/processed/canonical_raw.fif',
          sfreq_hz: 200,
          n_samples: isPartial ? 2200 : 134600,
          duration_s: isPartial ? 11 : 673,
          source_integrity: isPartial
            ? { status: 'RECOVERABLE_PARTIAL', incomplete: true, approved_partial: true, reviewer: 'Dr. QA' }
            : { status: 'HEADER_COUNT_MISMATCH', incomplete: true, header_count_mismatch: true },
          channels: [{ index: 0, name: 'Fp1-A1', ch_type: 'eeg', unit: 'uV', is_bad: false }],
          events: [],
        };
      }
      return null;
    });

    render(<App />);
    const navImport = within(screen.getByRole('navigation', { name: /primary navigation/i })).getByRole('button', { name: /^Import EEG$/i });
    await user.click(navImport);
    const mainImport = screen.getByRole('main');
    const pathInput = screen.getByLabelText(/local eeg file path/i);
    await user.type(pathInput, 'D:/Study/0000361.BDF');
    await user.click(screen.getByRole('button', { name: /^probe$/i }));

    expect(await screen.findByText(/header notice · ready/i)).toBeInTheDocument();
    const directImportBtn = within(mainImport).getByRole('button', { name: /^Import EEG$/i });
    expect(directImportBtn).toBeEnabled();
    await user.click(directImportBtn);
    await waitFor(() =>
      expect(calls.some((c) => c.cmd === 'import_recording' && c.args?.sourcePath === 'D:/Study/0000361.BDF')).toBe(true),
    );
    const directCall = calls.find((c) => c.cmd === 'import_recording' && c.args?.sourcePath === 'D:/Study/0000361.BDF');
    expect(directCall?.args?.allowPartial).toBeUndefined();

    mode = 'partial';
    await user.click(within(screen.getByRole('navigation', { name: /primary navigation/i })).getByRole('button', { name: /^Import EEG$/i }));
    const pathInputMid = screen.getByLabelText(/local eeg file path/i);
    await user.clear(pathInputMid);
    await user.type(pathInputMid, 'D:/Study/truncated.bdf');
    await user.click(screen.getByRole('button', { name: /^probe$/i }));

    expect(await screen.findByText(/11–12 s/i)).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('button', { name: /^Import EEG$/i })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /review partial import/i }));
    const importPartialBtn = screen.getByRole('button', { name: /import verified partial prefix/i });
    expect(importPartialBtn).toBeDisabled();

    await user.type(screen.getByLabelText(/researcher name/i), 'Dr. QA');
    await user.click(screen.getByLabelText(/i approve saving only/i));
    expect(importPartialBtn).toBeEnabled();

    await user.click(importPartialBtn);
    await waitFor(() =>
      expect(calls.some((c) => c.cmd === 'import_recording' && c.args?.sourcePath === 'D:/Study/truncated.bdf')).toBe(true),
    );
    const partialCall = calls.find((c) => c.cmd === 'import_recording' && c.args?.sourcePath === 'D:/Study/truncated.bdf');
    expect(partialCall?.args).toMatchObject({
      sourcePath: 'D:/Study/truncated.bdf',
      allowPartial: true,
      partialReviewer: 'Dr. QA',
      expectedSha256: 'sha-partial-bdf',
    });

    mode = 'corrupt';
    await user.click(screen.getByRole('button', { name: /^Import EEG$/i }));
    const pathInput2 = screen.getByLabelText(/local eeg file path/i);
    await user.clear(pathInput2);
    await user.type(pathInput2, 'D:/Study/0000360.EDF');
    await user.click(screen.getByRole('button', { name: /^probe$/i }));
    expect(await screen.findByText(/CORRUPT_UNSUPPORTED/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /review partial import/i })).not.toBeInTheDocument();
  });
});
