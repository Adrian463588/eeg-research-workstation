import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ModelsWorkbenchScreen, ResultsOnnxScreen } from '../screens/ModelsResultsSettingsScreens';
import { ToastProvider } from '../components/ToastProvider';
import type { PersistedModelRow } from '../types/eeg';

describe('Sprint 15 Model Training & Model Results', () => {
  it('shows honest prerequisite blocker and regression algorithms when regression snapshot active', () => {
    render(
      <ToastProvider>
        <ModelsWorkbenchScreen
          datasetSnapshot={null}
          models={[]}
          onNavigate={vi.fn()}
          onRefreshModels={vi.fn(async () => {})}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/no dataset snapshot built yet/i)).toBeInTheDocument();
    cleanup();

    render(
      <ToastProvider>
        <ModelsWorkbenchScreen
          datasetSnapshot={{
            manifest_path: 'dataset_manifest.json',
            features_table_path: 'features.parquet',
            epochs_tensor_path: 'epochs.npy',
            dataset_sha256: 'a'.repeat(64),
            n_folds: 5,
            n_subjects: 12,
            split_strategy: 'group_kfold',
            task_type: 'regression',
            target: 'PSS_Total',
            audit: { n_folds: 5, shared_subjects_count: 0, shared_sessions_count: 0, leakage_free: true },
          }}
          models={[]}
          onNavigate={vi.fn()}
          onRefreshModels={vi.fn(async () => {})}
        />
      </ToastProvider>,
    );

    const algoSelect = screen.getByLabelText(/algorithm/i) as HTMLSelectElement;
    const optionTexts = Array.from(algoSelect.options).map((o) => o.value);
    expect(optionTexts).toContain('ridge');
    expect(optionTexts).toContain('svr_rbf');
    expect(optionTexts).toContain('random_forest_reg');
    expect(optionTexts).not.toContain('svm_rbf');
  });

  it('renders C x C multiclass matrix, participant vs epoch metrics toggle, learning curve, and regression metrics', async () => {
    const user = userEvent.setup();
    const mcModel: PersistedModelRow = {
      id: 'mdl-rf-3c',
      model_name: 'random_forest-seed42',
      track: 'classical_ml',
      onnx_path: 'models/mc/model.onnx',
      manifest_path: 'models/mc/pipeline_manifest.json',
      parity_max_diff: 1.2e-7,
      loso_metrics_json: JSON.stringify({
        task_type: 'multiclass',
        target: 'ProtocolStage',
        split_strategy: 'stratified_group_kfold',
        n_folds: 4,
        accuracy: 0.78,
        balanced_accuracy: 0.76,
        precision_macro: 0.77,
        recall_macro: 0.76,
        macro_f1: 0.75,
        roc_auc: 0.84,
        brier_score: 0.14,
        ece: 0.06,
        class_labels: ['Baseline', 'Stressor', 'Recovery'],
        confusion_matrix: [
          [10, 2, 1],
          [1, 11, 2],
          [2, 1, 9],
        ],
        participant_metrics: {
          n_participants: 8,
          accuracy: 0.88,
          balanced_accuracy: 0.87,
          macro_f1: 0.86,
          roc_auc: 0.91,
        },
        training_history: [
          { epoch: 1, train_loss: 0.92, val_loss: 0.88, val_metric: 0.55 },
          { epoch: 2, train_loss: 0.64, val_loss: 0.71, val_metric: 0.69 },
        ],
        device: 'cpu',
      }),
      created_at: '2026-12-01T10:00:00Z',
    };

    const regModel: PersistedModelRow = {
      id: 'mdl-ridge-1',
      model_name: 'ridge-seed42',
      track: 'classical_ml',
      onnx_path: 'models/reg/model.onnx',
      manifest_path: 'models/reg/pipeline_manifest.json',
      parity_max_diff: 5e-7,
      loso_metrics_json: JSON.stringify({
        task_type: 'regression',
        target: 'PSS_Total',
        split_strategy: 'group_kfold',
        n_folds: 5,
        mae: 3.12,
        rmse: 4.05,
        r2: 0.48,
        pearson_r: 0.71,
        participant_metrics: {
          n_participants: 10,
          mae: 2.85,
          rmse: 3.6,
          r2: 0.54,
          pearson_r: 0.75,
        },
        device: 'cpu',
      }),
      created_at: '2026-12-01T10:05:00Z',
    };

    render(
      <ToastProvider>
        <ResultsOnnxScreen
          models={[mcModel, regModel]}
          onNavigate={vi.fn()}
        />
      </ToastProvider>,
    );

    expect(screen.getByText(/precision/i)).toBeInTheDocument();
    expect(screen.getByText(/roc-auc/i)).toBeInTheDocument();
    expect(screen.getAllByText('Baseline')).toHaveLength(2);
    expect(screen.getAllByText('Recovery')).toHaveLength(2);
    expect(screen.getByText(/training & validation curve/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /participant-level/i }));
    expect(screen.getByText('0.860')).toBeInTheDocument();

    const modelSelect = screen.getByLabelText(/evaluated model/i);
    await user.selectOptions(modelSelect, 'mdl-ridge-1');
    expect(screen.getByText('3.120')).toBeInTheDocument();
    expect(screen.getByText('0.480')).toBeInTheDocument();
  });
});
