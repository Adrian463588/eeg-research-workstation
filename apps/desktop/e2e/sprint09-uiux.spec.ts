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
      if (cmd === 'list_participant_targets') return [];
      if (cmd === 'probe_ollama_runtime') {
        return {
          status: 'running',
          installed: true,
          version: '0.40.19',
          hardware: { gpu_name: 'RTX 2060', vram_mib: 6144, ram_gb: 39.36 },
          local_models: [
            { name: 'gemma4:e4b', runtime: 'local', size_bytes: 6_580_000_000, size_gb: 6.58, vram_fit: 'fits_vram_tight', digest: 'dc35e8d9c606' },
            { name: 'gemma4:e2b', runtime: 'local', size_bytes: 4_590_000_000, size_gb: 4.59, vram_fit: 'fits_vram', digest: 'e2b123456789' },
          ],
          cloud_models: [],
          running_models: ['gemma4:e4b'],
          recommended_local: [],
          cloud_key_configured: false,
        };
      }
      if (cmd === 'list_ai_sessions') return [];
      if (cmd === 'build_ai_evidence_packet') {
        const features = [
          {
            id: 'EV-QEEG-ALPHA-ABS',
            name: 'alpha_abs_uv2',
            metric: 'alpha_abs_uv2',
            value: 14.5,
            unit: 'uV^2',
            artifact_ref: 'qeeg_metrics.json',
            source_artifact: 'qeeg_metrics.json',
            section: 'qeeg',
            method: { engine: 'qeeg_topomap', scale: 'independent' },
          },
          {
            id: 'EV-PSD-GAMMA',
            name: 'gamma_band_status',
            metric: 'gamma_band_status',
            value: 'unavailable',
            unit: 'status',
            artifact_ref: 'canonical_raw.fif',
            source_artifact: 'canonical_raw.fif',
            section: 'psd',
            method: { engine: 'mne_scipy', stage: 'preprocessed' },
          },
        ];
        return {
          schema_version: '1.0',
          snapshot_id: 'snap-preprocessed-e2e1',
          source_sha256: 'a'.repeat(64),
          stage: 'preprocessed',
          evidence_packet_sha256: 'e'.repeat(64),
          snapshot_sha256: 'e'.repeat(64),
          analysis_revision: 'r'.repeat(64),
          scope: { scope_key: 'recording:rec-e2e-1', recording_id: 'rec-e2e-1', analysis_kind: 'qeeg' },
          protocol: { sampling_hz: 256, reference: 'linked_ear_or_mastoid', channels: ['Fp1', 'Fp2', 'F3', 'F4'], condition: 'rest', montage: 'standard_1020' },
          qc: { status: 'pass', usable_seconds: 30, bad_channels: ['F3'], warnings: [] },
          features,
          refs: features,
          limitations: ['RESEARCH ONLY — NO CLINICAL OR MEDICAL DIAGNOSIS.'],
          unavailable_sections: ['models'],
          untrusted_notes_filtered: false,
        };
      }
      if (cmd === 'retrieve_eeg_knowledge') {
        return {
          kb_sha256: 'b'.repeat(64),
          kb_status: 'seed_unreviewed_pending_domain_review',
          retrieval_engine: 'sqlite_fts5_bm25',
          sufficient_relevance: true,
          pending_review_present: true,
          cards: [
            {
              id: 'KB-004',
              topic: 'qeeg',
              title: 'Absolute Spectral Band Power',
              text_id: 'Absolute power reflects PSD integral across band passband bounds.',
              limitations_id: 'Bands outside the cleaning passband remain unavailable.',
              review_status: 'pending_domain_review',
              source_ids: ['R01'],
              score: 3.1,
              review_notice: 'Pending domain expert review',
            },
          ],
          cited_sources: [{ id: 'R01', title: 'MNE-Python Time-Frequency & PSD Docs', url: 'https://mne.tools/stable/', trust_tier: 'T1_peer_reviewed_or_official' }],
          cited_source_ids: ['R01'],
          query_tokens: ['brain', 'map'],
        };
      }
      if (cmd === 'run_ai_assistant_chat') {
        const retrievedKb = {
          kb_sha256: 'b'.repeat(64),
          kb_status: 'seed_unreviewed_pending_domain_review',
          retrieval_engine: 'sqlite_fts5_bm25',
          sufficient_relevance: true,
          pending_review_present: true,
          cards: [
            {
              id: 'KB-004',
              topic: 'qeeg',
              title: 'Absolute Spectral Band Power',
              text_id: 'Absolute power reflects PSD integral across band passband bounds.',
              limitations_id: 'Bands outside the cleaning passband remain unavailable.',
              review_status: 'pending_domain_review',
              source_ids: ['R01'],
              score: 3.1,
              review_notice: 'Pending domain expert review',
            },
          ],
          cited_sources: [{ id: 'R01', title: 'MNE-Python Time-Frequency & PSD Docs', url: 'https://mne.tools/stable/', trust_tier: 'T1_peer_reviewed_or_official' }],
          cited_source_ids: ['R01'],
        };
        const structured = {
          status: 'limited',
          summary: 'Verified alpha power 14.5 uV^2 [EV-QEEG-ALPHA-ABS] with Gamma unavailable outside cleaning passband [EV-PSD-GAMMA].',
          findings: [
            { text: 'Alpha absolute power measured at 14.5 uV^2.', evidence_ids: ['EV-QEEG-ALPHA-ABS'], source_ids: ['R01'] },
            { text: 'Gamma 30-45 Hz status is unavailable outside cleaning passband.', evidence_ids: ['EV-PSD-GAMMA'], source_ids: ['R01'] },
          ],
          limitations: ['RESEARCH ONLY — NO CLINICAL OR MEDICAL DIAGNOSIS.'],
          next_research_steps: ['Inspect cleaned passband configuration before comparing Gamma power.'],
        };
        return {
          session_id: 'ai-ses-e2e-1',
          user_message_id: 'msg-u-1',
          assistant_message_id: 'msg-a-1',
          response_markdown: '### Findings (`limited`)\n\n- Alpha power is 14.5 uV^2 [EV-QEEG-ALPHA-ABS] [R01].',
          cited_evidence_ids: ['EV-QEEG-ALPHA-ABS', 'EV-PSD-GAMMA'],
          cited_source_ids: ['R01'],
          evidence_packet_sha256: 'e'.repeat(64),
          structured,
          retrieved_kb: retrievedKb,
          fallback_used: false,
          repair_retried: false,
          model: 'gemma4:e4b',
          model_digest: 'dc35e8d9c606',
        };
      }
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
  /^Import EEG$/i,
  /^Batch EEG$/i,
  /^Overview$/i,
  /^Signal Explorer$/i,
  /^Preprocessing$/i,
  /^Feature Explorer$/i,
  /^Statistics & EDA$/i,
  /^Research Workbench$/i,
  /^QEEG Brain Mapping$/i,
  /^Datasets & Labels$/i,
  /^Model Training$/i,
  /^Model Results$/i,
  /^AI Research Assistant$/i,
  /^Settings$/i,
];

