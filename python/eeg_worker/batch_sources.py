"""Inventory local EEG sources and read selected archive members as bounded streams."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import stat
import unicodedata
from collections import Counter, defaultdict
from contextlib import ExitStack
from pathlib import Path, PurePosixPath, PureWindowsPath
from tempfile import TemporaryDirectory
from uuid import uuid4
from zipfile import ZipFile, ZipInfo

import rarfile

from .importer import compute_sha256, inspect_edf_header_summary

_ARCHIVES = {".zip", ".rar"}
_RECORDINGS = {".edf", ".bdf", ".fif"}
_COMPANIONS = {".eeg", ".vmrk", ".fdt", ".dhf", ".gtr", ".ifo"}
_CASE_FOLDERS = {"eeg32edfcase", "eeg32bdfcase", "eeg32casedata"}
_MAX_MEMBER = 2 * 1024**3
_MAX_TOTAL = 20 * 1024**3


def checked_member(name: str) -> str:
    normalized = name.replace("\\", "/").rstrip("/")
    parts = normalized.split("/")
    if not normalized or len(normalized) > 220 or any(
        part in {"", ".", ".."} or part.endswith((" ", ".")) or PureWindowsPath(part).is_reserved()
        or any(ord(c) < 32 or c in '<>:"|?*' for c in part) for part in parts
    ):
        raise ValueError("Unsafe archive or folder entry name.")
    return normalized


def local_path(path: Path) -> Path:
    if str(path).startswith(("\\\\", "//")):
        raise ValueError("Use a local drive for batch sources and results.")
    return path.expanduser().absolute()


def _linked(path: Path) -> bool:
    info = path.lstat()
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & 0x400)


def _rar_tool() -> None:
    installed = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "WinRAR" / "UnRAR.exe"
    native_tar = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "tar.exe"
    if installed.is_file():
        rarfile.UNRAR_TOOL = str(installed)
    if native_tar.is_file():
        rarfile.BSDTAR_TOOL = str(native_tar)
    rarfile.tool_setup(unar=False, sevenzip=False, sevenzip2=False, force=True)


def signature_of(data) -> str:
    return hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


class BatchSources:
    def __init__(self, sources: list[Path], stack: ExitStack):
        paths = [local_path(Path(path)) for path in sources]
        if not paths or len(paths) > 500 or len(set(paths)) != len(paths):
            raise ValueError("Select up to 500 distinct local files, folders or archives.")
        self.paths = paths
        self.members = {}
        self.archives = {}
        self.inventory = []
        identities = []
        total = 0
        for i, path in enumerate(paths):
            if not path.exists() or _linked(path):
                raise ValueError("A selected source is unavailable or a symbolic link/reparse point.")
            seen = set()
            if path.is_dir():
                entries = self._directory(path)
            elif path.suffix.lower() in _ARCHIVES:
                archive = stack.enter_context(ZipFile(path) if path.suffix.lower() == ".zip"
                                              else rarfile.RarFile(path, errors="strict"))
                self.archives[i] = archive
                if isinstance(archive, rarfile.RarFile) and (archive.needs_password() or len(archive.volumelist()) != 1):
                    raise ValueError("Encrypted and multi-volume RAR archives are unsupported.")
                entries = self._archive(archive)
            else:
                entries = [(path.name, path.stat().st_size, path.stat().st_mtime_ns, path)]

            for name, size, stamp, member in entries:
                name = checked_member(name)
                comparison = unicodedata.normalize("NFC", name).casefold()
                if comparison in seen:
                    raise ValueError("Case-insensitive source filename collision.")
                seen.add(comparison)
                total += size
                if len(self.inventory) >= 5000 or size > _MAX_MEMBER or total > _MAX_TOTAL:
                    raise ValueError("Source exceeds the member count or expanded byte limit.")
                key = f"{i}:{name}"
                self.members[key] = (i, member, size)
                ext = PurePosixPath(name).suffix.lower()
                kind = ("recording" if ext in _RECORDINGS else "companion" if ext in _COMPANIONS
                        else "nested_archive" if ext in _ARCHIVES else "unsupported")
                self.inventory.append({"ref": key, "path": name, "bytes": size, "kind": kind})
                identities.append((key, size, stamp))
            if i in self.archives:
                identities.append((str(path), compute_sha256(path)))

        self.inventory.sort(key=lambda entry: entry["ref"].casefold())
        self.signature = signature_of([list(map(str, paths)), sorted(identities)])
        self.total_bytes = total

    @staticmethod
    def _directory(root):
        for current, dirs, files in os.walk(root, followlinks=False):
            here = Path(current)
            if any(_linked(here / name) for name in [*dirs, *files]):
                raise ValueError("Folder contains a symbolic link or reparse point.")
            for name in files:
                file = here / name
                info = file.stat()
                if not stat.S_ISREG(info.st_mode):
                    raise ValueError("Folder contains a non-regular file.")
                yield file.relative_to(root).as_posix(), info.st_size, info.st_mtime_ns, file

    @staticmethod
    def _archive(archive):
        names = set()
        for index, info in enumerate(archive.infolist()):
            if index >= 5000:
                raise ValueError("Archive exceeds the member count limit.")
            name = checked_member(info.orig_filename if isinstance(info, ZipInfo) else info.filename)
            key = unicodedata.normalize("NFC", name).casefold()
            if key in names:
                raise ValueError("Case-insensitive archive filename collision.")
            names.add(key)
            if isinstance(archive, ZipFile):
                mode = stat.S_IFMT(info.external_attr >> 16)
                linked = mode not in {0, stat.S_IFREG, stat.S_IFDIR} or bool(info.external_attr & 0x400)
                encrypted = bool(info.flag_bits & 1)
            else:
                linked = info.is_symlink() or bool(info.file_redir)
                encrypted = info.needs_password()
            if linked or encrypted:
                raise ValueError("Unsafe archive member type or encryption.")
            if info.is_dir():
                continue
            if info.file_size > 1000 * max(1, info.compress_size) and info.file_size > 1024**2:
                raise ValueError("Archive exceeds the permitted compression ratio.")
            yield name, info.file_size, info.CRC, info

    def review(self) -> dict:
        groups = defaultdict(list)
        individuals = not self.archives and all(path.is_file() for path in self.paths)
        for entry in self.inventory:
            if entry["kind"] != "recording":
                continue
            path = PurePosixPath(entry["path"])
            parent = path.parent
            if parent.name.casefold() in _CASE_FOLDERS:
                parent = parent.parent
            folder = str(parent) if not individuals else path.stem.casefold()
            source_index = 0 if individuals else int(entry["ref"].split(":", 1)[0])
            groups[(source_index, folder, path.stem.casefold())].append(entry)
        mapping = {}
        reviewed = []
        for index, ((source_index, folder, stem), options) in enumerate(sorted(groups.items()), 1):
            participant = mapping.setdefault((source_index, folder), f"sub-{len(mapping) + 1:04d}")
            annotated = []
            for entry in options:
                item = dict(entry)
                member = self.members[entry["ref"]][1]
                if isinstance(member, Path) and member.suffix.lower() in {".edf", ".bdf"}:
                    summary = inspect_edf_header_summary(member)
                    item["integrity_status"] = summary["integrity_status"]
                    item["declared_duration_s"] = summary.get("declared_duration_s")
                    item["available_duration_s"] = summary.get("available_duration_s")
                    if summary.get("reason"):
                        item["integrity_reason"] = summary["reason"]
                annotated.append(item)
            reviewed.append({"id": f"rec-{index:04d}", "folder": folder, "stem": stem,
                             "source_name": self.paths[source_index].name if len(self.paths) > 1 and not individuals else None,
                             "participant": participant, "alternatives": annotated,
                             "selected": annotated[0]["ref"] if len(annotated) == 1 else None})
        return {"sources": list(map(str, self.paths)), "signature": self.signature, "groups": reviewed,
                "member_count": len(self.inventory), "expanded_bytes": self.total_bytes,
                "ignored": dict(Counter(item["kind"] for item in self.inventory if item["kind"] != "recording"))}

    def materialize(self, ref: str, destination: Path) -> Path:
        index, entry, size = self.members[ref]
        if isinstance(entry, Path):
            if _linked(entry) or entry.stat().st_size != size:
                raise ValueError("The source changed since preflight.")
            return entry
        name = checked_member(entry.filename)
        target = (destination / f"archive-{index}").joinpath(*name.split("/"))
        if target.is_file():
            return target
        target.parent.mkdir(parents=True, exist_ok=True)
        archive = self.archives[index]
        if isinstance(archive, rarfile.RarFile):
            _rar_tool()
        remaining = size
        with archive.open(entry) as reader, target.open("xb") as writer:
            while chunk := reader.read(1024**2):
                remaining -= len(chunk)
                if remaining < 0:
                    raise ValueError("Archive member exceeded its declared size.")
                writer.write(chunk)
        if remaining:
            raise ValueError("Archive member ended before its declared size.")
        return target

def scan_batch(sources: list[Path]) -> dict:
    with ExitStack() as stack:
        return BatchSources(sources, stack).review()


def stage_recording_archive(path: Path, destination: Path) -> dict:
    path = local_path(path)
    if path.suffix.lower() not in _ARCHIVES:
        raise ValueError("Select a local ZIP or RAR archive.")
    destination = local_path(destination)
    with ExitStack() as stack:
        source = BatchSources([path], stack)
        members = [entry for entry in source.inventory if entry["kind"] == "recording"]
        if not members:
            raise ValueError("The archive contains no supported EEG recordings.")
        destination.mkdir(parents=True, exist_ok=True)
        if shutil.disk_usage(destination).free < sum(entry["bytes"] for entry in members):
            raise ValueError("Insufficient disk space to stage these recordings. Use Batch EEG to select fewer files.")
        target = destination / ("archive-" + uuid4().hex[:12])
        digest = compute_sha256(path)
        with TemporaryDirectory(prefix=".staging-", dir=destination) as tmp:
            stage = Path(tmp)
            files = []
            for entry in members:
                file = source.materialize(entry["ref"], stage)
                files.append({"relative_entry": entry["path"], "path": str(target.joinpath(*entry["path"].split("/"))),
                              "format": file.suffix.lower()[1:], "size_bytes": entry["bytes"],
                              "sha256": compute_sha256(file)})
            if compute_sha256(path) != digest:
                raise ValueError("Archive changed while recordings were being staged.")
            (stage / "archive-0").rename(target)
    return {"archive_sha256": digest, "extracted_files": files}
