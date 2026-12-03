import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { AnchoredSpotlightPopover } from '../components/OnboardingPrimitives';
import {
  DEFAULT_ONBOARDING_PREFS,
  ONBOARDING_PREFS_KEY,
  deriveWorkflowState,
  loadOnboardingPrefs,
} from '../lib/onboarding';

const ACTIVE_RESEARCH_WORKSPACE_KEY = 'eeg_ws_active_research_workspace_v1';
const BATCH_WORKSPACE_LINKS_KEY = 'eeg_ws_batch_workspace_links_v1';

type MockTauriInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

function installMockTauri(handler: MockTauriInvoke) {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: handler,
    transformCallback: () => 0,
  };
  (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener: () => undefined,
  };
}

function makeBatchScanResult() {
  return {
    sources: ['D:/Study/Control_Post'],
    signature: 'sig-s10-batch',
    member_count: 85,
    expanded_bytes: 512 * 1024 * 1024,
    ignored: { companion: 24, nested_archive: 1 },
    groups: [
      {
        id: 'rec-0001',
        folder: 'Control_Post/S01',
        source_name: 'Control_Post',
        stem: '0000101',
        participant: 'sub-0001',
        selected: null,
        alternatives: [
          { ref: '0:S01/BDF/0000101.BDF', path: 'S01/BDF/0000101.BDF', bytes: 12000000 },
          { ref: '0:S01/EDF/0000101.EDF', path: 'S01/EDF/0000101.EDF', bytes: 8000000 },
        ],
      },
      {
        id: 'rec-0002',
        folder: 'Control_Post/S02',
        source_name: 'Control_Post',
        stem: '0000102',
        participant: 'sub-0002',
        selected: null,
        alternatives: [
          { ref: '0:S02/BDF/0000102.BDF', path: 'S02/BDF/0000102.BDF', bytes: 12000000 },
          { ref: '0:S02/EDF/0000102.EDF', path: 'S02/EDF/0000102.EDF', bytes: 8000000 },
        ],
      },
    ],
  };
}

function makeCompletedBatchJob() {
  return {
    job_id: 'job-batch-s10',
    kind: 'batch',
    status: 'completed',
    progress: {
      job_id: 'job-batch-s10',
      stage: 'aggregate',
      completed_units: 30,
      total_units: 30,
      message: 'Complete',
    },
    outcome: {
      status: 'completed',
      result: {
        path: 'D:/Study/Control_Post/Output/batch-20261122T090000Z-s10',
        state: 'COMPLETED',
        elapsed_s: 12.4,
        succeeded: 27,
        failed: 0,
        skipped: 3,
        reused: 0,
        statistics: { status: 'BLOCKED', reason: 'Verified study conditions are required.' },
        supervised_ml: {
          status: 'BLOCKED',
          reason: 'Verified labels and subject-aware split validation are required before training.',
        },
        records: [
          {
            recording_id: 'rec-0001',
            participant_id: 'sub-0001',
            session_id: 'ses-01',
            status: 'SUCCEEDED',
            retained_epochs: 192,
            rejected_epochs: 4,
          },
          {
            recording_id: 'rec-0009',
            participant_id: 'sub-0009',
            session_id: 'ses-01',
            status: 'SKIPPED',
            detail: 'Excluded during source review.',
          },
          {
            recording_id: 'rec-0011',
            participant_id: 'sub-0011',
            session_id: 'ses-01',
            status: 'SKIPPED',
            detail: 'Excluded during source review.',
          },
          {
            recording_id: 'rec-0018',
            participant_id: 'sub-0018',
            session_id: 'ses-01',
            status: 'SKIPPED',
            detail: 'Excluded during source review.',
          },
        ],
      },
    },
  };
}

