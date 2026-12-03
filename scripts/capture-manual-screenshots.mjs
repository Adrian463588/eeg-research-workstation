import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const desktopDir = path.join(repoRoot, 'apps', 'desktop');
const outDir = path.join(repoRoot, 'docs', 'manual', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });

const require = createRequire(path.join(desktopDir, 'package.json'));
const { chromium } = require('playwright');

const PORT = 4176;
const BASE_URL = `http://127.0.0.1:${PORT}/`;

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await wait(250);
  }
  throw new Error(`Preview server did not start within ${timeoutMs}ms`);
}

function buildMockInitScript({ emptyMode = false } = {}) {
  return (opts) => {
    const callbacks = new Map();
    let nextCb = 1;
    window.localStorage.clear();

    const sampleSummary = {
      recording_id: 'rec-doc-001',
      participant_id: 'sub-0001',
      consent_ref: 'IRB-STUDY-01',
      session_id: 'ses-01',
      protocol_name: 'Resting Eyes-Open / Eyes-Closed Protocol',
      raw_rel_path: 'data/raw/rec-doc-001/sub-0001_eeg.bdf',
      format: 'bdf',
      sha256: '4a7f902e31c8b9104d21a8e0917cd201',
      sfreq_hz: 200,
      duration_s: 600,
      n_channels: 32,
      read_only_verified: true,
      created_at: '2026-11-22T09:00:00Z',
    };

    const sessionBundle = {
      summary: sampleSummary,
      channels: [
        { id: 'c0', ch_index: 0, name: 'Fp1-A1', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
        { id: 'c1', ch_index: 1, name: 'Fp2-A2', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
        { id: 'c2', ch_index: 2, name: 'F3-A1', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
        { id: 'c3', ch_index: 3, name: 'F4-A2', ch_type: 'eeg', unit: 'uV', montage: '10-20', is_bad: false },
      ],
      events: [
        { id: 'ev-1', onset_s: 30, duration_s: 120, code: 'Closing eyes', description: 'Closing eyes' },
        { id: 'ev-2', onset_s: 180, duration_s: 120, code: 'Opening eyes', description: 'Opening eyes' },
      ],
      canonical_raw_path: 'data/processed/rec-doc-001/canonical_raw.fif',
      latest_run: { id: 'run-doc-001', output_path: 'data/processed/rec-doc-001/epochs_clean-epo.fif' },
      latest_feature: { processing_run_id: 'run-doc-001', parquet_path: 'data/features/rec-doc-001/features.parquet' },
    };

    const cohortRecordings = [
      { recording_id: 'rec-0001', participant_id: 'sub-0001', session_id: 'ses-01', channels: ['Fp1-A1', 'Fp2-A2', 'Cz-A1', 'Oz-A2'], retained_epochs: 192, rejected_epochs: 4, retained_s: 384, bad_channels: [], qc_passed: true, review: 'needs_review', alternate_count: 1, approved_intervals: 0, study_group: null, visit: null },
      { recording_id: 'rec-0002', participant_id: 'sub-0002', session_id: 'ses-01', channels: ['Fp1-A1', 'Fp2-A2', 'Cz-A1', 'Oz-A2'], retained_epochs: 188, rejected_epochs: 6, retained_s: 376, bad_channels: [], qc_passed: true, review: 'needs_review', alternate_count: 1, approved_intervals: 0, study_group: null, visit: null },
      { recording_id: 'rec-0003', participant_id: 'sub-0003', session_id: 'ses-01', channels: ['Fp1-A1', 'Fp2-A2', 'Cz-A1', 'Oz-A2'], retained_epochs: 204, rejected_epochs: 2, retained_s: 408, bad_channels: [], qc_passed: true, review: 'needs_review', alternate_count: 1, approved_intervals: 0, study_group: null, visit: null },
    ];

    const workspaceObj = {
      workspace: 'D:/Study/Control_Post/Research/research-doc001',
      batch_id: 'batch-20261122T090000Z-demo',
      counts: { discovered: 30, validated: 27, preprocessed: 27, qc_passed: 27, included: 0 },
      recordings: cohortRecordings,
      conditions: [],
      features: ['alpha_abs_uv2', 'theta_abs_uv2', 'beta_abs_uv2', 'gamma_abs_uv2', 'rms_uv'],
      channels: ['Fp1-A1', 'Fp2-A2', 'Cz-A1', 'Oz-A2'],
      failed_or_skipped: ['rec-0009', 'rec-0011', 'rec-0018'],
      mapped_recordings: 0,
      runs: [],
      availability: { supervised_ml: 'BLOCKED_LABELS_REQUIRED', topomap: 'AVAILABLE' },
    };

    const modelRow = {
      id: 'mdl-doc-svm',
      model_name: 'svm_rbf-seed42',
      track: 'classical_ml',
      onnx_path: 'models/mdl-doc-svm/model.onnx',
      manifest_path: 'models/mdl-doc-svm/pipeline_manifest.json',
      parity_max_diff: 2.4e-7,
      loso_metrics_json: JSON.stringify({
        macro_f1: 0.892,
        balanced_accuracy: 0.895,
        ece: 0.028,
        confusion_matrix: [[42, 4], [5, 44]],
        inference_latency_ms: 0.9,
        device: 'cpu',
      }),
      created_at: '2026-11-22T09:15:00Z',
    };

    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
    window.__TAURI_INTERNALS__ = {
      transformCallback: (cb) => {
        const id = nextCb++;
        callbacks.set(id, cb);
        return id;
      },
      invoke: async (cmd, args) => {
        if (cmd === 'plugin:event|listen') return 1;
        if (cmd === 'plugin:event|unlisten') return undefined;
        if (cmd === 'list_recordings') return opts.emptyMode ? [] : [sampleSummary];
        if (cmd === 'load_recording_session') return sessionBundle;
        if (cmd === 'list_study_subjects') return [];
        if (cmd === 'list_models') return [modelRow];
        if (cmd === 'load_latest_dataset_snapshot') return null;
        if (cmd === 'get_user_manual_info') {
          return {
            exists: true,
            path: 'resources/docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf',
            size_bytes: 512000,
            sha256: 'verified',
            version: '0.6.0',
          };
        }
        if (cmd === 'read_signal_window') {
          const pts = Array.from({ length: 48 }, (_, i) => Math.sin(i * 0.45) * 14);
          return {
            start_s: 0,
            end_s: 10,
            total_duration_s: 600,
            sfreq_hz: 200,
            unit: 'uV',
            traces: ['Fp1-A1', 'Fp2-A2', 'F3-A1', 'F4-A2'].map((ch, idx) => ({
              channel: ch,
              is_bad: false,
              rms_uv: 11.2 + idx,
              ptp_uv: 32.5,
              flatline: false,
              clipping: false,
              min_uv: pts.map((v) => v - 4 - idx),
              max_uv: pts.map((v) => v + 4 + idx),
            })),
            events: sessionBundle.events,
          };
        }
        if (cmd === 'pick_batch_paths') {
          if (args?.kind === 'folder') return ['D:/Study/Control_Post/Output'];
          return [];
        }
        if (cmd === 'scan_batch_sources') {
          return {
            sources: ['D:/Study/Control_Post'],
            signature: 'sig-doc-batch',
            member_count: 85,
            expanded_bytes: 657 * 1024 * 1024,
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
                  { ref: '0:S01/EEG32BDFCase/0000101.BDF', path: 'S01/EEG32BDFCase/0000101.BDF', bytes: 12000000 },
                  { ref: '0:S01/EEG32EDFCase/0000101.EDF', path: 'S01/EEG32EDFCase/0000101.EDF', bytes: 8000000 },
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
                  { ref: '0:S02/EEG32BDFCase/0000102.BDF', path: 'S02/EEG32BDFCase/0000102.BDF', bytes: 12000000 },
                  { ref: '0:S02/EEG32EDFCase/0000102.EDF', path: 'S02/EEG32EDFCase/0000102.EDF', bytes: 8000000 },
                ],
              },
            ],
          };
        }
        if (cmd === 'start_research_job') {
          if (args?.request?.action === 'experiment_overview') return { job_id: 'job-overview', status: 'queued' };
          return { job_id: 'job-rw', status: 'queued' };
        }
        if (cmd === 'start_batch_job') return { job_id: 'job-batch-doc', status: 'queued' };
        if (cmd === 'get_job_status') {
          if (args?.jobId === 'job-overview') {
            return {
              job_id: 'job-overview',
              kind: 'research',
              status: 'completed',
              outcome: {
                status: 'completed',
                result: {
                  signature: 'sig-doc-batch',
                  validated_recordings: 30,
                  duration_s: 19644,
                  channels: Array.from({ length: 32 }, (_, i) => `CH${i + 1}`),
                  source_folders: { 'S01..S30': 30 },
                  recordings: [
                    { recording_id: 'rec-0001', verified: true, sfreq_hz: 200, duration_s: 638, channels: Array(32).fill('Ch') },
                    { recording_id: 'rec-0002', verified: true, sfreq_hz: 200, duration_s: 642, channels: Array(32).fill('Ch') },
                  ],
                  workbooks: [],
                },
              },
            };
          }
          return {
            job_id: 'job-batch-doc',
            kind: 'batch',
            status: 'completed',
            progress: { job_id: 'job-batch-doc', stage: 'aggregate', completed_units: 30, total_units: 30, message: 'Complete' },
            outcome: {
              status: 'completed',
              result: {
                path: 'D:/Study/Control_Post/Output/batch-20261122T090000Z-demo',
                state: 'COMPLETED',
                elapsed_s: 284.2,
                succeeded: 27,
                failed: 0,
                skipped: 3,
                reused: 0,
                statistics: { status: 'BLOCKED', reason: 'Verified study conditions are required.' },
                supervised_ml: { status: 'BLOCKED', reason: 'Verified labels and subject-aware split validation are required before training.' },
                records: [
                  { recording_id: 'rec-0001', participant_id: 'sub-0001', session_id: 'ses-01', status: 'SUCCEEDED', retained_epochs: 192, rejected_epochs: 4 },
                  { recording_id: 'rec-0009', participant_id: 'sub-0009', session_id: 'ses-01', status: 'SKIPPED', detail: 'Excluded during source review.' },
                  { recording_id: 'rec-0011', participant_id: 'sub-0011', session_id: 'ses-01', status: 'SKIPPED', detail: 'Excluded during source review.' },
                  { recording_id: 'rec-0018', participant_id: 'sub-0018', session_id: 'ses-01', status: 'SKIPPED', detail: 'Excluded during source review.' },
                ],
              },
            },
          };
        }
        if (cmd === 'find_linked_research_workspaces') {
          return {
            batch_id: 'batch-20261122T090000Z-demo',
            batch_path: 'D:/Study/Control_Post/Output/batch-20261122T090000Z-demo',
            batch_manifest_sha256: 'abc123',
            default_destination: 'D:/Study/Control_Post/Research',
            valid_matches: [
              {
                workspace_path: 'D:/Study/Control_Post/Research/research-doc001',
                workspace_id: 'research-doc001',
                batch_id: 'batch-20261122T090000Z-demo',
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
          if (args?.request?.action === 'overview') return workspaceObj;
          if (args?.request?.action === 'qc') {
            const pts = Array.from({ length: 40 }, (_, i) => i * 0.25);
            return {
              reference: 'average',
              passband: [1, 40],
              ica: 'skipped (no EOG)',
              epoch_counts: { retained: 192, candidate: 196 },
              epoch_reasons: { retained: 192, 'amplitude > 500 uV': 4 },
              raw: { rms_uv: 24.5 },
              clean: { rms_uv: 11.4 },
              thresholds: { clip_uv: 500, flatline_uv: 0.1 },
              history: [],
              waveform: {
                before: { start_s: 0, end_s: 10, traces: [{ channel: 'Fp1-A1', min_uv: pts.map((t) => -18 + Math.sin(t) * 8), max_uv: pts.map((t) => 18 + Math.sin(t) * 8) }] },
                after: { start_s: 0, end_s: 10, traces: [{ channel: 'Fp1-A1', min_uv: pts.map((t) => -9 + Math.sin(t) * 5), max_uv: pts.map((t) => 9 + Math.sin(t) * 5) }] },
              },
              psd_before: { freqs_hz: [2, 6, 10, 15, 25, 35], mean_psd_uv2_hz: [18, 9, 14, 4, 2, 1] },
              psd_after: { freqs_hz: [2, 6, 10, 15, 25, 35], mean_psd_uv2_hz: [8, 6, 12, 3, 1.5, 0.7] },
            };
          }
          if (args?.request?.action === 'qc_many') {
            workspaceObj.counts.included = 27;
            workspaceObj.recordings = workspaceObj.recordings.map((r) => ({ ...r, review: 'include' }));
            return workspaceObj;
          }
        }
        return {};
      },
    };
  };
}

const preview = spawn('npm.cmd', ['run', 'preview', '--', '--port', String(PORT), '--host', '127.0.0.1'], {
  cwd: desktopDir,
  stdio: 'ignore',
  shell: true,
});

try {
  await waitForServer(BASE_URL);
  const browser = await chromium.launch({ headless: true });

  // 1. Welcome & Empty State
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript(buildMockInitScript(), { emptyMode: true });
    await page.goto(BASE_URL);
    await page.getByText(/start your eeg analysis/i).waitFor();
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(outDir, '01-welcome-empty.png') });
    await ctx.close();
  }

  // 2. Single Workflow + Batch Review + Spotlight + Batch Completed + Research Workbench + QC + Results + Help Hub
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript(buildMockInitScript(), { emptyMode: false });
    await page.goto(BASE_URL);

    await page.getByText(/Multichannel EEG Preview/i).waitFor();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(outDir, '02-single-workflow.png') });

    // Batch EEG -> Scan -> Step 2 Overview -> Step 3 Participants + Anchored Spotlight
    await page.getByRole('button', { name: /^batch eeg/i }).click();
    await page.getByLabel(/local source path/i).fill('D:/Study/Control_Post');
    await page.getByRole('button', { name: /scan recordings/i }).click();
    await page.getByText(/step 2 — research overview/i).waitFor();
    await page.getByRole('button', { name: /review recordings/i }).click();
    await page.getByText(/step 3 — review participants/i).waitFor();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(outDir, '03-batch-review.png') });

    // Resolve BDF -> Step 4 Configure -> pick output -> Step 5 Review & Start -> COMPLETED + Continue Research
    await page.getByRole('button', { name: /choose bdf for unresolved pairs/i }).click();
    await page.getByRole('button', { name: /continue to configuration/i }).click();
    await page.getByRole('button', { name: /choose output folder/i }).click();
    await page.getByRole('button', { name: /^review & start$/i }).click();
    await page.getByLabel(/approve participant mappings/i).check();
    await page.getByRole('button', { name: /start batch processing/i }).click();
    await page.getByText(/27 succeeded · 0 failed · 3 skipped/i).waitFor();
    await page.getByText(/linked research workspace found/i).waitFor();
    await page.locator('[data-onboarding-target="batch-continue-research"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(outDir, '04-batch-completed.png') });

    // Click Continue Research -> Auto-reopens linked workspace!
    await page.locator('[data-onboarding-target="batch-continue-research"]').click();
    await page.getByText(/active research workspace/i).waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(outDir, '05-research-workbench.png') });

    // Open QC Review & inspect waveform/PSD
    await page.getByRole('button', { name: /^qc review/i }).click();
    await page.getByRole('button', { name: /inspect measured qc/i }).click();
    await page.getByText(/measured welch psd/i).waitFor();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(outDir, '06-timeline-qc.png') });

    // Results & ONNX parity screen
    await page.getByRole('button', { name: /^Model Results$/i }).first().click();
    await page.getByText(/Model results/i).first().waitFor();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(outDir, '07-statistics-models.png') });

    // Offline Help Hub
    await page.getByRole('button', { name: /help & manual/i }).first().click();
    await page.getByRole('dialog', { name: /Help Center & User Manual/i }).waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(outDir, '08-help-hub.png') });

    await ctx.close();
  }

  await browser.close();
  console.log('Captured all 8 pseudonymized Sprint 10 manual screenshots into', outDir);
} finally {
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(preview.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    preview.kill('SIGTERM');
  }
}
