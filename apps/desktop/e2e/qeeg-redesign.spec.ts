import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function installRedesignMockInitScript() {
  return (pngData: string) => {
    window.localStorage.clear();
    window.localStorage.setItem(
      'eeg_ws_onboarding_prefs_v1',
      JSON.stringify({
        onboarding_version: '1.0.0',
        selected_goal: 'single',
        goal_dismissed: true,
        dismissed_guides: ['batch-step-1-resolve', 'batch-step-2-run', 'batch-step-3-continue', 'rw-step-1-qc'],
        completed_guides: [],
        last_help_topic: 'single',
        checklist_collapsed: true,
      }),
    );

    const sites = ['Fp1', 'Fp2', 'F3', 'F4', 'C3', 'C4', 'P3', 'P4', 'O1', 'O2', 'F7', 'F8', 'T3', 'T4', 'T5', 'T6'];
    const channels17 = [...sites.map((s, i) => `${s}-A${(i % 2) + 1}`), 'Add_lead1'];
    const details = channels17.map((ch, idx) => ({
      channel: ch,
      type: 'eeg',
      site: ch === 'Add_lead1' ? null : ch.split('-')[0].replace('T3', 'T7').replace('T4', 'T8').replace('T5', 'P7').replace('T6', 'P8'),
      reference: ch === 'Add_lead1' ? null : (idx % 2 === 0 ? 'A1' : 'A2'),
      coordinate_m: ch === 'Add_lead1' ? null : [-0.03 + (idx % 4) * 0.02, 0.05 - Math.floor(idx / 4) * 0.03, 0.04],
      region: 'Frontal',
      qc: ch === 'Add_lead1' ? 'UNKNOWN' : 'GOOD',
      eligible: ch !== 'Add_lead1',
    }));

    (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener: () => undefined,
    };
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
      transformCallback: () => 0,
      invoke: async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === 'plugin:event|listen' || cmd === 'plugin:event|unlisten') return 1;
        if (cmd === 'list_recordings') {
          return [{
            recording_id: 'rec-e2e-815',
            file_name: '0000815.BDF',
            format: 'bdf',
            sha256: 'sha-815',
            n_channels: 17,
            sfreq_hz: 200,
            duration_s: 60,
            participant_id: 'sub-001',
            session_id: 'ses-01',
            imported_at: '2026-11-24T00:00:00Z',
          }];
        }
        if (cmd === 'load_recording_session') {
          return {
            summary: {
              recording_id: 'rec-e2e-815',
              file_name: '0000815.BDF',
              format: 'bdf',
              sha256: 'sha-815',
              n_channels: 17,
              sfreq_hz: 200,
              duration_s: 60,
              participant_id: 'sub-001',
              session_id: 'ses-01',
              imported_at: '2026-11-24T00:00:00Z',
            },
            channels: channels17.map((c) => ({ name: c, type: 'eeg', unit: 'uV', bad: false })),
            events: [],
            annotations: [],
            latest_run: { id: 'run-clean-815', output_path: 'data/processed/rec-e2e-815/run-clean-815/epochs_clean-epo.fif', qc_passed: true },
          };
        }
        if (cmd === 'list_study_subjects' || cmd === 'list_models') return [];
        if (cmd === 'load_latest_dataset_snapshot') return null;
        if (cmd === 'qeeg_command') {
          const req = (args?.request ?? {}) as Record<string, unknown>;
          if (req.action === 'catalog') {
            return {
              records: [{ recording_id: 'rec-e2e-815', participant_id: 'sub-001', session_id: 'ses-01', conditions: [], review_id: null }],
              unavailable: [],
              normative: 'BLOCKED — VALIDATED REFERENCE REQUIRED',
            };
          }
          if (req.action === 'inspect') {
            const m = (req.montage ?? {}) as Record<string, unknown>;
            const ok = m.standard === 'standard_1020' && Boolean(m.reviewer);
            return {
              channels: channels17,
              excluded: {},
              passband_hz: [1, 30],
              reference: 'recorded',
              duration_s: 60,
              channel_details: details,
              montage: ok
                ? { source: 'standard_1020', reviewer: m.reviewer, issue: null, mapping: Object.fromEntries(channels17.slice(0, 16).map((c) => [c, c.split('-')[0]])), spatial_exclusions: { Add_lead1: 'unverified_position' } }
                : { source: 'unavailable', issue: 'No complete digitized head-frame montage. Review a standard montage against the recording.', code: 'MONTAGE_REVIEW_REQUIRED', mapping: {}, spatial_exclusions: {} },
            };
          }
          if (req.action === 'preview') {
            const bands = { Delta: [1, 4], Theta: [4, 8], Alpha: [8, 13], Beta: [13, 30], Gamma: [30, 45] };
            return {
              png: pngData,
              folder: 'D:/Research/qeeg-815/item-0',
              status: 'MAPPED',
              issue: null,
              time_range_s: [0, 60],
              color_scale: 'independent',
              bands,
              export_files: ['scalp.png', 'scalp.svg', 'scalp.pdf', 'band_power.csv', 'band_power.parquet'],
              montage_summary: {
                source: 'standard_1020',
                reviewer: 'Dr. QA',
                mapped_count: 16,
                unmapped_count: 1,
                excluded_count: 0,
                recognized_count: 16,
                mapping: Object.fromEntries(channels17.slice(0, 16).map((c) => [c, c.split('-')[0]])),
                spatial_exclusions: { Add_lead1: 'unverified_position' },
                passband_hz: [1, 30],
                reference: 'recorded',
                identity: { recording_id: 'rec-e2e-815', participant_id: 'sub-001', session_id: 'ses-01' },
              },
              electrodes: [
                { channel: 'Fp1-A1', x_norm: 0.39, y_norm: 0.11, site: 'Fp1', reference: 'A1' },
                { channel: 'Fp2-A2', x_norm: 0.61, y_norm: 0.11, site: 'Fp2', reference: 'A2' },
              ],
              panels: ['Delta', 'Theta', 'Alpha', 'Beta'].map((band) => ({
                role: 'Recording',
                band,
                bounds_hz: bands[band as keyof typeof bands],
                metric: 'absolute_uv2',
                unit: 'µV²',
                limits: [10, 45],
                colormap: 'viridis',
                contours: 0,
                channels: channels17.slice(0, 16),
                png: pngData,
              })),
              channel_spectra: {
                frequency_hz: [1, 5, 10, 20, 30],
                channels: { 'Fp1-A1': [5, 2, 14, 1.5, 0.3], 'Fp2-A2': [4.8, 2.1, 13.2, 1.4, 0.3] },
                mean_uv2_hz: [4.9, 2.05, 13.6, 1.45, 0.3],
              },
              excluded: [{ Add_lead1: 'unverified_position' }],
              manifest_sha256: 'e2e-redesign-sha256',
              rows: [
                { role: 'Recording', channel: 'Fp1-A1', band: 'Alpha', absolute_uv2: 28.7, relative_percent: 32.0, status: 'ok' },
                { role: 'Recording', channel: 'Fp2-A2', band: 'Alpha', absolute_uv2: 27.1, relative_percent: 30.8, status: 'ok' },
              ],
            };
          }
        }
        if (cmd === 'start_qeeg_job') return { job_id: 'job-e2e-redesign', run_id: 'qeeg-1795-1-2' };
        if (cmd === 'get_job_status') {
          return {
            job_id: 'job-e2e-redesign',
            kind: 'qeeg',
            status: 'completed',
            outcome: { status: 'completed', result: { items: [{ item: 0, label: 'sub-001 / ses-01', status: 'MAPPED', issue: null }], normative: 'BLOCKED — VALIDATED REFERENCE REQUIRED' } },
          };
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
      axe: { run: (opts?: unknown) => Promise<{ violations: Array<{ id: string; impact: string; description: string; nodes: unknown[] }> }> };
    }).axe;
    const res = await axeApi.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } });
    return res.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  });
  expect(violations).toEqual([]);
}

