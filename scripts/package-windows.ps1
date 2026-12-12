param(
    [switch]$SkipBuild,
    [switch]$BundlePython,
    [string]$TargetDir = "target",
    [string]$ArchiveMilestone = ""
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
$TmpRoot = Join-Path $TargetRoot "tmp"
$StageRoot = Join-Path $TmpRoot "portable-stage"
$Flavor = if ($BundlePython) { "-offline" } else { "" }
$StageDir = Join-Path $StageRoot "EEG-Research-Workstation-v$Version-win64$Flavor"

function Ensure-WixToolset {
    $WixRoot = Join-Path $env:LOCALAPPDATA "tauri\WixTools314"
    $Required = @(
        "candle.exe",
        "candle.exe.config",
        "darice.cub",
        "light.exe",
        "light.exe.config",
        "wconsole.dll",
        "winterop.dll",
        "wix.dll",
        "WixUIExtension.dll",
        "WixUtilExtension.dll"
    )
    $Missing = @($Required | Where-Object { -not (Test-Path -LiteralPath (Join-Path $WixRoot $_) -PathType Leaf) })
    if ($Missing.Count -eq 0) {
        return
    }
    $ExpectedSha = "6ac824e1642d6f7277d0ed7ea09411a508f6116ba6fae0aa5f2c7daa2ff43d31"
    $Url = "https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip"
    $TmpZip = Join-Path $env:TEMP ("wix314-" + [guid]::NewGuid().ToString("N") + ".zip")
    try {
        Write-Host "[EEG Workstation] Provisioning SHA-256 verified WiX Toolset 3.14 for MSI packaging..."
        Invoke-WebRequest -Uri $Url -OutFile $TmpZip -UseBasicParsing
        $ActualSha = (Get-FileHash -LiteralPath $TmpZip -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($ActualSha -ne $ExpectedSha) {
            throw "WiX 3.14 archive SHA-256 mismatch (expected $ExpectedSha, got $ActualSha)."
        }
        if (Test-Path -LiteralPath $WixRoot) {
            Remove-Item -LiteralPath $WixRoot -Recurse -Force
        }
        New-Item -ItemType Directory -Force -Path $WixRoot | Out-Null
        Expand-Archive -LiteralPath $TmpZip -DestinationPath $WixRoot -Force
    }
    finally {
        if (Test-Path -LiteralPath $TmpZip) {
            Remove-Item -LiteralPath $TmpZip -Force -ErrorAction SilentlyContinue
        }
    }
}

function Invoke-RobocopyMirror {
    param(
        [Parameter(Mandatory = $true)][string]$Source,
        [Parameter(Mandatory = $true)][string]$Destination,
        [string[]]$ExcludedDirectories = @()
    )
    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    $rcArgs = @($Source, $Destination, "/MIR", "/XJ", "/R:1", "/W:1", "/NFL", "/NDL", "/NJH", "/NJS", "/NP")
    if ($ExcludedDirectories.Count -gt 0) {
        $rcArgs += @("/XD") + $ExcludedDirectories
    }
    & robocopy @rcArgs | Out-Null
    $code = $LASTEXITCODE
    $global:LASTEXITCODE = 0
    if ($code -ge 8) {
        throw "Failed to mirror '$Source' -> '$Destination' (robocopy exit $code)."
    }
}

function Sync-WorkstationResources {
    param(
        [Parameter(Mandatory = $true)][string]$Destination,
        [Parameter(Mandatory = $true)][string]$ExePath,
        [Parameter(Mandatory = $true)][string]$RepoRootPath,
        [Parameter(Mandatory = $true)][string]$ManualPdfPath,
        [Parameter(Mandatory = $true)][string]$AppVersion,
        [switch]$OfflineRuntime,
        [string]$RuntimeSource = ""
    )

    $WorkerDest = Join-Path $Destination "resources\python\eeg_worker"
    $KnowledgeDest = Join-Path $Destination "resources\knowledge\eeg"
    $SchemaDest = Join-Path $Destination "resources\schemas"
    $DocsDest = Join-Path $Destination "resources\docs"
    New-Item -ItemType Directory -Force -Path $WorkerDest | Out-Null
    New-Item -ItemType Directory -Force -Path $KnowledgeDest | Out-Null
    New-Item -ItemType Directory -Force -Path $SchemaDest | Out-Null
    New-Item -ItemType Directory -Force -Path $DocsDest | Out-Null

    Get-ChildItem -LiteralPath $WorkerDest -Filter "*.py" -File -ErrorAction SilentlyContinue | Remove-Item -Force
    Copy-Item (Join-Path $RepoRootPath "python\eeg_worker\*.py") $WorkerDest -Force
    Copy-Item (Join-Path $RepoRootPath "python\eeg_worker\pyproject.toml") $WorkerDest -Force
    Copy-Item (Join-Path $RepoRootPath "python\eeg_worker\uv.lock") $WorkerDest -Force
    Copy-Item -LiteralPath (Join-Path $RepoRootPath "knowledge\eeg\EEG_KNOWLEDGE_BANK.json") (Join-Path $KnowledgeDest "EEG_KNOWLEDGE_BANK.json") -Force
    Copy-Item -LiteralPath (Join-Path $RepoRootPath "schemas\EEG_EVIDENCE.schema.json") (Join-Path $SchemaDest "EEG_EVIDENCE.schema.json") -Force
    Copy-Item -LiteralPath $ManualPdfPath -Destination (Join-Path $DocsDest "EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf") -Force
    Copy-Item (Join-Path $RepoRootPath "scripts\run-workstation.ps1") (Join-Path $Destination "run-workstation.ps1") -Force

    $DestExe = Join-Path $Destination "eeg-research-workstation.exe"
    $ResolvedSourceExe = [System.IO.Path]::GetFullPath($ExePath)
    $ResolvedDestExe = [System.IO.Path]::GetFullPath($DestExe)
    if (-not $ResolvedSourceExe.Equals($ResolvedDestExe, [System.StringComparison]::OrdinalIgnoreCase)) {
        Copy-Item -LiteralPath $ResolvedSourceExe -Destination $ResolvedDestExe -Force
    }

    $LauncherOptions = if ($OfflineRuntime) { " -Offline" } else { "" }
    $BatContent = if ($OfflineRuntime) {
@"
@echo off
setlocal
cd /d "%~dp0"
if not exist "%~dp0eeg-research-workstation.exe" goto :fallback
if not exist "%~dp0resources\python\runtime\python.exe" goto :fallback
if not exist "%~dp0resources\python\eeg_worker\pyproject.toml" goto :fallback
reg query "HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" /v pv >nul 2>&1
if not errorlevel 1 goto :launch
reg query "HKCU\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" /v pv >nul 2>&1
if not errorlevel 1 goto :launch
reg query "HKLM\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" /v pv >nul 2>&1
if not errorlevel 1 goto :launch
:fallback
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-workstation.ps1"$LauncherOptions
if errorlevel 1 (
  echo.
  echo Launch failed. See error message above.
  pause
)
exit /b %errorlevel%
:launch
start "" /d "%~dp0" "%~dp0eeg-research-workstation.exe"
exit /b 0
"@
    } else {
@"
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
    }
    Set-Content -Path (Join-Path $Destination "Run-EEG-Workstation.bat") -Value $BatContent -Encoding Ascii

    $RuntimeNotes = if ($OfflineRuntime) {
        "  - Python and the locked scientific runtime are included. Microsoft Edge WebView2 x64 must already be installed."
    } else {
        "  - First launch can provision the locked Python runtime using uv and an internet connection."
    }
    $QuickStart = @"
EEG Research Workstation v$AppVersion (Windows x64 Offline)
======================================================

1-Click Start:
--------------
Double-click Run-EEG-Workstation.bat (or eeg-research-workstation.exe)
$RuntimeNotes
  - Zero manual terminal setup required.

Research Notice: RESEARCH CLASSIFICATION ONLY - NOT FOR CLINICAL OR MEDICAL DIAGNOSIS.
"@
    Set-Content -Path (Join-Path $Destination "README-QUICKSTART.txt") -Value $QuickStart -Encoding Utf8

    $RuntimeDest = Join-Path $Destination "resources\python\runtime"
    if ($RuntimeSource) {
        $ResolvedRuntimeSrc = [System.IO.Path]::GetFullPath($RuntimeSource)
        $ResolvedRuntimeDest = [System.IO.Path]::GetFullPath($RuntimeDest)
        if (-not $ResolvedRuntimeSrc.Equals($ResolvedRuntimeDest, [System.StringComparison]::OrdinalIgnoreCase)) {
            Invoke-RobocopyMirror -Source $ResolvedRuntimeSrc -Destination $ResolvedRuntimeDest -ExcludedDirectories @("__pycache__")
        }
    }
    elseif (Test-Path -LiteralPath $RuntimeDest) {
        Remove-Item -LiteralPath $RuntimeDest -Recurse -Force
    }
}

function Archive-MilestoneSnapshot {
    param(
        [Parameter(Mandatory = $true)][string]$TargetRootPath,
        [Parameter(Mandatory = $true)][string]$SourceReleaseDir,
        [Parameter(Mandatory = $true)][string]$AppVersion,
        [Parameter(Mandatory = $true)][string]$MilestoneName
    )

    $Sanitized = $MilestoneName.Trim().ToLowerInvariant()
    if ($Sanitized -notmatch '^[a-z0-9][a-z0-9-]*$') {
        throw "ArchiveMilestone must match ^[a-z0-9][a-z0-9-]*$ (got '$MilestoneName')."
    }

    $MaxSlot = 0
    Get-ChildItem -LiteralPath $TargetRootPath -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.Name -match '^(\d{2,})_') {
            $Num = [int]$Matches[1]
            if ($Num -gt $MaxSlot) { $MaxSlot = $Num }
        }
    }
    $NextSlot = ($MaxSlot + 1).ToString("00")
    $DateStamp = (Get-Date).ToString("yyyyMMdd")
    $ArchiveDir = Join-Path $TargetRootPath "${NextSlot}_${DateStamp}_v${AppVersion}_${Sanitized}"
    $ArchiveRelease = Join-Path $ArchiveDir "release"
    New-Item -ItemType Directory -Force -Path $ArchiveRelease | Out-Null

    foreach ($RootFile in @("eeg-research-workstation.exe", "Run-EEG-Workstation.bat", "run-workstation.ps1", "README-QUICKSTART.txt")) {
        $Src = Join-Path $SourceReleaseDir $RootFile
        if (Test-Path -LiteralPath $Src -PathType Leaf) {
            Copy-Item -LiteralPath $Src -Destination (Join-Path $ArchiveRelease $RootFile) -Force
        }
    }
    Invoke-RobocopyMirror -Source (Join-Path $SourceReleaseDir "resources") -Destination (Join-Path $ArchiveRelease "resources") -ExcludedDirectories @("__pycache__")
    Invoke-RobocopyMirror -Source (Join-Path $SourceReleaseDir "bundle") -Destination (Join-Path $ArchiveRelease "bundle")

    Write-Host "Milestone archive: $ArchiveDir"
    return $ArchiveDir
}

