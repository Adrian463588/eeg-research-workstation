import { invoke } from '@tauri-apps/api/core';

interface TauriInternalsLike {
  invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function invokeBackend<T>(command: string, args?: Record<string, unknown>): Promise<T | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternalsLike }).__TAURI_INTERNALS__;
  if (typeof internals?.invoke === 'function') {
    return (await internals.invoke(command, args)) as T;
  }
  return invoke<T>(command, args);
}

export async function runBackendDiagnostics(): Promise<{ pythonVersion?: string; offlineMode: boolean } | null> {
  if (!isTauriRuntime()) return null;
  const [diag, health] = await Promise.all([
    invokeBackend<Record<string, unknown>>('workspace_diagnostics'),
    invokeBackend<Record<string, unknown>>('sidecar_health'),
  ]);
  return {
    pythonVersion: typeof health?.python_version === 'string' ? health.python_version : undefined,
    offlineMode: Boolean(diag?.offline_mode),
  };
}

export async function runBackendBackupDb(): Promise<{ backup_path: string; size_bytes: number } | null> {
  return invokeBackend<{ backup_path: string; size_bytes: number }>('backup_sqlite_db');
}

export async function runBackendExportDiagnostics(): Promise<{ bundle_path: string } | null> {
  return invokeBackend<{ bundle_path: string }>('export_diagnostic_bundle');
}

export async function runBackendCreateSample(): Promise<Record<string, unknown> | null> {
  return invokeBackend<Record<string, unknown>>('create_sample_recording');
}

export async function runBackendImport(
  sourcePath: string,
  participantId: string,
  csvMappingJson?: string,
): Promise<Record<string, unknown> | null> {
  return invokeBackend<Record<string, unknown>>('import_eeg_file', {
    sourcePath,
    participantId,
    csvMappingJson: csvMappingJson ?? null,
  });
}

export async function runBackendPreprocess(
  rawFif: string,
  recordingId: string,
  configJson: string,
): Promise<Record<string, unknown> | null> {
  return invokeBackend<Record<string, unknown>>('run_preprocessing', { rawFif, recordingId, configJson });
}

export async function runBackendExtractFeatures(
  epochsFif: string,
  recordingId: string,
  participantId: string,
  stage: string,
): Promise<Record<string, unknown> | null> {
  return invokeBackend<Record<string, unknown>>('extract_features', {
    epochsFif,
    recordingId,
    participantId,
    label: null,
    stage,
  });
}

export async function runBackendExportReport(payloadJsonPath: string): Promise<Record<string, unknown> | null> {
  return invokeBackend<Record<string, unknown>>('export_report', { payloadJsonPath });
}

/** Deterministic sinusoidal + alpha/beta EEG preview trace points mapped into pixel coordinates. */
export function buildWavePath(
  channelIndex: number,
  width: number,
  centerY: number,
  gainScaleUv: number,
  cleaned: boolean,
  offsetS: number,
): string {
  const nPoints = 180;
  const ampPx = 18 * (50 / Math.max(10, gainScaleUv));
  const points: string[] = [];

  for (let i = 0; i <= nPoints; i++) {
    const x = (i / nPoints) * width;
    const t = offsetS + (i / nPoints) * 10.0;
    const phase = channelIndex * 0.65;
    const alpha = Math.sin(2 * Math.PI * 10 * t + phase) * 0.55;
    const theta = Math.sin(2 * Math.PI * 5.5 * t + phase * 1.4) * 0.3;
    const mains = cleaned ? 0 : Math.sin(2 * Math.PI * 50 * t) * 0.16;
    const blink = !cleaned && channelIndex < 2 && t > 5.2 && t < 5.7 ? Math.sin(((t - 5.2) / 0.5) * Math.PI) * 1.35 : 0;
    const y = centerY - (alpha + theta + mains + blink) * ampPx;
    points.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.join(' ');
}