test.describe('QEEG Redesign 4-Section Responsive & WCAG 2.2 AA', () => {
  for (const cfg of [
    { width: 1280, height: 720, scale: 1, exportName: '../../design/exports/qeeg-after-1280x720.png' },
    { width: 1440, height: 900, scale: 1, exportName: '../../design/exports/qeeg-after-1440x900.png' },
    { width: 1920, height: 1080, scale: 1 },
    { width: 1440, height: 900, scale: 1.25 },
    { width: 1440, height: 900, scale: 1.5 },
  ]) {
    test(`renders 4-section QEEG workspace with 5-band grid & PSD overflow-free at ${cfg.width}x${cfg.height} (${Math.round(cfg.scale * 100)}%)`, async ({ browser, baseURL }) => {
      const ctx = await browser.newContext({ baseURL, viewport: { width: cfg.width, height: cfg.height }, deviceScaleFactor: cfg.scale });
      const page = await ctx.newPage();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(installRedesignMockInitScript(), PNG_1PX);
      await page.goto('/');

      await page.getByRole('button', { name: 'QEEG Brain Mapping', exact: true }).click();
      await page.getByRole('button', { name: 'Use current cleaned recording' }).click();
      await page.getByRole('button', { name: 'Review Electrode Mapping' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: 'Setup Standard 10–20 Proposals' }).click();
      await dialog.getByLabel(/Montage reviewer/i).fill('Dr. QA');
      await dialog.getByRole('button', { name: 'Approve & Apply Mapping' }).click();

      await page.getByRole('button', { name: 'Analyze', exact: true }).click();
      await expect(page.getByRole('img', { name: /Alpha Recording scalp topomap/i })).toBeVisible();
      await expect(page.getByText('Unavailable', { exact: true })).toBeVisible();

      await page.getByRole('button', { name: /Fp1-A1 \(Fp1\)/i }).first().click();
      await expect(page.getByRole('region', { name: /Welch PSD for Fp1-A1/i })).toBeVisible();

      if (cfg.exportName) {
        await page.screenshot({ path: cfg.exportName, fullPage: true });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      await runAxeAudit(page);
      await ctx.close();
    });
  }
});
