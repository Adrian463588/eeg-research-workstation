"""Sprint 15 WP5 tests: DPAPI secrets, strict local vs cloud classification, approval gates & zero silent fallback."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from eeg_worker.ollama_service import (
    OFFICIAL_OLLAMA_WINDOWS_URL,
    ApprovalRequiredError,
    OllamaRuntimeError,
    chat_with_ollama,
    classify_ollama_model,
    install_ollama_official,
    inventory_ollama_models,
    pull_ollama_model,
    redact_context_for_cloud,
    start_ollama_daemon,
)
from eeg_worker.secrets import delete_secret, has_secret, load_secret, save_secret


def test_dpapi_secret_roundtrip_never_writes_plaintext(tmp_path: Path) -> None:
    secret_val = "test-dpapi-ollama-key-998877"
    save_secret("ollama_cloud_api_key", secret_val, store_dir=tmp_path)
    assert has_secret("ollama_cloud_api_key", store_dir=tmp_path) is True

    raw_files = list(tmp_path.glob("*"))
    assert raw_files
    for f in raw_files:
        assert secret_val not in f.read_text(encoding="utf-8", errors="ignore")

    assert load_secret("ollama_cloud_api_key", store_dir=tmp_path) == secret_val
    assert delete_secret("ollama_cloud_api_key", store_dir=tmp_path) is True
    assert has_secret("ollama_cloud_api_key", store_dir=tmp_path) is False
    assert load_secret("ollama_cloud_api_key", store_dir=tmp_path) is None


def test_strict_local_vs_cloud_classification_and_vram_fit() -> None:
    tags = [
        {"name": "gemma3:1b", "size": 815_000_000},
        {"name": "qwen3-4b-fleet:latest", "size": 2_500_000_000},
        {"name": "llama3.3:70b", "size": 42_000_000_000},
        {"name": "deepseek-v4-pro:cloud", "size": 0, "remote_host": "https://ollama.com:443", "remote_model": "deepseek-v4-pro"},
        {"name": "qwen3-coder:480b-cloud", "size": 0},
    ]
    classified = [classify_ollama_model(t, vram_mib=6144) for t in tags]
    by_name = {c["name"]: c for c in classified}

    assert by_name["gemma3:1b"]["runtime"] == "local"
    assert by_name["gemma3:1b"]["vram_fit"] == "fits_vram"
    assert by_name["qwen3-4b-fleet:latest"]["runtime"] == "local"
    assert by_name["qwen3-4b-fleet:latest"]["vram_fit"] == "fits_vram"
    assert by_name["llama3.3:70b"]["runtime"] == "local"
    assert by_name["llama3.3:70b"]["vram_fit"] == "exceeds_vram_ram_spill"

    assert by_name["deepseek-v4-pro:cloud"]["runtime"] == "cloud"
    assert by_name["qwen3-coder:480b-cloud"]["runtime"] == "cloud"

    inv = inventory_ollama_models(
        tags_response={"models": tags},
        running_response={"models": [{"name": "gemma3:1b"}]},
        version_str="0.40.19",
        hardware={"gpu_name": "NVIDIA GeForce RTX 2060", "vram_mib": 6144, "ram_gb": 16.0},
    )
    assert len(inv["local_models"]) == 3
    assert len(inv["cloud_models"]) == 2
    assert all(m["runtime"] == "local" for m in inv["local_models"])


def test_runtime_start_install_pull_require_explicit_approval() -> None:
    with pytest.raises(ApprovalRequiredError):
        start_ollama_daemon(approved=False)

    with pytest.raises(ApprovalRequiredError):
        install_ollama_official(approved=False)

    with pytest.raises(ApprovalRequiredError):
        pull_ollama_model("qwen2.5:3b", approved=False)

    with pytest.raises(ValueError, match="cloud"):
        pull_ollama_model("deepseek-v4-pro:cloud", approved=True)

    # Verify official URL constant and Authenticode rejection on tampered installer
    assert OFFICIAL_OLLAMA_WINDOWS_URL == "https://ollama.com/download/windows"
    with pytest.raises(OllamaRuntimeError, match="signature"):
        install_ollama_official(
            approved=True,
            downloader=lambda url, dst: dst.write_bytes(b"fake"),
            signature_verifier=lambda _p: {"valid": False, "status": "HashMismatch"},
            launcher=lambda _p: None,
        )


def test_cloud_consent_redaction_strict_validation_and_zero_silent_fallback() -> None:
    sample_ctx = {
        "file_path": r"D:\SEMESTER13\EEGPROJECT\POST KONTROL\A1.EDF",
        "username": "C:\\Users\\HP OMEN\\study",
        "metrics": {"alpha_rel_pct": 34.2, "p_value": 0.014},
    }
    redacted = redact_context_for_cloud(sample_ctx)
    dumped = json.dumps(redacted)
    assert "D:\\SEMESTER13" not in dumped
    assert "HP OMEN" not in dumped
    assert "34.2" in dumped

    with pytest.raises(ApprovalRequiredError):
        chat_with_ollama(
            mode="cloud",
            model="deepseek-v4-pro:cloud",
            messages=[{"role": "user", "content": "Summarize"}],
            consent_approved=False,
        )

    called_modes: list[str] = []

    def fail_cloud_401(_url: str, _body: dict[str, Any], _headers: dict[str, str]) -> dict[str, Any]:
        called_modes.append("cloud")
        raise OllamaRuntimeError("CLOUD_AUTH_FAILED", "HTTP 401 Unauthorized")

    with pytest.raises(OllamaRuntimeError) as exc_info:
        chat_with_ollama(
            mode="cloud",
            model="deepseek-v4-pro:cloud",
            messages=[{"role": "user", "content": "Summarize"}],
            consent_approved=True,
            api_key="bad-key",
            http_post_json=fail_cloud_401,
        )
    assert exc_info.value.code == "CLOUD_AUTH_FAILED"
    assert called_modes == ["cloud"]

    # Local unreachable never silently falls back to cloud
    def fail_local(_url: str, _body: dict[str, Any], _headers: dict[str, str]) -> dict[str, Any]:
        raise OllamaRuntimeError("LOCAL_RUNTIME_UNAVAILABLE", "Connection refused")

    with pytest.raises(OllamaRuntimeError) as exc_local:
        chat_with_ollama(
            mode="local",
            model="gemma3:1b",
            messages=[{"role": "user", "content": "Summarize"}],
            http_post_json=fail_local,
        )
    assert exc_local.value.code == "LOCAL_RUNTIME_UNAVAILABLE"

    # Malformed HTML/empty JSON response rejected
    def malformed_resp(_url: str, _body: dict[str, Any], _headers: dict[str, str]) -> Any:
        return {"unexpected": "no message content"}

    with pytest.raises(OllamaRuntimeError) as exc_bad:
        chat_with_ollama(
            mode="local",
            model="gemma3:1b",
            messages=[{"role": "user", "content": "Summarize"}],
            http_post_json=malformed_resp,
        )
    assert exc_bad.value.code == "INVALID_RESPONSE_SCHEMA"
