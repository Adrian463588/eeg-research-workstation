import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { QeegScreen } from '../screens/QeegScreen';
import { InteractiveQeeg, type ChannelReview } from '../screens/InteractiveQeeg';

type MockTauriInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

function installMockTauri(handler: MockTauriInvoke) {
  (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener: () => undefined,
  };
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: handler,
    transformCallback: () => 0,
  };
}

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  delete (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__;
  localStorage.clear();
});

const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const CHANNEL_DETAILS: ChannelReview[] = [
  { channel: 'Fp1-A1', type: 'eeg', site: 'Fp1', reference: 'A1', coordinate_m: [-0.029, 0.083, -0.003], region: 'Frontal', qc: 'GOOD', eligible: true, metrics: { std_uv: 12.0, ptp_uv: 48.0, clip_fraction: 0 } },
  { channel: 'Fp2-A2', type: 'eeg', site: 'Fp2', reference: 'A2', coordinate_m: [0.029, 0.083, -0.003], region: 'Frontal', qc: 'GOOD', eligible: true, metrics: { std_uv: 11.4, ptp_uv: 44.2, clip_fraction: 0 } },
  { channel: 'O1-A1', type: 'eeg', site: 'O1', reference: 'A1', coordinate_m: [-0.029, -0.083, -0.003], region: 'Occipital', qc: 'REVIEW', reason: 'high_line_noise', eligible: true, metrics: { std_uv: 18.2, ptp_uv: 82.0, clip_fraction: 0 } },
  { channel: 'Add_lead1', type: 'eeg', site: null, reference: null, coordinate_m: null, region: 'Unknown', qc: 'BAD', reason: 'flatline', eligible: false, metrics: { std_uv: 0.01, ptp_uv: 0.04, clip_fraction: 0 } },
];

