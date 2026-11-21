"""Read local, bounded timeline workbooks and discover them alongside EEG sources."""

from __future__ import annotations

import csv
import warnings
from collections import Counter
from contextlib import ExitStack, contextmanager
from importlib.util import find_spec
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import openpyxl
from openpyxl.utils import get_column_letter

from .batch_sources import BatchSources
from .importer import compute_sha256

FORMATS = {".xlsx", ".xls", ".csv", ".tsv"}
_MAX_WORKBOOK = 12 * 1024**2
_MAX_CELLS = 1_000_000


def discover(paths):
    if not isinstance(paths, list) or not 1 <= len(paths) <= 32 or len(set(paths)) != len(paths):
        raise ValueError("Select up to 32 distinct local project sources.")
    projects = []
    for path in paths:
        with ExitStack() as stack:
            source = BatchSources([Path(path)], stack)
            review = source.review()
            workbooks = []
            for item in source.inventory:
                extension = PurePosixPath(item["path"]).suffix.lower()
                if extension in FORMATS:
                    workbooks.append({"source": str(source.paths[0]), "member": item["ref"], "name": item["path"],
                                      "bytes": item["bytes"], "format": extension,
                                      "supported": extension != ".xls" or find_spec("xlrd") is not None})
            projects.append({"source": str(source.paths[0]), "recording_groups": len(review["groups"]),
                             "members": review["member_count"], "workbooks": workbooks,
                             "companion_count": review["ignored"].get("companion", 0),
                             "nested_archives": review["ignored"].get("nested_archive", 0)})
    return {"projects": projects}


@contextmanager
def materialized(reference):
    with ExitStack() as stack:
        source = BatchSources([Path(reference["source"])], stack)
        item = next((item for item in source.inventory if item["ref"] == reference.get("member")), None)
        if not item and reference.get("member") is None and len(source.inventory) == 1 and source.paths[0].is_file():
            item = source.inventory[0]
        if item is None or PurePosixPath(item["path"]).suffix.lower() not in FORMATS or item["bytes"] > _MAX_WORKBOOK:
            raise ValueError("Select a discovered workbook or tabular file no larger than 12 MiB.")
        temporary = Path(stack.enter_context(TemporaryDirectory(prefix="eeg-workbook-")))
        file = source.materialize(item["ref"], temporary)
        digest = compute_sha256(file)
        yield file, digest
        if compute_sha256(file) != digest:
            raise ValueError("Workbook changed while it was being read.")


def present(value):
    return value is not None and (not isinstance(value, str) or bool(value.strip()))


def cell_text(value):
    from datetime import date, time, timedelta

    if isinstance(value, (date, time)):
        return value.isoformat()
    if isinstance(value, timedelta):
        return str(value)
    return "" if value is None else str(value)[:500]


