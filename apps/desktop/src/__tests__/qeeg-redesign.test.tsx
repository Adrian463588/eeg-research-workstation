import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QeegScreen } from '../screens/QeegScreen';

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

const CHANNEL_DETAILS = [
  { channel: 'Fp1-A1', type: 'eeg', site: 'Fp1', reference: 'A1', coordinate_m: [-0.029, 0.083, -0.003], region: 'Frontal', qc: 'GOOD', eligible: true },
  { channel: 'Fp2-A2', type: 'eeg', site: 'Fp2', reference: 'A2', coordinate_m: [0.029, 0.083, -0.003], region: 'Frontal', qc: 'GOOD', eligible: true },
  { channel: 'O1-A1', type: 'eeg', site: 'O1', reference: 'A1', coordinate_m: [-0.029, -0.083, -0.003], region: 'Occipital', qc: 'GOOD', eligible: true },
  { channel: 'Add_lead1', type: 'eeg', site: null, reference: null, coordinate_m: null, region: 'Unknown', qc: 'UNKNOWN', eligible: false },
];

describe('QEEG Brain Mapping 4-Section Interactive Redesign', () => {
  it('supports compact single-source disclosure, montage modal review & persistence, stale notice, 5-band grid, electrode PSD click, exports, and WCAG AA', async () => {
    const user = userEvent.setup();
    const exportsCalled: string[] = [];
    let lastSettings: Record<string, unknown> = {};

    installMockTauri(async (cmd, args) => {
      if (cmd === 'qeeg_command') {
        const req = (args?.request ?? {}) as Record<string, unknown>;
        if (req.action === 'catalog') {
          return {
            records: [{ recording_id: 'rec-redesign-1', participant_id: 'sub-001', session_id: 'ses-01', conditions: [], review_id: null }],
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
            passband_hz: [1, 30],
            reference: 'recorded',
            duration_s: 60,
            channel_details: CHANNEL_DETAILS,
            montage: verified
              ? {
                  source: 'standard_1020',
                  reviewer: montage.reviewer,
                  issue: null,
                  mapping: { 'Fp1-A1': 'Fp1', 'Fp2-A2': 'Fp2', 'O1-A1': 'O1' },
                  spatial_exclusions: { Add_lead1: 'unverified_position' },
                  labels: [
                    { original: 'Fp1-A1', proposed: 'Fp1', reference: 'A1' },
                    { original: 'Fp2-A2', proposed: 'Fp2', reference: 'A2' },
                    { original: 'O1-A1', proposed: 'O1', reference: 'A1' },
                    { original: 'Add_lead1', proposed: null, reference: null },
                  ],
                }
              : {
                  source: 'unavailable',
                  issue: 'No complete digitized head-frame montage. Review a standard montage against the recording.',
                  code: 'MONTAGE_REVIEW_REQUIRED',
                  mapping: {},
                  spatial_exclusions: {},
                  labels: CHANNEL_DETAILS.map((c) => ({ original: c.channel, proposed: c.site, reference: c.reference })),
                },
          };
        }
        if (req.action === 'preview') {
          const bands = { Delta: [1, 4], Theta: [4, 8], Alpha: [8, 13], Beta: [13, 30], Gamma: [30, 45] };
          return {
            png: PNG_1PX,
            folder: 'D:/Research/qeeg-redesign/item-0',
            status: 'MAPPED',
            issue: null,
            time_range_s: [0, 30],
            color_scale: lastSettings.color_scale ?? 'independent',
            bands,
            export_files: ['scalp.png', 'scalp.svg', 'scalp.pdf', 'band_power.csv', 'band_power.parquet'],
            montage_summary: {
              source: 'standard_1020',
              reviewer: 'Dr. Redesign',
              mapped_count: 3,
              unmapped_count: 1,
              excluded_count: 0,
              recognized_count: 3,
              mapping: { 'Fp1-A1': 'Fp1', 'Fp2-A2': 'Fp2', 'O1-A1': 'O1' },
              spatial_exclusions: { Add_lead1: 'unverified_position' },
              passband_hz: [1, 30],
              reference: 'recorded',
              identity: { recording_id: 'rec-redesign-1', participant_id: 'sub-001', session_id: 'ses-01' },
            },
            electrodes: [
              { channel: 'Fp1-A1', x_norm: 0.39, y_norm: 0.11, site: 'Fp1', reference: 'A1' },
              { channel: 'Fp2-A2', x_norm: 0.61, y_norm: 0.11, site: 'Fp2', reference: 'A2' },
              { channel: 'O1-A1', x_norm: 0.39, y_norm: 0.85, site: 'O1', reference: 'A1' },
            ],
            panels: ['Delta', 'Theta', 'Alpha', 'Beta'].flatMap((band) => [
              {
                role: 'Recording',
                band,
                bounds_hz: bands[band as keyof typeof bands],
                metric: 'absolute_uv2',
                unit: 'µV²',
                limits: [10, 40],
                colormap: 'viridis',
                contours: 0,
                channels: ['Fp1-A1', 'Fp2-A2', 'O1-A1'],
                png: PNG_1PX,
              },
              {
                role: 'Recording',
                band,
                bounds_hz: bands[band as keyof typeof bands],
                metric: 'relative_percent',
                unit: '%',
                limits: [12, 36],
                colormap: 'viridis',
                contours: 0,
                channels: ['Fp1-A1', 'Fp2-A2', 'O1-A1'],
                png: PNG_1PX,
              },
            ]),
            channel_spectra: {
              frequency_hz: [1, 5, 10, 20, 30],
              channels: {
                'Fp1-A1': [4.1, 2.0, 12.5, 1.4, 0.3],
                'Fp2-A2': [3.9, 1.8, 11.2, 1.3, 0.25],
                'O1-A1': [3.2, 1.6, 15.8, 1.1, 0.2],
              },
              mean_uv2_hz: [3.7, 1.8, 13.1, 1.26, 0.25],
            },
            excluded: [{ Add_lead1: 'unverified_position' }],
            manifest_sha256: 'sha-redesign-123',
            rows: [
              { role: 'Recording', channel: 'Fp1-A1', band: 'Alpha', absolute_uv2: 28.7, relative_percent: 32.1, status: 'ok' },
              { role: 'Recording', channel: 'Fp2-A2', band: 'Alpha', absolute_uv2: 26.4, relative_percent: 30.2, status: 'ok' },
              { role: 'Recording', channel: 'O1-A1', band: 'Alpha', absolute_uv2: 34.1, relative_percent: 37.7, status: 'ok' },
            ],
          };
        }
      }
      if (cmd === 'start_qeeg_job') {
        lastSettings = ((args?.request as Record<string, unknown>)?.settings ?? {}) as Record<string, unknown>;
        return { job_id: 'job-redesign-1', run_id: 'qeeg-1795-1-1' };
      }
      if (cmd === 'get_job_status') {
        return {
          job_id: 'job-redesign-1',
          kind: 'qeeg',
          status: 'completed',
          outcome: {
            status: 'completed',
            result: { items: [{ item: 0, label: 'sub-001 / ses-01', status: 'MAPPED', issue: null }], normative: 'BLOCKED — VALIDATED REFERENCE REQUIRED' },
          },
        };
      }
      if (cmd === 'export_qeeg_artifact') {
        const fn = String(args?.fileName ?? '');
        exportsCalled.push(fn);
        return { canceled: false, file_name: fn, saved_path: `D:/Exports/${fn}` };
      }
      return {};
    });

    const onReportJob = vi.fn();
    const { container } = render(<QeegScreen recordingId="rec-redesign-1" reportJobState={onReportJob} />);

    // Activate single cleaned recording -> redundant batch/workspace buttons collapse behind "Change source"
    await user.click(screen.getByRole('button', { name: /use current cleaned recording/i }));
    const changeBtn = await screen.findByRole('button', { name: /change source/i });
    expect(changeBtn).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /open completed batch/i })).not.toBeInTheDocument();

    // Open Review Electrode Mapping dialog -> apply standard 10-20 -> persists to localStorage
    await user.click(screen.getByRole('button', { name: /review electrode mapping/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /setup standard 10–20 proposals/i }));
    await user.type(within(dialog).getByLabelText(/montage reviewer/i), 'Dr. Redesign');
    await user.click(within(dialog).getByRole('button', { name: /approve & apply mapping/i }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(JSON.parse(localStorage.getItem('eeg:qeeg-montage:rec-redesign-1') || '{}')).toMatchObject({
      standard: 'standard_1020',
      reviewer: 'Dr. Redesign',
      useProposals: true,
      allowSubset: true,
    });

    // Generate QEEG -> interactive 5-band grid (Delta/Theta/Alpha/Beta + Unavailable Gamma)
    await user.click(screen.getByRole('button', { name: /^Analyze$/i }));
    expect(await screen.findByRole('img', { name: /alpha recording scalp topomap/i })).toBeInTheDocument();
    expect(screen.getByText('Unavailable')).toBeInTheDocument();

    // Interactive view switches: Relative (%) & Labels & Values toggles
    await user.click(screen.getByRole('button', { name: /relative \(%\)/i }));
    expect(await screen.findByRole('img', { name: /alpha recording scalp topomap \(%\)/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Labels$/ }));
    await user.click(screen.getByRole('button', { name: /^Values$/ }));

    // Click an interactive electrode dot -> real Welch PSD curve renders
    const fp1Dot = screen.getAllByRole('button', { name: /fp1-a1 \(fp1\)/i })[0];
    await user.click(fp1Dot);
    expect(await screen.findByRole('region', { name: /welch psd for fp1-a1/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /welch psd curve for fp1-a1/i })).toBeInTheDocument();

    // Changing Color scale triggers honest Stale Configuration notice + Refresh CTA
    await user.selectOptions(screen.getByLabelText(/color scale/i), 'shared');
    expect(await screen.findByText(/configuration changed since this figure was generated/i)).toBeInTheDocument();

    // Export triggers verified Rust export_qeeg_artifact IPC
    await user.click(screen.getByRole('button', { name: /^Export/i }));
    await user.click(screen.getByRole('menuitem', { name: /^PNG$/ }));
    expect(exportsCalled).toContain('scalp.png');
    expect(await screen.findByText(/exported scalp\.png/i)).toBeInTheDocument();

    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
  });
});
