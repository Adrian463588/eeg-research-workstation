import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const invokeMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async () => () => {}),
}));

import App from '../App';

describe('Sprint 15 EP-01/EP-02 Production Cleanup & Clean Navigation', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    window.localStorage.clear();
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'list_recordings') return [];
      if (cmd === 'list_study_subjects') return [];
      if (cmd === 'list_models') return [];
      if (cmd === 'load_latest_dataset_snapshot') return null;
      if (cmd === 'get_user_manual_info') return { exists: true, path: 'docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf', size_bytes: 1024 };
      return null;
    });
  });

  it('uses simplified sidebar labels without numeric prefixes, exposes AI Research Assistant & sidebar Help, and omits IPC banner', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => expect(screen.getByRole('button', { name: /^Import EEG$/i })).toBeInTheDocument());

    const expectedLabels = [
      'Import EEG',
      'Batch EEG',
      'Overview',
      'Signal Explorer',
      'Preprocessing',
      'Feature Explorer',
      'Statistics & EDA',
      'Research Workbench',
      'QEEG Brain Mapping',
      'Datasets & Labels',
      'Model Training',
      'Model Results',
      'AI Research Assistant',
      'Settings',
    ];
    for (const label of expectedLabels) {
      expect(screen.getByRole('button', { name: new RegExp(`^${label}$`, 'i') })).toBeInTheDocument();
    }

    // Old rigid numbered nav labels and IPC status badge must not appear
    expect(screen.queryByRole('button', { name: /^01\s*Import/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^08\s*Models/i })).toBeNull();
    expect(screen.queryByText(/Tauri Desktop IPC Connected/i)).toBeNull();
    expect(screen.queryByText(/Standalone Preview \(Tauri IPC Offline\)/i)).toBeNull();

    // Sidebar Help & Manual opens Help dialog
    const helpButtons = screen.getAllByRole('button', { name: /Help & Manual/i });
    expect(helpButtons.length).toBeGreaterThanOrEqual(1);
    await user.click(helpButtons[helpButtons.length - 1]);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('exposes zero synthetic demo buttons, Synthetic benchmark selectors, or INV-* developer jargon on production views', async () => {
    const user = userEvent.setup();
    render(<App />);

    const nav = screen.getByRole('navigation', { name: /Primary Navigation/i });
    const routesToCheck = ['Datasets & Labels', 'Model Training', 'Model Results', 'Statistics & EDA', 'Import EEG'];
    for (const label of routesToCheck) {
      const btn = await within(nav).findByRole('button', { name: new RegExp(`^${label}$`, 'i') });
      await user.click(btn);
      expect(screen.queryByText(/SYNTHETIC DEMO/i)).toBeNull();
      expect(screen.queryByText(/Generate 6-Subject Benchmark/i)).toBeNull();
      expect(screen.queryByText(/Synthetic benchmark/i)).toBeNull();
      expect(screen.queryByText(/\bINV-0[147]\b/)).toBeNull();
      expect(screen.queryByText(/SQLite Participant & Label Inventory/i)).toBeNull();
      expect(screen.queryByText(/SQLite Registered Models/i)).toBeNull();
      expect(screen.queryByText(/Saved Statistics Runs \(SQLite\)/i)).toBeNull();
    }
  });
});