if (Test-Path -LiteralPath $StageDir) {
    Remove-Item -LiteralPath $StageDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null
New-Item -ItemType Directory -Force -Path $TmpRoot | Out-Null
New-Item -ItemType Directory -Force -Path $PortableRoot | Out-Null

$NsisRuntimeTarGz = $null
$BundleConfigPath = $null
$BundledRuntimeStage = ""

try {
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
        $BundledRuntimeStage = Join-Path $StageDir "resources\python\runtime"
        New-Item -ItemType Directory -Force -Path $BundledRuntimeStage | Out-Null
        foreach ($Name in @("python.exe", "python3.dll", "python312.dll", "vcruntime140.dll", "vcruntime140_1.dll", "LICENSE.txt")) {
            Copy-Item -LiteralPath (Join-Path $Base $Name) -Destination $BundledRuntimeStage -Force
        }
        Invoke-RobocopyMirror -Source (Join-Path $Base "DLLs") -Destination (Join-Path $BundledRuntimeStage "DLLs") -ExcludedDirectories @("__pycache__")
        Invoke-RobocopyMirror -Source (Join-Path $Base "Lib") -Destination (Join-Path $BundledRuntimeStage "Lib") -ExcludedDirectories @("__pycache__", "site-packages")
        Invoke-RobocopyMirror -Source (Join-Path $Worker ".venv\Lib\site-packages") -Destination (Join-Path $BundledRuntimeStage "Lib\site-packages") -ExcludedDirectories @("__pycache__")
        & (Join-Path $BundledRuntimeStage "python.exe") -I -c "import sys, mne, scipy, pyarrow, torch, onnxruntime; from pathlib import Path; assert Path(sys.prefix) == Path(sys.executable).parent"
        if ($LASTEXITCODE -ne 0) { throw "Bundled scientific Python failed its import check." }

        if (-not $SkipBuild) {
            $NsisRuntimeTarGz = Join-Path $TmpRoot "python-runtime.tar.gz"
            if (Test-Path -LiteralPath $NsisRuntimeTarGz) {
                Remove-Item -LiteralPath $NsisRuntimeTarGz -Force
            }
            Write-Host "[EEG Workstation] Packing compressed Python 3.12 runtime for NSIS installer..."
            & tar.exe -czf $NsisRuntimeTarGz -C $BundledRuntimeStage .
            if ($LASTEXITCODE -ne 0) { throw "Failed to compress Python runtime archive for NSIS." }

            $BundleConfigPath = Join-Path $TmpRoot "tauri.bundle-python.json"
            $TarForward = $NsisRuntimeTarGz.Replace('\', '/')
            $Overlay = @{
                bundle = @{
                    resources = @{
                        "$TarForward" = "resources/python/python-runtime.tar.gz"
                    }
                }
            } | ConvertTo-Json -Depth 6
            [System.IO.File]::WriteAllText($BundleConfigPath, $Overlay, [System.Text.UTF8Encoding]::new($false))
        }
    }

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

            Ensure-WixToolset

            Push-Location (Join-Path $RepoRoot "apps\desktop\src-tauri")
            $PreviousTargetDir = $env:CARGO_TARGET_DIR
            try {
                $tauriArgs = @("build", "--bundles", "nsis,msi", "--ci", "--no-sign")
                if ($BundleConfigPath) {
                    $tauriArgs += @("--config", $BundleConfigPath)
                }
                $env:CARGO_TARGET_DIR = $TargetRoot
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

    $ExePath = Join-Path $ReleaseDir "eeg-research-workstation.exe"
    if (-not (Test-Path -LiteralPath $ExePath -PathType Leaf)) {
        throw "Release binary not found at $ExePath"
    }

    $ManualPdfPath = Join-Path $RepoRoot "docs\manual\EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf"
    if (-not (Test-Path -LiteralPath $ManualPdfPath -PathType Leaf)) {
        throw "Bundled offline User Manual PDF missing: $ManualPdfPath"
    }

    Sync-WorkstationResources -Destination $StageDir -ExePath $ExePath -RepoRootPath $RepoRoot -ManualPdfPath $ManualPdfPath -AppVersion $Version -OfflineRuntime:$BundlePython -RuntimeSource $BundledRuntimeStage
    Sync-WorkstationResources -Destination $ReleaseDir -ExePath $ExePath -RepoRootPath $RepoRoot -ManualPdfPath $ManualPdfPath -AppVersion $Version -OfflineRuntime:$BundlePython -RuntimeSource $BundledRuntimeStage

    Get-ChildItem -LiteralPath $PortableRoot -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force
    $PortableZip = Join-Path $PortableRoot "EEG-Research-Workstation-v$Version-win64$Flavor-portable.zip"
    & tar.exe -a -cf $PortableZip -C $StageDir .
    if ($LASTEXITCODE -ne 0) { throw "Failed to create the portable ZIP." }

    $NsisDir = Join-Path $BundleDir "nsis"
    $RawInstaller = Join-Path $NsisDir "$($TauriConf.productName)_${Version}_x64-setup.exe"
    $CleanSetupExe = [System.IO.Path]::GetFullPath((Join-Path $NsisDir "EEG-Research-Workstation-v$Version-win64-setup.exe"))
    if (Test-Path -LiteralPath $RawInstaller -PathType Leaf) {
        Move-Item -LiteralPath $RawInstaller -Destination $CleanSetupExe -Force
    }
    if (-not (Test-Path -LiteralPath $CleanSetupExe -PathType Leaf)) {
        throw "NSIS installer for version $Version was not found."
    }
    Get-ChildItem -LiteralPath $NsisDir -File -ErrorAction SilentlyContinue |
        Where-Object { -not ([System.IO.Path]::GetFullPath($_.FullName)).Equals($CleanSetupExe, [System.StringComparison]::OrdinalIgnoreCase) } |
        Remove-Item -Force

    $MsiDir = Join-Path $BundleDir "msi"
    $RawMsi = Join-Path $MsiDir "$($TauriConf.productName)_${Version}_x64_en-US.msi"
    $CleanMsi = [System.IO.Path]::GetFullPath((Join-Path $MsiDir "EEG-Research-Workstation-v$Version-win64.msi"))
    if (Test-Path -LiteralPath $RawMsi -PathType Leaf) {
        Move-Item -LiteralPath $RawMsi -Destination $CleanMsi -Force
    }
    if (-not (Test-Path -LiteralPath $CleanMsi -PathType Leaf)) {
        throw "MSI installer for version $Version was not found."
    }
    Get-ChildItem -LiteralPath $MsiDir -File -ErrorAction SilentlyContinue |
        Where-Object { -not ([System.IO.Path]::GetFullPath($_.FullName)).Equals($CleanMsi, [System.StringComparison]::OrdinalIgnoreCase) } |
        Remove-Item -Force

    $ChecksumsPath = Join-Path $BundleDir "SHA256SUMS.txt"
    $Checksums = @()
    foreach ($Artifact in @($PortableZip, $CleanSetupExe, $CleanMsi)) {
        if ($Artifact -and (Test-Path -LiteralPath $Artifact -PathType Leaf)) {
            $Stream = [System.IO.File]::OpenRead($Artifact)
            $Hasher = [System.Security.Cryptography.SHA256]::Create()
            try { $Hash = [BitConverter]::ToString($Hasher.ComputeHash($Stream)).Replace('-', '').ToLowerInvariant() }
            finally { $Hasher.Dispose(); $Stream.Dispose() }
            $Name = Split-Path -Leaf $Artifact
            $Checksums += "$Hash  $Name"
        }
    }
    Set-Content -Path $ChecksumsPath -Value $Checksums -Encoding Ascii

    if ($ArchiveMilestone) {
        $null = Archive-MilestoneSnapshot -TargetRootPath $TargetRoot -SourceReleaseDir $ReleaseDir -AppVersion $Version -MilestoneName $ArchiveMilestone
    }

    Write-Host "Direct executable: $ExePath"
    Write-Host "Setup installer:   $CleanSetupExe"
    Write-Host "MSI installer:     $CleanMsi"
    Write-Host "Portable bundle:   $PortableZip"
    Write-Host "SHA256SUMS:        $ChecksumsPath"
}
finally {
    if ($NsisRuntimeTarGz -and (Test-Path -LiteralPath $NsisRuntimeTarGz)) {
        Remove-Item -LiteralPath $NsisRuntimeTarGz -Force -ErrorAction SilentlyContinue
    }
    if ($BundleConfigPath -and (Test-Path -LiteralPath $BundleConfigPath)) {
        Remove-Item -LiteralPath $BundleConfigPath -Force -ErrorAction SilentlyContinue
    }
    if (Test-Path -LiteralPath $StageDir) {
        Remove-Item -LiteralPath $StageDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
