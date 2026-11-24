# Test Strategy: Sprint 14 Batch QEEG

## 1. Pytest Test Matrix (`tests/test_sprint14_batch_qeeg.py`)
- `test_batch_qeeg_execution_and_resilience`: Verify multi-item batch execution, partial failure handling, and `outcome.json` generation.
- `test_bulk_export_directory_structure_and_zip`: Verify structured folder tree, manifest SHA-256 verification, and ZIP creation.
- `test_multipage_pdf_generation`: Verify `batch_report.pdf` using `PdfPages`.
- `test_cohort_grand_average_aggregation`: Verify channel-wise aggregation across multiple participants.

## 2. Vitest Test Matrix (`apps/desktop/src/__tests__/batch-qeeg-integration.test.tsx`)
- Step 4 QEEG toggle rendering and parameter configuration.
- Completed batch multi-participant selection and batch execution.
- `BatchResultsExplorer`: summary counters, participant search/filter, and preview opening.
- Bulk export modal interactions.
- axe-core WCAG AA accessibility tests.
