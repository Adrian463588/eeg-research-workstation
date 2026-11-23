# Root cause

The desktop probe invokes the Python worker's `probe_recording`. Commit `cdb9a8b` added the strict `edf_layout` decision before the MNE header reader. Earlier ingestion loaded MNE directly, which substitutes the payload's whole-record count when it disagrees with the header. Existing batch and single execution both use `import_recording`. Batch discovery only inventories members, and earlier batch outputs can therefore predate the strict gate.

The selected BDF and its EDF alternative each declare 743 one-second records. Each has exactly 673 whole records, no trailing bytes, 32 signals and 200 samples per signal per record. MNE decodes 134,600 samples per channel. Independently decoded first and last channel samples agree with MNE within 2.27 × 10⁻¹³ µV. The discrepancy establishes a 70-record shortfall against the declared header. It cannot establish whether acquisition stopped early or the exporter recorded an incorrect count.

The supplied RAR has 30 logical recordings and 60 EDF/BDF alternatives. All 60 disagree with their declared count. The selected standalone file has no matching recording name in that archive. See the local audit for exact source paths and checksums. [EDF specification](https://www.edfplus.info/specs/edf.html) and [BioSemi BDF specification](https://www.biosemi.com/faq/file_format.htm).
