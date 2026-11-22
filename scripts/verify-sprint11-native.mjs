import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, mkdtemp, readdir, readFile, writeFile, copyFile, symlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const repo = process.cwd();
const require = createRequire(path.join(repo, 'apps/desktop/package.json'));
const { chromium } = require('playwright');
const executable = path.resolve(process.argv[2]);
const base = path.resolve(process.argv[3] ?? 'data/qa-sprint11');
await mkdir(base, { recursive: true });
const evidence = await mkdtemp(path.join(base, 'native-'));
console.log(evidence);
const originals = path.join(evidence, 'synthetic');
await mkdir(originals);
const python = path.join(repo, 'python/eeg_worker/.venv/Scripts/python.exe');
const fixtures = spawnSync(python, ['-c', [
  'import runpy, sys',
  'from pathlib import Path',
  'from zipfile import ZipFile',
  'import openpyxl',
  'generate = runpy.run_path("tests/test_sprint11_qeeg.py")["write_sample"]',
  'root = Path(sys.argv[1])',
  'generate(root / "pre.edf")',
  'generate(root / "post.bdf", 1.5)',
  'with ZipFile(root / "batch.zip", "w") as batch:',
  '    batch.write(root / "pre.edf", "Before/pre.edf")',
  '    batch.write(root / "post.bdf", "After/post.bdf")',
  'book = openpyxl.Workbook()',
  'book.active.append(["Participant", "Start", "End", "Condition"])',
  'book.active.append(["Synthetic-01", 0, 4, "Eyes open"])',
  'book.active.append(["Synthetic-01", 5, 9, "Eyes closed"])',
  'book.save(root / "timeline.xlsx")',
].join('\n'), originals], {
  cwd: repo, env: { ...process.env, PYTHONPATH: path.join(repo, 'python') }, encoding: 'utf-8',
});
assert.equal(fixtures.status, 0, fixtures.stderr);

// Keep all DB writes and preprocessing outputs in the synthetic verification workspace.
const bundledPython = path.join(path.dirname(executable), 'resources/python/runtime/python.exe');
const bundled = await access(bundledPython).then(() => true, () => false);
if (!bundled) {
  const worker = path.join(evidence, 'python/eeg_worker');
  await mkdir(worker, { recursive: true });
  const source = path.join(repo, 'python/eeg_worker');
  for (const file of await readdir(source)) {
    if (file.endsWith('.py')) await copyFile(path.join(source, file), path.join(worker, file));
  }
  await symlink(path.join(source, '.venv'), path.join(worker, '.venv'), 'junction');
}
const port = await new Promise((resolve, reject) => {
  const server = createServer();
  server.on('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const selected = server.address().port;
    server.close(() => resolve(selected));
  });
});
const endpoint = `http://127.0.0.1:${port}`;
const proof = { executable, evidence, release_sha256: await checksum(executable), tests: [] };
const env = {
  ...process.env, EEG_WORKSPACE_ROOT: evidence,
  WEBVIEW2_USER_DATA_FOLDER: path.join(evidence, 'webview'),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1 --proxy-server=http://127.0.0.1:9 --proxy-bypass-list=localhost;127.0.0.1`,
  HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9', UV_OFFLINE: '1',
};
const app = spawn(executable, [], { cwd: evidence, env, windowsHide: true, stdio: 'ignore' });

async function checksum(file) {
  return createHash('sha256').update(await readFile(file)).digest('hex');
}

