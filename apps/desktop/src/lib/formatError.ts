export interface FormattedUserError {
  summary: string;
  technicalDetail?: string;
}

/**
 * Normalize backend/sidecar errors into calm researcher-facing messages while
 * preserving verbose stack traces inside collapsed technical details.
 */
export function formatUserError(err: unknown): FormattedUserError {
  const cleaned = (err instanceof Error ? err.message : String(err ?? '')).trim();
  if (!cleaned) {
    return { summary: 'Something went wrong. Please try again.' };
  }

  const hasVerboseTrace =
    cleaned.includes('Traceback') ||
    cleaned.includes('exited with code') ||
    cleaned.includes('WORKER_ERROR') ||
    cleaned.includes('\n') ||
    cleaned.length > 180;

  if (!hasVerboseTrace) {
    return { summary: cleaned };
  }

  let summary = 'Something went wrong while processing your request. Please try again.';
  if (/timeout|timed out/i.test(cleaned)) {
    summary = 'The operation took too long to finish. Please retry or use a lighter setting.';
  } else if (/ollama|connection refused|failed to connect|not running/i.test(cleaned)) {
    summary = 'Local AI runtime is unavailable right now. Start Ollama in Settings or retry.';
  } else if (/model.*not found|pull/i.test(cleaned)) {
    summary = 'Selected AI model is not downloaded yet. Check model settings or choose another model.';
  } else if (/unsafe|unc|traversal|sandbox/i.test(cleaned)) {
    summary = 'The selected file path could not be accessed safely. Choose a local file inside your workspace.';
  } else if (/not found|no such file|enoent/i.test(cleaned)) {
    summary = 'A required recording or analysis file could not be found on disk.';
  } else {
    const lastLine = cleaned
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .pop();
    if (lastLine && lastLine.length <= 140 && !lastLine.includes('File "')) {
      summary = lastLine.replace(/^python sidecar exited with code \d+:\s*/i, '');
    }
  }

  return { summary, technicalDetail: cleaned };
}
