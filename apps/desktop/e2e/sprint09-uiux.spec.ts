/**
 * Browser-level frontend UI/UX regression suite (Chromium via Playwright CLI).
 * Note: Tauri IPC is mocked via `page.addInitScript` here to verify layout,
 * computed WCAG 2.2 AA contrast, keyboard navigation, reduced-motion, DPI
 * scaling, and click latency. Native Windows Tauri + Rust + Python E2E runs
 * separately against the compiled `.exe` in `data/qa-sprint09/native-e2e.mjs`.
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';

const require = createRequire(import.meta.url);
const axeMinPath = path.dirname(require.resolve('axe-core/package.json')) + '/axe.min.js';

const MOCK_TAURI_INIT_SCRIPT = () => {
  const callbacks = new Map<number, (ev: unknown) => void>();
  let nextCbId = 1;

  const sampleSummary = {
    recording_id: 'rec-e2e-1',
    participant_id: 'sub-001',
    consent_ref: 'IRB-2026-001',
    session_id: 'ses-1',
    protocol_name: 'Stroop Stress Benchmark',
    raw_rel_path: 'data/raw/rec-e2e-1/sub001.edf',
    format: 'edf',
    sha256: 'abc123def4567890abcdef1234567890',
    sfreq_hz: 256,
    duration_s: 30,
    n_channels: 4,
    read_only_verified: true,
    created_at: '2026-11-22T00:00:00Z',
  };

  const sessionBundle = {
    summary: sampleSummary,
    channels: [
      { id: 'c0', ch_index: 0, name: 'Fp1', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
      { id: 'c1', ch_index: 1, name: 'Fp2', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
      { id: 'c2', ch_index: 2, name: 'F3', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: true },
      { id: 'c3', ch_index: 3, name: 'F4', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
    ],
    events: [{ id: 'ev-1', onset_s: 2, duration_s: 4, code: 'Task', description: 'Task' }],
    canonical_raw_path: 'data/processed/rec-e2e-1/canonical_raw.fif',
    latest_run: { id: 'run-e2e-1', output_path: 'data/processed/rec-e2e-1/epochs-epo.fif' },
    latest_feature: null,
  };

  const subjects = Array.from({ length: 6 }, (_, i) => ({
    recording_id: `rec-e2e-${i + 1}`,
    participant_id: `sub-00${i + 1}`,
    consent_ref: `IRB-${i + 1}`,
    session_id: `ses-${i + 1}`,
    protocol_stage: i % 2 === 0 ? 'Baseline' : 'Stressor',
    pss_score: i % 2 === 0 ? 12 : 27,
    threshold_cutoff: 14,
    label_value: i % 2 === 0 ? 0 : 1,
    n_epochs: 20,
    epochs_fif_path: `data/processed/rec-e2e-${i + 1}/epochs-epo.fif`,
    epochs_npy_path: `data/processed/rec-e2e-${i + 1}/epochs.npy`,
    parquet_path: `data/features/rec-e2e-${i + 1}.parquet`,
  }));

  const models = [
    {
      id: 'mdl-svm-1',
      model_name: 'svm_rbf-seed42',
      track: 'classical_ml',
      onnx_path: 'models/mdl-svm-1/model.onnx',
      manifest_path: 'models/mdl-svm-1/pipeline_manifest.json',
      parity_max_diff: 3.1e-7,
      loso_metrics_json: JSON.stringify({
        macro_f1: 0.875,
        balanced_accuracy: 0.88,
        ece: 0.031,
        confusion_matrix: [
          [11, 1],
          [1, 11],
        ],
        inference_latency_ms: 1.2,
        device: 'cpu',
      }),
      created_at: '2026-11-22T00:00:00Z',
    },
  ];

  (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener: () => undefined,
  };
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    transformCallback: (cb: (ev: unknown) => void) => {
      const id = nextCbId++;
      callbacks.set(id, cb);
      return id;
    },
    invoke: async (cmd: string) => {
      if (cmd === 'plugin:event|listen') return 1;
      if (cmd === 'plugin:event|unlisten') return undefined;
      if (cmd === 'list_recordings') return [sampleSummary];
      if (cmd === 'load_recording_session') return sessionBundle;
      if (cmd === 'list_study_subjects') return subjects;
      if (cmd === 'list_models') return models;
      if (cmd === 'load_latest_dataset_snapshot') {
        return {
          manifest_path: 'data/datasets/snap-1/dataset_manifest.json',
          features_table_path: 'data/datasets/snap-1/features_epoch_wide.parquet',
          epochs_tensor_path: 'data/datasets/snap-1/epochs_tensor.npy',
          dataset_sha256: 'deadbeef01234567',
          n_folds: 6,
          n_subjects: 6,
          synthetic: false,
          split_strategy: 'loso',
          audit: { shared_subjects_count: 0, n_folds: 6, all_subjects_accounted: true },
          subject_summary: [],
        };
      }
      if (cmd === 'read_signal_window') {
        return {
          start_s: 0,
          end_s: 10,
          total_duration_s: 30,
          sfreq_hz: 256,
          unit: 'uV',
          traces: [
            { channel: 'Fp1', is_bad: false, rms_uv: 14, ptp_uv: 36, flatline: false, clipping: false, min_uv: [-15, -10, -8], max_uv: [15, 10, 8] },
            { channel: 'Fp2', is_bad: false, rms_uv: 13, ptp_uv: 34, flatline: false, clipping: false, min_uv: [-14, -9, -7], max_uv: [14, 9, 7] },
            { channel: 'F3', is_bad: true, rms_uv: 22, ptp_uv: 65, flatline: false, clipping: false, min_uv: [-25, -18, -14], max_uv: [25, 18, 14] },
            { channel: 'F4', is_bad: false, rms_uv: 12, ptp_uv: 30, flatline: false, clipping: false, min_uv: [-12, -8, -6], max_uv: [12, 8, 6] },
          ],
          events: sessionBundle.events,
        };
      }
      if (cmd === 'compute_psd') {
        return {
          sfreq_hz: 256,
          nyquist_hz: 128,
          fmin_applied_hz: 1,
          fmax_applied_hz: 40,
          signal_source: 'retained_epochs',
          n_channels: 4,
          n_epochs: 12,
          excluded_channels: [],
          unit: 'uV^2/Hz',
          freqs_hz: [2, 6, 10, 20, 35],
          mean_psd_uv2_hz: [12, 8, 5, 1, 0.5],
          band_summary_uv2: { delta: 4.0, theta: 6.0, alpha: 14.5, beta: 3.2, gamma: 0.8 },
          band_summary_rel_pct: { delta: 14.0, theta: 21.0, alpha: 50.9, beta: 11.2, gamma: 2.9 },
          band_ranges_hz: { delta: [1, 4], theta: [4, 8], alpha: [8, 13], beta: [13, 30], gamma: [30, 40] },
          total_power_uv2: 28.5,
          source_path: 'epochs-epo.fif',
        };
      }
      if (cmd === 'list_statistics_runs') return [];
      if (cmd === 'start_eda_correlation_job') return { job_id: 'job-e2e-eda', status: 'queued' };
      if (cmd === 'get_job_status') {
        return {
          job_id: 'job-e2e-eda',
          kind: 'eda_corr',
          status: 'completed',
          progress: { job_id: 'job-e2e-eda', stage: 'done', completed_units: 1, total_units: 1, message: 'Complete' },
          outcome: {
            status: 'completed',
            result: {
              run_id: 'stat-e2e-1',
              eda: {
                recording_id: 'rec-e2e-1',
                source_path: 'canonical_raw.fif',
                sfreq_hz: 256,
                n_channels: 2,
                n_samples: 7680,
                duration_s: 30,
                window_start_s: 0,
                window_end_s: 30,
                channel_stats: [
                  { channel: 'Fp1', unit: 'uV', n_samples: 7680, mean: 0, median: 0, std: 4.1, iqr: 5.2, min: -14, max: 14, rms: 4.1, variance: 16.8, skewness: 0.05, kurtosis: 0.1, p5: -8, p95: 8, outlier_pct: 0.2, flatline: false, histogram_counts: [5, 15, 5], histogram_edges: [-14, -5, 5, 14] },
                  { channel: 'Fp2', unit: 'uV', n_samples: 7680, mean: 0, median: 0, std: 3.9, iqr: 4.8, min: -13, max: 13, rms: 3.9, variance: 15.2, skewness: -0.02, kurtosis: 0.0, p5: -7, p95: 7, outlier_pct: 0.2, flatline: false, histogram_counts: [5, 15, 5], histogram_edges: [-13, -4, 4, 13] },
                ],
                missingness: { total_channels: 2, nan_samples: 0, zero_samples: 0, flatline_channels: [], bad_channels: ['F3'] },
                normality_summary: { shapiro_alpha: 0.05, tested_channels: 2, normal_channels: 2, non_normal_channels: 0 },
              },
              correlation: {
                method: 'pearson',
                n_channels: 2,
                n_pairs: 1,
                alpha: 0.05,
                multiple_testing_correction: 'fdr_bh',
                channels: ['Fp1', 'Fp2'],
                matrix: [[1, 0.78], [0.78, 1]],
                p_matrix: [[0, 0.002], [0.002, 0]],
                pairs: [{ channel_a: 'Fp1', channel_b: 'Fp2', coeff: 0.78, p_raw: 0.002, p_fdr: 0.002, n: 7680 }],
              },
            },
          },
        };
      }
      if (cmd === 'workspace_diagnostics') return { offlineMode: true, dbPath: 'database/workstation.sqlite', recordingsCount: 1 };
      if (cmd === 'sidecar_health') return { status: 'ok', python_version: '3.12.13', mne_version: '1.10.2', onnxruntime_version: '1.22.0' };
      return {};
    },
  };
};

const ALL_NAV_LABELS = [
  /^01\s*import/i,
  /^batch eeg/i,
  /^02\s*overview/i,
  /^03\s*signal explorer/i,
  /^04\s*preprocessing/i,
  /^05\s*feature explorer/i,
  /^06\s*statistics/i,
  /^research workbench/i,
  /^07\s*datasets/i,
  /^08\s*models/i,
  /^09\s*results/i,
  /^10\s*settings/i,
];

test.describe('Sprint 09 Browser UI/UX Regression (Mocked Tauri IPC)', () => {
  test('renders all 12 screens with zero horizontal overflow at 1280x720, 1440x900, and 1920x1080', async ({ page }) => {
    await page.addInitScript(MOCK_TAURI_INIT_SCRIPT);

    for (const vp of [
      { width: 1280, height: 720 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      if (await page.getByRole('button', { name: /^02\s*overview/i }).isVisible()) {
        await page.getByRole('button', { name: /^02\s*overview/i }).click();
      }
      await expect(page.getByText(/session overview/i)).toBeVisible();

      for (const label of ALL_NAV_LABELS) {
        const navBtn = page.getByRole('button', { name: label });
        const startMs = Date.now();
        await navBtn.click();
        const clickToPaintMs = Date.now() - startMs;
        expect(clickToPaintMs).toBeLessThan(400);

        const overflow = await page.evaluate(() => {
          return document.documentElement.scrollWidth - document.documentElement.clientWidth;
        });
        expect(overflow, `Overflow at ${vp.width}x${vp.height} on ${label}`).toBeLessThanOrEqual(0);
      }
    }
  });

  test('passes real Chromium WCAG 2.2 AA & color-contrast checks via axe-core across screens', async ({ page }) => {
    await page.addInitScript(MOCK_TAURI_INIT_SCRIPT);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByText(/session overview/i)).toBeVisible();
    await page.addScriptTag({ path: axeMinPath });

    for (const label of ALL_NAV_LABELS) {
      await page.getByRole('button', { name: label }).click();
      const violations = await page.evaluate(async () => {
        const win = window as unknown as {
          axe: { run: (el: Element) => Promise<{ violations: Array<{ id: string; impact: string; help: string; nodes: unknown[] }> }> };
        };
        const res = await win.axe.run(document.body);
        return res.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      });
      expect(violations, `WCAG violations on ${label}: ${JSON.stringify(violations)}`).toEqual([]);
    }
  });

  test('supports DPI scaling 125% & 150%, keyboard navigation, visible focus ring, and prefers-reduced-motion', async ({ browser, baseURL }) => {
    for (const scale of [1.25, 1.5]) {
      const ctx = await browser.newContext({
        baseURL,
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor: scale,
        reducedMotion: scale === 1.5 ? 'reduce' : 'no-preference',
      });
      const page = await ctx.newPage();
      await page.addInitScript(MOCK_TAURI_INIT_SCRIPT);
      await page.goto('/');
      await expect(page.getByText(/session overview/i)).toBeVisible();

      // Overflow check under DPI scaling
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      // Keyboard navigation + focus-visible ring + Back Alt+ArrowLeft
      await page.keyboard.press('Tab');
      const hasFocusRing = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        if (!active) return false;
        const st = window.getComputedStyle(active);
        return st.outlineStyle !== 'none' || st.boxShadow !== 'none';
      });
      expect(hasFocusRing).toBe(true);

      await page.getByRole('button', { name: /^01\s*import/i }).click();
      await expect(page.getByRole('navigation', { name: /breadcrumb/i })).toContainText('01 Import');
      await page.keyboard.press('Alt+ArrowLeft');
      await expect(page.getByText(/session overview/i)).toBeVisible();

      if (scale === 1.5) {
        const duration = await page.evaluate(() => {
          const btn = document.querySelector('.ws-btn') as HTMLElement | null;
          return btn ? window.getComputedStyle(btn).transitionDuration : '0s';
        });
        expect(parseFloat(duration.split(',')[0])).toBeLessThanOrEqual(0.001);
      }

      await ctx.close();
    }
  });
});
