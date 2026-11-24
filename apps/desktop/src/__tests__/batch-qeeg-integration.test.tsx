import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BatchConfigStep, BatchCompletedPanel } from '../components/batch/BatchStepPanels';
import { BatchResultsExplorer } from '../components/qeeg/BatchResultsExplorer';
import { ExportModal } from '../components/qeeg/ExportModal';
import type { BatchResult } from '../components/batch/batchTypes';
import type { Result } from '../components/qeeg/qeegTypes';

afterEach(() => {
  localStorage.clear();
});

const MOCK_BATCH_RESULT: Result = {
  normative: 'BLOCKED — VALIDATED REFERENCE REQUIRED',
  items: [
    { item: 0, label: 'sub-001 / ses-01', status: 'MAPPED', issue: null },
    { item: 1, label: 'sub-002 / ses-01', status: 'MAPPED', issue: null },
    { item: 2, label: 'sub-003 / ses-01', status: 'NUMERIC_ONLY', issue: 'Unverified spatial coordinates' },
    { item: 3, label: 'sub-004 / ses-01', status: 'FAILED', issue: 'Corrupt signal data' },
  ],
};

describe('Sprint 14 Batch QEEG Brain Mapping & Bulk Research Export', () => {
  it('renders QEEG Brain Mapping options in BatchConfigStep and toggles presets', async () => {
    const user = userEvent.setup();
    const onChangeEnable = vi.fn();
    const onChangePreset = vi.fn();
    const onChangeMetric = vi.fn();

    render(
      <BatchConfigStep
        output="D:\\OUTPUT\\BATCH"
        preset="research"
        seconds="2"
        overlap="50"
        labels=""
        design=""
        feature="rms_uv"
        reference=""
        advancedOpen={false}
        busy={false}
        preApprovalBlockers={[]}
        enableQeeg={true}
        onChangeEnableQeeg={onChangeEnable}
        qeegPreset="research"
        onChangeQeegPreset={onChangePreset}
        qeegMetric="absolute_uv2"
        onChangeQeegMetric={onChangeMetric}
        onChangeOutput={() => undefined}
        onBrowseOutput={() => undefined}
        onChangePreset={() => undefined}
        onToggleAdvanced={() => undefined}
        onChangeSeconds={() => undefined}
        onChangeOverlap={() => undefined}
        onChangeLabels={() => undefined}
        onBrowseLabels={() => undefined}
        onChangeDesign={() => undefined}
        onChangeFeature={() => undefined}
        onChangeReference={() => undefined}
        onResolveBlocker={() => undefined}
        onBack={() => undefined}
        onNext={() => undefined}
      />,
    );

    expect(screen.getByText(/QEEG Brain Mapping Integration/i)).toBeInTheDocument();
    const checkbox = screen.getByLabelText(/Generate QEEG Brain Maps for all participants/i);
    expect(checkbox).toBeChecked();

    await user.click(checkbox);
    expect(onChangeEnable).toHaveBeenCalledWith(false);

    const presetSelect = screen.getByLabelText(/Band Preset/i);
    await user.selectOptions(presetSelect, 'limited_gamma');
    expect(onChangePreset).toHaveBeenCalledWith('limited_gamma');
  });

  it('renders View Batch Brain Maps (QEEG) in BatchCompletedPanel and triggers navigation', async () => {
    const user = userEvent.setup();
    const openQeeg = vi.fn();

    const sampleBatch: BatchResult = {
      state: 'COMPLETED',
      path: 'D:\\OUTPUT\\BATCH_01',
      succeeded: 4,
      failed: 0,
      skipped: 0,
      reused: 0,
      elapsed_s: 12.4,
      records: [],
    };

    render(
      <BatchCompletedPanel
        result={sampleBatch}
        linkedLookup={null}
        reviewSources={['D:\\DATA\\EEG']}
        recordFilter="all"
        recordSearch=""
        filteredRecords={[]}
        recordsSectionRef={{ current: null }}
        openQeeg={openQeeg}
        onChangeRecordFilter={() => undefined}
        onChangeRecordSearch={() => undefined}
        onOpenFolder={() => undefined}
      />,
    );

    const qeegBtn = screen.getByRole('button', { name: /View Batch Brain Maps \(QEEG\)/i });
    expect(qeegBtn).toBeInTheDocument();
    await user.click(qeegBtn);
    expect(openQeeg).toHaveBeenCalledWith('D:\\OUTPUT\\BATCH_01');
  });

  it('renders BatchResultsExplorer with counters, filtering, selection, and preview click', async () => {
    const user = userEvent.setup();
    const onSelectPreview = vi.fn();
    const onOpenExport = vi.fn();
    const onToggleSelect = vi.fn();
    const onToggleSelectAll = vi.fn();

    render(
      <BatchResultsExplorer
        result={MOCK_BATCH_RESULT}
        activeItem={0}
        busy={false}
        onSelectPreview={onSelectPreview}
        onOpenExportModal={onOpenExport}
        selectedItems={[0, 1]}
        onToggleSelectItem={onToggleSelect}
        onToggleSelectAll={onToggleSelectAll}
      />,
    );

    // Summary counters
    expect(screen.getByText('4')).toBeInTheDocument(); // total
    expect(screen.getByText('2')).toBeInTheDocument(); // mapped
    expect(screen.getAllByText('1').length).toBeGreaterThanOrEqual(2); // needs review & failed

    // Rows
    expect(screen.getByText('sub-001 / ses-01')).toBeInTheDocument();
    expect(screen.getByText('sub-002 / ses-01')).toBeInTheDocument();
    expect(screen.getByText('sub-003 / ses-01')).toBeInTheDocument();
    expect(screen.getByText('sub-004 / ses-01')).toBeInTheDocument();

    // View Maps button for item 1 (item 0 is active with 'Viewing' label)
    const viewButtons = screen.getAllByRole('button', { name: /View Maps/i });
    expect(viewButtons.length).toBeGreaterThan(0);
    await user.click(viewButtons[0]);
    expect(onSelectPreview).toHaveBeenCalledWith(1);

    // Export button
    const exportSelectedBtn = screen.getByRole('button', { name: /Export Selected \(2\)/i });
    await user.click(exportSelectedBtn);
    expect(onOpenExport).toHaveBeenCalledWith('selected');
  });

  it('renders ExportModal with format checkboxes and triggers bulk export', async () => {
    const user = userEvent.setup();
    const onExport = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <ExportModal
        open={true}
        onClose={onClose}
        runId="batch-qeeg-run-14"
        totalItems={4}
        selectedCount={2}
        defaultScope="selected"
        onExport={onExport}
        busy={false}
      />,
    );

    expect(screen.getByRole('heading', { name: /Bulk Export QEEG Research Deliverables/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/PNG Figures/i)).toBeChecked();
    expect(screen.getByLabelText(/PDF Reports/i)).toBeChecked();
    expect(screen.getByLabelText(/CSV Tables/i)).toBeChecked();
    expect(screen.getByLabelText(/Parquet Tensors/i)).toBeChecked();

    const startBtn = screen.getByRole('button', { name: /Start Bulk Export/i });
    await user.click(startBtn);

    expect(onExport).toHaveBeenCalledWith(
      expect.objectContaining({
        formats: expect.arrayContaining(['png', 'pdf', 'csv', 'parquet']),
        asZip: true,
        scope: 'selected',
        studyName: 'QEEG_Study',
      }),
    );
  });

  it('validates WCAG 2.2 AA accessibility on BatchResultsExplorer and ExportModal', async () => {
    const { container: explorerContainer } = render(
      <BatchResultsExplorer
        result={MOCK_BATCH_RESULT}
        activeItem={0}
        busy={false}
        onSelectPreview={() => undefined}
        onOpenExportModal={() => undefined}
        selectedItems={[0]}
        onToggleSelectItem={() => undefined}
        onToggleSelectAll={() => undefined}
      />,
    );

    const explorerResults = await axe.run(explorerContainer);
    const criticalViolations = explorerResults.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious',
    );
    expect(criticalViolations).toEqual([]);

    const { container: modalContainer } = render(
      <ExportModal
        open={true}
        onClose={() => undefined}
        runId="batch-qeeg-run-14"
        totalItems={4}
        selectedCount={1}
        defaultScope="all"
        onExport={vi.fn()}
        busy={false}
      />,
    );

    const modalResults = await axe.run(modalContainer);
    const modalCriticalViolations = modalResults.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious',
    );
    expect(modalCriticalViolations).toEqual([]);
  });
});
