"""Ollama Local & Opt-in Cloud runtime inspection, lifecycle, and privacy-guarded inference."""

from __future__ import annotations

import ctypes
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import Any

from .secrets import has_secret, load_secret

DEFAULT_LOCAL_OLLAMA_URL = "http://127.0.0.1:11434"
DEFAULT_CLOUD_OLLAMA_URL = "https://ollama.com"
OFFICIAL_OLLAMA_WINDOWS_URL = "https://ollama.com/download/windows"

_PATH_KEYS = {
    "file_path",
    "raw_copy_path",
    "epochs_fif_path",
    "epochs_npy_path",
    "parquet_path",
    "manifest_path",
    "onnx_path",
    "bundle_dir",
    "workspace_path",
    "username",
    "consent_ref",
}
_WIN_PATH_RE = re.compile(r"[A-Za-z]:\\[^\s\"']+|\\\\[^\s\"']+|/Users/[^\s\"']+|/home/[^\s\"']+")

RECOMMENDED_LOCAL_MODELS = [
    {"name": "qwen2.5:3b", "size_gb": 1.9, "min_vram_mib": 2800, "reason": "Strong JSON/numeric grounding; fits RTX 2060 6GB VRAM cleanly"},
    {"name": "qwen3:4b", "size_gb": 2.5, "min_vram_mib": 3600, "reason": "Higher scientific reasoning accuracy within 6GB quantized VRAM budget"},
    {"name": "gemma3:1b", "size_gb": 0.82, "min_vram_mib": 1500, "reason": "Ultra-fast local baseline (~815 MB) with minimal latency"},
    {"name": "phi4-mini", "size_gb": 2.5, "min_vram_mib": 3600, "reason": "Compact analytical model suited for quantized 6GB local GPUs"},
]


class ApprovalRequiredError(PermissionError):
    """Raised when an operation modifies runtime/installer state or sends Cloud traffic without explicit consent."""


