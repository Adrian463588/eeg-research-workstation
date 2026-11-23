import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function installQeegMockInitScript() {
  return (pngData: string) => {
    const callbacks = new Map<number, unknown>();
    let nextCb = 1;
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

    const channels17 = [
      'Fp1-A1', 'Fp2-A2', 'F3-A1', 'F4-A2', 'C3-A1', 'C4-A2', 'P3-A1', 'P4-A2',
      'O1-A1', 'O2-A2', 'F7-A1', 'F8-A2', 'T3-A1', 'T4-A2', 'T5-A1', 'T6-A2', 'Add_lead1',
    ];
    const channelDetails = channels17.map((ch, idx) => ({
      channel: ch,
      type: 'eeg',
      site: ch === 'Add_lead1' ? null : ch.split('-')[0],
      reference: ch === 'Add_lead1' ? null : (idx % 2 === 0 ? 'A1' : 'A2'),
      coordinate_m: ch === 'Add_lead1' ? null : [-0.03 + (idx % 4) * 0.02, 0.05 - Math.floor(idx / 4) * 0.03, 0.04],
      region: idx < 4 || idx === 10 || idx === 11 ? 'Frontal' : idx < 6 ? 'Central' : idx < 8 ? 'Parietal' : idx < 10 ? 'Occipital' : idx < 16 ? 'Temporal' : 'Unknown',
      qc: ch === 'Add_lead1' ? 'BAD' : 'GOOD',
      reason: ch === 'Add_lead1' ? 'flatline' : undefined,
      eligible: ch !== 'Add_lead1',
      metrics: { std_uv: ch === 'Add_lead1' ? 0.01 : 12.4, ptp_uv: ch === 'Add_lead1' ? 0.05 : 46.2, clip_fraction: 0 },
    }));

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
        if (cmd === 'plugin:event|listen' || cmd === 'plugin:event|unlisten') return 1;
        if (cmd === 'list_recordings') {
          return [{
            recording_id: 'rec-e2e-s12',
            file_name: '0000817.edf',
            format: 'edf',
            sha256: 'sha-s12',
            n_channels: 17,
            sfreq_hz: 200,
            duration_s: 24,
            participant_id: 'sub-001',
            session_id: 'ses-01',
            imported_at: '2026-11-22T00:00:00Z',
          }];
        }
        if (cmd === 'load_recording_session') {
          return {
            summary: {
              recording_id: 'rec-e2e-s12',
              file_name: '0000817.edf',
              format: 'edf',
              sha256: 'sha-s12',
              n_channels: 17,
              sfreq_hz: 200,
              duration_s: 24,
              participant_id: 'sub-001',
              session_id: 'ses-01',
              imported_at: '2026-11-22T00:00:00Z',
            },
            channels: channels17.map((c) => ({ name: c, type: 'eeg', unit: 'uV', bad: c === 'Add_lead1' })),
            events: [],
            annotations: [],
            latest_run: { id: 'run-clean-s12', output_path: 'data/processed/rec-e2e-s12/run-clean-s12/epochs_clean-epo.fif', qc_passed: true },
          };
        }
        if (cmd === 'list_study_subjects' || cmd === 'list_models') return [];
        if (cmd === 'load_latest_dataset_snapshot') return null;
        if (cmd === 'qeeg_command') {
          const req = (args?.request ?? {}) as Record<string, unknown>;
          if (req.action === 'catalog') {
            return {
              records: [{ recording_id: 'rec-e2e-s12', participant_id: 'sub-001', session_id: 'ses-01', conditions: [], review_id: null }],
              unavailable: [],
              normative: 'BLOCKED — VALIDATED REFERENCE REQUIRED',
            };
          }
          if (req.action === 'inspect') {
            return {
              channels: channels17,
              excluded: { Add_lead1: 'preprocessing_bad_channel' },
              passband_hz: [1, 45],
              reference: 'recorded',
              duration_s: 24,
              channel_details: channelDetails,
              montage: {
                source: 'standard_1020',
                issue: null,
                mapping: Object.fromEntries(channels17.slice(0, 16).map((c) => [c, c.split('-')[0]])),
                spatial_exclusions: { Add_lead1: 'unverified_position' },
              },
            };
          }
          if (req.action === 'waveform') {
            const chs = (req.channels as string[]) ?? [];
            const tRange = (req.time_range_s as [number, number]) ?? [0, 10];
            return {
              start_s: tRange[0],
              end_s: tRange[1],
              mode: req.mode ?? 'cleaned',
              raw: req.mode === 'cleaned' ? [] : chs.map((c) => ({ channel: c, min_uv: [-6, -5], max_uv: [6, 5] })),
              cleaned: req.mode === 'raw' ? [] : chs.map((c) => ({ channel: c, min_uv: [-4, -4], max_uv: [4, 4] })),
              annotations: [{ start: 2, end: 3, label: 'BAD blink' }],
              spectrogram: req.spectrogram_channel
                ? { channel: req.spectrogram_channel, frequency_hz: [4, 10, 20], times_s: [1, 3], density_uv2_hz: [[1, 2], [28, 3], [2, 22]] }
                : undefined,
              cursors: Array.isArray(req.cursors_s) && req.cursors_s.length > 0 ? [{ time_s: 0.025, uv: 10 }, { time_s: 0.075, uv: -10 }] : [],
            };
          }
          if (req.action === 'preview') {
            return {
              png: pngData,
              folder: 'D:/Research/qeeg-e2e/item-0',
              status: 'MAPPED',
              issue: null,
              excluded: [{ Add_lead1: 'unverified_position' }],
              manifest_sha256: 'e2e-sha256',
              time_range_s: [0, 8],
              rows: channels17.slice(0, 16).map((c) => ({
                role: 'Recording',
                channel: c,
                band: 'Alpha',
                absolute_uv2: 32.1,
                relative_percent: 29.5,
                log_power_db: 15.06,
                status: 'ok',
              })),
              raw_rows: [],
              spectra: [
                { role: 'Recording', signal: 'cleaned', frequency_hz: [1, 10, 25, 45], density_uv2_hz: [1, 35, 2, 0.2] },
              ],
              movie: {
                band: 'Alpha',
                unit: 'µV²',
                limits: [10, 40],
                frames: [
                  { time_range_s: [0, 2], reason: null, png: pngData },
                  { time_range_s: [2, 4], reason: null, png: pngData },
                ],
              },
            };
          }
        }
        if (cmd === 'start_qeeg_job') return { job_id: 'job-e2e-s12', run_id: 'qeeg-e2e-s12' };
        if (cmd === 'get_job_status') {
          return {
            job_id: 'job-e2e-s12',
            kind: 'qeeg',
            status: 'completed',
            outcome: { status: 'completed', result: { items: [{ item: 0, label: 'sub-001', status: 'MAPPED', issue: null }], normative: 'BLOCKED — VALIDATED REFERENCE REQUIRED' } },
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

test.describe('Sprint 12 QEEG & Interactive Signal Explorer E2E + WCAG 2.2 AA', () => {
  for (const cfg of [
    { width: 1280, height: 720, scale: 1 },
    { width: 1440, height: 900, scale: 1 },
    { width: 1920, height: 1080, scale: 1 },
    { width: 1440, height: 900, scale: 1.25 },
    { width: 1440, height: 900, scale: 1.5 },
  ]) {
    test(`keeps QEEG setup and Interactive Explorer overflow-free and WCAG AA compliant at ${cfg.width}x${cfg.height} (${Math.round(cfg.scale * 100)}%)`, async ({ browser, baseURL }) => {
      const ctx = await browser.newContext({
        baseURL,
        viewport: { width: cfg.width, height: cfg.height },
        deviceScaleFactor: cfg.scale,
      });
      const page = await ctx.newPage();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(installQeegMockInitScript(), PNG_1PX);
      await page.goto('/');

      await page.getByRole('button', { name: 'QEEG Brain Mapping', exact: true }).click();
      await page.getByRole('button', { name: 'Use current cleaned recording' }).click();
      await page.getByRole('button', { name: 'Inspect electrodes' }).click();
      await expect(page.getByText(/verified geometry · standard_1020/i)).toBeVisible();

      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      await runAxeAudit(page);

      await page.getByRole('button', { name: 'Open linked signal explorer' }).click();
      await expect(page.getByRole('region', { name: 'Interactive QEEG Explorer' })).toBeVisible();
      await expect(page.getByRole('img', { name: /eeg waveform in microvolts/i })).toBeVisible();

      await page.getByLabel('Selection start (s)').fill('0');
      await page.getByLabel('Selection end (s)').fill('8');
      await page.getByRole('button', { name: 'Analyze interval' }).click();
      await expect(page.getByText(/analyzed 0\.000–8\.000 s/i)).toBeVisible();

      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      await runAxeAudit(page);
      await ctx.close();
    });
  }
});
