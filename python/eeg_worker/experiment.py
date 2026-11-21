"""Measured full-study inventory using the existing local batch source reader."""

from collections import Counter
from contextlib import ExitStack
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory

import mne

from .batch_sources import BatchSources
from .importer import _load_native_raw
from .timeline import acquisition_tokens
from .timeline_workbook import Workbook, present


def overview(paths, progress=None):
    with ExitStack() as stack:
        source = BatchSources(paths, stack)
        review = source.review()
        groups = review["groups"]
        books = [item for item in source.inventory if PurePosixPath(item["path"]).suffix.lower() == ".xlsx"]
        total = len(groups) + len(books)
        folder_counts = Counter(group["folder"].split("/")[0] for group in groups)
        stems = Counter(group["stem"].casefold() for group in groups)
        recordings, workbooks = [], []
        for index, group in enumerate(groups):
            if progress:
                progress({"stage": "overview", "completed": index, "total": max(1, total),
                          "message": f"Reading recording headers {index + 1}/{len(groups)}"})
            item = next((a for a in group["alternatives"] if a["path"].lower().endswith(".bdf")), group["alternatives"][0])
            row = {"recording_id": group["id"], "verified": False, "format": PurePosixPath(item["path"]).suffix.lower()}
            try:
                with TemporaryDirectory(prefix="eeg-study-header-") as tmp:
                    path = source.materialize(item["ref"], Path(tmp))
                    raw = _load_native_raw(path, row["format"], preload=False)
                    try:
                        rate = float(raw.info["sfreq"])
                        channels = [raw.ch_names[i] for i in mne.pick_types(raw.info, eeg=True, exclude=[])]
                        if not channels or rate <= 0 or raw.n_times <= 0:
                            raise ValueError("No valid EEG channel or sample grid.")
                        row.update(verified=True, sfreq_hz=rate, samples=int(raw.n_times),
                                   duration_s=raw.n_times / rate, channels=channels)
                    finally:
                        raw.close()
            except (ValueError, OSError, RuntimeError, KeyError) as error:
                row["reason"] = str(error)[:250]
            recordings.append(row)
        for index, item in enumerate(books):
            if progress:
                progress({"stage": "overview", "completed": len(groups) + index, "total": max(1, total),
                          "message": f"Inspecting workbook {index + 1}/{len(books)}"})
            row = {"name": item["path"], "worksheets": 0, "unique_candidates": 0, "ambiguous": 0,
                   "unmatched": 0, "interval_rows": 0, "phases": []}
            try:
                if item["bytes"] > 12 * 1024**2:
                    raise ValueError("Workbook exceeds 12 MiB.")
                with TemporaryDirectory(prefix="eeg-study-sheet-") as tmp:
                    book = Workbook(source.materialize(item["ref"], Path(tmp)))
                    try:
                        row["worksheets"] = len(book.names)
                        phases = set()
                        for sheet in book.names:
                            candidates = sum(stems[token] for token in acquisition_tokens(sheet))
                            row["unique_candidates" if candidates == 1 else "ambiguous" if candidates > 1 else "unmatched"] += 1
                            rows, columns = book.size(sheet)
                            remark = next((i for i in range(1, columns + 1)
                                           if str(book.cell(sheet, 1, i)["value"]).strip().casefold() == "remark"), None)
                            if remark:
                                for i in range(2, rows + 1):
                                    value = book.cell(sheet, i, remark)["value"]
                                    if present(value):
                                        row["interval_rows"] += 1
                                        phases.add(str(value).strip()[:80])
                        row["phases"] = sorted(phases)[:50]
                    finally:
                        book.close()
            except (ValueError, OSError, RuntimeError, KeyError) as error:
                row["reason"] = str(error)[:250]
            workbooks.append(row)
        if progress:
            progress({"stage": "overview", "completed": total, "total": max(1, total), "message": "Research overview ready"})
    valid = [row for row in recordings if row["verified"]]
    return {"signature": review["signature"], "recordings": recordings, "workbooks": workbooks,
            "source_folders": dict(folder_counts), "validated_recordings": len(valid),
            "channels": sorted({channel for row in valid for channel in row["channels"]}),
            "duration_s": sum(row["duration_s"] for row in valid), "reviewed_pair_count": None}
