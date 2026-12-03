import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const invokeMock = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));

import { SettingsScreen } from '../screens/ModelsResultsSettingsScreens';
import { ToastProvider } from '../components/ToastProvider';

describe('Sprint 15 EP-07 & EP-08 Ollama Local Runtime & Opt-in Cloud UI', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  });

  it('probes local Ollama vs cloud models accurately, guards runtime/installer/pull approvals, and stores DPAPI key safely', async () => {
    const user = userEvent.setup();
    let apiKeySaved = false;
    invokeMock.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'get_user_manual_info') return { exists: true, path: 'manual.pdf', version: '0.8.0', size_bytes: 1024 };
      if (cmd === 'probe_ollama_runtime') {
        return {
          status: 'running',
          version: '0.40.19',
          installed: true,
          hardware: { gpu_name: 'NVIDIA GeForce RTX 2060', vram_mib: 6144, ram_gb: 16.0 },
          local_models: [
            { name: 'gemma3:1b', size_bytes: 815_000_000, size_gb: 0.82, runtime: 'local', vram_fit: 'fits_vram', parameter_size: '1B', quantization: 'Q4_K_M' },
          ],
          cloud_models: [
            { name: 'deepseek-v4-pro:cloud', size_bytes: 0, size_gb: 0, runtime: 'cloud', vram_fit: 'cloud_hosted', remote_host: 'https://ollama.com:443' },
          ],
          running_models: ['gemma3:1b'],
          recommended_local: [
            { name: 'qwen2.5:3b', size_gb: 1.9, reason: 'Fits RTX 2060 6GB VRAM' },
          ],
          cloud_key_configured: apiKeySaved,
        };
      }
      if (cmd === 'save_ollama_cloud_key') {
        apiKeySaved = true;
        return { stored: true, masked: '••••••••' };
      }
      if (cmd === 'pull_ollama_model') {
        return { pulled: true, model: args?.model };
      }
      return null;
    });

    render(
      <ToastProvider>
        <SettingsScreen />
      </ToastProvider>,
    );

    await user.click(await screen.findByRole('button', { name: /^AI models$/i }));
    await user.click(await screen.findByRole('button', { name: /check installed models/i }));
    await waitFor(() => expect(screen.getByText(/0\.40\.19/)).toBeInTheDocument());

    expect(screen.getByText('gemma3:1b')).toBeInTheDocument();
    expect(screen.getByText('deepseek-v4-pro:cloud')).toBeInTheDocument();
    expect(screen.getAllByText(/cloud hosted/i).length).toBeGreaterThanOrEqual(1);

    // Save DPAPI encrypted Cloud API key without echoing plaintext
    const keyInput = screen.getByLabelText(/ollama cloud api key/i) as HTMLInputElement;
    await user.type(keyInput, 'sk-super-secret-value');
    await user.click(screen.getByRole('button', { name: /save encrypted key/i }));
    await waitFor(() => expect(screen.getByText(/DPAPI Encrypted Key Stored/i)).toBeInTheDocument());
    expect(keyInput.value).toBe('');

    // Explicit approval gate for pulling quantized model
    await user.click(screen.getByRole('button', { name: /pull qwen2\.5:3b/i }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('pull_ollama_model', expect.objectContaining({ approved: true, model: 'qwen2.5:3b' })));
  });
});
