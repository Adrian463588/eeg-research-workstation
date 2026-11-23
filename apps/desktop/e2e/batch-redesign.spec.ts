import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXPORTS_DIR = path.resolve(__dirname, '../../../design/exports');

const FOLDERS_30 = [
  'A1', 'A12', 'A17', 'A18', 'A2', 'A20', 'A21', 'A24', 'A25 (tdk ada di EEG)', 'A3',
  'A5 (tdk ada di EEG)', 'A8', 'B10', 'B13', 'B15', 'B16', 'B21', 'B23 (tdk ada di EEG)', 'B24', 'B25',
  'B3', 'B5', 'B6', 'B8', 'C10', 'C12', 'C15 (tdk ada di EEG)', 'C17', 'C21', 'C24',
];

function installBatchRedesignMockInitScript(skipOnboardingOverlays = false) {
  return (opts: { folders: string[]; skipOverlays: boolean }) => {
    const callbacks = new Map<number, unknown>();
    let nextCb = 1;
    window.localStorage.clear();

    if (opts.skipOverlays) {
      window.localStorage.setItem(
        'eeg_ws_onboarding_prefs_v1',
        JSON.stringify({
          onboarding_version: '1.0.0',
          selected_goal: 'batch',
          goal_dismissed: true,
          dismissed_guides: [
            'batch-step-1-resolve',
            'batch-step-3-continue',
            'rw-step-1-qc',
          ],
          completed_guides: [],
          last_help_topic: 'batch',
          checklist_collapsed: true,
        }),
      );
    }

    const groups = opts.folders.map((folder, idx) => {
      const n = String(idx + 1).padStart(4, '0');
      const stem = String(888 - idx).padStart(7, '0');
      return {
        id: `rec-${n}`,
        folder: `${folder}/Recordings`,
        source_name: 'POST KONTROL',
        stem,
        participant: `sub-${n}`,
        selected: null,
        alternatives: [
          { ref: `0:${folder}/EDF/${stem}.EDF`, path: `${folder}/EDF/${stem}.EDF`, bytes: 8_400_000 },
          { ref: `0:${folder}/BDF/${stem}.BDF`, path: `${folder}/BDF/${stem}.BDF`, bytes: 12_600_000 },
        ],
      };
    });

    const sourceFolders: Record<string, number> = {};
    for (const f of opts.folders) {
      sourceFolders[f] = 1;
    }

    const studyOverview = {
      signature: 'sig-e2e-post-kontrol-30',
      validated_recordings: 29,
      duration_s: 327.4 * 60,
      channels: Array.from({ length: 32 }, (_, i) => `Ch${i + 1}`),
      source_folders: sourceFolders,
      recordings: groups.map((g, idx) => ({
        recording_id: g.id,
        verified: idx !== 1,
        duration_s: 638,
        sfreq_hz: 200,
        channels: Array.from({ length: 32 }, (_, i) => `Ch${i + 1}`),
        reason: idx === 1 ? 'Truncated EDF+ header detected' : undefined,
      })),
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
    };

    const batchResult = {
      path: 'D:/SEMESTER13/EEGPROJECT/POST KONTROL/Output/batch-redesign-e2e',
      state: 'COMPLETED',
      elapsed_s: 12.4,
      succeeded: 27,
      failed: 0,
      skipped: 3,
      reused: 0,
      statistics: { status: 'NOT_REQUESTED', reason: 'Run statistics from Research Workbench.' },
      cross_participant_waveform: { status: 'BLOCKED', reason: 'Verified time alignment required.' },
      supervised_ml: { status: 'BLOCKED', reason: 'Verified labels and subject-aware split validation are required before training.' },
      records: groups.map((g, idx) => ({
        recording_id: g.id,
        participant_id: g.participant,
        session_id: 'ses-01',
        status: idx >= 27 ? 'SKIPPED' : 'SUCCEEDED',
        detail: idx >= 27 ? 'Excluded or non-EEG companion' : undefined,
      })),
    };

    const workspaceObj = {
      workspace: 'D:/SEMESTER13/EEGPROJECT/POST KONTROL/Research/research-e2e30',
      batch_id: 'batch-redesign-e2e',
      counts: { discovered: 30, validated: 27, preprocessed: 27, qc_passed: 27, included: 0 },
      recordings: [
        {
          recording_id: 'rec-0001',
          participant_id: 'sub-0001',
          session_id: 'ses-01',
          channels: ['Fp1-A1', 'Fp2-A2'],
          retained_epochs: 190,
          rejected_epochs: 2,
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
      failed_or_skipped: ['rec-0028', 'rec-0029', 'rec-0030'],
      mapped_recordings: 0,
      runs: [],
      availability: { supervised_ml: 'BLOCKED_LABELS_REQUIRED', topomap: 'AVAILABLE' },
    };

    (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener: () => undefined,
    };
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
      transformCallback: (cb: unknown) => {
        const id = nextCb++;
        callbacks.set(id, cb);
        return id;
      },
      invoke: async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === 'plugin:event|listen') return 1;
        if (cmd === 'plugin:event|unlisten') return undefined;
        if (cmd === 'list_recordings' || cmd === 'list_study_subjects' || cmd === 'list_models') return [];
        if (cmd === 'load_latest_dataset_snapshot') return null;
        if (cmd === 'pick_batch_paths') {
          if (args?.kind === 'folder') return ['D:/SEMESTER13/EEGPROJECT/POST KONTROL/Output'];
          return [];
        }
        if (cmd === 'scan_batch_sources') {
          return {
            sources: ['D:/SEMESTER13/EEGPROJECT/POST KONTROL/POST KONTROL'],
            signature: 'sig-e2e-post-kontrol-30',
            member_count: 85,
            expanded_bytes: 657 * 1024 * 1024,
            ignored: { companion: 24, nested_archive: 1 },
            groups,
          };
        }
        if (cmd === 'start_research_job') return { job_id: 'job-ov-e2e30', status: 'queued' };
        if (cmd === 'start_batch_job') return { job_id: 'job-batch-e2e30', status: 'queued' };
        if (cmd === 'get_job_status') {
          if (args?.jobId === 'job-ov-e2e30') {
            return {
              job_id: 'job-ov-e2e30',
              kind: 'research',
              status: 'completed',
              outcome: { status: 'completed', result: studyOverview },
            };
          }
          return {
            job_id: 'job-batch-e2e30',
            kind: 'batch',
            status: 'completed',
            progress: { job_id: 'job-batch-e2e30', stage: 'aggregate', completed_units: 27, total_units: 27, message: 'Complete' },
            outcome: { status: 'completed', result: batchResult },
          };
        }
        if (cmd === 'find_linked_research_workspaces') {
          return {
            batch_id: 'batch-redesign-e2e',
            batch_path: batchResult.path,
            batch_manifest_sha256: 'sha-30',
            default_destination: 'D:/SEMESTER13/EEGPROJECT/POST KONTROL/Research',
            valid_matches: [
              {
                workspace_path: workspaceObj.workspace,
                workspace_id: 'research-e2e30',
                batch_id: 'batch-redesign-e2e',
                status: 'VALID',
                batch_hash_match: true,
                modified_at_ms: 1795320000000,
              },
            ],
            recovery_matches: [],
          };
        }
        if (cmd === 'register_workspace_link') return { ok: true };
        if (cmd === 'research_command') {
          const req = args?.request as { action: string } | undefined;
          if (req?.action === 'overview') return workspaceObj;
        }
        return [];
      },
    };
  };
}