class Workbook:
    def __init__(self, path):
        self.excel = None
        self.cached = None
        self.rows = None
        self.epoch = None
        self.path = path
        suffix = path.suffix.lower()
        if suffix == ".xlsx":
            with ZipFile(path) as archive:
                entries = archive.infolist()
                if len(entries) > 1500 or sum(item.file_size for item in entries) > 64 * 1024**2 or any(
                    item.flag_bits & 1 for item in entries
                ):
                    raise ValueError("Workbook exceeds the safe expanded size or is encrypted.")
            with warnings.catch_warnings():
                warnings.filterwarnings("ignore", message=".*extension is not supported.*", category=UserWarning)
                self.excel = openpyxl.load_workbook(path, keep_links=False, data_only=False)
            self.epoch = self.excel.epoch.isoformat()
        elif suffix == ".xls":
            if find_spec("xlrd") is None:
                raise ValueError("Legacy XLS requires the optional xlrd reader. Save the workbook as XLSX or TSV.")
            import pandas as pd

            with pd.ExcelFile(path, engine="xlrd") as excel:
                self.rows = {name: excel.parse(name, header=None, na_filter=False).values.tolist() for name in excel.sheet_names}
        else:
            with path.open(encoding="utf-8-sig", newline="") as stream:
                reader = csv.reader(stream, delimiter="\t" if suffix == ".tsv" else ",")
                rows = []
                for row in reader:
                    if len(row) > 256 or len(rows) >= 50000:
                        raise ValueError("Timeline exceeds the supported row or column limit.")
                    rows.append([value.strip() for value in row])
                self.rows = {"Table": rows}
        if len(self.names) > 150 or sum(self.size(name)[0] * self.size(name)[1] for name in self.names) > _MAX_CELLS:
            self.close()
            raise ValueError("Workbook exceeds the supported worksheet or cell count.")

    @property
    def names(self):
        return self.excel.sheetnames if self.excel else list(self.rows)

    def close(self):
        if self.excel:
            self.excel.close()
        if self.cached:
            self.cached.close()

    def size(self, name):
        if self.excel:
            sheet = self.excel[name]
            return sheet.max_row, sheet.max_column
        rows = self.rows[name]
        return len(rows), max(map(len, rows), default=0)

    def sheets(self):
        sheets = []
        for name in self.names:
            n_rows, n_columns = self.size(name)
            sheet = self.excel[name] if self.excel else None
            sheets.append({"name": name, "rows": n_rows, "columns": n_columns,
                           "state": sheet.sheet_state if sheet else "visible",
                           "merged": [str(member) for member in sheet.merged_cells.ranges][:100] if sheet else []})
        return sheets

    def cell(self, sheet, row, column, cached_formula=False):
        if self.excel is None:
            entries = self.rows[sheet]
            value = entries[row - 1][column - 1] if row <= len(entries) and column <= len(entries[row - 1]) else None
            return {"value": value, "original": cell_text(value), "type": "text", "format": "", "cached": False}
        entry = self.excel[sheet].cell(row, column)
        formula = entry.data_type == "f"
        value = entry.value
        if formula:
            value = None
            if cached_formula:
                if self.cached is None:
                    with warnings.catch_warnings():
                        warnings.filterwarnings("ignore", message=".*extension is not supported.*", category=UserWarning)
                        self.cached = openpyxl.load_workbook(self.path, data_only=True, keep_links=False)
                cached_entry = self.cached[sheet].cell(row, column)
                value = cached_entry.value if cached_entry.data_type != "e" else None
        if entry.data_type == "e":
            value = None
        return {"value": value, "original": cell_text(entry.value), "type": "formula" if formula else type(entry.value).__name__,
                "format": entry.number_format, "cached": formula and value is not None}

    def inspect(self, name, header_row, show_cache):
        if name not in self.names:
            raise ValueError("Choose a worksheet from the selected workbook.")
        rows, columns = self.size(name)
        if not 1 <= header_row <= rows or columns > 256:
            raise ValueError("Header row or column extent is outside supported limits.")
        headings = []
        for column in range(1, columns + 1):
            header = self.cell(name, header_row, column)
            letter = get_column_letter(column)
            headings.append({"column": letter, "header": cell_text(header["value"])})
        preview = []
        kinds = Counter()
        for row in range(header_row + 1, min(rows + 1, header_row + 41)):
            values = {}
            for column in range(1, columns + 1):
                cell = self.cell(name, row, column, show_cache)
                if cell["original"]:
                    kinds[cell["type"]] += 1
                    values[get_column_letter(column)] = {**cell, "value": cell_text(cell["value"])}
            if values:
                hidden = bool(self.excel and self.excel[name].row_dimensions[row].hidden)
                preview.append({"row": row, "hidden": hidden, "cells": values})
        return {"headings": headings, "preview": preview, "preview_cell_types": dict(kinds)}


@contextmanager
def open_source(request):
    with materialized(request["workbook"]) as (path, digest):
        workbook = Workbook(path)
        try:
            yield workbook, digest
        finally:
            workbook.close()


def inspect_workbook(request):
    with open_source(request) as (book, digest):
        sheet = request.get("sheet")
        result = {"sha256": digest, "epoch": book.epoch, "sheets": book.sheets()}
        if sheet:
            header = int(request.get("header_row", 1))
            details = book.inspect(sheet, header, bool(request.get("use_cached")))
            result.update(details)
            fields = {"condition": "remark", "start": "position (data points)", "duration": "size (data points)",
                      "sample_rate": "fs", "duration_check": "duration (seconds)"}
            matches = {field: [entry["column"] for entry in details["headings"]
                              if entry["header"].strip().casefold() == title] for field, title in fields.items()}
            if all(len(columns) == 1 for columns in matches.values()):
                from openpyxl.utils import column_index_from_string

                remark_col = column_index_from_string(matches["condition"][0])
                remarks = [(row, cell_text(book.cell(sheet, row, remark_col, True)["value"]).strip())
                           for row in range(header + 1, book.size(sheet)[0] + 1)]
                entered = [(row, note) for row, note in remarks if note]
                if entered:
                    result["eeg32_profile"] = {"columns": {field: columns[0] for field, columns in matches.items()},
                                               "last_row": entered[-1][0], "interval_count": len(entered),
                                               "remarks": sorted({note for _, note in entered})}
        return result