describe('Sprint 12 QEEG Montage Repair & Interactive Signal Explorer', () => {
  it('guides MONTAGE_REVIEW_REQUIRED -> 1-click proposal loading -> EEG32 preset & log-power export table', async () => {
    const user = userEvent.setup();
    const qeegRequests: Array<Record<string, unknown>> = [];

    installMockTauri(async (cmd, args) => {
      if (cmd === 'qeeg_command') {
        const req = (args?.request ?? {}) as Record<string, unknown>;
        qeegRequests.push(req);
        if (req.action === 'catalog') {
          return {
            records: [{ recording_id: 'rec-s12-01', participant_id: 'sub-001', session_id: 'ses-01', conditions: [], review_id: null }],
            unavailable: [],
            normative: 'BLOCKED — VALIDATED REFERENCE REQUIRED',
          };
        }
        if (req.action === 'inspect') {
          const montage = (req.montage ?? {}) as Record<string, unknown>;
          const verified = montage.standard === 'standard_1020' && Boolean(montage.use_proposals) && Boolean(montage.reviewer);
          return {
            channels: ['Fp1-A1', 'Fp2-A2', 'O1-A1', 'Add_lead1'],
            excluded: {},
            passband_hz: [1, 45],
            reference: 'recorded',
            duration_s: 24,
            channel_details: CHANNEL_DETAILS,
            montage: verified
              ? {
                  source: 'standard_1020',
                  issue: null,
                  mapping: { 'Fp1-A1': 'Fp1', 'Fp2-A2': 'Fp2', 'O1-A1': 'O1' },
                  spatial_exclusions: { Add_lead1: 'unverified_position' },
                }
              : {
                  source: 'unavailable',
                  issue: 'No complete digitized head-frame montage. Review a standard montage against the recording.',
                  code: 'MONTAGE_REVIEW_REQUIRED',
                  mapping: {},
                  spatial_exclusions: {},
                },
          };
        }
        if (req.action === 'preview') {
          return {
            png: PNG_1PX,
            folder: 'D:/Research/qeeg-run-1/item-0',
            status: 'MAPPED',
            issue: null,
            excluded: [{ Add_lead1: 'unverified_position' }],
            manifest_sha256: 'abc123def456',
            rows: [
              { role: 'Recording', channel: 'Fp1-A1', band: 'Alpha1', absolute_uv2: 24.5, relative_percent: 38.2, log_power_db: 13.89, status: 'ok' },
              { role: 'Recording', channel: 'Fp2-A2', band: 'Alpha1', absolute_uv2: 23.9, relative_percent: 37.9, log_power_db: 13.78, status: 'ok' },
            ],
          };
        }
      }
      if (cmd === 'start_qeeg_job') {
        qeegRequests.push((args?.request ?? {}) as Record<string, unknown>);
        return { job_id: 'job-qeeg-s12', run_id: 'qeeg-1795-1-0' };
      }
      if (cmd === 'get_job_status') {
        return {
          job_id: 'job-qeeg-s12',
          kind: 'qeeg',
          status: 'completed',
          outcome: { status: 'completed', result: { items: [{ item: 0, label: 'sub-001 / ses-01', status: 'MAPPED', issue: null }], normative: 'BLOCKED — VALIDATED REFERENCE REQUIRED' } },
        };
      }
      return {};
    });

    const { container } = render(<QeegScreen recordingId="rec-s12-01" />);
    await user.click(screen.getByRole('button', { name: /use current cleaned recording/i }));
    await user.click(await screen.findByRole('button', { name: /inspect electrodes/i }));

    expect(await screen.findByText(/MONTAGE_REVIEW_REQUIRED/i)).toBeInTheDocument();
    expect(screen.getByText(/review channel positions and reference labels/i)).toBeInTheDocument();

    // Load reviewed standard 10-20 proposals, enter reviewer, and re-inspect
    await user.click(screen.getByRole('button', { name: /load reviewed standard 10–20 proposals/i }));
    await user.type(screen.getByLabelText(/montage reviewer/i), 'Dr. Reviewer');
    await user.click(screen.getByRole('button', { name: /inspect electrodes/i }));

    expect(await screen.findByText(/verified geometry · standard_1020/i)).toBeInTheDocument();
    expect(screen.getByText(/unverified spatial positions · Add_lead1/i)).toBeInTheDocument();

    // Expand Welch settings -> select EEG32 6-band preset + enable Log power
    await user.click(screen.getByText(/welch and figure settings/i));
    await user.selectOptions(screen.getByLabelText(/band preset/i), 'eeg32');
    await user.click(screen.getByLabelText(/include log power/i));

    await user.click(screen.getByRole('button', { name: /generate qeeg/i }));
    await user.click(await screen.findByRole('button', { name: /view results/i }));

    expect(await screen.findByText(/independent per-band color scales/i)).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /log \(db re 1 µv²\)/i })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: /scrollable channel power/i })).getByText('24.500')).toBeInTheDocument();

    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
  });

  it('supports channel QC, UPDATING + cancel/retry, overlay checks, dual cursors, spectrogram, movie, keyboard shortcuts, and WCAG', async () => {
    const user = userEvent.setup();
    let modeOverrideIssue: string | undefined;
    let holdJob = true;
    let returnUnavailableFrame = false;

    installMockTauri(async (cmd, args) => {
      if (cmd === 'qeeg_command') {
        const req = (args?.request ?? {}) as Record<string, unknown>;
        if (req.action === 'waveform') {
          const chs = (req.channels as string[]) ?? [];
          const hasCursors = Array.isArray(req.cursors_s) && req.cursors_s.length > 0;
          return {
            start_s: (req.time_range_s as number[])[0],
            end_s: (req.time_range_s as number[])[1],
            mode: modeOverrideIssue ? 'cleaned' : (req.mode ?? 'cleaned'),
            overlay_issue: modeOverrideIssue,
            raw: req.mode === 'cleaned' || modeOverrideIssue ? [] : chs.map((c) => ({ channel: c, min_uv: [-5, -5], max_uv: [5, 5] })),
            cleaned: req.mode === 'raw' ? [] : chs.map((c) => ({ channel: c, min_uv: [-4, -4], max_uv: [4, 4] })),
            annotations: [{ start: 2, end: 3, label: 'BAD artifact' }],
            spectrogram: req.spectrogram_channel
              ? { channel: req.spectrogram_channel, frequency_hz: [5, 10, 20], times_s: [0.5, 1.5], density_uv2_hz: [[1, 2], [25, 4], [3, 30]] }
              : undefined,
            cursors: hasCursors
              ? [
                  { time_s: 0.025, uv: 10 },
                  { time_s: 0.075, uv: -10 },
                ]
              : [],
          };
        }
        if (req.action === 'preview') {
          return {
            png: PNG_1PX,
            folder: 'D:/Research/qeeg-int-1/item-0',
            rows: [
              { channel: 'Fp1-A1', band: 'Alpha', absolute_uv2: 50.0, relative_percent: 98.0, log_power_db: 16.99 },
              { channel: 'Fp2-A2', band: 'Alpha', absolute_uv2: 48.0, relative_percent: 97.5, log_power_db: 16.81 },
            ],
            raw_rows: [
              { channel: 'Fp1-A1', band: 'Alpha', absolute_uv2: 54.0, relative_percent: 91.0, log_power_db: null },
            ],
            time_range_s: [0, 4],
            spectra: [
              { role: 'Recording', signal: 'cleaned', frequency_hz: [1, 10, 20, 40], density_uv2_hz: [0.5, 42.0, 1.0, 0.2] },
              { role: 'Recording', signal: 'raw', frequency_hz: [1, 10, 20, 40], density_uv2_hz: [0.8, 45.0, 2.0, 0.3] },
            ],
            movie: {
              band: 'Alpha',
              unit: 'µV²',
              limits: [0.1, 50],
              frames: [
                { time_range_s: [0, 2], reason: null, png: PNG_1PX },
                { time_range_s: [2, 4], reason: returnUnavailableFrame ? 'No usable Welch windows in frame' : null, png: returnUnavailableFrame ? undefined : PNG_1PX },
              ],
            },
          };
        }
      }
      if (cmd === 'start_qeeg_job') {
        return { job_id: 'job-int-1', run_id: 'qeeg-int-1' };
      }
      if (cmd === 'cancel_job') return true;
      if (cmd === 'get_job_status') {
        if (holdJob) {
          return { job_id: 'job-int-1', kind: 'qeeg', status: 'running', progress: { stage: 'welch', completed_units: 1, total_units: 3, message: 'Estimating channel spectra' } };
        }
        return {
          job_id: 'job-int-1',
          kind: 'qeeg',
          status: 'completed',
          outcome: { status: 'completed', result: { items: [{ item: 0, label: 'rec', status: 'MAPPED', issue: null }] } },
        };
      }
      return {};
    });

    const { container } = render(
      <InteractiveQeeg
        source={{ source: 'single', single_id: 'rec-s12' }}
        recording="rec-s12"
        duration={20}
        channelDetails={CHANNEL_DETAILS}
        settings={{ window_s: 2, log_power: true }}
      />,
    );

    // Channel filter, region filter, Select valid EEG, QC badges
    expect(await screen.findByRole('img', { name: /EEG waveform in microvolts/i })).toBeInTheDocument();
    expect(screen.getAllByTitle(/std 12\.0 µV/i).length).toBeGreaterThanOrEqual(1);
    const channelPicker = within(screen.getByRole('region', { name: 'Channels and quality control' }));
    expect(channelPicker.getByRole('checkbox', { name: /O1-A1/ })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/^region$/i), 'Frontal');
    expect(channelPicker.queryByRole('checkbox', { name: /O1-A1/ })).not.toBeInTheDocument();
    expect(screen.getByText('O1-A1')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/^region$/i), '');
    await user.click(screen.getByRole('button', { name: /select valid eeg/i }));

    // Search input must NOT swallow keyboard shortcuts like '1'
    const searchInput = screen.getByLabelText(/search channels/i);
    await user.type(searchInput, 'Fp1');
    expect(searchInput).toHaveValue('Fp1');
    await user.clear(searchInput);

    // Submit interval -> shows UPDATING -> cancel works -> Retry resolves cleanly
    await user.clear(screen.getByLabelText(/selection start \(s\)/i));
    await user.type(screen.getByLabelText(/selection start \(s\)/i), '0');
    await user.clear(screen.getByLabelText(/selection end \(s\)/i));
    await user.type(screen.getByLabelText(/selection end \(s\)/i), '4');
    await user.click(screen.getByRole('button', { name: /analyze interval/i }));

    expect(await screen.findByText(/UPDATING ·/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /cancel interval analysis/i }));
    expect(await screen.findByText(/interval analysis canceled/i)).toBeInTheDocument();

    holdJob = false;
    await user.click(screen.getByRole('button', { name: /retry interval/i }));
    expect(await screen.findByText(/analyzed 0\.000–4\.000 s/i)).toBeInTheDocument();

    // SpectrumPlot Linear/Log toggle
    await user.click(screen.getByRole('button', { name: /log₁₀ psd axis/i }));
    expect(screen.getByText(/log₁₀ axis/i)).toBeInTheDocument();

    // Dual cursor display & Butterworth isolation disclosure
    await user.click(screen.getByText('Waveform tools', { exact: true }));
    await user.click(screen.getByLabelText(/isolate selected band in waveform/i));
    expect(await screen.findByText(/4th-order zero-phase butterworth bandpass/i)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/cursors/i), '2');
    const waveImg = await screen.findByRole('img', { name: /eeg waveform in microvolts/i });
    fireEvent.pointerDown(waveImg, { button: 0, clientX: 100 });
    expect(await screen.findByText(/~20\.00 Hz \(period estimate\)/i)).toBeInTheDocument();

    // Overlay rejection notice
    modeOverrideIssue = 'Cleaning changed the EEG reference.';
    await user.selectOptions(screen.getByRole('combobox', { name: /^Signal\b/ }), 'both');
    expect(await screen.findByText(/cleaning changed the eeg reference/i)).toBeInTheDocument();

    // Brain movie playback + unavailable frame state
    returnUnavailableFrame = true;
    await user.click(screen.getByText('Brain movie', { exact: true }));
    await user.click(screen.getByRole('button', { name: /generate movie frames/i }));
    expect(await screen.findByRole('button', { name: /play movie/i })).toBeInTheDocument();
    const scrubber = screen.getByLabelText(/movie frame/i);
    fireEvent.change(scrubber, { target: { value: '1' } });
    expect(await screen.findByText(/no usable welch windows in frame/i)).toBeInTheDocument();

    // Keyboard shortcuts (Escape clears selection when explorer focused)
    const explorer = screen.getByRole('region', { name: 'Interactive QEEG Explorer' });
    explorer.focus();
    fireEvent.keyDown(explorer, { key: 'Escape' });
    await waitFor(() => expect(JSON.parse(localStorage.getItem('eeg:interactive:rec-s12') || '{}').interval).toBeNull());

    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
  });

  it('guides NUMERIC_ONLY MONTAGE_REVIEW_REQUIRED recovery, validates Montage reviewer inline, and auto-previews MAPPED scalp maps', async () => {
    const user = userEvent.setup();
    let lastMontage: Record<string, unknown> = {};

    installMockTauri(async (cmd, args) => {
      if (cmd === 'qeeg_command') {
        const req = (args?.request ?? {}) as Record<string, unknown>;
        if (req.action === 'catalog') {
          return {
            records: [{ recording_id: 'rec-s12-815', participant_id: 'sub-001', session_id: 'ses-rec-815', conditions: [], review_id: null }],
            unavailable: [],
            normative: 'BLOCKED — VALIDATED REFERENCE REQUIRED',
          };
        }
        if (req.action === 'preview') {
          const mapped = lastMontage.standard === 'standard_1020' && Boolean(lastMontage.use_proposals) && Boolean(lastMontage.reviewer);
          return mapped
            ? {
                png: PNG_1PX,
                folder: 'D:/Research/qeeg-815/item-0',
                status: 'MAPPED',
                issue: null,
                excluded: [{ Add_lead1: 'unverified_position' }],
                manifest_sha256: 'mapped-sha256',
                rows: [
                  { role: 'Recording', channel: 'Fp1-A1', band: 'Alpha', absolute_uv2: 18.4, relative_percent: 31.2, status: 'ok' },
                ],
              }
            : {
                png: null,
                folder: 'D:/Research/qeeg-815/item-0',
                status: 'NUMERIC_ONLY',
                code: 'MONTAGE_REVIEW_REQUIRED',
                issue: 'No complete digitized head-frame montage. Review a standard montage against the recording.',
                excluded: [],
                manifest_sha256: 'numeric-sha256',
                rows: [
                  { role: 'Recording', channel: 'Add_lead9', band: 'Delta', absolute_uv2: 111.69, relative_percent: 39.595, status: 'ok' },
                ],
              };
        }
      }
      if (cmd === 'start_qeeg_job') {
        const req = (args?.request ?? {}) as Record<string, unknown>;
        const st = (req.settings ?? {}) as Record<string, unknown>;
        lastMontage = (st.montage ?? {}) as Record<string, unknown>;
        return { job_id: 'job-qeeg-815', run_id: 'qeeg-815-run' };
      }
      if (cmd === 'get_job_status') {
        const mapped = lastMontage.standard === 'standard_1020' && Boolean(lastMontage.use_proposals) && Boolean(lastMontage.reviewer);
        return {
          job_id: 'job-qeeg-815',
          kind: 'qeeg',
          status: 'completed',
          outcome: {
            status: 'completed',
            result: {
              items: [
                mapped
                  ? { item: 0, label: 'sub-001 / ses-rec-815', status: 'MAPPED', issue: null }
                  : {
                      item: 0,
                      label: 'sub-001 / ses-rec-815',
                      status: 'NUMERIC_ONLY',
                      issue: 'No complete digitized head-frame montage. Review a standard montage against the recording.',
                    },
              ],
              normative: 'BLOCKED — VALIDATED REFERENCE REQUIRED',
            },
          },
        };
      }
      return {};
    });

    const { container } = render(<QeegScreen recordingId="rec-s12-815" />);
    await user.click(screen.getByRole('button', { name: /use current cleaned recording/i }));
    await user.click(await screen.findByRole('button', { name: /generate qeeg/i }));

    const setupBtn = await screen.findByRole('button', { name: /setup standard 10–20 for eeg32/i });
    expect(setupBtn).toBeInTheDocument();
    await user.click(setupBtn);

    expect(screen.getByLabelText(/electrode positions/i)).toHaveValue('standard_1020');
    expect(screen.getByLabelText(/use reviewed scalp-site proposals/i)).toBeChecked();
    expect(screen.getByLabelText(/omit unmapped channels/i)).toBeChecked();

    const reviewerInput = screen.getByLabelText(/montage reviewer/i);
    await waitFor(() => expect(reviewerInput).toHaveFocus());
    expect(reviewerInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/enter the reviewing researcher's name/i)).toBeInTheDocument();

    // Attempting Generate QEEG while Montage reviewer is blank shows alert WITHOUT wiping existing result
    await user.click(screen.getByRole('button', { name: /generate qeeg/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/enter the researcher who reviewed this montage/i);
    expect(screen.getByText(/scalp map requires reviewed standard 10–20 montage/i)).toBeInTheDocument();

    // Entering Montage reviewer and generating QEEG auto-renders the scalp topomap without needing to click View results
    await user.type(reviewerInput, 'Dr. QA');
    await user.click(screen.getByRole('button', { name: /generate qeeg/i }));

    expect(await screen.findByRole('img', { name: /welch band-power scalp maps/i })).toBeInTheDocument();
    expect(screen.getByText(/figure and tables ready/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /view results/i })).toBeInTheDocument();

    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
  });
});
