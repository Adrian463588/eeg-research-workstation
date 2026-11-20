param(
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$TauriConfPath = Join-Path $RepoRoot "apps\desktop\src-tauri\tauri.conf.json"
$TauriConf = Get-Content $TauriConfPath -Raw | ConvertFrom-Json
$Version = [string]$TauriConf.version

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
            if ($hasCargoTauri) {
                cargo tauri build --bundles nsis --ci --no-sign
            }
            else {
                npx --yes @tauri-apps/cli@^2.9 build --bundles nsis --ci --no-sign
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

$ReleaseDir = Join-Path $RepoRoot "target\release"
$ExePath = Join-Path $ReleaseDir "eeg-research-workstation.exe"
if (-not (Test-Path $ExePath)) {
    throw "Release binary not found at $ExePath"
}

$BundleDir = Join-Path $ReleaseDir "bundle"
$PortableRoot = Join-Path $BundleDir "portable"
$StageDir = Join-Path $PortableRoot "EEG-Research-Workstation-v$Version-win64"

if (Test-Path $StageDir) {
    Remove-Item -Recurse -Force $StageDir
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

1. Double-click Run-EEG-Workstation.bat
   - On first run, it uses Astral 'uv' (auto-installed via winget if missing)
     to provision Python 3.12 + MNE/SciPy/statsmodels/PyTorch/ONNX locally
     from resources\python\eeg_worker\uv.lock into an isolated .venv.
   - Then it launches eeg-research-workstation.exe automatically.

2. Subsequent runs launch immediately without re-downloading dependencies.

Research Notice: RESEARCH CLASSIFICATION ONLY - NOT FOR CLINICAL OR MEDICAL DIAGNOSIS.
"@
Set-Content -Path (Join-Path $StageDir "README-QUICKSTART.txt") -Value $QuickStart -Encoding Utf8

$PortableZip = Join-Path $PortableRoot "EEG-Research-Workstation-v$Version-win64-portable.zip"
if (Test-Path $PortableZip) {
    Remove-Item -Force $PortableZip
}
Compress-Archive -Path "$StageDir\*" -DestinationPath $PortableZip -CompressionLevel Optimal

$NsisInstaller = Get-ChildItem (Join-Path $BundleDir "nsis\*.exe") -ErrorAction SilentlyContinue | Select-Object -First 1
$ChecksumsPath = Join-Path $BundleDir "SHA256SUMS.txt"
$Checksums = @()
foreach ($Artifact in @($PortableZip, $NsisInstaller.FullName)) {
    if ($Artifact -and (Test-Path $Artifact)) {
        $Hash = (Get-FileHash -Path $Artifact -Algorithm SHA256).Hash.ToLowerInvariant()
        $Name = Split-Path -Leaf $Artifact
        $Checksums += "$Hash  $Name"
    }
}
Set-Content -Path $ChecksumsPath -Value $Checksums -Encoding Ascii

Write-Host "Portable bundle: $PortableZip"
Write-Host "SHA256SUMS:      $ChecksumsPath"