function makeWorkspaceObj(wsPath = 'D:/Study/Control_Post/Research/research-s10') {
  return {
    workspace: wsPath,
    batch_id: 'batch-20261122T090000Z-s10',
    counts: { discovered: 30, validated: 27, preprocessed: 27, qc_passed: 27, included: 0 },
    recordings: [
      {
        recording_id: 'rec-0001',
        participant_id: 'sub-0001',
        session_id: 'ses-01',
        channels: ['Fp1-A1', 'Fp2-A2'],
        retained_epochs: 192,
        rejected_epochs: 4,
        bad_channels: [],
        qc_passed: true,
        review: 'needs_review',
        alternate_count: 1,
        approved_intervals: 0,
        study_group: null,
        visit: null,
      },
    ],
    conditions: [],
    features: ['alpha_abs_uv2', 'theta_abs_uv2'],
    channels: ['Fp1-A1', 'Fp2-A2'],
    failed_or_skipped: ['rec-0009', 'rec-0011', 'rec-0018'],
    mapped_recordings: 0,
    runs: [],
    availability: { supervised_ml: 'BLOCKED_LABELS_REQUIRED', topomap: 'AVAILABLE' },
  };
}

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 100,
    y: 120,
    top: 120,
    left: 100,
    right: 240,
    bottom: 156,
    width: 140,
    height: 36,
    toJSON: () => ({}),
  } as DOMRect);
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  delete (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__;
});

