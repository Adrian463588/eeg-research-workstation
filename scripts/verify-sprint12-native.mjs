import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = process.cwd();
const require = createRequire(path.join(root, 'apps/desktop/package.json'));
const { chromium } = require('playwright');
const executable = path.resolve(process.argv[2]);
const runtime = path.join(path.dirname(executable), 'resources/python/runtime/python.exe');
await access(runtime);
const qa = path.resolve('data/qa-sprint12');
await mkdir(qa, { recursive: true });
const evidence = await mkdtemp(path.join(qa, 'native-'));
console.log(evidence);
const source = path.join(evidence, 'synthetic.edf');
const generated = spawnSync(path.resolve('python/eeg_worker/.venv/Scripts/python.exe'), ['-c', [
  'import runpy, sys',
  'from pathlib import Path',
  'from zipfile import ZipFile',
  'sys.path.insert(0, "tests")',
  'write = runpy.run_path("tests/test_sprint12_qeeg.py")["write_interactive_fixture"]',
  'source = Path(sys.argv[1])',
  'write(source)',
  'write(source.with_name("post.edf"), 1.25)',
  'with ZipFile(source.with_name("pair.zip"), "w") as archive:',
  '    archive.write(source, "Pre/pre.edf")',
  '    archive.write(source.with_name("post.edf"), "Post/post.edf")',
].join('\n'), source], { env: { ...process.env, PYTHONPATH: path.join(root, 'python') }, encoding: 'utf-8' });
assert.equal(generated.status, 0, generated.stderr);
const corrupt = path.join(evidence, 'bad-header.edf');
const bytes = await readFile(source);
bytes.write('999     ', 236, 'ascii');
await writeFile(corrupt, bytes);
const port = await new Promise((resolve, reject) => {
  const socket = createServer().on('error', reject);
  socket.listen(0, '127.0.0.1', () => {
    const selected = socket.address().port;
    socket.close(() => resolve(selected));
  });
});
const endpoint = 'http://127.0.0.1:' + port;
const app = spawn(executable, [], {
  cwd: evidence, windowsHide: true, stdio: 'ignore',
  env: {
    ...process.env, EEG_WORKSPACE_ROOT: evidence, UV_OFFLINE: '1',
    WEBVIEW2_USER_DATA_FOLDER: path.join(evidence, 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port
      + ' --remote-debugging-address=127.0.0.1 --proxy-server=http://127.0.0.1:9 --proxy-bypass-list=localhost;127.0.0.1',
    HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9',
  },
});
const proof = { executable, runtime, sha256: createHash('sha256').update(await readFile(executable)).digest('hex'), checks: [] };

async function until(fn, label, timeout = 90_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    assert.equal(app.exitCode, null, 'App exited while waiting for ' + label);
    const value = await fn();
    if (value) return value;
    await delay(100);
  }
  throw new Error('Timed out waiting for ' + label);
}

