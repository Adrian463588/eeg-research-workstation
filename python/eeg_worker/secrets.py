"""Windows DPAPI-encrypted secret storage for API credentials without plaintext persistence."""

from __future__ import annotations

import base64
import ctypes
import ctypes.wintypes
import json
import os
import sys
from pathlib import Path
from typing import Any

CRYPTPROTECT_UI_FORBIDDEN = 0x1


class _DataBlob(ctypes.Structure):
    _fields_ = [
        ("cbData", ctypes.wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_ubyte)),
    ]


def _ensure_windows_dpapi() -> tuple[Any, Any, Any]:
    if sys.platform != "win32":
        raise RuntimeError("Win32 DPAPI secret storage requires Windows.")
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    return crypt32.CryptProtectData, crypt32.CryptUnprotectData, kernel32.LocalFree


def _dpapi_encrypt(plaintext: bytes) -> bytes:
    protect, _, local_free = _ensure_windows_dpapi()
    raw_buf = (ctypes.c_ubyte * len(plaintext)).from_buffer_copy(plaintext) if plaintext else (ctypes.c_ubyte * 1)()
    in_blob = _DataBlob(len(plaintext), raw_buf)
    out_blob = _DataBlob()
    ok = protect(ctypes.byref(in_blob), "EEGResearchWorkstation", None, None, None, CRYPTPROTECT_UI_FORBIDDEN, ctypes.byref(out_blob))
    if not ok:
        raise RuntimeError(f"CryptProtectData failed with Win32 error {ctypes.GetLastError()}.")
    try:
        return bytes(ctypes.string_at(out_blob.pbData, out_blob.cbData))
    finally:
        local_free(out_blob.pbData)


def _dpapi_decrypt(ciphertext: bytes) -> bytes:
    _, unprotect, local_free = _ensure_windows_dpapi()
    if not ciphertext:
        return b""
    raw_buf = (ctypes.c_ubyte * len(ciphertext)).from_buffer_copy(ciphertext)
    in_blob = _DataBlob(len(ciphertext), raw_buf)
    out_blob = _DataBlob()
    ok = unprotect(ctypes.byref(in_blob), None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, ctypes.byref(out_blob))
    if not ok:
        raise RuntimeError(f"CryptUnprotectData failed with Win32 error {ctypes.GetLastError()}.")
    try:
        return bytes(ctypes.string_at(out_blob.pbData, out_blob.cbData))
    finally:
        local_free(out_blob.pbData)


def resolve_secret_store_path(store_dir: Path | None = None) -> Path:
    base = (
        Path(store_dir)
        if store_dir is not None
        else Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local")) / "EEGResearchWorkstation"
    )
    base.mkdir(parents=True, exist_ok=True)
    return base / "secrets.dpapi.json"


def _read_store(path: Path) -> dict[str, str]:
    if not path.is_file():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except json.JSONDecodeError:
        return {}


def save_secret(name: str, plaintext: str, *, store_dir: Path | None = None) -> dict[str, Any]:
    clean_name = name.strip()
    if not clean_name:
        raise ValueError("Secret name must not be empty.")
    if not plaintext.strip():
        raise ValueError("Secret value must not be empty.")
    path = resolve_secret_store_path(store_dir)
    store = _read_store(path)
    encrypted = _dpapi_encrypt(plaintext.encode("utf-8"))
    store[clean_name] = base64.b64encode(encrypted).decode("ascii")
    path.write_text(json.dumps(store, indent=2), encoding="utf-8")
    return {"name": clean_name, "stored": True, "masked": "••••••••"}


def load_secret(name: str, *, store_dir: Path | None = None) -> str | None:
    path = resolve_secret_store_path(store_dir)
    store = _read_store(path)
    encoded = store.get(name.strip())
    if not encoded:
        return None
    raw = _dpapi_decrypt(base64.b64decode(encoded.encode("ascii")))
    return raw.decode("utf-8")


def has_secret(name: str, *, store_dir: Path | None = None) -> bool:
    path = resolve_secret_store_path(store_dir)
    store = _read_store(path)
    return bool(store.get(name.strip()))


def delete_secret(name: str, *, store_dir: Path | None = None) -> bool:
    path = resolve_secret_store_path(store_dir)
    store = _read_store(path)
    key = name.strip()
    if key not in store:
        return False
    del store[key]
    path.write_text(json.dumps(store, indent=2), encoding="utf-8")
    return True
