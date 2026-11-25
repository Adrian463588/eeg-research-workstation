import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = process.cwd();
const require = createRequire(path.join(root, 'apps/desktop/package.json'));
const { chromium } = require('playwright');
const executable = path.resolve(process.argv[2]);
const qa = path.resolve('data/qa-eeg32-import');
await mkdir(qa, { recursive: true });
const workspace = await mkdtemp(path.join(qa, 'native-'));
console.log(workspace);
const members = path.join(workspace, 'members');
const files = {
  edf: path.join(members, 'A', 'record.edf'),
  bdf: path.join(members, 'A', 'record.bdf'),
  short: path.join(members, 'B', 'short.bdf'),
  contec: path.join(members, 'C', 'contec.bdf'),
};
await mkdir(path.dirname(files.edf), { recursive: true });
await mkdir(path.dirname(files.short), { recursive: true });
await mkdir(path.dirname(files.contec), { recursive: true });
const fixture = spawnSync(path.resolve('python/eeg_worker/.venv/Scripts/python.exe'), ['-c', [
  'import sys', 'from pathlib import Path', 'sys.path.insert(0,"tests")', 'from test_eeg32_import_integrity import write_eeg32',
  'write_eeg32(Path(sys.argv[1]))', 'write_eeg32(Path(sys.argv[2]))', 'write_eeg32(Path(sys.argv[3]), .8)', 'write_eeg32(Path(sys.argv[4]), .7)',
].join('\n'), ...Object.values(files)], { env: { ...process.env, PYTHONPATH: path.join(root, 'python') }, encoding: 'utf8' });
assert.equal(fixture.status, 0, fixture.stderr);
const cutRaw = await readFile(files.short);
cutRaw.write('13      ', 236, 'ascii');
const cut = Buffer.concat([cutRaw, Buffer.from([0])]);
await writeFile(files.short, cut);
const contecRaw = await readFile(files.contec);
contecRaw.write('13      ', 236, 'ascii');
await writeFile(files.contec, contecRaw);
const rar = path.join(workspace, 'verified.rar');
const rarExe = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'WinRAR', 'Rar.exe');
const archive = spawnSync(rarExe, ['a', '-idq', '-m0', rar, 'A', 'B'], { cwd: members, windowsHide: true, encoding: 'utf8' });
assert.equal(archive.status, 0, `${archive.stderr ?? ''} ${archive.error ?? ''}`);

