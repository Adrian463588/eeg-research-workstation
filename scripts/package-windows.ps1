param(
    [switch]$SkipBuild,
    [switch]$BundlePython,
    [string]$TargetDir = "target"
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$ExpectedTargetBase = [System.IO.Path]::GetFullPath((Join-Path $RepoRoot "target")).TrimEnd([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar)
$RawTargetRoot = if ([System.IO.Path]::IsPathRooted($TargetDir)) { $TargetDir } else { Join-Path $RepoRoot $TargetDir }
$TargetRoot = [System.IO.Path]::GetFullPath($RawTargetRoot).TrimEnd([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar)
$TargetPrefix = $ExpectedTargetBase + [System.IO.Path]::DirectorySeparatorChar
if (-not ($TargetRoot.Equals($ExpectedTargetBase, [System.StringComparison]::OrdinalIgnoreCase) -or $TargetRoot.StartsWith($TargetPrefix, [System.StringComparison]::OrdinalIgnoreCase))) {
    throw "TargetDir must resolve inside $ExpectedTargetBase (never create sibling build folders outside target/)."
}
$TauriConfPath = Join-Path $RepoRoot "apps\desktop\src-tauri\tauri.conf.json"
$TauriConf = Get-Content $TauriConfPath -Raw | ConvertFrom-Json
$Version = [string]$TauriConf.version

$ReleaseDir = Join-Path $TargetRoot "release"
$BundleDir = Join-Path $ReleaseDir "bundle"
$PortableRoot = Join-Path $BundleDir "portable"
$Flavor = if ($BundlePython) { "-offline" } else { "" }
$StageDir = Join-Path $PortableRoot "EEG-Research-Workstation-v$Version-win64$Flavor"

if (Test-Path $StageDir) {
    $ResolvedStage = (Resolve-Path -LiteralPath $StageDir).Path
    $ResolvedPortable = (Resolve-Path -LiteralPath $PortableRoot).Path
    if ((Split-Path -Parent $ResolvedStage) -ne $ResolvedPortable -or
            ((Get-Item -LiteralPath $ResolvedStage).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Portable staging path must be a regular directory under $ResolvedPortable"
    }
    Remove-Item -LiteralPath $ResolvedStage -Recurse -Force
}
New-Item -ItemType Directory -Force -Path (Join-Path $StageDir "resources\python\eeg_worker") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $StageDir "resources\docs") | Out-Null

$NsisRuntimeTarGz = $null
$BundleConfigPath = $null

if ($BundlePython) {
    $Worker = Join-Path $RepoRoot "python\eeg_worker"
    $Python = Join-Path $Worker ".venv\Scripts\python.exe"
    if (-not (Test-Path -LiteralPath $Python -PathType Leaf)) {
        throw "Build the locked local Python environment before bundling."
    }
    & uv sync --project $Worker --locked --offline --check
    if ($LASTEXITCODE -ne 0) { throw "Installed Python dependencies do not match uv.lock." }
    $Base = & $Python -I -c "import sys; print(sys.base_prefix)"
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath (Join-Path $Base "python312.dll") -PathType Leaf)) {
        throw "The locked Windows CPython 3.12 runtime is unavailable."
    }
    $Runtime = Join-Path $StageDir "resources\python\runtime"
    New-Item -ItemType Directory -Path $Runtime | Out-Null
    foreach ($Name in @("python.exe", "python3.dll", "python312.dll", "vcruntime140.dll", "vcruntime140_1.dll", "LICENSE.txt")) {
        Copy-Item -LiteralPath (Join-Path $Base $Name) -Destination $Runtime
    }
    function Copy-RuntimeTree($Source, $Destination, $ExcludedDirectories) {
        & robocopy $Source $Destination /E /XJ /R:1 /W:1 /NFL /NDL /NJH /NJS /NP /XD @ExcludedDirectories | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "Failed to copy the Python runtime directory." }
    }
    Copy-RuntimeTree (Join-Path $Base "DLLs") (Join-Path $Runtime "DLLs") @("__pycache__")
    Copy-RuntimeTree (Join-Path $Base "Lib") (Join-Path $Runtime "Lib") @("__pycache__", "site-packages")
    Copy-RuntimeTree (Join-Path $Worker ".venv\Lib\site-packages") (Join-Path $Runtime "Lib\site-packages") @("__pycache__")
    & (Join-Path $Runtime "python.exe") -I -c "import sys, mne, scipy, pyarrow, torch, onnxruntime; from pathlib import Path; assert Path(sys.prefix) == Path(sys.executable).parent"
    if ($LASTEXITCODE -ne 0) { throw "Bundled scientific Python failed its import check." }

    if (-not $SkipBuild) {
        New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null
        $NsisRuntimeTarGz = Join-Path $ReleaseDir "python-runtime.tar.gz"
        if (Test-Path -LiteralPath $NsisRuntimeTarGz) {
            Remove-Item -LiteralPath $NsisRuntimeTarGz -Force
        }
        Write-Host "[EEG Workstation] Packing compressed Python 3.12 runtime for NSIS installer..."
        & tar.exe -czf $NsisRuntimeTarGz -C $Runtime .
        if ($LASTEXITCODE -ne 0) { throw "Failed to compress Python runtime archive for NSIS." }

        $BundleConfigPath = Join-Path $ReleaseDir "tauri.bundle-python.json"
        $TarForward = $NsisRuntimeTarGz.Replace('\', '/')
        $HooksForward = (Join-Path $RepoRoot "apps\desktop\src-tauri\nsis\hooks.nsh").Replace('\', '/')
        $Overlay = @{
            bundle = @{
                resources = @{
                    "$TarForward" = "resources/python/python-runtime.tar.gz"
                }
                windows = @{
                    nsis = @{
                        compression = "none"
                        installerHooks = $HooksForward
                    }
                }
            }
        } | ConvertTo-Json -Depth 6
        [System.IO.File]::WriteAllText($BundleConfigPath, $Overlay, [System.Text.UTF8Encoding]::new($false))
    }
}

try {
    if (-not $SkipBuild) {
        Push-Location (Join-Path $RepoRoot "apps\desktop")
        try {
            npm run typecheck
            if ($LASTEXITCODE -ne 0) { throw "npm run typecheck failed" }
            npm run build
            if ($LASTEXITCODE -ne 0) { throw "npm run build failed" }

            $hasCargoTauri = $false
            try {
                $null = cargo tauri --version 2>$null
                if ($LASTEXITCODE -eq 0) { $hasCargoTauri = $true }
            }
            catch {
                $hasCargoTauri = $false
            }

            Push-Location (Join-Path $RepoRoot "apps\desktop\src-tauri")
            $PreviousTargetDir = $env:CARGO_TARGET_DIR
            try {
                $tauriArgs = @("build", "--bundles", "nsis", "--ci", "--no-sign")
                if ($BundleConfigPath) {
                    $tauriArgs += @("--config", $BundleConfigPath)
                }
                if ($TargetDir -ne "target") {
                    $env:CARGO_TARGET_DIR = $TargetRoot
                }
                if ($hasCargoTauri) {
                    & cargo tauri @tauriArgs
                }
                else {
                    & npx --yes "@tauri-apps/cli@2.12.6" @tauriArgs
                }
                if ($LASTEXITCODE -ne 0) {
                    throw "tauri build failed with exit code $LASTEXITCODE"
                }
            }
            finally {
                $env:CARGO_TARGET_DIR = $PreviousTargetDir
                Pop-Location
            }
        }
        finally {
            Pop-Location
        }
    }
}
finally {
    if ($NsisRuntimeTarGz -and (Test-Path -LiteralPath $NsisRuntimeTarGz)) {
        Remove-Item -LiteralPath $NsisRuntimeTarGz -Force -ErrorAction SilentlyContinue
    }
    if ($BundleConfigPath -and (Test-Path -LiteralPath $BundleConfigPath)) {
        Remove-Item -LiteralPath $BundleConfigPath -Force -ErrorAction SilentlyContinue
    }
}

$ExePath = Join-Path $ReleaseDir "eeg-research-workstation.exe"
if (-not (Test-Path $ExePath)) {
    throw "Release binary not found at $ExePath"
}

$ManualPdfPath = Join-Path $RepoRoot "docs\manual\EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf"
if (-not (Test-Path $ManualPdfPath)) {
    throw "Bundled offline User Manual PDF missing: $ManualPdfPath"
}

Copy-Item $ExePath (Join-Path $StageDir "eeg-research-workstation.exe")
Copy-Item (Join-Path $RepoRoot "python\eeg_worker\*.py") (Join-Path $StageDir "resources\python\eeg_worker\")
Copy-Item (Join-Path $RepoRoot "python\eeg_worker\pyproject.toml") (Join-Path $StageDir "resources\python\eeg_worker\")
Copy-Item (Join-Path $RepoRoot "python\eeg_worker\uv.lock") (Join-Path $StageDir "resources\python\eeg_worker\")
Copy-Item $ManualPdfPath (Join-Path $StageDir "resources\docs\EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf")
Copy-Item (Join-Path $RepoRoot "scripts\run-workstation.ps1") (Join-Path $StageDir "run-workstation.ps1")

$LauncherOptions = if ($BundlePython) { " -Offline" } else { "" }

$BatContent = @"
@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-workstation.ps1"$LauncherOptions
if errorlevel 1 (
  echo.
  echo Launch failed. See error message above.
  pause
)
"@
Set-Content -Path (Join-Path $StageDir "Run-EEG-Workstation.bat") -Value $BatContent -Encoding Ascii

$RuntimeNotes = if ($BundlePython) {
    "  - Python and the locked scientific runtime are included. Microsoft Edge WebView2 x64 must already be installed."
} else {
    "  - First launch can provision the locked Python runtime using uv and an internet connection."
}
$QuickStart = @"
EEG Research Workstation v$Version (Windows x64 Offline)
======================================================

1-Click Start:
--------------
Double-click Run-EEG-Workstation.bat (or eeg-research-workstation.exe)
$RuntimeNotes
  - Zero manual terminal setup required.

Research Notice: RESEARCH CLASSIFICATION ONLY - NOT FOR CLINICAL OR MEDICAL DIAGNOSIS.
"@
Set-Content -Path (Join-Path $StageDir "README-QUICKSTART.txt") -Value $QuickStart -Encoding Utf8

$PortableZip = Join-Path $PortableRoot "EEG-Research-Workstation-v$Version-win64$Flavor-portable.zip"
if (Test-Path $PortableZip) {
    Remove-Item -Force $PortableZip
}
& tar.exe -a -cf $PortableZip -C $StageDir .
if ($LASTEXITCODE -ne 0) { throw "Failed to create the portable ZIP." }

$NsisDir = Join-Path $BundleDir "nsis"
$RawInstaller = Join-Path $NsisDir "$($TauriConf.productName)_${Version}_x64-setup.exe"
if (-not (Test-Path -LiteralPath $RawInstaller -PathType Leaf)) {
    throw "NSIS installer for version $Version was not found."
}
$CleanSetupExe = Join-Path $NsisDir "EEG-Research-Workstation-v$Version-win64-setup.exe"
Copy-Item -LiteralPath $RawInstaller -Destination $CleanSetupExe -Force

$ChecksumsPath = Join-Path $BundleDir "SHA256SUMS.txt"
$Checksums = @()
foreach ($Artifact in @($PortableZip, $CleanSetupExe)) {
    if ($Artifact -and (Test-Path $Artifact)) {
        $Stream = [System.IO.File]::OpenRead($Artifact)
        $Hasher = [System.Security.Cryptography.SHA256]::Create()
        try { $Hash = [BitConverter]::ToString($Hasher.ComputeHash($Stream)).Replace('-', '').ToLowerInvariant() }
        finally { $Hasher.Dispose(); $Stream.Dispose() }
        $Name = Split-Path -Leaf $Artifact
        $Checksums += "$Hash  $Name"
    }
}
Set-Content -Path $ChecksumsPath -Value $Checksums -Encoding Ascii

Write-Host "Setup installer: $CleanSetupExe"
Write-Host "Portable bundle: $PortableZip"
Write-Host "SHA256SUMS:      $ChecksumsPath"