class OllamaRuntimeError(RuntimeError):
    """Structured error separating Local vs Cloud failures with zero silent fallback."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class _MemoryStatusEx(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("sullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


def detect_local_hardware() -> dict[str, Any]:
    gpu_name: str | None = None
    vram_mib = 0
    if shutil.which("nvidia-smi"):
        try:
            proc = subprocess.run(
                ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
                capture_output=True,
                text=True,
                timeout=3,
                check=False,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                parts = [p.strip() for p in proc.stdout.strip().splitlines()[0].split(",")]
                if len(parts) >= 2:
                    gpu_name = parts[0]
                    vram_mib = int(float(parts[1]))
        except (OSError, ValueError, subprocess.SubprocessError):
            pass

    ram_gb = 0.0
    try:
        mem = _MemoryStatusEx()
        mem.dwLength = ctypes.sizeof(_MemoryStatusEx)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(mem)):
            ram_gb = round(float(mem.ullTotalPhys) / (1024**3), 1)
    except Exception:
        pass
    return {"gpu_name": gpu_name, "vram_mib": vram_mib, "ram_gb": ram_gb}


def find_ollama_executable() -> Path | None:
    which_hit = shutil.which("ollama")
    if which_hit:
        return Path(which_hit)
    local_app = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    candidates = [
        local_app / "Programs" / "Ollama" / "ollama.exe",
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Ollama" / "ollama.exe",
    ]
    for cand in candidates:
        if cand.is_file():
            return cand
    return None


def is_cloud_model_entry(tag_entry: dict[str, Any], show_info: dict[str, Any] | None = None) -> bool:
    name = str(tag_entry.get("name") or tag_entry.get("model") or "").strip().lower()
    if ":cloud" in name or name.endswith("-cloud"):
        return True
    if tag_entry.get("remote_host") or tag_entry.get("remote_model"):
        return True
    return bool(show_info and (show_info.get("remote_host") or show_info.get("remote_model")))


def classify_ollama_model(
    tag_entry: dict[str, Any],
    *,
    vram_mib: int = 0,
    show_info: dict[str, Any] | None = None,
) -> dict[str, Any]:
    name = str(tag_entry.get("name") or tag_entry.get("model") or "").strip()
    size_bytes = int(tag_entry.get("size") or 0)
    size_gb = round(size_bytes / 1e9, 2) if size_bytes > 0 else 0.0
    details = tag_entry.get("details") if isinstance(tag_entry.get("details"), dict) else {}

    if is_cloud_model_entry(tag_entry, show_info=show_info):
        return {
            "name": name,
            "runtime": "cloud",
            "size_bytes": size_bytes,
            "size_gb": size_gb,
            "vram_fit": "cloud_hosted",
            "remote_host": tag_entry.get("remote_host") or (show_info or {}).get("remote_host") or DEFAULT_CLOUD_OLLAMA_URL,
            "parameter_size": details.get("parameter_size"),
            "quantization": details.get("quantization_level"),
        }

    if vram_mib <= 0:
        fit = "cpu_ram_only"
    elif (size_bytes / (1024**2)) <= vram_mib * 0.88:
        fit = "fits_vram"
    else:
        fit = "exceeds_vram_ram_spill"

    return {
        "name": name,
        "runtime": "local",
        "size_bytes": size_bytes,
        "size_gb": size_gb,
        "vram_fit": fit,
        "remote_host": None,
        "digest": tag_entry.get("digest"),
        "parameter_size": details.get("parameter_size"),
        "quantization": details.get("quantization_level"),
    }


def _http_get_json(url: str, *, headers: dict[str, str] | None = None, timeout: float = 2.5) -> Any:
    req = urllib.request.Request(url, headers=headers or {}, method="GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _http_post_json(url: str, payload: dict[str, Any], *, headers: dict[str, str] | None = None, timeout: float = 2.5) -> Any:
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/json", **(headers or {})},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def show_ollama_model(model: str, *, base_url: str = DEFAULT_LOCAL_OLLAMA_URL, timeout: float = 2.5) -> dict[str, Any] | None:
    """Query local Ollama POST /api/show for model capabilities, parameters, context length & remote metadata."""
    clean = str(model or "").strip()
    if not clean:
        return None
    url = _validate_local_loopback_url(base_url)
    try:
        raw = _http_post_json(f"{url}/api/show", {"model": clean}, timeout=timeout)
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
        return None
    details = raw.get("details") or {}
    model_info = raw.get("model_info") or {}
    ctx_len = None
    for key, val in model_info.items():
        if str(key).endswith("context_length") and isinstance(val, (int, float)):
            ctx_len = int(val)
            break
    caps = raw.get("capabilities")
    return {
        "model": clean,
        "family": details.get("family"),
        "parameter_size": details.get("parameter_size"),
        "quantization": details.get("quantization_level"),
        "context_length": ctx_len,
        "capabilities": [str(c) for c in caps] if isinstance(caps, list) else [],
        "remote_host": raw.get("remote_host"),
        "remote_model": raw.get("remote_model"),
    }


def _validate_local_loopback_url(base_url: str) -> str:
    parsed = urllib.parse.urlparse(base_url)
    if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "localhost"}:
        raise OllamaRuntimeError("INVALID_LOCAL_ENDPOINT", f"Local Ollama must target loopback URL, got '{base_url}'.")
    return base_url.rstrip("/")


def inventory_ollama_models(
    *,
    tags_response: dict[str, Any] | None,
    running_response: dict[str, Any] | None = None,
    version_str: str | None = None,
    hardware: dict[str, Any] | None = None,
    installed: bool = True,
    store_dir: Path | None = None,
) -> dict[str, Any]:
    hw = hardware or detect_local_hardware()
    vram_mib = int(hw.get("vram_mib") or 0)
    raw_models = list((tags_response or {}).get("models") or [])
    local_models: list[dict[str, Any]] = []
    cloud_models: list[dict[str, Any]] = []
    for entry in raw_models:
        classified = classify_ollama_model(entry, vram_mib=vram_mib)
        if classified["runtime"] == "cloud":
            cloud_models.append(classified)
        else:
            local_models.append(classified)

    installed_names = {m["name"] for m in local_models}
    recommended = [
        rec
        for rec in RECOMMENDED_LOCAL_MODELS
        if rec["name"] not in installed_names and (vram_mib <= 0 or rec["min_vram_mib"] <= vram_mib)
    ]
    running_names = [
        str(m.get("name") or m.get("model") or "")
        for m in ((running_response or {}).get("models") or [])
        if str(m.get("name") or m.get("model") or "")
    ]

    status = "running" if version_str else ("stopped" if installed else "not_installed")
    return {
        "status": status,
        "installed": installed,
        "version": version_str,
        "hardware": hw,
        "local_models": local_models,
        "cloud_models": cloud_models,
        "running_models": running_names,
        "recommended_local": recommended,
        "cloud_key_configured": has_secret("ollama_cloud_api_key", store_dir=store_dir),
    }


def probe_ollama_runtime(base_url: str = DEFAULT_LOCAL_OLLAMA_URL, *, store_dir: Path | None = None) -> dict[str, Any]:
    url = _validate_local_loopback_url(base_url)
    exe = find_ollama_executable()
    hw = detect_local_hardware()
    try:
        ver = _http_get_json(f"{url}/api/version", timeout=2.0)
        version_str = str(ver.get("version") or "unknown")
        tags = _http_get_json(f"{url}/api/tags", timeout=3.0)
        running = _http_get_json(f"{url}/api/ps", timeout=2.0)
        inv = inventory_ollama_models(
            tags_response=tags,
            running_response=running,
            version_str=version_str,
            hardware=hw,
            installed=True,
            store_dir=store_dir,
        )
        # Inspect preferred local model(s) via /api/show without delaying startup
        inspected = 0
        for entry in inv["local_models"]:
            if inspected >= 2:
                break
            if "gemma4" in entry["name"].lower() or inspected == 0:
                meta = show_ollama_model(entry["name"], base_url=url, timeout=1.5)
                if meta:
                    entry["capabilities"] = meta["capabilities"]
                    entry["context_length"] = meta["context_length"]
                    entry["family"] = meta["family"]
                    entry["show_verified"] = True
                    inspected += 1
        return inv
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
        return inventory_ollama_models(
            tags_response=None,
            running_response=None,
            version_str=None,
            hardware=hw,
            installed=exe is not None,
            store_dir=store_dir,
        )


def start_ollama_daemon(*, approved: bool = False, base_url: str = DEFAULT_LOCAL_OLLAMA_URL) -> dict[str, Any]:
    if not approved:
        raise ApprovalRequiredError("Starting local Ollama runtime requires explicit user approval.")
    url = _validate_local_loopback_url(base_url)
    exe = find_ollama_executable()
    if exe is None:
        raise OllamaRuntimeError("LOCAL_NOT_INSTALLED", "Ollama executable was not found on this machine.")
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)
    subprocess.Popen([str(exe), "serve"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=creationflags)
    for _ in range(16):
        try:
            ver = _http_get_json(f"{url}/api/version", timeout=1.0)
            if ver.get("version"):
                return {"started": True, "version": str(ver["version"])}
        except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
            time.sleep(0.5)
    raise OllamaRuntimeError("LOCAL_START_TIMEOUT", "Ollama daemon did not become reachable on 127.0.0.1:11434 within 8s.")


def _default_authenticode_verify(installer_path: Path) -> dict[str, Any]:
    script = (
        "$sig = Get-AuthenticodeSignature -LiteralPath $env:EEG_INSTALLER_PATH; "
        "[pscustomobject]@{ valid = ($sig.Status -eq 'Valid'); status = [string]$sig.Status; "
        "subject = [string]$sig.SignerCertificate.Subject } | ConvertTo-Json -Compress"
    )
    env = {**os.environ, "EEG_INSTALLER_PATH": str(installer_path)}
    proc = subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True, env=env, timeout=20, check=False)
    if proc.returncode != 0 or not proc.stdout.strip():
        return {"valid": False, "status": "VerificationCommandFailed"}
    try:
        return json.loads(proc.stdout.strip())
    except json.JSONDecodeError:
        return {"valid": False, "status": "MalformedSignatureOutput"}


def install_ollama_official(
    *,
    approved: bool = False,
    download_dir: Path | None = None,
    downloader: Callable[[str, Path], None] | None = None,
    signature_verifier: Callable[[Path], dict[str, Any]] | None = None,
    launcher: Callable[[Path], Any] | None = None,
) -> dict[str, Any]:
    if not approved:
        raise ApprovalRequiredError("Downloading or running the official Ollama installer requires explicit approval.")
    out_dir = Path(download_dir) if download_dir else Path(tempfile.mkdtemp(prefix="eeg_ollama_dl_"))
    out_dir.mkdir(parents=True, exist_ok=True)
    installer = out_dir / "OllamaSetup.exe"

    if downloader is not None:
        downloader(OFFICIAL_OLLAMA_WINDOWS_URL, installer)
    else:
        req = urllib.request.Request(OFFICIAL_OLLAMA_WINDOWS_URL, method="GET")
        with urllib.request.urlopen(req, timeout=120) as resp:
            installer.write_bytes(resp.read())

    verifier = signature_verifier or _default_authenticode_verify
    sig = verifier(installer)
    if not sig.get("valid"):
        if installer.exists():
            installer.unlink()
        raise OllamaRuntimeError(
            "INSTALLER_VERIFICATION_FAILED",
            f"Official Ollama installer digital signature invalid ({sig.get('status', 'Unknown')}).",
        )

    if launcher is not None:
        launcher(installer)
    else:
        subprocess.Popen([str(installer)])
    return {
        "downloaded": True,
        "launched": True,
        "source_url": OFFICIAL_OLLAMA_WINDOWS_URL,
        "signature": sig,
        "installer_path": str(installer),
    }


def pull_ollama_model(
    model: str,
    *,
    approved: bool = False,
    base_url: str = DEFAULT_LOCAL_OLLAMA_URL,
    progress_cb: Callable[[dict[str, Any]], None] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> dict[str, Any]:
    if not approved:
        raise ApprovalRequiredError("Downloading an Ollama model requires explicit user approval.")
    clean_model = model.strip()
    if not clean_model or is_cloud_model_entry({"name": clean_model}):
        raise ValueError(f"Cannot locally pull cloud-hosted or empty model identifier '{model}'.")
    url = _validate_local_loopback_url(base_url)
    payload = json.dumps({"model": clean_model, "stream": True}).encode("utf-8")
    req = urllib.request.Request(
        f"{url}/api/pull",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    last_status = "starting"
    try:
        with urllib.request.urlopen(req, timeout=300) as resp:
            for raw_line in resp:
                if cancel_check and cancel_check():
                    return {"pulled": False, "canceled": True, "model": clean_model}
                line = raw_line.decode("utf-8", errors="ignore").strip()
                if not line:
                    continue
                obj = json.loads(line)
                if obj.get("error"):
                    raise OllamaRuntimeError("PULL_FAILED", str(obj["error"]))
                last_status = str(obj.get("status") or last_status)
                total = int(obj.get("total") or 0)
                completed = int(obj.get("completed") or 0)
                pct = round((completed / total) * 100.0, 1) if total > 0 else None
                if progress_cb is not None:
                    progress_cb({"status": last_status, "completed": completed, "total": total, "pct": pct})
    except urllib.error.URLError as exc:
        raise OllamaRuntimeError("LOCAL_RUNTIME_UNAVAILABLE", f"Failed to reach local Ollama: {exc}") from exc
    return {"pulled": True, "canceled": False, "model": clean_model, "status": last_status}


def redact_context_for_cloud(payload: Any) -> Any:
    """Recursively strip filesystem paths and local user identifiers before Cloud transmission."""
    if isinstance(payload, dict):
        sanitized: dict[str, Any] = {}
        for k, v in payload.items():
            if str(k) in _PATH_KEYS:
                sanitized[str(k)] = "[REDACTED_LOCAL_PATH]"
            else:
                sanitized[str(k)] = redact_context_for_cloud(v)
        return sanitized
    if isinstance(payload, list):
        return [redact_context_for_cloud(item) for item in payload]
    if isinstance(payload, str):
        return _WIN_PATH_RE.sub("[REDACTED_PATH]", payload)
    return payload


def _default_http_post_json(url: str, body: dict[str, Any], headers: dict[str, str]) -> dict[str, Any]:
    data = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json", **headers}, method="POST")
    with urllib.request.urlopen(req, timeout=240) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _validate_chat_response(resp: Any) -> str:
    if not isinstance(resp, dict):
        raise OllamaRuntimeError("INVALID_RESPONSE_SCHEMA", "Expected JSON object response from Ollama API.")
    msg = resp.get("message")
    if not isinstance(msg, dict) or not isinstance(msg.get("content"), str) or not msg["content"].strip():
        raise OllamaRuntimeError("INVALID_RESPONSE_SCHEMA", "Ollama response missing non-empty message.content.")
    return msg["content"]


def get_model_digest(model: str, base_url: str = DEFAULT_LOCAL_OLLAMA_URL) -> str | None:
    """Resolve pinned Ollama model digest via /api/tags without triggering pulls."""
    try:
        url = _validate_local_loopback_url(base_url)
        tags = _http_get_json(f"{url}/api/tags", timeout=2.0)
        for entry in (tags or {}).get("models") or []:
            if str(entry.get("name") or entry.get("model") or "").strip() == model.strip():
                return str(entry.get("digest") or "") or None
    except Exception:
        return None
    return None


def chat_with_ollama(
    *,
    mode: str,
    model: str,
    messages: list[dict[str, Any]],
    consent_approved: bool = False,
    api_key: str | None = None,
    base_url: str | None = None,
    format_schema: dict[str, Any] | None = None,
    think: bool | None = None,
    num_ctx: int = 4096,
    num_predict: int | None = None,
    on_token: Callable[[str], None] | None = None,
    cancel_check: Callable[[], bool] | None = None,
    http_post_json: Callable[[str, dict[str, Any], dict[str, str]], dict[str, Any]] | None = None,
    store_dir: Path | None = None,
) -> dict[str, Any]:
    clean_model = model.strip()
    if not clean_model:
        raise ValueError("Model name must be specified.")
    if mode not in {"local", "cloud"}:
        raise ValueError(f"Unsupported execution mode '{mode}'.")

    is_cloud_tag = is_cloud_model_entry({"name": clean_model})
    headers: dict[str, str] = {}

    if mode == "local":
        if is_cloud_tag:
            raise OllamaRuntimeError(
                "LOCAL_MODEL_MISMATCH",
                f"Model '{clean_model}' is a Cloud-hosted tag and cannot run in Local mode.",
            )
        endpoint = _validate_local_loopback_url(base_url or DEFAULT_LOCAL_OLLAMA_URL) + "/api/chat"
    else:
        if not consent_approved:
            raise ApprovalRequiredError("Cloud execution requires explicit user consent and context disclosure approval.")
        resolved_key = api_key or load_secret("ollama_cloud_api_key", store_dir=store_dir)
        if not resolved_key:
            raise OllamaRuntimeError(
                "CLOUD_KEY_MISSING",
                "Ollama Cloud API key is not configured in Windows DPAPI storage.",
            )
        headers["Authorization"] = f"Bearer {resolved_key}"
        endpoint = (base_url or DEFAULT_CLOUD_OLLAMA_URL).rstrip("/") + "/api/chat"

    opts: dict[str, Any] = {"temperature": 0.1, "num_ctx": int(num_ctx)}
    if num_predict is not None:
        opts["num_predict"] = int(num_predict)

    body: dict[str, Any] = {
        "model": clean_model,
        "messages": messages,
        "stream": bool(on_token is not None and http_post_json is None),
        "options": opts,
    }
    if format_schema is not None and mode == "local":
        body["format"] = format_schema
    if think is not None:
        body["think"] = bool(think)
    if mode == "local":
        body["keep_alive"] = "10m"
    if http_post_json is not None or on_token is None:
        poster = http_post_json or _default_http_post_json
        try:
            resp = poster(endpoint, body, headers)
        except OllamaRuntimeError:
            raise
        except urllib.error.HTTPError as exc:
            if mode == "cloud":
                if exc.code in {401, 403}:
                    raise OllamaRuntimeError("CLOUD_AUTH_FAILED", f"Cloud authentication rejected (HTTP {exc.code}).") from exc
                if exc.code == 429:
                    raise OllamaRuntimeError("CLOUD_RATE_LIMITED", "Cloud rate limit exceeded (HTTP 429).") from exc
                raise OllamaRuntimeError("CLOUD_OFFLINE", f"Cloud API error (HTTP {exc.code}).") from exc
            raise OllamaRuntimeError("LOCAL_RUNTIME_UNAVAILABLE", f"Local Ollama HTTP error {exc.code}.") from exc
        except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
            if mode == "cloud":
                raise OllamaRuntimeError("CLOUD_OFFLINE", f"Cloud endpoint unreachable: {exc}") from exc
            raise OllamaRuntimeError("LOCAL_RUNTIME_UNAVAILABLE", f"Local Ollama unreachable: {exc}") from exc

        content = _validate_chat_response(resp)
        return {"content": content, "model": clean_model, "mode": mode, "raw": resp}

    # Streaming HTTP NDJSON path
    req = urllib.request.Request(
        endpoint,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", **headers},
        method="POST",
    )
    chunks: list[str] = []
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            for raw_line in resp:
                if cancel_check and cancel_check():
                    return {"content": "".join(chunks), "model": clean_model, "mode": mode, "canceled": True}
                line = raw_line.decode("utf-8", errors="ignore").strip()
                if not line:
                    continue
                obj = json.loads(line)
                if obj.get("error"):
                    code = "CLOUD_OFFLINE" if mode == "cloud" else "LOCAL_RUNTIME_UNAVAILABLE"
                    raise OllamaRuntimeError(code, str(obj["error"]))
                token = str(((obj.get("message") or {}).get("content")) or "")
                if token:
                    chunks.append(token)
                    on_token(token)
    except OllamaRuntimeError:
        raise
    except urllib.error.HTTPError as exc:
        if mode == "cloud":
            if exc.code in {401, 403}:
                raise OllamaRuntimeError("CLOUD_AUTH_FAILED", f"Cloud authentication rejected (HTTP {exc.code}).") from exc
            if exc.code == 429:
                raise OllamaRuntimeError("CLOUD_RATE_LIMITED", "Cloud rate limit exceeded (HTTP 429).") from exc
            raise OllamaRuntimeError("CLOUD_OFFLINE", f"Cloud API error (HTTP {exc.code}).") from exc
        raise OllamaRuntimeError("LOCAL_RUNTIME_UNAVAILABLE", f"Local Ollama HTTP error {exc.code}.") from exc
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
        if mode == "cloud":
            raise OllamaRuntimeError("CLOUD_OFFLINE", f"Cloud endpoint unreachable: {exc}") from exc
        raise OllamaRuntimeError("LOCAL_RUNTIME_UNAVAILABLE", f"Local Ollama unreachable: {exc}") from exc

    full_text = "".join(chunks)
    if not full_text.strip():
        raise OllamaRuntimeError("INVALID_RESPONSE_SCHEMA", "Streaming response completed with empty assistant content.")
    return {"content": full_text, "model": clean_model, "mode": mode, "canceled": False}