const port = await new Promise((resolve, reject) => {
  const socket = createServer().on('error', reject);
  socket.listen(0, '127.0.0.1', () => { const port = socket.address().port; socket.close(() => resolve(port)); });
});
const endpoint = 'http://127.0.0.1:' + port;
const app = spawn(executable, [], { cwd: workspace, windowsHide: true, stdio: 'ignore', env: {
  ...process.env, EEG_WORKSPACE_ROOT: workspace, UV_OFFLINE: '1', WEBVIEW2_USER_DATA_FOLDER: path.join(workspace, 'webview'),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1 --proxy-server=http://127.0.0.1:9 --proxy-bypass-list=localhost;127.0.0.1`,
} });
const digest = (data) => createHash('sha256').update(data).digest('hex');
const proof = { executable, sha256: digest(await readFile(executable)), checks: [] };
async function until(fn, name) {
  for (let stop = Date.now() + 120000; Date.now() < stop; ) {
    assert.equal(app.exitCode, null, name);
    const result = await fn();
    if (result) return result;
    await delay(120);
  }
  throw new Error(`Timed out waiting for ${name}`);
}
let browser;
let page;
try {
  await until(async () => (await fetch(`${endpoint}/json/version`).catch(() => null))?.ok, 'WebView2');
  browser = await chromium.connectOverCDP(endpoint);
  page = await until(() => browser.contexts()[0]?.pages()[0], 'desktop view');
  page.setDefaultTimeout(120000);
  await page.waitForFunction(() => Boolean(window.__TAURI_INTERNALS__));
  const invoke = (name, args = {}) => page.evaluate(([name, args]) => window.__TAURI_INTERNALS__.invoke(name, args), [name, args]);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const diagnostics = await invoke('workspace_diagnostics');
  assert.equal(diagnostics.workspaceRoot, workspace);
  assert.ok(diagnostics.pythonExe.endsWith('runtime\\python.exe'), diagnostics.pythonExe);
  await button('01 Import').click();
  const integrity = page.getByRole('region', { name: 'Recording integrity' });
  const probe = async (file, status) => {
    await page.getByLabel('Local EEG file path').fill(file);
    await button('Probe').click();
    await integrity.getByText(new RegExp(status)).waitFor();
  };
  if (process.env.EEG32_AUDIT_BDF) {
    const reported = path.resolve(process.env.EEG32_AUDIT_BDF);
    const before = digest(await readFile(reported));
    await probe(reported, 'HEADER_COUNT_MISMATCH');
    await integrity.getByText('673–743 s', { exact: true }).waitFor();
    assert.equal(await button('Validate & Import').isEnabled(), true);
    await page.screenshot({ path: path.join(workspace, 'reported-source.png'), fullPage: true });
    await button('Validate & Import').click();
    await button('Open Signal Explorer').waitFor();
    await button('Open Signal Explorer').click();
    await page.getByRole('img', { name: /Multichannel EEG trace amplitude/ }).waitFor();
    await button('Open Preprocessing').click();
    await button('Run Auto-Cleaning').waitFor();
    await button('Run Auto-Cleaning').click();
    await page.getByRole('status').getByText('MNE Auto-Cleaning Completed', { exact: true }).waitFor();
    await page.screenshot({ path: path.join(workspace, 'reported-source-imported.png'), fullPage: true });
    assert.equal(digest(await readFile(reported)), before);
    proof.checks.push({ case: 'Native Contec real BDF (673/743 s, 0 trailing) imports in 1 click, renders Signal Explorer, completes MNE Auto-Cleaning, and preserves immutable source', status: 'PASS', sourceSha256: before });
    await button('01 Import').click();
  }
  const beforePartialCount = (await invoke('list_recordings')).length;
  await probe(files.short, 'RECOVERABLE_PARTIAL');
  assert.equal(await button('Validate & Import').isEnabled(), false);
  await integrity.getByText('12–13 s', { exact: true }).waitFor();
  await integrity.getByText('Inspect File Details').click();
  await integrity.getByText(/Records in header 13 · Whole records 12/).waitFor();
  await button('Retry Validation').click();
  await integrity.getByText(/RECOVERABLE_PARTIAL/).waitFor();
  await button('Review Partial Import').click();
  await page.getByLabel('Researcher name').fill('Native QA reviewer');
  assert.equal(await button('Save Partial Recording').isEnabled(), false);
  await page.getByLabel(/I approve saving only/).check();
  await page.evaluate(await readFile(require.resolve('axe-core/axe.min.js'), 'utf8'));
  const violations = await page.evaluate(async () => (await window.axe.run('[aria-label="Recording integrity"]')).violations);
  assert.deepEqual(violations.filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => item.id), []);
  await page.screenshot({ path: path.join(workspace, 'partial-review.png'), fullPage: true });
  await button('Save Partial Recording').click();
  await integrity.getByText('Incomplete recording saved separately.').waitFor();
  assert.equal(digest(await readFile(files.short)), digest(cut));
  assert.equal((await invoke('list_recordings')).length, beforePartialCount);
  const partialRoot = path.join(workspace, 'data', 'partial');
  const [partial] = await readdir(partialRoot);
  const guard = await invoke('start_preprocessing_job', {
    rawFif: path.join(partialRoot, partial, 'partial_raw.fif'), recordingId: 'fixture-partial', configJson: '{}',
  });
  const guarded = await until(async () => (await invoke('get_job_status', { jobId: guard.job_id }))?.outcome, 'partial processing guard');
  assert.equal(guarded.status, 'failed');
  assert.match(JSON.stringify(guarded), /incomplete-source review export/);
  proof.checks.push({ case: 'Native blocked import, retry, explicit partial review and immutable source', status: 'PASS' });

  await button('Review Partial Import').click();
  await page.getByLabel('Researcher name').fill('Native QA reviewer');
  await page.getByLabel(/I approve saving only/).check();
  await button('Import Verified Partial Prefix').click();
  await button('Open Signal Explorer').waitFor();
  await button('Open Signal Explorer').click();
  await page.getByRole('img', { name: /Multichannel EEG trace amplitude/ }).waitFor();
  await button('Open Preprocessing').click();
  await button('Run Auto-Cleaning').waitFor();
  await button('Run Auto-Cleaning').click();
  await page.getByRole('status').getByText('MNE Auto-Cleaning Completed', { exact: true }).waitFor();
  await page.screenshot({ path: path.join(workspace, 'approved-partial-preprocessed.png'), fullPage: true });
  assert.equal(digest(await readFile(files.short)), digest(cut));
  const processedRoot = path.join(workspace, 'data', 'processed');
  const processedDirs = await readdir(processedRoot);
  const partialReviews = (await Promise.all(processedDirs.map(async (dir) => {
    try {
      const parsed = JSON.parse(await readFile(path.join(processedRoot, dir, 'partial_import_review.json'), 'utf8'));
      return parsed.approved_partial === true ? parsed : null;
    } catch {
      return null;
    }
  }))).filter(Boolean);
  assert.equal(partialReviews.length, 1);
  assert.equal(partialReviews[0].approved_partial, true);
  assert.equal(partialReviews[0].incomplete, true);
  proof.checks.push({ case: 'Native approved partial prefix imports, renders Signal Explorer, completes MNE Auto-Cleaning, and preserves immutable source', status: 'PASS' });
  await button('01 Import').click();

  for (const extension of ['edf', 'bdf']) {
    await probe(files[extension], 'VALID');
    await button('Validate & Import').click();
    await button('Open Signal Explorer').waitFor();
    await button('Open Signal Explorer').click();
    await page.getByRole('img', { name: /Multichannel EEG trace amplitude/ }).waitFor();
    const readings = await invoke('list_recordings');
    assert.ok(readings.some((item) => item.format === extension));
    await button('Open Preprocessing').click();
    await button('Run Auto-Cleaning').waitFor();
    if (extension === 'bdf') {
      await button('Run Auto-Cleaning').click();
      await page.getByRole('status').getByText('MNE Auto-Cleaning Completed', { exact: true }).waitFor();
      await page.screenshot({ path: path.join(workspace, 'bdf-preprocessed.png'), fullPage: true });
    }
    proof.checks.push({ case: `Native valid EEG32 ${extension.toUpperCase()} through probe, overview and waveform`, status: 'PASS' });
    if (extension === 'edf') await button('01 Import').click();
  }

  const scan = await invoke('scan_batch_sources', { sources: [rar] });
  assert.equal(scan.groups.length, 2);
  const start = await invoke('start_batch_job', { request: {
    sources: scan.sources, signature: scan.signature, output: path.join(workspace, 'research'),
    selections: scan.groups.map((group) => ({ id: group.id, participant: group.participant,
      selected: group.alternatives.find((item) => item.path.toLowerCase().endsWith('.bdf')).ref })),
  } });
  const finished = await until(async () => (await invoke('get_job_status', { jobId: start.job_id }))?.outcome, 'RAR result');
  assert.equal(finished.status, 'completed', finished.diagnostics);
  assert.equal(finished.result.succeeded, 1);
  assert.equal(finished.result.failed, 1);
  const manifest = JSON.parse(await readFile(path.join(finished.result.path, 'batch_manifest.json'), 'utf8'));
  assert.equal(manifest.records.find((record) => record.status === 'FAILED').source_integrity.status, 'RECOVERABLE_PARTIAL');
  proof.checks.push({ case: 'Native RAR extracts and publishes valid BDF, preserving partial failure', status: 'PASS', output: finished.result.path });

  const startApproved = await invoke('start_batch_job', { request: {
    sources: scan.sources, signature: scan.signature, output: path.join(workspace, 'research-approved'),
    partial_review: { approved: true, reviewer: 'Native QA reviewer' },
    selections: scan.groups.map((group) => ({ id: group.id, participant: group.participant,
      selected: group.alternatives.find((item) => item.path.toLowerCase().endsWith('.bdf')).ref })),
  } });
  const finishedApproved = await until(async () => (await invoke('get_job_status', { jobId: startApproved.job_id }))?.outcome, 'Approved RAR result');
  assert.equal(finishedApproved.status, 'completed', finishedApproved.diagnostics);
  assert.equal(finishedApproved.result.succeeded, 2);
  assert.equal(finishedApproved.result.failed, 0);
  const approvedManifest = JSON.parse(await readFile(path.join(finishedApproved.result.path, 'batch_manifest.json'), 'utf8'));
  assert.equal(approvedManifest.partial_recordings_count, 1);
  assert.equal(approvedManifest.records.filter((record) => record.incomplete_source === true).length, 1);
  assert.equal(approvedManifest.records.filter((record) => record.incomplete_source === false).length, 1);
  proof.checks.push({ case: 'Native RAR with researcher partial approval publishes valid + partial BDF and preserves incomplete provenance', status: 'PASS', output: finishedApproved.result.path });

  const scanContec = await invoke('scan_batch_sources', { sources: [path.dirname(files.bdf), path.dirname(files.contec)] });
  const startContec = await invoke('start_batch_job', { request: {
    sources: scanContec.sources, signature: scanContec.signature, output: path.join(workspace, 'research-contec'),
    selections: scanContec.groups.map((group) => ({ id: group.id, participant: group.participant,
      selected: group.alternatives.find((item) => item.path.toLowerCase().endsWith('.bdf')).ref })),
  } });
  const finishedContec = await until(async () => (await invoke('get_job_status', { jobId: startContec.job_id }))?.outcome, 'Direct Contec batch result');
  assert.equal(finishedContec.status, 'completed', finishedContec.diagnostics);
  assert.equal(finishedContec.result.succeeded, 2);
  assert.equal(finishedContec.result.failed, 0);
  const contecManifest = JSON.parse(await readFile(path.join(finishedContec.result.path, 'batch_manifest.json'), 'utf8'));
  assert.equal(contecManifest.header_mismatch_count, 1);
  assert.equal(contecManifest.partial_recordings_count, 0);
  assert.equal(contecManifest.incomplete_sources, 1);
  proof.checks.push({ case: 'Native direct batch admits VALID + HEADER_COUNT_MISMATCH without partial review blocking', status: 'PASS', output: finishedContec.result.path });
} catch (error) {
  proof.checks.push({ case: 'Native verification', status: 'FAIL', detail: String(error) });
  await page?.screenshot({ path: path.join(workspace, 'failure.png'), fullPage: true }).catch(() => undefined);
  throw error;
} finally {
  await writeFile(path.join(workspace, 'native-proof.json'), JSON.stringify(proof, null, 2));
  await browser?.close();
  app.kill();
}