async function until(fn, description, timeout = 60_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (app.exitCode !== null) throw new Error(`App exited with ${app.exitCode} while waiting for ${description}`);
    const value = await fn();
    if (value) return value;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

let browser;
try {
  await until(async () => (await fetch(`${endpoint}/json/version`).catch(() => null))?.ok, 'WebView2 endpoint');
  browser = await chromium.connectOverCDP(endpoint);
  const page = await until(() => browser.contexts()[0]?.pages()[0], 'native window');
  page.on('pageerror', (error) => console.error(error));
  await page.waitForFunction(() => !!window.__TAURI_INTERNALS__);
  const invoke = (command, args = {}) => page.evaluate(([cmd, payload]) => window.__TAURI_INTERNALS__.invoke(cmd, payload), [command, args]);
  const waitJob = (id) => until(async () => (await invoke('get_job_status', { jobId: id }))?.outcome, id, 150_000);
  const command = (request) => invoke('qeeg_command', { request });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const runtime = await invoke('workspace_diagnostics');
  assert.equal(runtime.workspaceRoot, evidence);
  if (bundled) assert.equal(runtime.pythonExe, bundledPython);
  proof.python = runtime.pythonExe;
  proof.bundled = bundled;

  const recording = await invoke('import_recording', {
    sourcePath: path.join(originals, 'pre.edf'), participantId: 'Synthetic-01', protocolName: 'QEEG verification',
  });
  const prep = await invoke('start_preprocessing_job', {
    recordingId: recording.recording_id, rawFif: recording.canonical_raw_path, configJson: '{}',
  });
  const cleaned = await waitJob(prep.job_id);
  assert.equal(cleaned.status, 'completed', cleaned.diagnostics);
  await page.reload();
  await button('QEEG Brain Mapping').click();
  await button('Use current cleaned recording').click();
  await page.getByText('1 eligible recordings', { exact: true }).waitFor();
  await button('Inspect electrodes').click();
  await page.getByText(/No complete digitized head-frame montage/).waitFor();
  await page.getByLabel('Electrode positions').selectOption('standard_1020');
  await page.getByLabel('Montage reviewer').fill('QA synthetic 10–20 fixture');
  await button('Inspect electrodes').click();
  await page.getByText(/Verified geometry/).waitFor();
  await button('Generate QEEG').click();
  await button('View results').click({ timeout: 60_000 });
  await page.getByRole('img', { name: /Welch band-power scalp maps/ }).waitFor();
  await page.getByRole('table', { name: 'Alpha channel power' }).waitFor();
  const run = await page.evaluate(() => localStorage.getItem('eeg:last-qeeg-run'));
  const single = await command({ action: 'preview', run_id: run, item: 0 });
  assert.equal(single.status, 'MAPPED');
  await page.screenshot({ path: path.join(evidence, 'single-ui.png'), fullPage: true });
  const manifest = JSON.parse(await readFile(path.join(single.folder, 'figure_manifest.json'), 'utf8'));
  for (const [file, sha] of Object.entries(manifest.artifacts)) assert.equal(await checksum(path.join(single.folder, file)), sha);
  const axe = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
  await page.evaluate(axe);
  const violations = await page.evaluate(async () => (await window.axe.run('[aria-label="QEEG Brain Mapping"]')).violations);
  assert.deepEqual(violations.filter((issue) => ['critical', 'serious'].includes(issue.impact)), []);
  proof.tests.push({ case: 'Native EDF import, cleaning, montage, map, preview, exports', status: 'PASS', folder: single.folder, artifacts: manifest.artifacts });

  const scan = await invoke('scan_batch_sources', { sources: [path.join(originals, 'batch.zip')] });
  const selections = scan.groups.map((group) => ({
    id: group.id, participant: 'Synthetic-01', study_group: 'synthetic',
    visit: group.selected.endsWith('pre.edf') ? 'pre' : 'post', selected: group.selected,
  }));
  const batchJob = await invoke('start_batch_job', { request: {
    sources: scan.sources, signature: scan.signature, output: path.join(evidence, 'batches'), selections,
  } });
  const batch = await waitJob(batchJob.job_id);
  assert.equal(batch.status, 'completed', batch.diagnostics);
  assert.equal(batch.result.succeeded, 2);
  const request = { source: 'batch', path: batch.result.path };
  const inventory = await command({ ...request, action: 'catalog' });
  assert.equal(inventory.records.length, 2);
  const pair = ['ses-pre', 'ses-post'].map((id) => ({
    recording_id: inventory.records.find((record) => record.session_id === id).recording_id,
  }));
  const input = {
    ...request, selections: pair, pair_reviewer: 'QA checked paired fixtures',
    settings: { montage: { standard: 'standard_1020', reviewer: 'QA reviewed fixture positions' } },
  };
  const submitted = await invoke('start_qeeg_job', { request: input });
  assert.equal(await invoke('cancel_job', { jobId: submitted.job_id }), true);
  assert.equal((await waitJob(submitted.job_id)).status, 'canceled');
  const resumed = await invoke('start_qeeg_job', { request: {}, resume: submitted.run_id });
  const result = await waitJob(resumed.job_id);
  assert.equal(result.status, 'completed', result.diagnostics);
  assert.equal(result.result.items[0].status, 'MAPPED', result.result.items[0].issue);
  const comparison = await command({ action: 'preview', run_id: submitted.run_id, item: 0 });
  const pairManifest = JSON.parse(await readFile(path.join(comparison.folder, 'figure_manifest.json'), 'utf8'));
  const alpha = pairManifest.panels.filter((panel) => panel.band === 'Alpha' && panel.metric === 'absolute_uv2');
  assert.deepEqual(alpha[0].limits, alpha[1].limits);
  assert.equal(alpha[2].limits[0], -alpha[2].limits[1]);
  proof.tests.push({ case: 'Native ZIP batch, BDF/EDF, paired results, cancel and resume', status: 'PASS', folder: comparison.folder, artifacts: pairManifest.artifacts });

  const create = await invoke('start_research_job', { request: {
    action: 'create', batch: batch.result.path, destination: path.join(evidence, 'workspaces'),
  } });
  const created = await waitJob(create.job_id);
  assert.equal(created.status, 'completed', created.diagnostics);
  const workspace = created.result.workspace;
  const recordingId = pair[0].recording_id;
  const timeline = {
    action: 'timeline_review', workspace, recording_id: recordingId,
    mapping: {
      recording_id: recordingId, workbook: { source: path.join(originals, 'timeline.xlsx') },
      sheet: 'Sheet', participant_key: 'Synthetic-01',
      columns: { participant: 'A', start: 'B', end: 'C', condition: 'D' },
      labels: { 'Eyes open': 'Eyes open', 'Eyes closed': 'Eyes closed' },
      join_evidence: 'Reviewed synthetic roster',
      timing: { basis: 'elapsed', resolution_s: .01, evidence: 'Common synthetic clock' },
    },
  };
  const pending = await invoke('research_command', { request: timeline });
  assert.equal(pending.status, 'READY_FOR_REVIEW', JSON.stringify(pending.errors));
  const verified = await invoke('research_command', { request: {
    ...timeline, decision: 'approve', token: pending.token, actor: 'QA', reason: 'Verified synthetic workbook',
  } });
  assert.equal(verified.status, 'VERIFIED');
  const byCondition = await invoke('start_qeeg_job', { request: {
    source: 'workspace', path: workspace, settings: input.settings,
    selections: [{ recording_id: recordingId, selection: { condition: 'Eyes closed', review_id: verified.review_id } }],
  } });
  const condition = await waitJob(byCondition.job_id);
  assert.equal(condition.status, 'completed', condition.diagnostics);
  assert.equal(condition.result.items[0].status, 'MAPPED', condition.result.items[0].issue);
  const conditionPreview = await command({ action: 'preview', run_id: byCondition.run_id, item: 0 });
  const conditionManifest = JSON.parse(await readFile(path.join(conditionPreview.folder, 'figure_manifest.json'), 'utf8'));
  assert.deepEqual(conditionManifest.inputs[0].eligible_sample_spans, [[640, 1152]]);
  proof.tests.push({ case: 'Native verified Excel timeline to condition map', status: 'PASS', folder: conditionPreview.folder });

  // Crash only the QEEG worker belonging to this test app. Keep the app alive for recovery.
  const crashJob = await invoke('start_qeeg_job', { request: { ...input, pair_reviewer: null } });
  const workerPid = await until(() => {
    const lookup = [
      `Get-CimInstance Win32_Process -Filter "ParentProcessId=${app.pid}"`,
      'Where-Object { $_.Name -eq "python.exe" -and $_.CommandLine -like "* eeg_worker qeeg --request *" }',
      'Select-Object -First 1 -ExpandProperty ProcessId',
    ].join(' | ');
    const child = spawnSync('powershell.exe', ['-NoProfile', '-Command', lookup], { encoding: 'utf-8', windowsHide: true });
    assert.equal(child.status, 0, child.stderr);
    return Number(child.stdout.trim());
  }, 'the QEEG child process', 20_000);
  process.kill(workerPid);
  assert.equal((await waitJob(crashJob.job_id)).status, 'failed');
  const recovery = await invoke('start_qeeg_job', { request: {}, resume: crashJob.run_id });
  const recovered = await waitJob(recovery.job_id);
  assert.equal(recovered.status, 'completed', recovered.diagnostics);
  assert.deepEqual(recovered.result.items.map((item) => item.status), ['MAPPED', 'MAPPED']);
  proof.tests.push({ case: 'Native worker crash and restart from saved request', status: 'PASS' });
} catch (error) {
  proof.tests.push({ case: 'Native verification', status: 'FAIL', detail: String(error) });
  if (browser?.contexts()[0]?.pages()[0]) {
    await browser.contexts()[0].pages()[0].screenshot({ path: path.join(evidence, 'failure.png') }).catch(() => undefined);
  }
  throw error;
} finally {
  await writeFile(path.join(evidence, 'native-proof.json'), JSON.stringify(proof, null, 2), 'utf-8');
  await browser?.close();
  app.kill();
}
