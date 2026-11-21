# Full system verification

Use the user-designated EEG folder as the real source of truth. Corroborate the distributed ZIP and RAR with immutable checksums. Treat the completion report as historical evidence to be independently validated.

| ID | Requirement and exit condition |
| --- | --- |
| FS-A | Independently validate EDF/BDF import, measured viewer, QC, preprocessing, features and cleaned derivative export. Invalid inputs leave no successful record. |
| FS-B | Validate multiple files, folder, mixed ZIP/RAR, workbook discovery, alternate exports and deduplication. Preserve all source bytes. |
| FS-C | Validate reviewed participant and worksheet joins, clock/elapsed/sample conversion, observed F evidence and alignment gates. Correlate verified segments or report REVIEW_REQUIRED. |
| FS-D | Recompute channel EDA, Pearson/Spearman, feature and inferential results against independent numerical references. Preserve participant-level aggregation and explicit non-estimability. |
| FS-E | Export real unlabeled feature/epoch datasets when study labels are absent. Reject supervised training from unverified or leaking inputs. Verify SVM, RF and EEGNet and held-out metrics with verified synthetic labels, then ONNX/ABSTAIN. |
| FS-F | Verify exact recovery, cancellation, unsafe input rejection, privacy and local evidence. Compare the active GUI against tracked actions and verified behavior. |
| FS-R | Build and inspect Windows installer and portable bundles. Distinguish a relocated offline runtime check from fresh offline OS installation. |
