"""Regression contract checks for Windows packaging, direct-run target layout, and CI release."""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _read(rel_path: str) -> str:
    return (ROOT / rel_path).read_text(encoding="utf-8")


def test_version_parity_across_manifests_and_docs() -> None:
    """App manifests, README links, CHANGELOG, and user manual stay aligned."""
    tauri_conf = json.loads(_read("apps/desktop/src-tauri/tauri.conf.json"))
    version = tauri_conf["version"]
    pkg_json = json.loads(_read("apps/desktop/package.json"))
    cargo_toml = _read("apps/desktop/src-tauri/Cargo.toml")
    readme = _read("README.md")
    changelog = _read("CHANGELOG.md")
    manual = _read("docs/manual/USER_MANUAL.md")

    assert pkg_json["version"] == version
    assert f'version = "{version}"' in cargo_toml
    assert f"## [{version}]" in changelog
    assert f"**Version:** `{version}`" in manual
    assert f"Release v{version}" in _read("scripts/build-user-manual-pdf.mjs")
    assert f"v{version}-win64.msi" in _read("docs/setup/packaging-offline.md")
    assert f"?? '{version}'" in _read("apps/desktop/src/components/OnboardingPrimitives.tsx")
    assert f"?? '{version}'" in _read("apps/desktop/src/screens/ModelsResultsSettingsScreens.tsx")

    readme_top = readme.splitlines()[:45]
    assert any("## Download & installation" in line for line in readme_top)
    assert any(
        f"/releases/download/v{version}/EEG-Research-Workstation-v{version}-win64-setup.exe" in line
        for line in readme_top
    )
    assert any(
        f"/releases/download/v{version}/EEG-Research-Workstation-v{version}-win64.msi" in line
        for line in readme_top
    )
    assert any(
        f"/releases/download/v{version}/EEG-Research-Workstation-v{version}-win64-offline-portable.zip" in line
        for line in readme_top
    )
    assert any(f"/releases/download/v{version}/SHA256SUMS.txt" in line for line in readme_top)


def test_installer_and_portable_offline_contract() -> None:
    """NSIS installer bundles runtime extraction and WebView2 bootstrapper."""
    tauri_conf = json.loads(_read("apps/desktop/src-tauri/tauri.conf.json"))
    webview_mode = tauri_conf["bundle"]["windows"]["webviewInstallMode"]
    assert webview_mode == {"type": "downloadBootstrapper", "silent": True}

    hooks = _read("apps/desktop/src-tauri/nsis/hooks.nsh")
    assert "NSIS_HOOK_POSTINSTALL" in hooks
    assert "NSIS_HOOK_PREUNINSTALL" in hooks
    assert "python-runtime.tar.gz" in hooks
    assert "tar.exe" in hooks

    pkg_ps1 = _read("scripts/package-windows.ps1")
    assert '-ExecutionPolicy Bypass -File "%~dp0run-workstation.ps1"$LauncherOptions' in pkg_ps1


def test_package_script_syncs_target_release_cleans_bundle_and_archives() -> None:
    """Packaging script must keep target/release runnable, keep bundle/ clean, and support archival."""
    pkg_ps1 = _read("scripts/package-windows.ps1")

    # Shared sync helper refreshes target/release/ resources alongside portable staging
    assert "function Sync-WorkstationResources" in pkg_ps1
    assert "Sync-WorkstationResources -Destination $ReleaseDir" in pkg_ps1

    # Raw duplicate setup EXE is moved rather than left behind inside bundle/nsis
    assert "Move-Item -LiteralPath $RawInstaller -Destination $CleanSetupExe -Force" in pkg_ps1

    # Portable staging takes place under target/tmp so bundle/portable holds only clean ZIP outputs
    assert '$TmpRoot = Join-Path $TargetRoot "tmp"' in pkg_ps1
    assert '$StageRoot = Join-Path $TmpRoot "portable-stage"' in pkg_ps1

    # Optional milestone archival writes both runnable release/ exe + clean bundle/ under target/NN_...
    assert '[string]$ArchiveMilestone = ""' in pkg_ps1
    assert "function Archive-MilestoneSnapshot" in pkg_ps1


def test_release_workflow_smoke_and_idempotency() -> None:
    """GitHub release workflow validates Windows artifacts cleanly and publishes idempotently."""
    workflow = _read(".github/workflows/release.yml")
    assert "System32\\tar.exe" in workflow
    assert "Get-FileHash" in workflow
    assert "-u -m eeg_worker health --fast" in workflow
    assert "gh release view $tag" in workflow
    assert re.search(r"gh release upload\s+\$tag\s+.*?--clobber", workflow)
    assert "gh release create $tag" in workflow
    # MSI test clears prior NSIS HKCU path override so AppSearch cannot redirect INSTALLDIR
    assert "PrevInstallDir" in workflow or "Adrian Syah Abidin\\EEG Research Workstation" in workflow
    assert workflow.index("msiexec.exe") < workflow.index("ArgumentList \"/S /D=$nsisOut\"")
