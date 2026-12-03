import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');

function installMockTauriInitScript() {
  return () => {
    const callbacks = new Map<number, unknown>();
    let nextCb = 1;
    window.localStorage.clear();

    const batchResult = {
      path: 'D:/Study/Control_Post/Output/batch-e2e-s10',
      state: 'COMPLETED',
      elapsed_s: 9.2,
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
        { recording_id: 'rec-0001', participant_id: 'sub-0001', session_id: 'ses-01', status: 'SUCCEEDED', retained_epochs: 190, rejected_epochs: 2 },
        { recording_id: 'rec-0009', participant_id: 'sub-0009', session_id: 'ses-01', status: 'SKIPPED', detail: 'Excluded during source review.' },
      ],
    };

    const workspaceObj = {
      workspace: 'D:/Study/Control_Post/Research/research-e2e01',
      batch_id: 'batch-e2e-s10',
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
      failed_or_skipped: ['rec-0009'],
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
        if (cmd === 'list_recordings') return [];
        if (cmd === 'list_study_subjects') return [];
        if (cmd === 'list_models') return [];
        if (cmd === 'load_latest_dataset_snapshot') return null;
        if (cmd === 'get_user_manual_info') {
          return {
            exists: true,
            path: 'resources/docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf',
            size_bytes: 1240000,
            sha256: 'verified-sha',
            version: '0.6.0',
          };
        }
        if (cmd === 'open_user_manual') {
          return {
            opened: true,
            path: 'resources/docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf',
            version: '0.6.0',
          };
        }
        if (cmd === 'pick_batch_paths') return ['D:/Study/Control_Post/Output'];
        if (cmd === 'scan_batch_sources') {
          return {
            sources: ['D:/Study/Control_Post'],
            signature: 'sig-e2e-s10',
            member_count: 64,
            expanded_bytes: 320 * 1024 * 1024,
            ignored: { companion: 12, nested_archive: 0 },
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
            ],
          };
        }
        if (cmd === 'start_research_job') return { job_id: 'job-ov-e2e', status: 'queued' };
        if (cmd === 'start_batch_job') return { job_id: 'job-batch-e2e', status: 'queued' };
        if (cmd === 'get_job_status') {
          if (args?.jobId === 'job-ov-e2e') {
            return {
              job_id: 'job-ov-e2e',
              kind: 'research',
              status: 'completed',
              outcome: {
                status: 'completed',
                result: {
                  signature: 'sig-e2e-s10',
                  validated_recordings: 30,
                  duration_s: 3600,
                  recordings: [],
                  channels: ['Fp1-A1', 'Fp2-A2'],
                  source_folders: { Control_Post: 30 },
                  workbooks: [],
                },
              },
            };
          }
          return {
            job_id: 'job-batch-e2e',
            kind: 'batch',
            status: 'completed',
            progress: { job_id: 'job-batch-e2e', stage: 'aggregate', completed_units: 30, total_units: 30, message: 'Complete' },
            outcome: { status: 'completed', result: batchResult },
          };
        }
        if (cmd === 'find_linked_research_workspaces') {
          return {
            batch_id: 'batch-e2e-s10',
            batch_path: 'D:/Study/Control_Post/Output/batch-e2e-s10',
            batch_manifest_sha256: 'sha256-e2e',
            default_destination: 'D:/Study/Control_Post/Research',
            valid_matches: [
              {
                workspace_path: 'D:/Study/Control_Post/Research/research-e2e01',
                workspace_id: 'research-e2e01',
                batch_id: 'batch-e2e-s10',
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
          const req = args?.request as { action: string } | undefined;
          if (req?.action === 'overview') return workspaceObj;
        }
        return [];
      },
    };
  };
}

test.describe('Sprint 10 Onboarding, Batch Continuity & WCAG AA E2E', () => {
  for (const vp of [
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    test(`keeps viewport ${vp.width}x${vp.height} free of horizontal overflow and keeps Spotlight in bounds`, async ({ page }) => {
      await page.setViewportSize(vp);
      await page.addInitScript(installMockTauriInitScript());
      await page.goto('/');

      await expect(page.getByText(/start your eeg analysis/i)).toBeVisible();
      await page.getByRole('button', { name: /process multiple participants/i }).click();
      await page.getByLabel(/local source path/i).fill('D:/Study/Control_Post');
      await page.getByRole('button', { name: /scan recordings/i }).click();
      await page.getByRole('button', { name: /review recordings/i }).click();

      const spotlight = page.getByRole('region', { name: /pick one format for paired edf\/bdf files/i });
      await expect(spotlight).toBeVisible();

      const metrics = await page.evaluate(() => ({
        docOverflow: document.documentElement.scrollWidth > window.innerWidth,
        innerW: window.innerWidth,
        innerH: window.innerHeight,
      }));
      expect(metrics.docOverflow).toBe(false);

      const box = await spotlight.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(metrics.innerW + 2);
        expect(box.y + box.height).toBeLessThanOrEqual(metrics.innerH + 2);
      }

      // Keyboard Escape dismisses Spotlight cleanly
      await page.keyboard.press('Escape');
      await expect(spotlight).toBeHidden();
    });
  }

  test('completes Batch -> Continue Research auto-reopen, F1 Help Hub, and passes axe-core WCAG 2.2 AA', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(installMockTauriInitScript());
    await page.goto('/');

    await page.getByRole('button', { name: /process multiple participants/i }).click();
    await page.getByLabel(/local source path/i).fill('D:/Study/Control_Post');
    await page.getByRole('button', { name: /scan recordings/i }).click();
    await page.getByRole('button', { name: /review recordings/i }).click();
    await page.getByRole('button', { name: /choose bdf for unresolved pairs/i }).click();
    await page.getByRole('button', { name: /continue to configuration/i }).click();
    await page.getByRole('button', { name: /choose output folder/i }).click();
    await page.getByRole('button', { name: /^review & start$/i }).click();
    await page.getByLabel(/approve participant mappings/i).check();
    await page.getByRole('button', { name: /start batch processing/i }).click();

    await expect(page.getByText(/27 succeeded · 0 failed · 3 skipped/i)).toBeVisible();
    await expect(page.getByText(/linked research workspace found/i)).toBeVisible();

    await page.locator('[data-onboarding-target="batch-continue-research"] button').click();
    await expect(page.getByText(/active research workspace/i)).toBeVisible();
    await expect(page.getByText(/review qc \(1 pending\)/i)).toBeVisible();

    // Open Offline Help Hub via F1 and verify PDF launch
    await page.keyboard.press('F1');
    const dialog = page.getByRole('dialog', { name: /Help Center & User Manual/i });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /open pdf user manual/i }).click();
    await expect(dialog.getByText(/opened offline pdf user manual/i)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Run full axe-core audit with color-contrast enabled!
    await page.addScriptTag({ path: AXE_PATH });
    const violations = await page.evaluate(async () => {
      const axeApi = (window as unknown as { axe: { run: (opts?: unknown) => Promise<{ violations: Array<{ id: string; impact: string; nodes: unknown[] }> }> } }).axe;
      const res = await axeApi.run();
      return res.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    });
    expect(violations).toEqual([]);
  });
});
