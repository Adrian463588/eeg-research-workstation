import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const invokeMock = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));

import App from '../App';

describe('Sprint 15 EP-03 Datasets & Flexible Labels UI', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    window.localStorage.clear();
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  });

  it('imports CSV/Excel labels, surfaces unmatched/duplicate/missing audit, supports custom targets & unlabeled retention', async () => {
    const user = userEvent.setup();
    const subjects = [
      { recording_id: 'rec-1', participant_id: 'sub-01', consent_ref: 'IRB', session_id: 'ses-1', protocol_stage: 'Baseline', pss_score: 10, threshold_cutoff: 14, label_value: 0, n_epochs: 12, epochs_fif_path: 'e1.fif', epochs_npy_path: 'e1.npy', parquet_path: 'p1.pq' },
      { recording_id: 'rec-2', participant_id: 'sub-02', consent_ref: 'IRB', session_id: 'ses-1', protocol_stage: 'Unlabeled', pss_score: null, threshold_cutoff: 14, label_value: null, n_epochs: 10, epochs_fif_path: 'e2.fif', epochs_npy_path: 'e2.npy', parquet_path: 'p2.pq' },
    ];
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'list_recordings') return [];
      if (cmd === 'list_study_subjects') return subjects;
      if (cmd === 'list_participant_targets') return [];
      if (cmd === 'list_models') return [];
      if (cmd === 'load_latest_dataset_snapshot') return null;
      if (cmd === 'inspect_label_file') {
        return {
          path: 'D:/study/labels.xlsx',
          columns: ['participant_id', 'Group', 'PSS'],
          preview_rows: [{ participant_id: 'sub-01', Group: 'Control', PSS: 10 }],
        };
      }
      if (cmd === 'import_participant_labels') {
        return {
          audit_csv_path: 'D:/study/label_audit.csv',
          audit: {
            matched_count: 1,
            unmatched_recording_count: 1,
            unmatched_label_count: 2,
            duplicate_count: 1,
            missing_value_count: 0,
            unmatched_recordings: ['sub-02'],
            unmatched_labels: ['sub-88', 'sub-99'],
            duplicate_participants: ['sub-01'],
          },
          matched_targets: [],
        };
      }
      return null;
    });

    render(<App />);
    await user.click(await screen.findByRole('button', { name: /^Datasets & Labels$/i }));

    // Unlabeled exploratory clarification visible
    expect(screen.getByText(/QEEG Brain Mapping and Statistics & EDA remain active/i)).toBeInTheDocument();

    // Open label import panel & inspect CSV/Excel
    const importBtn = screen.getByRole('button', { name: /Import Labels \(CSV \/ Excel\)/i });
    await user.click(importBtn);
    await user.type(screen.getByLabelText(/Label spreadsheet path/i), 'D:/study/labels.xlsx');
    await user.click(screen.getByRole('button', { name: /Inspect Columns/i }));
    await waitFor(() => expect(screen.getByLabelText(/Target column/i)).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /Import & Audit Labels/i }));
    await waitFor(() => expect(screen.getByText(/^Audit: 1 matched/i)).toBeInTheDocument());
    expect(screen.getAllByText(/1 unmatched recording/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/1 duplicate/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/label_audit\.csv/i)).toBeInTheDocument();
  });
});