let browser;
try {
  await until(async () => (await fetch(endpoint + '/json/version').catch(() => null))?.ok, 'WebView2');
  browser = await chromium.connectOverCDP(endpoint);
  const page = await until(() => browser.contexts()[0]?.pages()[0], 'native window');
  page.setDefaultTimeout(90_000);
  await page.waitForFunction(() => !!window.__TAURI_INTERNALS__);
  const invoke = (cmd, payload = {}) => page.evaluate(([name, args]) => window.__TAURI_INTERNALS__.invoke(name, args), [cmd, payload]);
  const finished = (id) => until(async () => (await invoke('get_job_status', { jobId: id }))?.outcome, id);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const assertVisible = (locator) => locator.waitFor({ timeout: 90_000 });
  const diagnostic = await invoke('workspace_diagnostics');
  assert.equal(diagnostic.workspaceRoot, evidence);
  assert.equal(diagnostic.pythonExe, runtime);
  const bad = await invoke('probe_file', { sourcePath: corrupt });
  assert.equal(bad.error_code, 'CORRUPT_SOURCE');
  proof.checks.push({ case: 'Native binary-gated EDF probe and packaged Python', status: 'PASS' });
  const imported = await invoke('import_recording', { sourcePath: source, participantId: 'Synthetic-QEEG', protocolName: 'Synthetic fixture' });
  const prep = await invoke('start_preprocessing_job', {
    rawFif: imported.canonical_raw_path, recordingId: imported.recording_id,
    configJson: JSON.stringify({ reref: 'recorded', bandpass_enabled: false, notch_enabled: false }),
  });
  const clean = await finished(prep.job_id);
  assert.equal(clean.status, 'completed', clean.diagnostics);
  await page.reload();
  await button('QEEG Brain Mapping').click();
  await button('Use current cleaned recording').click();
  await button('Inspect electrodes').click();
  await assertVisible(page.getByText(/MONTAGE_REVIEW_REQUIRED/));
  await page.getByLabel('Electrode positions').selectOption('standard_1020');
  await page.getByLabel('Montage reviewer').fill('Synthetic reference review');
  await page.getByLabel('Use reviewed scalp-site proposals from recorded labels').check();
  await page.getByLabel('Omit unmapped channels from the scalp interpolation').check();
  await button('Inspect electrodes').click();
  await assertVisible(page.getByText(/Verified geometry/));
  await button('Open linked signal explorer').click();
  const ui = page.getByRole('region', { name: 'Interactive QEEG Explorer' });
  await ui.getByRole('combobox', { name: /^Region\b/ }).selectOption({ label: 'Frontal' });
  await assertVisible(ui.getByRole('checkbox', { name: /Fp1-A1/ }));
  assert.equal(await ui.getByRole('checkbox', { name: /O1-A1/ }).count(), 0);
  await ui.getByRole('combobox', { name: /^Region\b/ }).selectOption({ label: 'All regions' });
  const waveform = ui.getByRole('img', { name: /EEG waveform in microvolts/ });
  await assertVisible(waveform);
  await waveform.scrollIntoViewIfNeeded();
  const box = await waveform.boundingBox();
  const drag = async (left, right) => {
    await page.mouse.move(box.x + box.width * left, box.y + Math.min(24, box.height / 3));
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * right, box.y + Math.min(24, box.height / 3), { steps: 6 });
    await page.mouse.up();
  };
  await drag(.05, .25);
  const select = async (start, end) => {
    await ui.getByLabel('Selection start (s)').fill(String(start));
    await ui.getByLabel('Selection end (s)').fill(String(end));
    await ui.getByRole('button', { name: 'Analyze interval' }).click();
  };
  await select(6, 10);
  await assertVisible(ui.getByText(/Analyzed 6\.000–10\.000 s/));
  const topomap = ui.getByRole('img', { name: 'Computed scalp band power for the selected interval' });
  await assertVisible(topomap);
  await assertVisible(ui.getByRole('img', { name: 'Welch power spectral density by frequency' }));
  const runId = await page.evaluate(() => localStorage.getItem('eeg:last-qeeg-run'));
  const result = await invoke('qeeg_command', { request: { action: 'preview', run_id: runId, item: 0 } });
  assert.deepEqual(result.time_range_s, [6, 10]);
  const alpha = result.rows.find((row) => row.band === 'Alpha' && row.channel === 'Fp1-A1').absolute_uv2;
  const beta = result.rows.find((row) => row.band === 'Beta' && row.channel === 'Fp1-A1').absolute_uv2;
  assert.ok(alpha < .01 && Math.abs(beta - 50) < .1);
  const intervalManifest = JSON.parse(await readFile(path.join(result.folder, 'figure_manifest.json'), 'utf8'));
  assert.equal(intervalManifest.interpolation.extrapolate, 'head');
  for (const name of ['scalp.png', 'scalp.svg', 'scalp.pdf', 'band_power.csv', 'band_power.parquet', 'psd.parquet']) {
    const output = await readFile(path.join(result.folder, name));
    assert.equal(createHash('sha256').update(output).digest('hex'), intervalManifest.artifacts[name], name);
  }
  await topomap.screenshot({ path: path.join(evidence, 'scalp-map-preview.png') });
  proof.checks.push({ case: 'Native drag, superseded selection, exact PSD and map', status: 'PASS', interval: result.time_range_s, alpha, beta, folder: result.folder });
  await ui.getByRole('combobox', { name: /^Signal\b/ }).selectOption('both');
  await assertVisible(ui.getByText(/Gray raw \/ colored cleaned/));
  await assertVisible(ui.getByRole('columnheader', { name: 'Raw (µV²)' }));
  await ui.getByRole('combobox', { name: /^View\b/ }).selectOption('butterfly');
  await ui.getByText('Waveform tools', { exact: true }).click();
  await ui.getByLabel('Spectrogram for first selected channel').check();
  await assertVisible(ui.locator('canvas'));
  await page.screenshot({ path: path.join(evidence, 'overlay-and-spectrogram.png'), fullPage: true });
  proof.checks.push({ case: 'Native overlay, paired PSD, butterfly and spectrogram', status: 'PASS' });
  await select(0, 10);
  await assertVisible(ui.getByText(/Analyzed 0\.000–10\.000 s/));
  await ui.getByText('Brain movie', { exact: true }).click();
  await ui.getByLabel('Frame length (s)').fill('2');
  await ui.getByLabel('Frame step (s)').fill('2');
  await ui.getByRole('button', { name: 'Generate movie frames' }).click();
  const play = ui.getByRole('button', { name: 'Play movie' });
  await assertVisible(play);
  await play.click();
  await until(() => ui.getByLabel('Movie frame').inputValue().then((v) => v !== '0'), 'measured playback advances');
  await ui.getByRole('button', { name: 'Pause movie' }).click();
  const scrubber = ui.getByLabel('Movie frame');
  await scrubber.press('End');
  assert.equal(await scrubber.inputValue(), '4');
  const movieId = await page.evaluate(() => localStorage.getItem('eeg:last-qeeg-run'));
  const movie = await invoke('qeeg_command', { request: { action: 'preview', run_id: movieId, item: 0 } });
  assert.equal(movie.movie.frames.length, 5);
  assert.ok(movie.movie.frames[0].png && movie.movie.frames[3].png && movie.movie.frames[0].png !== movie.movie.frames[3].png);
  await page.screenshot({ path: path.join(evidence, 'brain-movie.png'), fullPage: true });
  proof.checks.push({ case: 'Native brain movie playback and persisted frame sequence', status: 'PASS', frames: 5, folder: movie.folder });
  const axe = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
  await page.evaluate(axe);
  const violations = await page.evaluate(async () => (await window.axe.run('[aria-label="Interactive QEEG Explorer"]')).violations);
  const blocking = violations.filter((item) => ['serious', 'critical'].includes(item.impact));
  assert.deepEqual(blocking.map((item) => ({ id: item.id, targets: item.nodes.map((node) => node.target) })), []);
  proof.checks.push({ case: 'Axe critical and serious issues in native Explorer', status: 'PASS' });
  const scan = await invoke('scan_batch_sources', { sources: [path.join(evidence, 'pair.zip')] });
  const batchJob = await invoke('start_batch_job', { request: {
    sources: scan.sources, signature: scan.signature, output: path.join(evidence, 'batches'),
    selections: scan.groups.map((group) => ({
      id: group.id, participant: 'Synthetic-01', study_group: 'fixture', selected: group.selected,
      visit: group.selected.endsWith('pre.edf') ? 'pre' : 'post',
    })),
  } });
  const batch = await finished(batchJob.job_id);
  assert.equal(batch.status, 'completed', batch.diagnostics);
  assert.equal(batch.result.succeeded, 2);
  const completedBatch = { source: 'batch', path: batch.result.path };
  const catalog = await invoke('qeeg_command', { request: { ...completedBatch, action: 'catalog' } });
  const paired = await invoke('start_qeeg_job', { request: {
    ...completedBatch, pair_reviewer: 'Synthetic match reviewed',
    selections: ['ses-pre', 'ses-post'].map((session) => ({
      recording_id: catalog.records.find((r) => r.session_id === session).recording_id,
    })),
    settings: { montage: { standard: 'standard_1020', reviewer: 'Synthetic positions reviewed', use_proposals: true, allow_subset: true } },
  } });
  const completed = await finished(paired.job_id);
  assert.equal(completed.status, 'completed', completed.diagnostics);
  assert.equal(completed.result.items[0].status, 'MAPPED', completed.result.items[0].issue);
  const pairedExport = await invoke('qeeg_command', { request: { action: 'preview', run_id: paired.run_id, item: 0 } });
  const manifest = JSON.parse(await readFile(path.join(pairedExport.folder, 'figure_manifest.json'), 'utf8'));
  const panels = manifest.panels.filter((p) => p.band === 'Alpha' && p.metric === 'absolute_uv2');
  assert.deepEqual(panels[0].limits, panels[1].limits);
  assert.equal(panels[2].limits[0], -panels[2].limits[1]);
  assert.equal(manifest.panels.find((p) => p.role === 'After − Before' && p.metric === 'relative_percent').unit, 'pp');
  const reopened = await invoke('qeeg_command', { request: { action: 'state', run_id: paired.run_id } });
  assert.equal(reopened.items[0].status, 'MAPPED');
  proof.checks.push({ case: 'Native ZIP batch, reviewed sessions and hashed comparison exports', status: 'PASS', folder: pairedExport.folder });
} catch (error) {
  proof.checks.push({ case: 'Native verification', status: 'FAIL', detail: String(error) });
  if (browser?.contexts()[0]?.pages()[0]) await browser.contexts()[0].pages()[0].screenshot({ path: path.join(evidence, 'failure.png'), fullPage: true }).catch(() => undefined);
  throw error;
} finally {
  await writeFile(path.join(evidence, 'native-proof.json'), JSON.stringify(proof, null, 2));
  await browser?.close();
  app.kill();
}
