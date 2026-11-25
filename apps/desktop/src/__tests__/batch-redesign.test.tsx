import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/ToastProvider';
import { BatchScreen } from '../screens/BatchScreen';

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
});

const SAMPLE_FOLDERS = [
  'A1', 'A12', 'A17', 'A18', 'A2', 'A20', 'A21', 'A24', 'A25 (tdk ada di EEG)', 'A3',
  'A5 (tdk ada di EEG)', 'A8', 'B10', 'B13', 'B15', 'B16', 'B21', 'B23 (tdk ada di EEG)', 'B24', 'B25',
  'B3', 'B5', 'B6', 'B8', 'C10', 'C12', 'C15 (tdk ada di EEG)', 'C17', 'C21', 'C24',
];

function buildRealisticCohort(count = 30, withInvalidHeader = true) {
  const groups = Array.from({ length: count }, (_, idx) => {
    const num = String(idx + 1).padStart(4, '0');
    const folder = SAMPLE_FOLDERS[idx % SAMPLE_FOLDERS.length];
    return {
      id: `rec-${num}`,
      folder: `${folder}/SubFolder`,
      source_name: 'POST KONTROL',
      stem: `00008${String(idx + 10).padStart(2, '0')}`,
      participant: `sub-${num}`,
      selected: null,
      alternatives: [
        { ref: `0:${folder}/EDF/00008${idx}.EDF`, path: `${folder}/EDF/00008${idx}.EDF`, bytes: 8_200_000 },
        { ref: `0:${folder}/BDF/00008${idx}.BDF`, path: `${folder}/BDF/00008${idx}.BDF`, bytes: 12_400_000 },
      ],
    };
  });

  const studyRecordings = groups.map((g, idx) => ({
    recording_id: g.id,
    verified: withInvalidHeader ? idx !== 1 : true,
    duration_s: 638,
    sfreq_hz: 200,
    channels: Array.from({ length: 32 }, (_, c) => `Ch${c + 1}`),
    reason: withInvalidHeader && idx === 1 ? 'Truncated EDF+ header detected' : undefined,
  }));

  const sourceFolders: Record<string, number> = {};
  for (const g of groups) {
    const top = g.folder.split('/')[0];
    sourceFolders[top] = (sourceFolders[top] ?? 0) + 1;
  }

  return {
    inventory: {
      sources: ['D:/SEMESTER13/EEGPROJECT/POST KONTROL/POST KONTROL'],
      signature: 'sig-post-kontrol-30',
      member_count: 85,
      expanded_bytes: 657 * 1024 * 1024,
      ignored: { companion: 24, nested_archive: 1 },
      groups,
    },
    study: {
      signature: 'sig-post-kontrol-30',
      validated_recordings: withInvalidHeader ? count - 1 : count,
      duration_s: 327.4 * 60,
      channels: Array.from({ length: 32 }, (_, c) => `Ch${c + 1}`),
      source_folders: sourceFolders,
      recordings: studyRecordings,
      workbooks: [
        {
          name: 'Time Frame - TM - Kontrol.xlsx',
          worksheets: 3,
          interval_rows: 120,
          unique_candidates: 27,
          ambiguous: 1,
          unmatched: 2,
          phases: ['Closing eyes', 'Opening eyes'],
        },
      ],
    },
  };
}

function renderBatch() {
  return render(
    <ToastProvider>
      <BatchScreen />
    </ToastProvider>,
  );
}

