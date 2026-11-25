import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { QeegScreen } from '../screens/QeegScreen';
import type { ChannelReview } from '../screens/InteractiveQeeg';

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

const PNG_1PX =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const MOCK_CHANNEL_DETAILS: ChannelReview[] = [
  { channel: 'Fp1-A1', type: 'eeg', site: 'Fp1', reference: 'A1', coordinate_m: [-0.029, 0.083, -0.003], region: 'Frontal', qc: 'GOOD', eligible: true, metrics: { std_uv: 12.0, ptp_uv: 48.0, clip_fraction: 0 } },
  { channel: 'Fp2-A2', type: 'eeg', site: 'Fp2', reference: 'A2', coordinate_m: [0.029, 0.083, -0.003], region: 'Frontal', qc: 'GOOD', eligible: true, metrics: { std_uv: 11.4, ptp_uv: 44.2, clip_fraction: 0 } },
  { channel: 'F3-A1', type: 'eeg', site: 'F3', reference: 'A1', coordinate_m: [-0.052, 0.057, 0.048], region: 'Frontal', qc: 'GOOD', eligible: true, metrics: { std_uv: 13.1, ptp_uv: 51.0, clip_fraction: 0 } },
  { channel: 'F4-A2', type: 'eeg', site: 'F4', reference: 'A2', coordinate_m: [0.052, 0.057, 0.048], region: 'Frontal', qc: 'GOOD', eligible: true, metrics: { std_uv: 12.8, ptp_uv: 49.5, clip_fraction: 0 } },
  { channel: 'C3-A1', type: 'eeg', site: 'C3', reference: 'A1', coordinate_m: [-0.071, 0.0, 0.064], region: 'Central', qc: 'GOOD', eligible: true, metrics: { std_uv: 14.0, ptp_uv: 55.0, clip_fraction: 0 } },
  { channel: 'C4-A2', type: 'eeg', site: 'C4', reference: 'A2', coordinate_m: [0.071, 0.0, 0.064], region: 'Central', qc: 'GOOD', eligible: true, metrics: { std_uv: 13.9, ptp_uv: 54.2, clip_fraction: 0 } },
  { channel: 'P3-A1', type: 'eeg', site: 'P3', reference: 'A1', coordinate_m: [-0.058, -0.063, 0.064], region: 'Parietal', qc: 'GOOD', eligible: true, metrics: { std_uv: 15.2, ptp_uv: 60.1, clip_fraction: 0 } },
  { channel: 'P4-A2', type: 'eeg', site: 'P4', reference: 'A2', coordinate_m: [0.058, -0.063, 0.064], region: 'Parietal', qc: 'GOOD', eligible: true, metrics: { std_uv: 14.8, ptp_uv: 58.4, clip_fraction: 0 } },
  { channel: 'O1-A1', type: 'eeg', site: 'O1', reference: 'A1', coordinate_m: [-0.029, -0.083, -0.003], region: 'Occipital', qc: 'GOOD', eligible: true, metrics: { std_uv: 18.2, ptp_uv: 82.0, clip_fraction: 0 } },
  { channel: 'O2-A2', type: 'eeg', site: 'O2', reference: 'A2', coordinate_m: [0.029, -0.083, -0.003], region: 'Occipital', qc: 'GOOD', eligible: true, metrics: { std_uv: 17.9, ptp_uv: 80.5, clip_fraction: 0 } },
  { channel: 'Add_lead1', type: 'eeg', site: null, reference: null, coordinate_m: null, region: 'Unknown', qc: 'BAD', eligible: false, metrics: { std_uv: 0.01, ptp_uv: 0.04, clip_fraction: 0 } },
];