async function runAxeAudit(page: Page) {
  await page.addScriptTag({ path: AXE_PATH });
  const violations = await page.evaluate(async () => {
    const axeApi = (window as unknown as {
      axe: {
        run: (opts?: unknown) => Promise<{
          violations: Array<{ id: string; impact: string; description: string; nodes: unknown[] }>;
        }>;
      };
    }).axe;
    const res = await axeApi.run({
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    });
    return res.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  });
  expect(violations).toEqual([]);
}

async function assertLayoutInvariants(page: Page) {
  const check = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth > window.innerWidth;
    const stepper = document.querySelector('nav[aria-label="Batch import steps"]');
    const stepperRect = stepper?.getBoundingClientRect();
    return {
      docOverflow,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      scrollHeight: document.documentElement.scrollHeight,
      hasStepper: Boolean(stepper),
      stepperTop: stepperRect?.top ?? -1,
      stepperHeight: stepperRect?.height ?? 0,
    };
  });
  expect(check.docOverflow, `Horizontal overflow detected: ${check.scrollWidth} > ${check.innerWidth}`).toBe(false);
  expect(check.hasStepper).toBe(true);
  expect(check.stepperTop).toBeGreaterThanOrEqual(0);
  return check;
}

test.describe('Batch EEG 5-Step UI/UX Redesign E2E, Visual & WCAG 2.2 AA', () => {
  for (const cfg of [
    { width: 1280, height: 720, scale: 1 },
    { width: 1440, height: 900, scale: 1 },
    { width: 1920, height: 1080, scale: 1 },
    { width: 1440, height: 900, scale: 1.25 },
    { width: 1440, height: 900, scale: 1.5 },
  ]) {
    test(`renders Steps 1-5 with zero horizontal overflow at ${cfg.width}x${cfg.height} (${Math.round(cfg.scale * 100)}% scale)`, async ({ browser, baseURL }) => {
      const context = await browser.newContext({
        baseURL,
        viewport: { width: cfg.width, height: cfg.height },
        deviceScaleFactor: cfg.scale,
      });
      const page = await context.newPage();
      await page.addInitScript(installBatchRedesignMockInitScript(true), { folders: FOLDERS_30, skipOverlays: true });
      await page.goto('/');

      await page.getByRole('button', { name: /^batch eeg/i }).click();
      await assertLayoutInvariants(page);

      await page.getByLabel(/local source path/i).fill('D:/SEMESTER13/EEGPROJECT/POST KONTROL/POST KONTROL');
      await page.getByRole('button', { name: /scan recordings/i }).click();
      await expect(page.getByText(/step 2 — research overview/i)).toBeVisible();
      await assertLayoutInvariants(page);

      await page.getByRole('button', { name: /review recordings/i }).click();
      await expect(page.getByText(/step 3 — review participants & sources/i)).toBeVisible();
      await assertLayoutInvariants(page);

      await page.getByRole('button', { name: /continue to configuration/i }).click();
      await expect(page.getByText(/step 4 — processing configuration/i)).toBeVisible();
      await assertLayoutInvariants(page);

      await page.getByRole('button', { name: /^review & start$/i }).click();
      await expect(page.getByText(/step 5 — review & start/i)).toBeVisible();
      await assertLayoutInvariants(page);

      await context.close();
    });
  }

  test('executes full 30-row POST KONTROL journey, blocker jumps, accessibility audits, and exports screenshots', async ({ page }) => {
    fs.mkdirSync(EXPORTS_DIR, { recursive: true });
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(installBatchRedesignMockInitScript(true), { folders: FOLDERS_30, skipOverlays: true });
    await page.goto('/');

    // Step 1
    await page.getByRole('button', { name: /^batch eeg/i }).click();
    await expect(page.getByText(/step 1 — select research source/i)).toBeVisible();
    await page.getByLabel(/local source path/i).fill('D:/SEMESTER13/EEGPROJECT/POST KONTROL/POST KONTROL');
    await assertLayoutInvariants(page);
    await runAxeAudit(page);
    await page.screenshot({ path: path.join(EXPORTS_DIR, 'after-batch-step1.png') });

    // Step 2
    await page.getByRole('button', { name: /scan recordings/i }).click();
    await expect(page.getByText(/29 \/ 30 valid/i)).toBeVisible();
    await expect(page.getByText(/time frame - tm - kontrol\.xlsx/i)).toBeVisible();
    await assertLayoutInvariants(page);
    await runAxeAudit(page);
    await page.screenshot({ path: path.join(EXPORTS_DIR, 'after-batch-step2.png') });

    // Step 3 (30 rows, compact paginated table)
    await page.getByRole('button', { name: /review recordings/i }).click();
    await expect(page.getByText(/page 1 of 2 \(30 acquisitions\)/i)).toBeVisible();
    const step3Metrics = await assertLayoutInvariants(page);
    console.log('[batch-redesign-metrics]', JSON.stringify({ step3ScrollHeight: step3Metrics.scrollHeight, viewportWidth: step3Metrics.innerWidth }));

    // Override row 1 to EDF manually, run bulk BDF -> row 1 EDF stays Custom + preserved
    const rec1Sel = page.getByLabel(/source format for rec-0001/i);
    await rec1Sel.selectOption({ index: 1 });
    await expect(page.getByText('Custom', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /choose bdf for unresolved pairs/i }).click();
    await expect(rec1Sel).toHaveValue(/\.EDF$/);
    await expect(page.getByLabel(/source format for rec-0003/i)).toHaveValue(/\.BDF$/);

    // Capture Step 3 screenshot after resolving pairs cleanly
    await runAxeAudit(page);
    await page.screenshot({ path: path.join(EXPORTS_DIR, 'after-batch-step3.png') });

    // Test Undo -> re-resolve BDF cleanly
    await page.getByRole('button', { name: /undo/i }).click();
    await expect(page.getByLabel(/source format for rec-0003/i)).toHaveValue('');
    await page.getByRole('button', { name: /choose bdf for unresolved pairs/i }).click();

    // Step 4 -> verify Advanced Settings is collapsed, leave output blank first to exercise Step 5 blocker jump
    await page.getByRole('button', { name: /continue to configuration/i }).click();
    await expect(page.getByText(/step 4 — processing configuration/i)).toBeVisible();
    await expect(page.getByLabel(/epoch duration/i)).not.toBeVisible();
    await assertLayoutInvariants(page);
    await runAxeAudit(page);

    await page.getByRole('button', { name: /^review & start$/i }).click();
    await expect(page.getByText(/step 5 — review & start/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /start batch processing/i })).toBeDisabled();
    await assertLayoutInvariants(page);
    await expect(page.getByText(/choose output folder, approve, and run batch/i)).toBeVisible();
    await runAxeAudit(page);
    await page.keyboard.press('Escape');
    await page.screenshot({ path: path.join(EXPORTS_DIR, 'after-batch-step5.png') });

    // Jump straight from Step 5 blocker back to Step 4 Output folder & focus it!
    await page.getByRole('button', { name: /choose output folder/i }).click();
    await expect(page.locator('#batch-output-folder')).toBeFocused();
    await page.getByRole('button', { name: /choose output folder/i }).click();
    await expect(page.locator('#batch-output-folder')).toHaveValue(/POST KONTROL\/Output/i);
    await page.screenshot({ path: path.join(EXPORTS_DIR, 'after-batch-step4.png') });

    // Return to Step 5, check Approval -> Start Batch Processing -> Continue Research
    await page.getByRole('button', { name: /^review & start$/i }).click();
    await page.getByLabel(/approve participant mappings, sources and processing settings/i).check();
    await page.getByRole('button', { name: /start batch processing/i }).click();

    await expect(page.getByText(/27 succeeded · 0 failed · 3 skipped/i)).toBeVisible();
    await expect(page.getByText(/linked research workspace found/i)).toBeVisible();
    await page.locator('[data-onboarding-target="batch-continue-research"] button').click();
    await expect(page.getByText(/active research workspace/i)).toBeVisible();

    expect(step3Metrics.scrollHeight).toBeLessThan(2600);
    expect(consoleErrors).toEqual([]);
  });
});
