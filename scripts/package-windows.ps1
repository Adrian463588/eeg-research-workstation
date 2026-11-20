param(
    [switch]$SkipBuild,
    [string]$TargetDir = "target"
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$TauriConfPath = Join-Path $RepoRoot "apps\desktop\src-tauri\tauri.conf.json"
$TauriConf = Get-Content $TauriConfPath -Raw | ConvertFrom-Json
$Version = [string]$TauriConf.version
$TargetRoot = if ([System.IO.Path]::IsPathRooted($TargetDir)) { $TargetDir } else { Join-Path $RepoRoot $TargetDir }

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
        try {
            $tauriArgs = @("build", "--bundles", "nsis", "--ci", "--no-sign")
            if ($TargetDir -ne "target") {
                $tauriArgs += @("--", "--target-dir", $TargetRoot)
            }
            if ($hasCargoTauri) {
                & cargo tauri @tauriArgs
            }
            else {
                & npx --yes "@tauri-apps/cli@^2.9" @tauriArgs
            }
            if ($LASTEXITCODE -ne 0) {
                throw "tauri build failed with exit code $LASTEXITCODE"
            }
        }
        finally {
            Pop-Location
        }
    }
    finally {
        Pop-Location
    }
}

$ReleaseDir = Join-Path $TargetRoot "release"
$ExePath = Join-Path $ReleaseDir "eeg-research-workstation.exe"
if (-not (Test-Path $ExePath)) {
    throw "Release binary not found at $ExePath"
}

$BundleDir = Join-Path $ReleaseDir "bundle"
$PortableRoot = Join-Path $BundleDir "portable"
$StageDir = Join-Path $PortableRoot "EEG-Research-Workstation-v$Version-win64"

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

Copy-Item $ExePath (Join-Path $StageDir "eeg-research-workstation.exe")
Copy-Item (Join-Path $RepoRoot "python\eeg_worker\*.py") (Join-Path $StageDir "resources\python\eeg_worker\")
Copy-Item (Join-Path $RepoRoot "python\eeg_worker\pyproject.toml") (Join-Path $StageDir "resources\python\eeg_worker\")
Copy-Item (Join-Path $RepoRoot "python\eeg_worker\uv.lock") (Join-Path $StageDir "resources\python\eeg_worker\")
Copy-Item (Join-Path $RepoRoot "scripts\run-workstation.ps1") (Join-Path $StageDir "run-workstation.ps1")

$BatContent = @"
@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-workstation.ps1"
if errorlevel 1 (
  echo.
  echo Launch failed. See error message above.
  pause
)
"@
Set-Content -Path (Join-Path $StageDir "Run-EEG-Workstation.bat") -Value $BatContent -Encoding Ascii

$QuickStart = @"
EEG Research Workstation v$Version (Windows x64 Offline)
======================================================

1-Click Start:
--------------
Double-click Run-EEG-Workstation.bat
  - First launch automatically checks Astral 'uv' (installs via winget if absent),
    provisions the locked Python 3.12 + MNE/SciPy/statsmodels/PyTorch/ONNX
    runtime inside resources\python\eeg_worker\.venv, and opens the desktop app.
  - Subsequent launches start immediately.

Research Notice: RESEARCH CLASSIFICATION ONLY - NOT FOR CLINICAL OR MEDICAL DIAGNOSIS.
"@
Set-Content -Path (Join-Path $StageDir "README-QUICKSTART.txt") -Value $QuickStart -Encoding Utf8

$PortableZip = Join-Path $PortableRoot "EEG-Research-Workstation-v$Version-win64-portable.zip"
if (Test-Path $PortableZip) {
    Remove-Item -Force $PortableZip
}
Compress-Archive -Path "$StageDir\*" -DestinationPath $PortableZip -CompressionLevel Optimal

$NsisDir = Join-Path $BundleDir "nsis"
$RawInstaller = Get-ChildItem (Join-Path $NsisDir "*-setup.exe") -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -notlike "EEG-Research-Workstation-v*" } |
    Select-Object -First 1
$CleanSetupExe = Join-Path $NsisDir "EEG-Research-Workstation-v$Version-win64-setup.exe"
if ($RawInstaller) {
    Copy-Item $RawInstaller.FullName $CleanSetupExe -Force
}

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