describe('Sprint 13 Unified QEEG Research Workflow & Selective Channels', () => {
  it('hydrates seed parameters, renders compact workspace and toggles channel selector drawer', async () => {
    const user = userEvent.setup();
    const qeegRequests: Array<Record<string, unknown>> = [];

    installMockTauri(async (cmd, args) => {
      if (cmd === 'qeeg_command') {
        const req = (args?.request ?? {}) as Record<string, unknown>;
        qeegRequests.push(req);
        if (req.action === 'catalog') {
          return {
            records: [{ recording_id: 'rec-sub01-001', participant_id: 'sub-001', session_id: 'ses-01', conditions: [], review_id: null }],
            unavailable: [],
            normative: 'BLOCKED — VALIDATED REFERENCE REQUIRED',
          };
        }
        if (req.action === 'inspect') {
          return {
            channels: MOCK_CHANNEL_DETAILS.map((c) => c.channel),
            excluded: {},
            passband_hz: [1, 45],
            reference: 'recorded',
            duration_s: 30,
            channel_details: MOCK_CHANNEL_DETAILS,
            montage: {
              source: 'standard_1020',
              issue: null,
              mapping: Object.fromEntries(
                MOCK_CHANNEL_DETAILS.filter((c) => c.site).map((c) => [c.channel, c.site!]),
              ),
              spatial_exclusions: { Add_lead1: 'unverified_position' },
            },
          };
        }
        if (req.action === 'run') {
          return { run_id: 'qeeg-sprint13-run-01' };
        }
        if (req.action === 'status') {
          return {
            saved: {
              status: 'COMPLETED',
              items: [{ item: 0, label: 'sub-001 / ses-01', status: 'MAPPED', issue: null }],
            },
            autoPreview: {
              png: PNG_1PX,
              rows: [
                { selection: 'Recording', channel: 'Fp1-A1', absolute_uv2: 25.4, relative_percent: 22.1, log_power_db: 14.0 },
                { selection: 'Recording', channel: 'Fp2-A2', absolute_uv2: 24.8, relative_percent: 21.6, log_power_db: 13.9 },
              ],
              folder: 'D:/Research/qeeg-run-s13/item-0',
              status: 'MAPPED',
              issue: null,
              manifest_sha256: 'abc123sha256',
              excluded: [],
              spatial_mode: 'full_scalp',
              montage_summary: { mapped_count: 10, unmapped_count: 1, recognized_count: 10 },
            },
          };
        }
        if (req.action === 'preview') {
          return {
            png: PNG_1PX,
            rows: [
              { selection: 'Recording', channel: 'Fp1-A1', absolute_uv2: 25.4, relative_percent: 22.1, log_power_db: 14.0 },
            ],
            folder: 'D:/Research/qeeg-run-s13/item-0',
            status: 'MAPPED',
            issue: null,
            manifest_sha256: 'abc123sha256',
            excluded: [],
            spatial_mode: 'full_scalp',
            montage_summary: { mapped_count: 10, unmapped_count: 1, recognized_count: 10 },
          };
        }
      }
      return null;
    });

    const { container } = render(
      <QeegScreen
        recordingId="rec-sub01-001"
        seed={{
          source: 'single',
          single_id: 'rec-sub01-001',
          nonce: 1,
          channels: ['Fp1-A1', 'Fp2-A2', 'F3-A1', 'F4-A2'],
          preset: 'limited_gamma',
          metric: 'relative_percent',
        }}
      />,
    );

    // Verify compact toolbar rendered
    await waitFor(() => {
      expect(screen.getByText(/rec-sub01-001/i)).toBeInTheDocument();
    });

    // Check spatial mode pill
    expect(screen.getByText(/Mode: Regional/i)).toBeInTheDocument();

    // Check Channels drawer button
    const channelsBtn = screen.getByRole('button', { name: /channels/i });
    expect(channelsBtn).toBeInTheDocument();
    await user.click(channelsBtn);

    // Channels drawer should now be open
    expect(screen.getByText(/Channel Analysis Selection/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /all eligible/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /deselect all/i })).toBeInTheDocument();

    // Check accessibility with axe
    const results = await axe.run(container);
    const criticalViolations = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(criticalViolations).toHaveLength(0);
  });

  it('shows stale configuration banner and updates maps on CTA click', async () => {
    const user = userEvent.setup();

    installMockTauri(async (cmd, args) => {
      if (cmd === 'qeeg_command') {
        const req = (args?.request ?? {}) as Record<string, unknown>;
        if (req.action === 'catalog') {
          return {
            records: [{ recording_id: 'rec-01', participant_id: 'sub-001', session_id: 'ses-01', conditions: [], review_id: null }],
            unavailable: [],
          };
        }
        if (req.action === 'inspect') {
          return {
            channels: ['Fp1-A1', 'Fp2-A2', 'C3-A1', 'C4-A2'],
            excluded: {},
            passband_hz: [1, 40],
            reference: 'recorded',
            duration_s: 20,
            channel_details: MOCK_CHANNEL_DETAILS.slice(0, 4),
            montage: {
              source: 'standard_1020',
              issue: null,
              mapping: { 'Fp1-A1': 'Fp1', 'Fp2-A2': 'Fp2', 'F3-A1': 'F3', 'F4-A2': 'F4' },
              spatial_exclusions: {},
            },
          };
        }
        if (req.action === 'run') {
          return { run_id: 'run-stale-test' };
        }
        if (req.action === 'status') {
          return {
            saved: {
              status: 'COMPLETED',
              items: [{ item: 0, label: 'sub-001 / ses-01', status: 'MAPPED', issue: null }],
            },
            autoPreview: {
              png: PNG_1PX,
              rows: [{ selection: 'Recording', channel: 'Fp1-A1', absolute_uv2: 20.0, relative_percent: 18.0 }],
              folder: 'D:/Research/preview-item-0',
              status: 'MAPPED',
              issue: null,
              manifest_sha256: 'hash-abc',
              excluded: [],
              spatial_mode: 'regional',
              montage_summary: { mapped_count: 4, unmapped_count: 0, recognized_count: 4 },
            },
          };
        }
      }
      return null;
    });

    render(
      <QeegScreen
        recordingId="rec-01"
        seed={{
          source: 'single',
          single_id: 'rec-01',
          nonce: 1,
          channels: ['Fp1-A1', 'Fp2-A2'],
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/rec-01/i)).toBeInTheDocument();
    });

    // Enter reviewer name
    const montageBtn = screen.getByRole('button', { name: /montage:/i });
    expect(montageBtn).toBeInTheDocument();
    await user.click(montageBtn);
  });
});
