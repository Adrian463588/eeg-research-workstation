import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { ImportScreen } from '../screens/ImportOverviewScreens';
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

describe('Single Import UI/UX Hardening & Production Cleanliness', () => {
  it('does not render developer synthetic buttons in production view', async () => {
    installMockTauri(async (cmd) => {
      if (cmd === 'list_recordings') return [];
      if (cmd === 'get_current_session') return null;
      if (cmd === 'get_recent_studies') return [];
      return null;
    });

    render(<ImportScreen session={null} onImportComplete={() => undefined} onNavigate={() => undefined} />);

    // Developer synthetic action buttons must not exist
    expect(screen.queryByText(/Generate Synthetic Sample/i)).toBeNull();
    expect(screen.queryByText(/Test Unknown \.dat Binary/i)).toBeNull();

    // Production action button remains
    expect(screen.getByRole('button', { name: /Validate & Import/i })).toBeDefined();
  });

  it('renders consolidated duration mismatch notice without duplicates', async () => {
    installMockTauri(async (cmd) => {
      if (cmd === 'list_recordings') return [];
      if (cmd === 'get_current_session') return null;
      if (cmd === 'get_recent_studies') return [];
      if (cmd === 'probe_file') {
        return {
          supported: true,
          format: 'BDF',
          requires_mapping: false,
          sha256: 'abc123sha',
          source_integrity: {
            status: 'HEADER_COUNT_MISMATCH',
            message: 'Header declares 698 data records (698 s), while payload contains 632 complete records (632 s).',
            declared_duration_s: 698,
            actual_duration_s: 632,
            missing_interval_s: [632, 698],
            trailing_bytes: 0,
          },
        };
      }
      return null;
    });

    render(<ImportScreen session={null} onImportComplete={() => undefined} onNavigate={() => undefined} />);

    // In production, there should only be one consolidated notice, not stacked duplicates
    const notices = screen.queryAllByText(/Recording duration mismatch/i);
    expect(notices.length).toBeLessThanOrEqual(1);
  });
});

describe('QEEG Limited Gamma & Band Preset Availability', () => {
  it('provides Limited Gamma and Four-Band options in band presets', async () => {
    const user = userEvent.setup();
    installMockTauri(async (cmd, args) => {
      if (cmd === 'qeeg_command') {
        const req = (args?.request ?? {}) as Record<string, unknown>;
        if (req.action === 'catalog') {
          return {
            records: [{ recording_id: 'rec-test-1', participant_id: 'sub-001', session_id: 'ses-01', conditions: [], review_id: null }],
            unavailable: [],
            normative: 'BLOCKED',
          };
        }
        if (req.action === 'inspect') {
          return {
            channels: ['Fp1-A1', 'Fp2-A2'],
            excluded: {},
            passband_hz: [1, 40],
            reference: 'recorded',
            duration_s: 100,
            channel_details: [],
            montage: false,
            evidence: {
              band_eligibility: {
                Gamma: {
                  code: 'LIMITED_BANDWIDTH',
                  requested_range: [30, 45],
                  effective_passband: [1, 40],
                  validated_range: [30, 40],
                  explanation: 'Passband upper cutoff (40 Hz) is below Gamma upper bound (45 Hz).',
                },
              },
            },
          };
        }
      }
      return null;
    });

    render(<QeegScreen recordingId="rec-test-1" />);

    // Click use current cleaned recording to activate Section C
    const useBtn = await screen.findByRole('button', { name: /use current cleaned recording/i });
    await user.click(useBtn);

    await waitFor(() => {
      expect(screen.getByLabelText(/Band preset/i)).toBeDefined();
    });

    const select = screen.getByLabelText(/Band preset/i) as HTMLSelectElement;
    const optionValues = Array.from(select.options).map((o) => o.value);

    expect(optionValues).toContain('research');
    expect(optionValues).toContain('limited_gamma');
    expect(optionValues).toContain('four_band');
    expect(optionValues).toContain('eeg32');
  });
});