describe('Sprint 10 Progressive Onboarding, Batch Continuity & Offline Help', () => {
  it('1 & 11. Renders EmptyState + Welcome Goal Selector, dismisses via Maybe Later, and persists without PII/EEG data', async () => {
    const user = userEvent.setup();
    installMockTauri(async () => []);

    const { unmount } = render(<App />);
    expect(await screen.findByText(/start your eeg analysis/i)).toBeInTheDocument();
    expect(screen.getByText(/no eeg recording loaded yet/i)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /choose research workflow/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /maybe later/i }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /choose research workflow/i })).not.toBeInTheDocument();
    });

    const rawPrefs = window.localStorage.getItem(ONBOARDING_PREFS_KEY);
    expect(rawPrefs).toBeTruthy();
    const parsed = loadOnboardingPrefs();
    expect(parsed.goal_dismissed).toBe(true);
    expect(rawPrefs).not.toMatch(/Fp1|waveform|uV|voltage/i);

    unmount();
    render(<App />);
    expect(await screen.findByText(/start your eeg analysis/i)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /choose research workflow/i })).not.toBeInTheDocument();
  });

  it('2 & 12. Derives DockableTaskChecklist strictly from real persisted backend artifacts', async () => {
    const idleState = deriveWorkflowState({
      activeRoute: 'batch',
      selectedGoal: 'batch',
      session: null,
      recordingsList: [],
      batch: {
        scanned: false,
        unresolvedPairs: 0,
        outputSelected: false,
        approved: false,
        status: 'NOT_STARTED',
        batchPath: '',
        succeeded: 0,
        skipped: 0,
        failed: 0,
        workspaceLookupStatus: 'NONE',
      },
      research: {
        workspacePath: '',
        discoveredCount: 0,
        qcPassedCount: 0,
        includedCount: 0,
        unreviewedCount: 0,
        timelineReviewedCount: 0,
        approvedConditionsCount: 0,
        featuresCount: 0,
        runsCount: 0,
      },
      studySubjects: [],
      datasetSnapshot: null,
      models: [],
    });
    expect(idleState.checklist.filter((c) => c.done).length).toBe(0);

    // Selecting goal & running without actual completed batch or workspace keeps progress honest
    const cancelledState = deriveWorkflowState({
      activeRoute: 'batch',
      selectedGoal: 'batch',
      session: null,
      recordingsList: [],
      batch: {
        scanned: true,
        unresolvedPairs: 0,
        outputSelected: true,
        approved: true,
        status: 'CANCELLED',
        batchPath: '',
        succeeded: 0,
        skipped: 0,
        failed: 0,
        workspaceLookupStatus: 'NONE',
      },
      research: {
        workspacePath: '',
        discoveredCount: 0,
        qcPassedCount: 0,
        includedCount: 0,
        unreviewedCount: 0,
        timelineReviewedCount: 0,
        approvedConditionsCount: 0,
        featuresCount: 0,
        runsCount: 0,
      },
      studySubjects: [],
      datasetSnapshot: null,
      models: [],
    });
    expect(cancelledState.checklist.filter((c) => c.done).length).toBe(2); // Scanned + Mapped only; Preprocessing NOT done

    const doneState = deriveWorkflowState({
      activeRoute: 'research',
      selectedGoal: 'batch',
      session: null,
      recordingsList: [],
      batch: {
        scanned: true,
        unresolvedPairs: 0,
        outputSelected: true,
        approved: true,
        status: 'COMPLETED',
        batchPath: 'D:/Study/Batch',
        succeeded: 27,
        skipped: 3,
        failed: 0,
        workspaceLookupStatus: 'VALID',
      },
      research: {
        workspacePath: 'D:/Study/Research/research-1',
        batchId: 'batch-1',
        discoveredCount: 30,
        qcPassedCount: 27,
        includedCount: 27,
        unreviewedCount: 0,
        timelineReviewedCount: 27,
        approvedConditionsCount: 2,
        featuresCount: 5,
        runsCount: 1,
      },
      studySubjects: [],
      datasetSnapshot: null,
      models: [],
    });
    expect(doneState.checklist.filter((c) => c.done).length).toBe(5);
    expect(doneState.statistics_readiness).toBe('FULL_ELIGIBLE');
  });

  it('3, 4 & 5. Guides Batch EDF/BDF -> Output -> COMPLETED skipped filter -> Continue Research 1-click auto-reopen', async () => {
    const user = userEvent.setup();
    const overviewCalls: string[] = [];

    installMockTauri(async (cmd, args) => {
      if (cmd === 'list_recordings') return [];
      if (cmd === 'scan_batch_sources') return makeBatchScanResult();
      if (cmd === 'pick_batch_paths') return ['D:/Study/Control_Post/Output'];
      if (cmd === 'start_research_job') return { job_id: 'job-overview', status: 'queued' };
      if (cmd === 'start_batch_job') return { job_id: 'job-batch-s10', status: 'queued' };
      if (cmd === 'get_job_status') {
        if (args?.jobId === 'job-overview') {
          return {
            job_id: 'job-overview',
            kind: 'research',
            status: 'completed',
            outcome: { status: 'completed', result: { signature: 'sig-s10-batch', validated_recordings: 30, recordings: [], channels: [], source_folders: {}, workbooks: [] } },
          };
        }
        return makeCompletedBatchJob();
      }
      if (cmd === 'find_linked_research_workspaces') {
        return {
          batch_id: 'batch-20261122T090000Z-s10',
          batch_path: 'D:/Study/Control_Post/Output/batch-20261122T090000Z-s10',
          batch_manifest_sha256: 'sha256-s10',
          default_destination: 'D:/Study/Control_Post/Research',
          valid_matches: [
            {
              workspace_path: 'D:/Study/Control_Post/Research/research-s10',
              workspace_id: 'research-s10',
              batch_id: 'batch-20261122T090000Z-s10',
              status: 'VALID',
              batch_hash_match: true,
              modified_at_ms: 1795316400000,
            },
          ],
          recovery_matches: [],
        };
      }
      if (cmd === 'register_workspace_link') return { ok: true };
      if (cmd === 'research_command') {
        const req = args?.request as { action: string; workspace?: string } | undefined;
        if (req?.action === 'overview') {
          overviewCalls.push(req.workspace ?? '');
          return makeWorkspaceObj(req.workspace);
        }
      }
      return [];
    });

    render(<App />);
    await user.click(await screen.findByRole('button', { name: /process multiple participants/i }));
    await user.type(await screen.findByLabelText(/local source path/i), 'D:/Study/Control_Post');
    await user.click(screen.getByRole('button', { name: /scan recordings/i }));
    await user.click(await screen.findByRole('button', { name: /review recordings/i }));

    // Step 1 of 3 spotlight appears on paired EDF/BDF selector
    expect(await screen.findByText(/pick one format for paired edf\/bdf files/i)).toBeInTheDocument();
    const bdfBtn = screen.getByRole('button', { name: /choose bdf for unresolved pairs/i });
    await waitFor(() => expect(bdfBtn).toBeEnabled());
    await user.click(bdfBtn);

    await user.click(screen.getByRole('button', { name: /continue to configuration/i }));
    await user.click(screen.getByRole('button', { name: /choose output folder/i }));
    await user.click(screen.getByRole('button', { name: /^review & start$/i }));

    // Step 2 of 3 auto-advances cleanly when Step 5 mounts target
    expect(await screen.findByText(/choose output folder, approve, and run batch/i)).toBeInTheDocument();
    await user.click(screen.getByLabelText(/approve participant mappings/i));
    await user.click(screen.getByRole('button', { name: /start batch processing/i }));

    // Honest COMPLETED callout + skipped filter + Step 3
    expect(await screen.findByText(/27 succeeded · 0 failed · 3 skipped/i)).toBeInTheDocument();
    expect(await screen.findByText(/linked research workspace found/i)).toBeInTheDocument();
    expect(screen.getByText(/completed indicates worker execution finished/i)).toBeInTheDocument();

    const inspectSkippedBtn = screen.getByRole('button', { name: /inspect 3 skipped recordings/i });
    await user.click(inspectSkippedBtn);
    expect(screen.getByText(/sub-0009/i)).toBeInTheDocument();
    expect(screen.queryByText(/sub-0001/i)).not.toBeInTheDocument();

    // Continue Research auto-reopens the linked valid workspace in 1 click without duplicate folder entry!
    const continueBtn = document.querySelector('[data-onboarding-target="batch-continue-research"] button') as HTMLButtonElement;
    expect(continueBtn).toBeTruthy();
    await user.click(continueBtn);

    expect(await screen.findByText(/active research workspace/i)).toBeInTheDocument();
    expect(overviewCalls).toContain('D:/Study/Control_Post/Research/research-s10');
    expect(window.localStorage.getItem(ACTIVE_RESEARCH_WORKSPACE_KEY)).toContain('research-s10');
    expect(window.localStorage.getItem(BATCH_WORKSPACE_LINKS_KEY)).toContain('research-s10');
    // Prerequisite guard still blocks supervised training without labels
    expect(screen.getByText(/supervised training · verified classification labels required/i)).toBeInTheDocument();
  });

  it('6. Presents explicit workspace chooser when >1 VALID workspaces match Continue Research', async () => {
    const user = userEvent.setup();
    const opened: string[] = [];

    installMockTauri(async (cmd, args) => {
      if (cmd === 'list_recordings') return [];
      if (cmd === 'scan_batch_sources') return makeBatchScanResult();
      if (cmd === 'pick_batch_paths') return ['D:/Study/Control_Post/Output'];
      if (cmd === 'start_research_job') return { job_id: 'job-overview', status: 'queued' };
      if (cmd === 'start_batch_job') return { job_id: 'job-batch-s10', status: 'queued' };
      if (cmd === 'get_job_status') return makeCompletedBatchJob();
      if (cmd === 'find_linked_research_workspaces') {
        return {
          batch_id: 'batch-20261122T090000Z-s10',
          batch_path: 'D:/Study/Control_Post/Output/batch-20261122T090000Z-s10',
          batch_manifest_sha256: 'sha256-s10',
          default_destination: 'D:/Study/Control_Post/Research',
          valid_matches: [
            {
              workspace_path: 'D:/Study/Control_Post/Research/research-alpha',
              workspace_id: 'research-alpha',
              batch_id: 'batch-20261122T090000Z-s10',
              status: 'VALID',
              batch_hash_match: true,
              modified_at_ms: 1795316500000,
            },
            {
              workspace_path: 'D:/Study/Control_Post/Research/research-beta',
              workspace_id: 'research-beta',
              batch_id: 'batch-20261122T090000Z-s10',
              status: 'VALID',
              batch_hash_match: true,
              modified_at_ms: 1795316400000,
            },
          ],
          recovery_matches: [],
        };
      }
      if (cmd === 'register_workspace_link') return { ok: true };
      if (cmd === 'research_command') {
        const req = args?.request as { action: string; workspace?: string };
        if (req?.action === 'overview') {
          opened.push(req.workspace ?? '');
          return makeWorkspaceObj(req.workspace);
        }
      }
      return [];
    });

    render(<App />);
    await user.click(await screen.findByRole('button', { name: /process multiple participants/i }));
    await user.type(await screen.findByLabelText(/local source path/i), 'D:/Study/Control_Post');
    await user.click(screen.getByRole('button', { name: /scan recordings/i }));
    await user.click(await screen.findByRole('button', { name: /review recordings/i }));
    await user.click(await screen.findByRole('button', { name: /choose bdf for unresolved pairs/i }));
    await user.click(screen.getByRole('button', { name: /continue to configuration/i }));
    await user.click(screen.getByRole('button', { name: /choose output folder/i }));
    await user.click(screen.getByRole('button', { name: /^review & start$/i }));
    await user.click(screen.getByLabelText(/approve participant mappings/i));
    await user.click(screen.getByRole('button', { name: /start batch processing/i }));
    await screen.findByText(/2 linked research workspaces found/i);

    await user.click(document.querySelector('[data-onboarding-target="batch-continue-research"] button') as HTMLButtonElement);
    expect(await screen.findByText(/multiple linked research workspaces found/i)).toBeInTheDocument();
    const openBtns = screen.getAllByRole('button', { name: /^open workspace$/i });
    expect(openBtns.length).toBe(2);
    await user.click(openBtns[1]);
    expect(await screen.findByText(/active research workspace/i)).toBeInTheDocument();
    expect(opened).toContain('D:/Study/Control_Post/Research/research-beta');
  });

  it('7. Pre-fills Research destination for 1-click creation when 0 valid linked workspaces exist', async () => {
    const user = userEvent.setup();
    const createdArgs: unknown[] = [];

    installMockTauri(async (cmd, args) => {
      if (cmd === 'list_recordings') return [];
      if (cmd === 'scan_batch_sources') return makeBatchScanResult();
      if (cmd === 'pick_batch_paths') return ['D:/Study/Control_Post/Output'];
      if (cmd === 'start_research_job') {
        const req = args?.request as { action: string; batch?: string; destination?: string } | undefined;
        if (req?.action === 'create') {
          createdArgs.push(req);
          return { job_id: 'job-rw-create', status: 'queued' };
        }
        return { job_id: 'job-overview', status: 'queued' };
      }
      if (cmd === 'start_batch_job') return { job_id: 'job-batch-s10', status: 'queued' };
      if (cmd === 'get_job_status') {
        if (args?.jobId === 'job-rw-create') {
          return {
            job_id: 'job-rw-create',
            kind: 'research',
            status: 'completed',
            outcome: {
              status: 'completed',
              result: makeWorkspaceObj('D:/Study/Control_Post/Research/research-fresh'),
            },
          };
        }
        if (args?.jobId === 'job-overview') {
          return {
            job_id: 'job-overview',
            kind: 'research',
            status: 'completed',
            outcome: { status: 'completed', result: { signature: 'sig-s10-batch', validated_recordings: 30, recordings: [], channels: [], source_folders: {}, workbooks: [] } },
          };
        }
        return makeCompletedBatchJob();
      }
      if (cmd === 'find_linked_research_workspaces') {
        return {
          batch_id: 'batch-20261122T090000Z-s10',
          batch_path: 'D:/Study/Control_Post/Output/batch-20261122T090000Z-s10',
          batch_manifest_sha256: 'sha256-s10',
          default_destination: 'D:/Study/Control_Post/Research',
          valid_matches: [],
          recovery_matches: [],
        };
      }
      if (cmd === 'register_workspace_link') return { ok: true };
      if (cmd === 'research_command') {
        const req = args?.request as { action: string; workspace?: string } | undefined;
        if (req?.action === 'overview') return makeWorkspaceObj(req.workspace);
      }
      return [];
    });

    render(<App />);
    await user.click(await screen.findByRole('button', { name: /process multiple participants/i }));
    await user.type(await screen.findByLabelText(/local source path/i), 'D:/Study/Control_Post');
    await user.click(screen.getByRole('button', { name: /scan recordings/i }));
    await user.click(await screen.findByRole('button', { name: /review recordings/i }));
    await user.click(await screen.findByRole('button', { name: /choose bdf for unresolved pairs/i }));
    await user.click(screen.getByRole('button', { name: /continue to configuration/i }));
    await user.click(screen.getByRole('button', { name: /choose output folder/i }));
    await user.click(screen.getByRole('button', { name: /^review & start$/i }));
    await user.click(screen.getByLabelText(/approve participant mappings/i));
    await user.click(screen.getByRole('button', { name: /start batch processing/i }));
    await screen.findByText(/27 succeeded · 0 failed · 3 skipped/i);

    await user.click(document.querySelector('[data-onboarding-target="batch-continue-research"] button') as HTMLButtonElement);
    expect(await screen.findByText(/create or open linked research workspace/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /create research workspace/i }));
    expect(await screen.findByText(/active research workspace/i)).toBeInTheDocument();
    expect(createdArgs[0]).toEqual(
      expect.objectContaining({
        action: 'create',
        destination: 'D:/Study/Control_Post/Research',
      }),
    );
  });

  it.each([
    ['MISSING', 'Workspace folder no longer exists on disk.'],
    ['STALE', 'Upstream batch_manifest.json SHA-256 changed.'],
    ['CORRUPT', 'workspace.json or research.sqlite is unreadable.'],
  ] as const)('8. Renders %s workspace recovery banner and Locate Existing Workspace control', async (status, reason) => {
    const user = userEvent.setup();
    let inRecoveryScreen = false;
    installMockTauri(async (cmd) => {
      if (cmd === 'list_recordings') return [];
      if (cmd === 'scan_batch_sources') return makeBatchScanResult();
      if (cmd === 'pick_batch_paths') {
        return inRecoveryScreen
          ? ['D:/Study/Control_Post/Research/research-recovered']
          : ['D:/Study/Control_Post/Output'];
      }
      if (cmd === 'start_research_job') return { job_id: 'job-overview', status: 'queued' };
      if (cmd === 'start_batch_job') return { job_id: 'job-batch-s10', status: 'queued' };
      if (cmd === 'get_job_status') return makeCompletedBatchJob();
      if (cmd === 'find_linked_research_workspaces') {
        return {
          batch_id: 'batch-20261122T090000Z-s10',
          batch_path: 'D:/Study/Control_Post/Output/batch-20261122T090000Z-s10',
          batch_manifest_sha256: 'sha256-s10',
          default_destination: 'D:/Study/Control_Post/Research',
          valid_matches: [],
          recovery_matches: [
            {
              workspace_path: 'D:/Study/Control_Post/Research/research-broken',
              workspace_id: 'research-broken',
              batch_id: 'batch-20261122T090000Z-s10',
              status,
              batch_hash_match: false,
              modified_at_ms: 1795316400000,
              reason,
            },
          ],
        };
      }
      if (cmd === 'research_command') {
        return makeWorkspaceObj('D:/Study/Control_Post/Research/research-recovered');
      }
      if (cmd === 'register_workspace_link') return { ok: true };
      return [];
    });

    render(<App />);
    await user.click(await screen.findByRole('button', { name: /process multiple participants/i }));
    await user.type(await screen.findByLabelText(/local source path/i), 'D:/Study/Control_Post');
    await user.click(screen.getByRole('button', { name: /scan recordings/i }));
    await user.click(await screen.findByRole('button', { name: /review recordings/i }));
    await user.click(await screen.findByRole('button', { name: /choose bdf for unresolved pairs/i }));
    await user.click(screen.getByRole('button', { name: /continue to configuration/i }));
    await user.click(screen.getByRole('button', { name: /choose output folder/i }));
    await user.click(screen.getByRole('button', { name: /^review & start$/i }));
    await user.click(screen.getByLabelText(/approve participant mappings/i));
    await user.click(screen.getByRole('button', { name: /start batch processing/i }));
    await screen.findByText(/27 succeeded · 0 failed · 3 skipped/i);

    await user.click(document.querySelector('[data-onboarding-target="batch-continue-research"] button') as HTMLButtonElement);
    inRecoveryScreen = true;
    const locateBtn = await screen.findByRole('button', { name: /locate existing workspace/i });
    const recoveryNotices = await screen.findAllByText(new RegExp(`Workspace recovery needed \\(${status}\\)`, 'i'));
    expect(recoveryNotices.length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(new RegExp(reason)).length).toBeGreaterThanOrEqual(1);
    await user.click(locateBtn);
    expect(await screen.findByText(/active research workspace/i)).toBeInTheDocument();
  },
  15_000,
  );

  it('9 & 10. Auto-expands collapsed <details> for Spotlight, suppresses missing targets, and handles Esc/Back/Restart', () => {
    const onDismissStep = vi.fn();
    const onMaybeLater = vi.fn();
    const onBack = vi.fn();

    const stepSpec = {
      id: 'batch-run-approved',
      guideGroup: 'batch',
      route: 'batch' as const,
      stepNumber: 2,
      totalSteps: 3,
      targetId: 'collapsed-target',
      title: 'Step inside details',
      description: 'Should open ancestor details automatically.',
      prevStepId: 'batch-choose-bdf',
    };

    const { rerender } = render(
      <div>
        <details>
          <summary>Advanced</summary>
          <button type="button" data-onboarding-target="collapsed-target">
            Inner Target
          </button>
        </details>
        <AnchoredSpotlightPopover
          step={stepSpec}
          onBack={onBack}
          onDismissStep={onDismissStep}
          onMaybeLater={onMaybeLater}
        />
      </div>,
    );

    const detailsEl = document.querySelector('details') as HTMLDetailsElement;
    expect(detailsEl.open).toBe(true);
    expect(screen.getByRole('region', { name: /step inside details/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^back$/i }));
    expect(onBack).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onDismissStep).toHaveBeenCalledWith('batch-run-approved');

    // Graceful suppression when target does not exist
    rerender(
      <AnchoredSpotlightPopover
        step={{ ...stepSpec, targetId: 'does-not-exist' }}
        onDismissStep={onDismissStep}
        onMaybeLater={onMaybeLater}
      />,
    );
    expect(screen.queryByRole('region', { name: /step inside details/i })).not.toBeInTheDocument();
  });

  it('13, 14 & 15. Offline Help Hub search, PDF launch, missing PDF error, F1/Esc keyboard nav, and axe-core 0 serious/critical', async () => {
    const user = userEvent.setup();
    let failPdf = false;
    window.localStorage.setItem(
      ONBOARDING_PREFS_KEY,
      JSON.stringify({ ...DEFAULT_ONBOARDING_PREFS, dismissed_guides: ['import-browse-file'] }),
    );

    installMockTauri(async (cmd) => {
      if (cmd === 'list_recordings') return [];
      if (cmd === 'get_user_manual_info') {
        return {
          exists: !failPdf,
          path: 'C:/App/resources/docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf',
          size_bytes: failPdf ? 0 : 1240000,
          sha256: 'abc',
          version: '0.6.0',
        };
      }
      if (cmd === 'open_user_manual') {
        if (failPdf) throw new Error('Bundled PDF User Manual was not found next to the executable.');
        return {
          opened: true,
          path: 'C:/App/resources/docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf',
          version: '0.6.0',
        };
      }
      return [];
    });

    const { container } = render(<App />);
    await screen.findByText(/start your eeg analysis/i);

    // Open with F1 keyboard shortcut
    fireEvent.keyDown(window, { key: 'F1' });
    const dialog = await screen.findByRole('dialog', { name: /Help Center & User Manual/i });
    expect(dialog).toBeInTheDocument();

    // Filter topics offline and select matching Excel Time Frame topic
    await user.type(within(dialog).getByLabelText(/search offline help topics/i), 'Time Frame');
    await user.click(within(dialog).getByRole('button', { name: /excel time frame/i }));
    expect(within(dialog).getByRole('heading', { name: /excel time frame/i })).toBeInTheDocument();

    // Launch PDF successfully
    await user.click(within(dialog).getByRole('button', { name: /open pdf user manual/i }));
    expect(await within(dialog).findByText(/opened offline pdf user manual/i)).toBeInTheDocument();

    // Missing PDF returns honest recoverable status message
    failPdf = true;
    await user.click(within(dialog).getByRole('button', { name: /open pdf user manual/i }));
    expect(await within(dialog).findByText(/bundled pdf user manual was not found/i)).toBeInTheDocument();

    // Restart contextual guidance clears dismissed guides
    await user.click(within(dialog).getByRole('button', { name: /^Restart Guidance$/i }));
    expect(loadOnboardingPrefs().dismissed_guides).toEqual([]);

    // Accessibility check inside active modal + shell
    const axeResults = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const severe = axeResults.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(severe).toEqual([]);

    // Escape closes Help Hub cleanly
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Help Center & User Manual/i })).not.toBeInTheDocument();
    });
  });
});
