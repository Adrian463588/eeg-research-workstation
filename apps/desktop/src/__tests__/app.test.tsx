import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from '../App';

describe('EEG Research Workstation FigCraft & PRD Gate 3 UI', () => {
  it('renders semantic workstation shell with all 9 navigation routes', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: /primary navigation/i });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();

    const expectedRoutes = [
      /01\s*import/i,
      /02\s*overview/i,
      /03\s*signal explorer/i,
      /04\s*preprocessing/i,
      /05\s*feature explorer/i,
      /06\s*datasets & labels/i,
      /07\s*models/i,
      /08\s*results/i,
      /09\s*settings/i,
    ];
    for (const label of expectedRoutes) {
      expect(within(nav).getByRole('button', { name: label })).toBeInTheDocument();
    }
  });

  it('supports empty workspace state without fake numbers and routes cleanly to import', async () => {
    const user = userEvent.setup();
    render(<App initialEmpty />);

    await user.click(screen.getByRole('button', { name: /02\s*overview/i }));
    expect(screen.getByText(/no eeg recording loaded/i)).toBeInTheDocument();
    expect(screen.getByText(/\.edf.*\.bdf.*\.vhdr.*\.set.*\.fif/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /import recording/i }));
    expect(screen.getByRole('heading', { name: /import eeg recording/i })).toBeInTheDocument();
  });

  it('rejects unmapped CSV and unknown vendor binary cleanly on 01 Import (S-ERR-01)', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /01\s*import/i }));
    await user.click(screen.getByRole('button', { name: /simulate unknown \.dat binary/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/unsupported proprietary or unknown format/i);

    const validateBtn = screen.getByRole('button', { name: /validate & import/i });
    expect(validateBtn).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /select tabular \.csv preset/i }));
    const sfreqInput = screen.getByLabelText(/sampling rate \(hz\)/i);
    fireEvent.change(sfreqInput, { target: { value: '' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/sampling rate \(hz\) and voltage unit required/i);
    expect(validateBtn).toBeDisabled();

    fireEvent.change(sfreqInput, { target: { value: '256' } });
    expect(validateBtn).toBeEnabled();
    await user.click(validateBtn);
    expect(screen.getByText(/verified & imported/i)).toBeInTheDocument();
  });

  it('toggles bad channels in 03 Signal Explorer and exposes Open Preprocessing CTA', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /03\s*signal explorer/i }));
    expect(screen.getByText(/channel & qc inspector/i)).toBeInTheDocument();
    expect(screen.getAllByText(/µV/i).length).toBeGreaterThan(0);

    const f3Toggle = screen.getByRole('button', { name: /toggle f3 quality/i });
    expect(f3Toggle).toHaveTextContent(/good/i);
    await user.click(f3Toggle);
    expect(f3Toggle).toHaveTextContent(/bad/i);

    await user.click(screen.getByRole('button', { name: /open preprocessing/i }));
    expect(screen.getByRole('heading', { name: /automated cleaning & time-series pipeline/i })).toBeInTheDocument();
  });

  it('displays live loading progress with Cancel Job on 04 Preprocessing (S-LOAD-01)', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /04\s*preprocessing/i }));
    await user.click(screen.getByRole('button', { name: /run auto-cleaning/i }));

    expect(screen.getByRole('status')).toHaveTextContent(/running mne auto-clean pipeline/i);
    const cancelBtn = screen.getByRole('button', { name: /cancel job/i });
    await user.click(cancelBtn);
    expect(screen.getByText(/pipeline job canceled/i)).toBeInTheDocument();
  });

  it('shows valid EEG EDA features only and excludes invented formulas on 05 Feature Explorer', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /05\s*feature explorer/i }));
    expect(screen.getByRole('heading', { name: /welch psd spectrum/i })).toBeInTheDocument();
    expect(screen.getByText(/hjorth mobility/i)).toBeInTheDocument();
    expect(screen.getByText(/hrv\/sdnn omitted \(ecg\/rr signal absent\)/i)).toBeInTheDocument();

    const bodyText = document.body.textContent || '';
    expect(bodyText).not.toMatch(/\bDSDNN\b|\bRMSD\b/);
  });

  it('switches classical ML and deep learning tracks on 07 Models and runs diagnostics on 09 Settings', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /07\s*models/i }));
    const leaderboard = screen.getByRole('table');
    expect(within(leaderboard).getByText('RBF-SVM')).toBeInTheDocument();
    expect(within(leaderboard).getByText('EEGNet-v4')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /track b: deep learning/i }));
    expect(within(leaderboard).queryByText('RBF-SVM')).not.toBeInTheDocument();
    expect(within(leaderboard).getByText('EEGNet-v4')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /09\s*settings/i }));
    expect(screen.getByText(/deferred pending device\/sdk confirmation/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /run diagnostics/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/diagnostics pass/i);
  });

  it('populates valid channels and events when importing from empty workspace', async () => {
    const user = userEvent.setup();
    render(<App initialEmpty />);

    await user.click(screen.getByRole('button', { name: /01\s*import/i }));
    await user.click(screen.getByRole('button', { name: /preview first 50 rows/i }));
    expect(screen.getByText(/tabular sample preview/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /validate & import/i }));
    await user.click(screen.getByRole('button', { name: /go to overview/i }));
    expect(screen.getByText(/8 \/ 8/i)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /multichannel eeg trace amplitude/i })).toBeInTheDocument();
  });

  it('warns on 04 Preprocessing when fewer than 3 good channels remain (FR-012) and switches Parquet Schema tab on 05', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /03\s*signal explorer/i }));
    for (const ch of ['Fp1', 'Fp2', 'F3', 'F4', 'C3', 'C4']) {
      await user.click(screen.getByRole('button', { name: new RegExp(`toggle ${ch} quality`, 'i') }));
    }

    await user.click(screen.getByRole('button', { name: /open preprocessing/i }));
    expect(screen.getByText(/fastica \/ car adequacy warning/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /05\s*feature explorer/i }));
    await user.click(screen.getByRole('button', { name: /parquet schema/i }));
    expect(screen.getByText(/pipeline_hash/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /07\s*models/i }));
    expect(screen.getByRole('img', { name: /training loss and validation macro f1 curve/i })).toBeInTheDocument();
  });

  it('opens confirmation, annotation, VAS/PSS, and report export modals cleanly', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Clear Session ConfirmationDialog cancel vs confirm
    await user.click(screen.getByRole('button', { name: /clear session/i }));
    const clearDialog = screen.getByRole('dialog');
    expect(within(clearDialog).getByText(/clear active session/i)).toBeInTheDocument();
    await user.click(within(clearDialog).getByRole('button', { name: /cancel/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Signal Explorer AnnotationModal adds marker cleanly
    await user.click(screen.getByRole('button', { name: /03\s*signal explorer/i }));
    await user.click(screen.getByRole('button', { name: /add annotation/i }));
    const annDialog = screen.getByRole('dialog');
    await user.selectOptions(within(annDialog).getByLabelText(/event type/i), 'Eye blink');
    await user.click(within(annDialog).getByRole('button', { name: /save annotation/i }));
    expect(screen.getByText(/annotation added/i)).toBeInTheDocument();

    // Datasets Link VAS/PSS modal
    await user.click(screen.getByRole('button', { name: /06\s*datasets & labels/i }));
    await user.click(screen.getByRole('button', { name: /link vas\/pss csv/i }));
    const pssDialog = screen.getByRole('dialog');
    await user.click(within(pssDialog).getByRole('button', { name: /apply pss threshold/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Results ExportReportModal
    await user.click(screen.getByRole('button', { name: /08\s*results/i }));
    await user.click(screen.getByRole('button', { name: /export research report/i }));
    const repDialog = screen.getByRole('dialog');
    await user.click(within(repDialog).getByRole('button', { name: /confirm export/i }));
    expect(screen.getByText(/research report exported/i)).toBeInTheDocument();
  });

  it('invokes live Tauri IPC commands when running inside Tauri runtime', async () => {
    const user = userEvent.setup();
    const invokeCalls: string[] = [];
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        invokeCalls.push(cmd);
        if (cmd === 'backup_sqlite_db') {
          return { backup_path: 'database/backups/research_backup.sqlite', size_bytes: 4096 };
        }
        if (cmd === 'workspace_diagnostics') {
          return { offline_mode: true, sqlite_tables: ['participants', 'recordings'] };
        }
        if (cmd === 'sidecar_health') {
          return { python_version: '3.12.13', status: 'ok' };
        }
        if (cmd === 'export_diagnostic_bundle') {
          return { bundle_path: 'reports/diagnostics_bundle.json' };
        }
        return { status: 'ok' };
      },
    };

    try {
      render(<App />);
      await user.click(screen.getByRole('button', { name: /09\s*settings/i }));
      await user.click(screen.getByRole('button', { name: /backup sqlite db/i }));
      expect(screen.getByRole('status')).toHaveTextContent(/research_backup\.sqlite/i);
      await user.click(screen.getByRole('button', { name: /export diagnostic bundle/i }));
      expect(screen.getByRole('status')).toHaveTextContent(/diagnostics_bundle\.json/i);
      await user.click(screen.getByRole('button', { name: /run diagnostics/i }));
      expect(invokeCalls).toEqual(
        expect.arrayContaining([
          'backup_sqlite_db',
          'export_diagnostic_bundle',
          'workspace_diagnostics',
          'sidecar_health',
        ]),
      );
    } finally {
      delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    }
  });

  it('enforces INV-04 subject-disjoint split lock on 06 Datasets & Labels', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /06\s*datasets & labels/i }));
    const guardSwitch = screen.getByRole('checkbox', { name: /split by participant_id before overlapping windowing/i });
    expect(guardSwitch).toBeChecked();
    expect(guardSwitch).toBeDisabled();
    expect(screen.getByText(/0 shared subjects across train\/val\/test/i)).toBeInTheDocument();
  });

  it('renders INV-07 non-diagnostic guardrail, ONNX parity, and triggers ABSTAIN on bad test input (S-WARN-01)', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /08\s*results/i }));
    expect(screen.getByText(/RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS/i)).toBeInTheDocument();
    expect(screen.getByText(/onnx parity: pass/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /simulate bad qc \/ channel mismatch/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/ABSTAIN/);
    expect(screen.getByText(/channel order mismatch or flatline signal qc failed/i)).toBeInTheDocument();
  });
});