describe('Batch EEG Import UI/UX Redesign (5-step guided flow)', () => {
  it('locks Steps 2-5 before scan, handles empty scan feedback, and transitions Step 1 -> Step 2 on valid scan', async () => {
    const user = userEvent.setup();
    const { inventory, study } = buildRealisticCohort(3, false);

    let returnEmpty = true;
    installMockTauri(async (cmd, args) => {
      if (cmd === 'scan_batch_sources') {
        if (returnEmpty) {
          return {
            sources: ['C:/empty'],
            signature: 'sig-empty',
            member_count: 0,
            expanded_bytes: 0,
            ignored: {},
            groups: [],
          };
        }
        return inventory;
      }
      if (cmd === 'start_research_job') return { job_id: 'job-ov-1', status: 'queued' };
      if (cmd === 'get_job_status' && args?.jobId === 'job-ov-1') {
        return { job_id: 'job-ov-1', kind: 'research', status: 'completed', outcome: { status: 'completed', result: study } };
      }
      return [];
    });

    renderBatch();

    // Steps 2-5 must be locked initially
    expect(screen.getByRole('button', { name: /^overview$/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^review & start$/i })).toBeDisabled();

    // Single primary CTA Scan Recordings disabled until input provided
    const scanBtn = screen.getByRole('button', { name: /scan recordings/i });
    expect(scanBtn).toBeDisabled();

    // Drag and drop sets source path cleanly
    const dropZone = screen.getByLabelText(/local source path/i).closest('.border-dashed')!;
    fireEvent.drop(dropZone, {
      dataTransfer: {
        files: [],
        getData: () => 'C:/empty',
      },
    });
    expect(screen.getByLabelText(/local source path/i)).toHaveValue('C:/empty');
    expect(scanBtn).toBeEnabled();

    await user.click(scanBtn);
    expect(await screen.findByText(/no supported edf\/bdf recordings were found/i)).toBeInTheDocument();
    expect(screen.getByText(/step 1 — select research source/i)).toBeInTheDocument();

    // Now return populated inventory -> auto-advances to Step 2
    returnEmpty = false;
    await user.clear(screen.getByLabelText(/local source path/i));
    await user.type(screen.getByLabelText(/local source path/i), 'D:/SEMESTER13/EEGPROJECT/POST KONTROL/POST KONTROL');
    await user.click(screen.getByRole('button', { name: /scan recordings/i }));

    expect(await screen.findByText(/step 2 — research overview/i)).toBeInTheDocument();
    expect(await screen.findByText(/3 \/ 3 valid/i)).toBeInTheDocument();
    expect(screen.getByText(/24 companion entries skipped/i)).toBeInTheDocument();
    expect(screen.getByText(/1 nested archive entries skipped/i)).toBeInTheDocument();
    expect(screen.getByText(/time frame - tm - kontrol\.xlsx/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /review recordings/i })).toBeEnabled();
  });

  it('supports compact 30-row table pagination, search, filters, manual override preservation, Undo, and zero label inference', async () => {
    const user = userEvent.setup();
    const { inventory, study } = buildRealisticCohort(30, true);

    installMockTauri(async (cmd, args) => {
      if (cmd === 'scan_batch_sources') return inventory;
      if (cmd === 'start_research_job') return { job_id: 'job-ov-30', status: 'queued' };
      if (cmd === 'get_job_status' && args?.jobId === 'job-ov-30') {
        return { job_id: 'job-ov-30', kind: 'research', status: 'completed', outcome: { status: 'completed', result: study } };
      }
      return [];
    });

    renderBatch();
    await user.type(screen.getByLabelText(/local source path/i), 'D:/SEMESTER13/EEGPROJECT/POST KONTROL/POST KONTROL');
    await user.click(screen.getByRole('button', { name: /scan recordings/i }));
    expect(await screen.findByText(/29 \/ 30 valid/i)).toBeInTheDocument();
    expect(screen.getByText(/1 recording header\(s\) reported issues/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /review recordings/i }));
    expect(screen.getByText(/step 3 — review participants & sources/i)).toBeInTheDocument();

    // Renders inside a compact <table> with 25/page pagination
    const table = screen.getByRole('table', { name: /batch participant and recording mapping table/i });
    expect(within(table).getAllByRole('row')).toHaveLength(26); // 1 header + 25 rows
    expect(screen.getByText(/page 1 of 2 \(30 acquisitions\)/i)).toBeInTheDocument();

    // Verify ZERO auto-inference of study_group or visit from folder names (POST KONTROL / A1)
    const rec1GroupInput = screen.getByLabelText(/study group for rec-0001/i) as HTMLInputElement;
    const rec1VisitSelect = screen.getByLabelText(/measurement visit for rec-0001/i) as HTMLSelectElement;
    expect(rec1GroupInput.value).toBe('');
    expect(rec1VisitSelect.value).toBe('');

    // Manually override row 1 to EDF, then run bulk BDF -> row 1 EDF stays preserved!
    const rec1SourceSelect = screen.getByLabelText(/source format for rec-0001/i) as HTMLSelectElement;
    const edfOption = inventory.groups[0].alternatives[0].ref;
    await user.selectOptions(rec1SourceSelect, edfOption);
    expect(screen.getByText('Custom')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /choose bdf for unresolved pairs/i }));
    expect(rec1SourceSelect.value).toBe(edfOption); // Preserved!
    const rec3SourceSelect = screen.getByLabelText(/source format for rec-0003/i) as HTMLSelectElement;
    expect(rec3SourceSelect.value).toContain('.BDF');

    // Undo restores all unresolved pairs (keeping earlier manual EDF state snapshot cleanly)
    const undoBtn = screen.getByRole('button', { name: /undo/i });
    expect(undoBtn).toBeEnabled();
    await user.click(undoBtn);
    expect((screen.getByLabelText(/source format for rec-0003/i) as HTMLSelectElement).value).toBe('');

    // Now test Overwrite manual source overrides checkbox
    await user.click(screen.getByLabelText(/overwrite manual source overrides/i));
    await user.click(screen.getByRole('button', { name: /choose bdf for unresolved pairs/i }));
    expect((screen.getByLabelText(/source format for rec-0001/i) as HTMLSelectElement).value).toContain('.BDF');

    // Test Issues filter finds rec-0002 (truncated header) & inline validation on rec-0001
    await user.click(screen.getByRole('button', { name: /issues \(1\)/i }));
    expect(within(table).getAllByRole('row')).toHaveLength(2); // 1 header + rec-0002
    expect(screen.getByDisplayValue('sub-0002')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^all \(30\)/i }));

    // Bulk Group/Visit using row selection checkboxes + manual meta preservation
    await user.type(screen.getByLabelText(/study group for rec-0003/i), 'manual_grp');
    await user.selectOptions(screen.getByLabelText(/measurement visit for rec-0003/i), 'pre');

    await user.click(screen.getByLabelText(/select row rec-0001/i));
    await user.click(screen.getByLabelText(/select row rec-0003/i));
    await user.type(screen.getByLabelText(/folder study group/i), 'control');
    await user.selectOptions(screen.getByLabelText(/folder visit/i), 'post');
    await user.click(screen.getByRole('button', { name: /apply to 2 selected/i }));

    expect((screen.getByLabelText(/study group for rec-0001/i) as HTMLInputElement).value).toBe('control');
    expect((screen.getByLabelText(/study group for rec-0003/i) as HTMLInputElement).value).toBe('manual_grp');

    // Pagination + Show all
    await user.click(screen.getByRole('button', { name: /^show all$/i }));
    expect(within(table).getAllByRole('row')).toHaveLength(31);

    // Search filters to sub-0028
    await user.type(screen.getByLabelText(/filter acquisitions/i), 'sub-0028');
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(within(table).getByDisplayValue('sub-0028')).toBeInTheDocument();
  });

  it('provides progressive disclosure in Step 4 and direct blocker jump links from Step 5 + prevents duplicate submit + cancel/retry', async () => {
    const user = userEvent.setup();
    const { inventory, study } = buildRealisticCohort(2, false);
    const startBatchCalls: Array<Record<string, unknown>> = [];
    let failFirstRun = true;

    installMockTauri(async (cmd, args) => {
      if (cmd === 'scan_batch_sources') return inventory;
      if (cmd === 'start_research_job') return { job_id: 'job-ov-jump', status: 'queued' };
      if (cmd === 'get_job_status' && args?.jobId === 'job-ov-jump') {
        return { job_id: 'job-ov-jump', kind: 'research', status: 'completed', outcome: { status: 'completed', result: study } };
      }
      if (cmd === 'pick_batch_paths' && args?.kind === 'folder') return ['D:/BatchOut'];
      if (cmd === 'start_batch_job') {
        startBatchCalls.push((args?.request as Record<string, unknown>) ?? {});
        if (failFirstRun) {
          failFirstRun = false;
          throw new Error('Disk write protected during batch execution');
        }
        return { job_id: 'job-batch-ok', status: 'queued' };
      }
      if (cmd === 'get_job_status' && args?.jobId === 'job-batch-ok') {
        return {
          job_id: 'job-batch-ok',
          kind: 'batch',
          status: 'completed',
          progress: { job_id: 'job-batch-ok', stage: 'done', completed_units: 2, total_units: 2, message: 'Complete' },
          outcome: {
            status: 'completed',
            result: {
              path: 'D:/BatchOut/run-1',
              state: 'COMPLETED',
              elapsed_s: 2.1,
              succeeded: 2,
              failed: 0,
              skipped: 0,
              reused: 0,
              records: [
                { recording_id: 'rec-0001', participant_id: 'sub-0001', session_id: 'ses-01', status: 'SUCCEEDED' },
                { recording_id: 'rec-0002', participant_id: 'sub-0002', session_id: 'ses-01', status: 'SUCCEEDED' },
              ],
            },
          },
        };
      }
      if (cmd === 'find_linked_research_workspaces') {
        return {
          batch_id: 'run-1',
          batch_path: 'D:/BatchOut/run-1',
          batch_manifest_sha256: 'sha',
          default_destination: 'D:/Research',
          valid_matches: [],
          recovery_matches: [],
        };
      }
      return [];
    });

    const { container } = renderBatch();
    await user.type(screen.getByLabelText(/local source path/i), 'D:/Study');
    await user.click(screen.getByRole('button', { name: /scan recordings/i }));
    await user.click(await screen.findByRole('button', { name: /review recordings/i }));

    // Skip resolving EDF/BDF on purpose, jump straight via stepper keyboard ArrowRight to Step 4 & Step 5!
    const step3Tab = screen.getByRole('button', { name: /3\s*participants/i });
    step3Tab.focus();
    fireEvent.keyDown(step3Tab, { key: 'ArrowRight' });
    expect(await screen.findByText(/step 4 — processing configuration/i)).toBeInTheDocument();

    // Advanced Settings collapsed by default
    expect(screen.queryByLabelText(/epoch duration/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /advanced settings/i }));
    expect(screen.getByLabelText(/epoch duration/i)).toBeVisible();
    // Put epoch duration out of bounds (99) so blocker jump opens Advanced Settings too
    await user.clear(screen.getByLabelText(/epoch duration/i));
    await user.type(screen.getByLabelText(/epoch duration/i), '99');
    await user.click(screen.getByRole('button', { name: /advanced settings/i })); // collapse again
    expect(screen.queryByLabelText(/epoch duration/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^review & start$/i }));
    expect(screen.getByText(/step 5 — review & start/i)).toBeInTheDocument();

    // Actionable blocker list lists all 3 blockers before approval
    expect(screen.getByText(/2 unresolved edf\/bdf pair/i)).toBeInTheDocument();
    expect(screen.getByText(/select an output folder/i)).toBeInTheDocument();
    expect(screen.getByText(/epoch duration \(1–30s\)/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /start batch processing/i })).toBeDisabled();

    // Jump 1: Resolve pairs -> Step 3 filtered to Unresolved
    await user.click(screen.getByRole('button', { name: /resolve 2 pair/i }));
    expect(screen.getByText(/step 3 — review participants/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /choose bdf for unresolved pairs/i }));

    // Jump via Step 5 tab -> Fix advanced settings -> opens Step 4 AND auto-expands Advanced Settings!
    await user.click(document.getElementById('batch-step-tab-5')!);
    await user.click(screen.getByRole('button', { name: /fix advanced settings/i }));
    const epochInput = screen.getByLabelText(/epoch duration/i);
    expect(epochInput).toBeVisible();
    await user.clear(epochInput);
    await user.type(epochInput, '2');

    // Pick output folder on Step 4
    await user.click(screen.getByRole('button', { name: /choose output folder/i }));
    await user.click(screen.getByRole('button', { name: /^review & start$/i }));

    // Approve & fail first run -> Retry Batch works!
    await user.click(screen.getByLabelText(/approve participant mappings, sources and processing settings/i));
    const startBtn = screen.getByRole('button', { name: /start batch processing/i });
    expect(startBtn).toBeEnabled();
    await user.click(startBtn);

    expect(await screen.findByText(/disk write protected during batch execution/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /retry batch/i }));
    expect(await screen.findByText(/2 succeeded · 0 failed · 0 skipped/i)).toBeInTheDocument();
    expect(startBatchCalls).toHaveLength(2);

    // Run axe-core WCAG check on rendered BatchScreen (structural/ARIA rules; color-contrast tested in Chromium)
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
  });

  it('prevents duplicate batch submission while running and supports Cancel + Retry cleanly', async () => {
    const user = userEvent.setup();
    const { inventory, study } = buildRealisticCohort(2, false);
    let batchStartCalls = 0;
    let pollPhase: 'running' | 'canceled' | 'completed' = 'running';

    installMockTauri(async (cmd, args) => {
      if (cmd === 'scan_batch_sources') return inventory;
      if (cmd === 'start_research_job') return { job_id: 'job-ov-dup', status: 'queued' };
      if (cmd === 'get_job_status' && args?.jobId === 'job-ov-dup') {
        return { job_id: 'job-ov-dup', kind: 'research', status: 'completed', outcome: { status: 'completed', result: study } };
      }
      if (cmd === 'pick_batch_paths' && args?.kind === 'folder') return ['D:/BatchOut'];
      if (cmd === 'start_batch_job') {
        batchStartCalls += 1;
        return { job_id: `job-dup-${batchStartCalls}`, status: 'queued' };
      }
      if (cmd === 'cancel_job') {
        pollPhase = 'canceled';
        return { cancelled: true };
      }
      if (cmd === 'get_job_status') {
        if (pollPhase === 'canceled') {
          return {
            job_id: args?.jobId,
            kind: 'batch',
            status: 'canceled',
            outcome: { status: 'canceled', result: null },
          };
        }
        if (pollPhase === 'completed') {
          return {
            job_id: args?.jobId,
            kind: 'batch',
            status: 'completed',
            outcome: {
              status: 'completed',
              result: {
                path: 'D:/BatchOut/run-dup',
                state: 'COMPLETED',
                elapsed_s: 1.2,
                succeeded: 2,
                failed: 0,
                skipped: 0,
                reused: 0,
                records: [],
              },
            },
          };
        }
        return {
          job_id: args?.jobId,
          kind: 'batch',
          status: 'running',
          progress: { job_id: args?.jobId, stage: 'preprocess', completed_units: 1, total_units: 2, message: 'sub-0001' },
        };
      }
      if (cmd === 'find_linked_research_workspaces') {
        return {
          batch_id: 'run-dup',
          batch_path: 'D:/BatchOut/run-dup',
          batch_manifest_sha256: 'sha',
          default_destination: 'D:/Research',
          valid_matches: [],
          recovery_matches: [],
        };
      }
      return [];
    });

    renderBatch();
    await user.type(screen.getByLabelText(/local source path/i), 'D:/Study');
    await user.click(screen.getByRole('button', { name: /scan recordings/i }));
    await user.click(await screen.findByRole('button', { name: /review recordings/i }));
    await user.click(screen.getByRole('button', { name: /choose bdf for unresolved pairs/i }));
    await user.click(screen.getByRole('button', { name: /continue to configuration/i }));
    await user.click(screen.getByRole('button', { name: /choose output folder/i }));
    await user.click(screen.getByRole('button', { name: /^review & start$/i }));
    await user.click(screen.getByLabelText(/approve participant mappings, sources and processing settings/i));

    const startBtn = screen.getByRole('button', { name: /start batch processing/i });
    await user.dblClick(startBtn);
    expect(batchStartCalls).toBe(1);

    const cancelBtn = await screen.findByRole('button', { name: /cancel/i });
    await user.click(cancelBtn);
    expect(await screen.findByText(/^batch canceled$/i)).toBeInTheDocument();

    pollPhase = 'completed';
    await user.click(screen.getByRole('button', { name: /retry batch/i }));
    expect(await screen.findByText(/2 succeeded · 0 failed · 0 skipped/i)).toBeInTheDocument();
    expect(batchStartCalls).toBe(2);
  });

  it('displays Partial/CORRUPT indicators in Step 3, skips corrupt EDF in bulk resolve, and requires partial review in Step 5', async () => {
    const user = userEvent.setup();
    let capturedRequest: Record<string, unknown> | undefined;

    installMockTauri(async (cmd, args) => {
      if (cmd === 'scan_batch_sources') {
        return {
          sources: ['D:/Study/RuangA'],
          signature: 'sig-partial-batch',
          member_count: 2,
          expanded_bytes: 20_000_000,
          ignored: {},
          groups: [
            {
              id: 'rec-0001',
              folder: 'B6',
              stem: '0000361',
              participant: 'sub-0001',
              selected: null,
              alternatives: [
                {
                  ref: '0:B6/0000361.BDF',
                  path: 'B6/0000361.BDF',
                  bytes: 12930048,
                  integrity_status: 'RECOVERABLE_PARTIAL',
                  declared_duration_s: 743,
                  available_duration_s: 673,
                  integrity_reason: 'Header declares 743 data records; payload contains 673 complete records.',
                },
                {
                  ref: '0:B6/0000361.EDF',
                  path: 'B6/0000361.EDF',
                  bytes: 256,
                  integrity_status: 'CORRUPT_UNSUPPORTED',
                  integrity_reason: 'The file contains only a fixed header and no signal data.',
                },
              ],
            },
          ],
        };
      }
      if (cmd === 'pick_batch_paths') return ['D:/BatchOut'];
      if (cmd === 'start_research_job') return { job_id: 'job-ov-part', run_id: 'ov-part' };
      if (cmd === 'start_batch_job') {
        capturedRequest = (args?.request ?? {}) as Record<string, unknown>;
        return { job_id: 'job-run-part', run_id: 'run-part' };
      }
      if (cmd === 'get_job_status') {
        if (args?.jobId === 'job-ov-part') {
          return {
            job_id: 'job-ov-part',
            kind: 'research',
            status: 'completed',
            outcome: {
              status: 'completed',
              result: {
                signature: 'sig-partial-batch',
                validated_recordings: 1,
                duration_s: 673,
                channels: ['Fp1-A1'],
                source_folders: { B6: 1 },
                recordings: [{ recording_id: 'rec-0001', verified: true, integrity_status: 'RECOVERABLE_PARTIAL', duration_s: 673 }],
                workbooks: [],
              },
            },
          };
        }
        return {
          job_id: args?.jobId,
          kind: 'batch',
          status: 'completed',
          outcome: {
            status: 'completed',
            result: {
              path: 'D:/BatchOut/batch-part',
              state: 'COMPLETED',
              elapsed_s: 1.5,
              succeeded: 1,
              failed: 0,
              skipped: 0,
              reused: 0,
              records: [{ recording_id: 'rec-0001', participant_id: 'sub-0001', session_id: 'ses-01', status: 'SUCCEEDED' }],
            },
          },
        };
      }
      if (cmd === 'find_linked_research_workspaces') return null;
      return [];
    });

    renderBatch();
    await user.type(screen.getByLabelText(/local source path/i), 'D:/Study/RuangA');
    await user.click(screen.getByRole('button', { name: /scan recordings/i }));
    await user.click(await screen.findByRole('button', { name: /review recordings/i }));

    expect(screen.getByText(/673\/743s Truncated/i)).toBeInTheDocument();
    expect(screen.getByText(/CORRUPT/)).toBeInTheDocument();

    // Corrupt EDF is skipped when attempting Choose EDF
    await user.click(screen.getByRole('button', { name: /choose edf for unresolved pairs/i }));
    expect(screen.getByLabelText(/source format for rec-0001/i)).toHaveValue('');

    // BDF is valid partial
    await user.click(screen.getByRole('button', { name: /choose bdf for unresolved pairs/i }));
    expect(screen.getByText('Partial Ready')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /continue to configuration/i }));
    await user.click(screen.getByRole('button', { name: /choose output folder/i }));
    await user.click(screen.getByRole('button', { name: /^review & start$/i }));

    expect(screen.getByText(/partial edf\/bdf source review required/i)).toBeInTheDocument();
    const startBtn = screen.getByRole('button', { name: /start batch processing/i });
    await user.click(screen.getByLabelText(/approve participant mappings, sources and processing settings/i));
    expect(startBtn).toBeDisabled();

    await user.click(screen.getByLabelText(/approve verified partial prefixes/i));
    await user.type(screen.getByLabelText(/partial review researcher name/i), 'Dr. QA');
    expect(startBtn).toBeEnabled();

    await user.click(startBtn);
    expect(await screen.findByText(/1 succeeded · 0 failed/i)).toBeInTheDocument();
    expect(capturedRequest?.partial_review).toEqual({ approved: true, reviewer: 'Dr. QA' });
  });

  it('admits HEADER_COUNT_MISMATCH directly in Step 3/5 without requiring partial sign-off while skipping CORRUPT', async () => {
    const user = userEvent.setup();
    let capturedRequest: Record<string, unknown> | undefined;

    installMockTauri(async (cmd, args) => {
      if (cmd === 'scan_batch_sources') {
        return {
          sources: ['D:/Study/RuangA'],
          signature: 'sig-contec-batch',
          member_count: 2,
          expanded_bytes: 20_000_000,
          ignored: {},
          groups: [
            {
              id: 'rec-0001',
              folder: 'B6',
              stem: '0000361',
              participant: 'sub-0001',
              selected: null,
              alternatives: [
                {
                  ref: '0:B6/0000361.BDF',
                  path: 'B6/0000361.BDF',
                  bytes: 12930048,
                  integrity_status: 'HEADER_COUNT_MISMATCH',
                  declared_duration_s: 743,
                  available_duration_s: 673,
                  integrity_reason: 'Header declares 743 data records; payload contains 673 complete records and 0 trailing bytes.',
                },
                {
                  ref: '0:B6/0000361.EDF',
                  path: 'B6/0000361.EDF',
                  bytes: 256,
                  integrity_status: 'CORRUPT_UNSUPPORTED',
                  integrity_reason: 'The file contains only a fixed header and no signal data.',
                },
              ],
            },
          ],
        };
      }
      if (cmd === 'pick_batch_paths') return ['D:/BatchOut'];
      if (cmd === 'start_research_job') return { job_id: 'job-ov-contec', run_id: 'ov-contec' };
      if (cmd === 'start_batch_job') {
        capturedRequest = (args?.request ?? {}) as Record<string, unknown>;
        return { job_id: 'job-run-contec', run_id: 'run-contec' };
      }
      if (cmd === 'get_job_status') {
        if (args?.jobId === 'job-ov-contec') {
          return {
            job_id: 'job-ov-contec',
            kind: 'research',
            status: 'completed',
            outcome: {
              status: 'completed',
              result: {
                signature: 'sig-contec-batch',
                validated_recordings: 1,
                duration_s: 673,
                channels: ['Fp1-A1'],
                source_folders: { B6: 1 },
                recordings: [{ recording_id: 'rec-0001', verified: true, integrity_status: 'HEADER_COUNT_MISMATCH', duration_s: 673 }],
                workbooks: [],
              },
            },
          };
        }
        return {
          job_id: args?.jobId,
          kind: 'batch',
          status: 'completed',
          outcome: {
            status: 'completed',
            result: {
              path: 'D:/BatchOut/batch-contec',
              state: 'COMPLETED',
              elapsed_s: 1.2,
              succeeded: 1,
              failed: 0,
              skipped: 0,
              reused: 0,
              records: [{ recording_id: 'rec-0001', participant_id: 'sub-0001', session_id: 'ses-01', status: 'SUCCEEDED' }],
            },
          },
        };
      }
      if (cmd === 'find_linked_research_workspaces') return null;
      return [];
    });

    renderBatch();
    await user.type(screen.getByLabelText(/local source path/i), 'D:/Study/RuangA');
    await user.click(screen.getByRole('button', { name: /scan recordings/i }));
    await user.click(await screen.findByRole('button', { name: /review recordings/i }));

    expect(screen.getByText(/673\/743s$/i)).toBeInTheDocument();
    expect(screen.getByText(/CORRUPT/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /choose bdf for unresolved pairs/i }));
    expect(screen.getByText('Ready · Header Notice')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /continue to configuration/i }));
    await user.click(screen.getByRole('button', { name: /choose output folder/i }));
    await user.click(screen.getByRole('button', { name: /^review & start$/i }));

    expect(screen.getByText(/edf\/bdf header count notice \(1 selected recording\(s\)\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/partial edf\/bdf source review required/i)).not.toBeInTheDocument();
    const startBtn = screen.getByRole('button', { name: /start batch processing/i });
    await user.click(screen.getByLabelText(/approve participant mappings, sources and processing settings/i));
    expect(startBtn).toBeEnabled();

    await user.click(startBtn);
    expect(await screen.findByText(/1 succeeded · 0 failed/i)).toBeInTheDocument();
    expect(capturedRequest?.partial_review).toBeUndefined();
  });
});
