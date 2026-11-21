# Full experiment integration

Use the existing Batch EEG and Research Workbench to review a full acquisition bundle, clean each recording, and publish verified workbook intervals as local research datasets. An experimental phase is distinct from a group, measurement session, participant identity, or independent psychological target.

| ID | Acceptance |
| --- | --- |
| EXP-01 | Inspect local files, folders and archives before processing. Inventory acquisition alternatives, workbook coverage, measured channels, duration and files that fail header validation. |
| EXP-02 | Persist reviewer-assigned participant, study group and session. Pair pre/post only on explicitly reviewed group, participant pseudonym and measurement visits. |
| EXP-03 | Accept EEG32 one-based positions and lengths. Validate the actual rate, duration, bounds and worksheet provenance. Retain original remark and repeated rows. Require explicit evidence and approval of origin and identity. |
| EXP-04 | Reuse one continuous MNE run per recording. Publish continuous QC-retained recordings with phase unassigned, or reviewed interval packages with contained epochs and explicit attrition. Parquet is default; CSV is optional. |
| EXP-05 | Make reviewed phase, group and visit summaries available to existing inference. Report group comparisons on participant changes when specified. Keep a manually entered score and its instrument provenance in the local review journal. |
| EXP-06 | Support two explicitly chosen reviewed experimental phases through participant-disjoint models and ONNX. Apply compatible model bundles to reviewed external epochs, with abstention and no evaluation metrics absent independently verified labels. |

No acquisition, diagnostic decision or implicit label derivation is in scope.
