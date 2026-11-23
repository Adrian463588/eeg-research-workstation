# Montage and source audit

The existing worker reproduced missing head-frame coordinates and rejected standard lookup for labels containing an ear-reference suffix. The examined files each contained 16 scalp-labelled channels and 16 `Add_lead` channels. Confirm site and reference from study evidence before accepting proposed aliases. Former 10–20 temporal labels T3/T4/T5/T6 can be proposed as T7/T8/P7/P8. Unknown leads require their own verified positions before spatial interpolation.

The two examined native alternatives declare 720 one-second records but contain exactly 652 complete records. EDF reported 8,345,600 payload bytes against 9,216,000 declared. BDF reported 12,518,400 against 13,824,000. Neither payload decodes as strict UTF‑8 and neither contains the UTF‑8 replacement-character sequence. MNE's tolerant read yields finite 200 Hz samples but does not resolve the 68-record discrepancy. An incorrect header and missing records are both possible. Strict ingestion therefore fails closed without rewriting bytes.

The supplied CSV has 16 channels and precomputed power plus spatial standardization columns. It has no source hashes or full processing provenance and serves as an example output. No normative reference follows from its spatial Z-scores. [EDF format](https://www.edfplus.info/specs/edf.html) · [BioSemi BDF format](https://www.biosemi.com/faq/file_format.htm)
