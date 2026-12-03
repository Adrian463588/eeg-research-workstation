import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import axe from 'axe-core';
import App from '../App';
import { ToastProvider } from '../components/ToastProvider';
import { VirtualizedDataTable, type VirtualColumn } from '../components/UiControls';
import {
  AnnotationModal,
  ConfirmationDialog,
  ReportExportModal,
  VasPssModal,
} from '../components/WorkstationModals';
import { JobProgress } from '../components/WorkstationPrimitives';
import { computeJobProgress, mapBackendJobStatus } from '../lib/ipc';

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

function baseSessionPayload() {
  return {
    summary: {
      recording_id: 'rec-s09-1',
      participant_id: 'sub-s09',
      consent_ref: 'IRB-S09',
      session_id: 'ses-1',
      protocol_name: 'Stroop',
      raw_rel_path: 'data/raw/rec-s09-1/study_session.edf',
      format: 'edf',
      sha256: 'deadbeefcafebabe1234',
      sfreq_hz: 256,
      duration_s: 20,
      n_channels: 4,
      read_only_verified: true,
      created_at: '2026-11-22T00:00:00Z',
    },
    channels: [
      { id: 'c0', ch_index: 0, name: 'Fp1', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
      { id: 'c1', ch_index: 1, name: 'Fp2', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
      { id: 'c2', ch_index: 2, name: 'F3', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
      { id: 'c3', ch_index: 3, name: 'F4', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
    ],
    events: [],
    canonical_raw_path: 'data/processed/rec-s09-1/canonical_raw.fif',
    latest_run: { id: 'run-s09-1', output_path: 'data/processed/rec-s09-1/epochs-epo.fif' },
    latest_feature: null,
  };
}

describe('Sprint 09 UI/UX Hardening, Micro-Interactions, Async UX & Accessibility', () => {
  it('computes honest indeterminate progress for QUEUED/zero-progress and renders Cancel/Retry states', async () => {
    const user = userEvent.setup();
    expect(mapBackendJobStatus('queued')).toBe('QUEUED');
    expect(mapBackendJobStatus('canceled')).toBe('CANCELLED');
    expect(mapBackendJobStatus('review_required')).toBe('REVIEW_REQUIRED');
    expect(computeJobProgress('QUEUED', 0, 1)).toEqual({ pct: null, indeterminate: true });
    expect(computeJobProgress('RUNNING', 0, 1)).toEqual({ pct: null, indeterminate: true });
    expect(computeJobProgress('RUNNING', 3, 7)).toEqual({ pct: 43, indeterminate: false });

    const onRetry = vi.fn();
    const { rerender } = render(
      <JobProgress
        title="Background Preprocessing"
        activeStep="Queued for worker"
        progressPct={null}
        indeterminate
        status="QUEUED"
        jobId="job-q1"
        onCancel={() => undefined}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('QUEUED');
    expect(screen.getByRole('status')).toHaveTextContent('In progress');
    expect(document.body.textContent).not.toContain('2%');
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');

    rerender(
      <JobProgress
        title="Background Preprocessing"
        activeStep="Bandpass"
        progressPct={43}
        status="RUNNING"
        jobId="job-q1"
        canceling
        onCancel={() => undefined}
      />,
    );
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '43');
    expect(screen.getByRole('button', { name: /canceling/i })).toBeDisabled();

    rerender(
      <JobProgress
        title="Background Preprocessing"
        activeStep="Failed to read epochs"
        progressPct={null}
        status="FAILED"
        jobId="job-q1"
        onRetry={onRetry}
      />,
    );
    await user.click(screen.getByRole('button', { name: /^retry$/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('prevents duplicate job submission on rapid clicks and exposes Back, Breadcrumb, and Active Job Pill navigation', async () => {
    const user = userEvent.setup();
    let startPrepCalls = 0;

    installMockTauri(async (cmd) => {
      if (cmd === 'list_recordings') {
        return [baseSessionPayload().summary];
      }
      if (cmd === 'load_recording_session') {
        return baseSessionPayload();
      }
      if (cmd === 'list_study_subjects' || cmd === 'list_models') return [];
      if (cmd === 'read_signal_window') {
        return { start_s: 0, end_s: 10, total_duration_s: 20, sfreq_hz: 256, unit: 'uV', traces: [], events: [] };
      }
      if (cmd === 'start_preprocessing_job') {
        startPrepCalls += 1;
        await new Promise((r) => setTimeout(r, 80));
        return { job_id: 'job-dup-1', status: 'queued' };
      }
      if (cmd === 'get_job_status') {
        return {
          job_id: 'job-dup-1',
          kind: 'preprocess',
          status: 'running',
          progress: { job_id: 'job-dup-1', stage: 'bandpass', completed_units: 2, total_units: 5, message: 'Filtering' },
          outcome: null,
        };
      }
      return {};
    });

    render(<App />);
    await waitFor(() => expect(screen.getByText(/Multichannel EEG Preview/i)).toBeInTheDocument());

    const backBtn = screen.getByRole('button', { name: /go back/i });
    expect(backBtn).toBeDisabled();
    const breadcrumb = screen.getByRole('navigation', { name: /breadcrumb/i });
    expect(breadcrumb).toHaveTextContent('Overview');

    await user.click(screen.getByRole('button', { name: /^Preprocessing$/i }));
    expect(backBtn).toBeEnabled();
    expect(breadcrumb).toHaveTextContent('Preprocessing');

    const runBtn = screen.getByRole('button', { name: /^Clean EEG$/i });
    fireEvent.click(runBtn);
    fireEvent.click(runBtn);
    await waitFor(() => expect(screen.getByRole('button', { name: /active · preprocessing/i })).toBeInTheDocument());
    expect(startPrepCalls).toBe(1);

    await user.click(screen.getByRole('button', { name: /go back/i }));
    expect(screen.getByText(/Multichannel EEG Preview/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /active · preprocessing/i }));
    expect(breadcrumb).toHaveTextContent('Preprocessing');

    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
    expect(screen.getByText(/Multichannel EEG Preview/i)).toBeInTheDocument();
  });

  it('shows OverviewSkeleton during initial Tauri boot and recovers via Retry Load on boot error', async () => {
    const user = userEvent.setup();
    let resolveList: ((rows: unknown[]) => void) | null = null;
    let attempt = 0;

    installMockTauri(async (cmd) => {
      if (cmd === 'list_recordings') {
        attempt += 1;
        if (attempt === 1) {
          return new Promise((resolve) => {
            resolveList = resolve;
          });
        }
        return [baseSessionPayload().summary];
      }
      if (cmd === 'load_recording_session') return baseSessionPayload();
      if (cmd === 'read_signal_window') {
        return { start_s: 0, end_s: 10, total_duration_s: 20, sfreq_hz: 256, unit: 'uV', traces: [], events: [] };
      }
      return [];
    });

    const { unmount } = render(<App />);
    expect(screen.getByLabelText(/loading workspace overview/i)).toBeInTheDocument();
    await act(async () => {
      resolveList?.([]);
    });
    await waitFor(() => expect(screen.getByText(/no eeg recording loaded/i)).toBeInTheDocument());
    unmount();

    // Error -> Retry Load recovery
    attempt = 0;
    installMockTauri(async (cmd) => {
      if (cmd === 'list_recordings') {
        attempt += 1;
        if (attempt === 1) throw new Error('SQLite lock timeout');
        return [baseSessionPayload().summary];
      }
      if (cmd === 'load_recording_session') return baseSessionPayload();
      if (cmd === 'read_signal_window') {
        return { start_s: 0, end_s: 10, total_duration_s: 20, sfreq_hz: 256, unit: 'uV', traces: [], events: [] };
      }
      return [];
    });

    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/sqlite lock timeout/i);
    await user.click(screen.getByRole('button', { name: /retry load/i }));
    await waitFor(() => expect(screen.getByText(/Multichannel EEG Preview/i)).toBeInTheDocument());
  });

  it('caches PSD & Statistics results across tab switches and restores persisted activeRoute across remount', async () => {
    const user = userEvent.setup();
    let psdCalls = 0;
    let edaCalls = 0;

    installMockTauri(async (cmd) => {
      if (cmd === 'list_recordings') return [baseSessionPayload().summary];
      if (cmd === 'load_recording_session') return baseSessionPayload();
      if (cmd === 'list_study_subjects' || cmd === 'list_models' || cmd === 'list_statistics_runs') return [];
      if (cmd === 'read_signal_window') {
        return { start_s: 0, end_s: 10, total_duration_s: 20, sfreq_hz: 256, unit: 'uV', traces: [], events: [] };
      }
      if (cmd === 'compute_psd') {
        psdCalls += 1;
        return {
          sfreq_hz: 256,
          nyquist_hz: 128,
          fmin_applied_hz: 1,
          fmax_applied_hz: 40,
          signal_source: 'retained_epochs',
          n_channels: 4,
          n_epochs: 12,
          excluded_channels: [],
          unit: 'uV^2/Hz',
          freqs_hz: [2, 6, 10, 20],
          mean_psd_uv2_hz: [12, 8, 6, 1],
          band_summary_uv2: { delta: 4.0, theta: 6.0, alpha: 14.5, beta: 3.2, gamma: 0.8 },
          band_summary_rel_pct: { delta: 14.0, theta: 21.0, alpha: 50.9, beta: 11.2, gamma: 2.9 },
          band_ranges_hz: { delta: [1, 4], theta: [4, 8], alpha: [8, 13], beta: [13, 30], gamma: [30, 40] },
          total_power_uv2: 28.5,
          source_path: 'epochs-epo.fif',
        };
      }
      if (cmd === 'start_eda_correlation_job') {
        edaCalls += 1;
        return { job_id: 'job-eda-cache', status: 'queued' };
      }
      if (cmd === 'get_job_status') {
        return {
          job_id: 'job-eda-cache',
          kind: 'eda_corr',
          status: 'completed',
          progress: { job_id: 'job-eda-cache', stage: 'done', completed_units: 1, total_units: 1, message: 'Done' },
          outcome: {
            status: 'completed',
            result: {
              run_id: 'stat-cache-1',
              eda: {
                recording_id: 'rec-s09-1',
                source_path: 'canonical_raw.fif',
                sfreq_hz: 256,
                n_channels: 2,
                n_samples: 5120,
                duration_s: 20,
                window_start_s: 0,
                window_end_s: 20,
                channel_stats: [
                  { channel: 'Fp1', unit: 'uV', n_samples: 5120, mean: 0, median: 0, std: 4, iqr: 5, min: -12, max: 12, rms: 4, variance: 16, skewness: 0, kurtosis: 0, p5: -8, p95: 8, outlier_pct: 0.5, flatline: false, histogram_counts: [10, 20], histogram_edges: [-10, 0, 10] },
                  { channel: 'Fp2', unit: 'uV', n_samples: 5120, mean: 0, median: 0, std: 4, iqr: 5, min: -12, max: 12, rms: 4, variance: 16, skewness: 0, kurtosis: 0, p5: -8, p95: 8, outlier_pct: 0.5, flatline: false, histogram_counts: [10, 20], histogram_edges: [-10, 0, 10] },
                ],
                missingness: { total_channels: 2, nan_samples: 0, zero_samples: 0, flatline_channels: [], bad_channels: [] },
                normality_summary: { shapiro_alpha: 0.05, tested_channels: 2, normal_channels: 2, non_normal_channels: 0 },
              },
              correlation: {
                method: 'pearson',
                n_channels: 2,
                n_pairs: 1,
                alpha: 0.05,
                multiple_testing_correction: 'fdr_bh',
                channels: ['Fp1', 'Fp2'],
                matrix: [[1, 0.81], [0.81, 1]],
                p_matrix: [[0, 0.001], [0.001, 0]],
                pairs: [{ channel_a: 'Fp1', channel_b: 'Fp2', coeff: 0.81, p_raw: 0.001, p_fdr: 0.001, n: 5120 }],
              },
            },
          },
        };
      }
      return {};
    });

    const first = render(<App />);
    await waitFor(() => expect(screen.getByText(/Multichannel EEG Preview/i)).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /^Feature Explorer$/i }));
    await waitFor(() => expect(psdCalls).toBe(1));
    await user.click(screen.getByRole('button', { name: /^Overview$/i }));
    await user.click(screen.getByRole('button', { name: /^Feature Explorer$/i }));
    expect(psdCalls).toBe(1);

    await user.click(screen.getByRole('button', { name: /^Statistics & EDA$/i }));
    await waitFor(() => expect(edaCalls).toBe(1));
    await waitFor(() => expect(screen.getAllByText(/1 pairs/i).length).toBeGreaterThanOrEqual(1));
    await user.click(screen.getByRole('button', { name: /descriptive eda/i }));
    expect(screen.getByText('Fp1')).toBeInTheDocument();
    await user.click(
      within(screen.getByRole('navigation', { name: /primary navigation/i })).getByRole('button', {
        name: /^Overview$/i,
      }),
    );
    await user.click(screen.getByRole('button', { name: /^Statistics & EDA$/i }));
    expect(edaCalls).toBe(1);
    expect(screen.getByText('Fp1')).toBeInTheDocument();
    expect(window.localStorage.getItem('eeg_ws_active_route_v1')).toBe('statistics');
    first.unmount();

    // Remount restores persisted route from localStorage
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('navigation', { name: /breadcrumb/i })).toHaveTextContent('Statistics & EDA');
    });
  });

  it('implements modal focus trap, focus restoration, Escape close, prop resync, and inline validation', async () => {
    const user = userEvent.setup();

    function ModalHarness() {
      const [confirmOpen, setConfirmOpen] = useState(false);
      const [annOpen, setAnnOpen] = useState(false);
      const [onset, setOnset] = useState(5);
      const [pssOpen, setPssOpen] = useState(false);
      const [reportOpen, setReportOpen] = useState(false);

      return (
        <ToastProvider>
          <button type="button" onClick={() => setConfirmOpen(true)}>
            Open Confirm
          </button>
          <button type="button" onClick={() => setAnnOpen(true)}>
            Open Annotation
          </button>
          <button type="button" onClick={() => setOnset(14)}>
            Change Onset
          </button>
          <button type="button" onClick={() => setPssOpen(true)}>
            Open PSS
          </button>
          <button type="button" onClick={() => setReportOpen(true)}>
            Open Report
          </button>

          <ConfirmationDialog
            open={confirmOpen}
            title="Clear session?"
            description="No raw EEG files are deleted."
            confirmLabel="Yes Clear"
            onCancel={() => setConfirmOpen(false)}
            onConfirm={() => setConfirmOpen(false)}
          />
          <AnnotationModal
            open={annOpen}
            defaultOnsetS={onset}
            onClose={() => setAnnOpen(false)}
            onSave={() => setAnnOpen(false)}
          />
          <VasPssModal
            open={pssOpen}
            initialThreshold={20}
            onClose={() => setPssOpen(false)}
            onApply={() => setPssOpen(false)}
          />
          <ReportExportModal
            open={reportOpen}
            onClose={() => setReportOpen(false)}
            onConfirm={() => setReportOpen(false)}
          />
        </ToastProvider>
      );
    }

    render(<ModalHarness />);
    const openConfirm = screen.getByRole('button', { name: 'Open Confirm' });
    openConfirm.focus();
    await user.click(openConfirm);

    const dialog = screen.getByRole('dialog', { name: 'Clear session?' });
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Tab wraps around inside dialog rather than escaping
    await user.keyboard('{Tab}{Tab}{Tab}{Tab}');
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(openConfirm);

    // Annotation modal inline validation + prop resync
    await user.click(screen.getByRole('button', { name: 'Open Annotation' }));
    const onsetInput = screen.getByLabelText(/onset \(s\)/i);
    expect(onsetInput).toHaveValue(5);
    await user.clear(onsetInput);
    await user.type(onsetInput, '-3');
    expect(onsetInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/onset must be 0 or greater/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save annotation/i })).toBeDisabled();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Change Onset' }));
    await user.click(screen.getByRole('button', { name: 'Open Annotation' }));
    expect(screen.getByLabelText(/onset \(s\)/i)).toHaveValue(14);
    await user.keyboard('{Escape}');

    // PSS inline validation
    await user.click(screen.getByRole('button', { name: 'Open PSS' }));
    const pssInput = screen.getByLabelText(/pss high-stress cutoff/i);
    await user.clear(pssInput);
    await user.type(pssInput, '99');
    expect(pssInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: /apply pss threshold/i })).toBeDisabled();
    await user.keyboard('{Escape}');

    // Report empty title inline validation
    await user.click(screen.getByRole('button', { name: 'Open Report' }));
    const titleInput = screen.getByLabelText(/study title/i);
    await user.clear(titleInput);
    expect(titleInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: /confirm export/i })).toBeDisabled();
  });

  it('virtualizes large tables, supports sorting & filtering, and passes axe-core WCAG checks in jsdom', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    interface SampleRow extends Record<string, unknown> {
      id: string;
      channel: string;
      rms: number;
    }

    const rows200: SampleRow[] = Array.from({ length: 200 }, (_, idx) => ({
      id: `row-${idx}`,
      channel: idx === 199 ? 'O2_TARGET' : `CH_${String(idx).padStart(3, '0')}`,
      rms: 200 - idx,
    }));

    const cols: VirtualColumn<SampleRow>[] = [
      { key: 'channel', label: 'Channel', sortable: true, render: (r) => r.channel },
      { key: 'rms', label: 'RMS (µV)', sortable: true, align: 'right', render: (r) => r.rms.toFixed(1) },
    ];

    const { rerender } = render(
      <ToastProvider>
        <VirtualizedDataTable
          label="Channels Table"
          rows={rows200}
          columns={cols}
          rowKey={(r) => r.id}
          onSelectRow={onSelect}
        />
      </ToastProvider>,
    );

    expect(screen.getByText(/showing 200 of 200 rows \(virtualized\)/i)).toBeInTheDocument();
    const region = screen.getByRole('region', { name: 'Channels Table' });
    const renderedRows = within(region).getAllByRole('row');
    expect(renderedRows.length).toBeLessThan(40);

    // Sort by RMS ascending
    const rmsSortBtn = screen.getByRole('button', { name: /rms/i });
    await user.click(rmsSortBtn);
    expect(rmsSortBtn.closest('th')).toHaveAttribute('aria-sort', 'ascending');
    await user.click(rmsSortBtn);
    expect(rmsSortBtn.closest('th')).toHaveAttribute('aria-sort', 'descending');

    // Filter to specific row & select with keyboard button
    const filterInput = screen.getByLabelText('Filter Channels Table');
    await user.type(filterInput, 'O2_TARGET');
    const targetBtn = screen.getByRole('button', { name: 'O2_TARGET' });
    await user.click(targetBtn);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'row-199' }));

    // Filter no-match state vs empty dataset state
    await user.type(filterInput, '_NONE');
    expect(screen.getByText(/no rows match/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /clear filter/i }));
    expect(screen.getByText(/showing 200 of 200 rows/i)).toBeInTheDocument();

    rerender(
      <ToastProvider>
        <VirtualizedDataTable
          label="Channels Table"
          rows={[]}
          columns={cols}
          rowKey={(r) => r.id}
          emptyTitle="Dataset empty"
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Dataset empty')).toBeInTheDocument();

    // axe-core semantic & ARIA audit on rendered App shell (color-contrast tested in Chromium & WebView2)
    installMockTauri(async (cmd) => {
      if (cmd === 'list_recordings') return [baseSessionPayload().summary];
      if (cmd === 'load_recording_session') return baseSessionPayload();
      if (cmd === 'read_signal_window') {
        return { start_s: 0, end_s: 10, total_duration_s: 20, sfreq_hz: 256, unit: 'uV', traces: [], events: [] };
      }
      return [];
    });

    const appRender = render(<App />);
    await waitFor(() => expect(screen.getByText(/Multichannel EEG Preview/i)).toBeInTheDocument());
    const results = await axe.run(appRender.container, {
      rules: {
        'color-contrast': { enabled: false },
      },
    });
    const seriousOrCritical = results.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious',
    );
    expect(seriousOrCritical).toEqual([]);
  });
});