test.describe('Sprint 09 Browser UI/UX Regression (Mocked Tauri IPC)', () => {
  test('renders all screens with zero horizontal overflow at 1024x768, 1280x720, 1366x768, 1440x900, and 1920x1080', async ({ page }) => {
    await page.addInitScript(MOCK_TAURI_INIT_SCRIPT);

    for (const vp of [
      { width: 1024, height: 768 },
      { width: 1280, height: 720 },
      { width: 1366, height: 768 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      if (await page.getByRole('button', { name: /^Overview$/i }).isVisible()) {
        await page.getByRole('button', { name: /^Overview$/i }).click();
      }
      await expect(page.getByText(/Multichannel EEG Preview/i)).toBeVisible();

      for (const label of ALL_NAV_LABELS) {
        const navBtn = page.getByRole('navigation', { name: /primary navigation/i }).getByRole('button', { name: label });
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
    await expect(page.getByText(/Multichannel EEG Preview/i)).toBeVisible();
    await page.addScriptTag({ path: axeMinPath });

    for (const label of ALL_NAV_LABELS) {
      await page.getByRole('navigation', { name: /primary navigation/i }).getByRole('button', { name: label }).click();
      const violations = await page.evaluate(async () => {
        const win = window as unknown as {
          axe: { run: (el: Element) => Promise<{ violations: Array<{ id: string; impact: string; help: string; nodes: unknown[] }> }> };
        };
        const res = await win.axe.run(document.body);
        return res.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      });
      expect(violations, `WCAG violations on ${label}: ${JSON.stringify(violations)}`).toEqual([]);
    }

    // Light theme WCAG contrast check as well
    await page.getByRole('button', { name: /^Appearance$/i }).click();
    await page.getByRole('button', { name: /light theme/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.waitForTimeout(150);
    const lightViolations = await page.evaluate(async () => {
      const win = window as unknown as {
        axe: { run: (el: Element) => Promise<{ violations: Array<{ id: string; impact: string }> }> };
      };
      const res = await win.axe.run(document.body);
      return res.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    });
    expect(lightViolations, `WCAG violations in Light mode: ${JSON.stringify(lightViolations)}`).toEqual([]);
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
      await expect(page.getByText(/Multichannel EEG Preview/i)).toBeVisible();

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

      await page.getByRole('navigation', { name: /primary navigation/i }).getByRole('button', { name: /^Import EEG$/i }).click();
      await expect(page.getByRole('navigation', { name: /breadcrumb/i })).toContainText('Import EEG');
      await page.keyboard.press('Alt+ArrowLeft');
      await expect(page.getByText(/Multichannel EEG Preview/i)).toBeVisible();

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

  test('renders Sprint 16 GelombangAI Evidence Table, Sources Drawer & passes WCAG 2.2 AA', async ({ page }) => {
    await page.addInitScript(MOCK_TAURI_INIT_SCRIPT);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByRole('navigation', { name: /primary navigation/i }).getByRole('button', { name: /^AI Research Assistant$/i }).click();

    await expect(page.getByText(/GelombangAI/i).first()).toBeVisible();
    await expect(page.getByText('preprocessed', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: /Explain this brain map/i }).click();
    await expect(page.getByText(/Alpha absolute power measured at 14\.5/i)).toBeVisible();
    await expect(page.locator('article').first()).not.toContainText('###');
    await expect(page.locator('article').first()).not.toContainText('**');

    const evBtn = page.getByRole('button', { name: /Supporting data/i });
    await evBtn.click();
    await expect(page.getByRole('table').getByRole('button', { name: 'EV-QEEG-ALPHA-ABS', exact: true })).toBeVisible();
    await expect(page.getByRole('table').getByRole('button', { name: 'EV-PSD-GAMMA', exact: true })).toBeVisible();

    const srcBtn = page.getByRole('button', { name: /References \(/i });
    await srcBtn.click();
    await expect(page.getByText(/Pending Domain Review/i).first()).toBeVisible();
    await expect(page.getByText(/KB-004/i).first()).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await page.addScriptTag({ path: axeMinPath });
    const violations = await page.evaluate(async () => {
      const win = window as unknown as {
        axe: { run: (el: Element) => Promise<{ violations: Array<{ id: string; impact: string }> }> };
      };
      const res = await win.axe.run(document.body);
      return res.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    });
    expect(violations).toEqual([]);
  });
});
