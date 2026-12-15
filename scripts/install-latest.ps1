param(
    [string]$InstallDir = "$env:LOCALAPPDATA\EEG-Research-Workstation",
    [string]$Repo = "Adrian463588/eeg-research-workstation",
    [switch]$SkipShortcut,
    [switch]$NoLaunch,
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"

Write-Host "[EEG Workstation Installer] Target folder: $InstallDir"

$ghCmd = Get-Command gh -ErrorAction SilentlyContinue
if (-not $ghCmd) {
    throw "GitHub CLI ('gh') is required by this helper to fetch verified release assets. Install via: winget install GitHub.cli, or download directly from https://github.com/$Repo/releases/latest"
}

$Tag = (& gh release view --repo $Repo --json tagName --jq ".tagName")
if ($LASTEXITCODE -ne 0 -or -not $Tag) {
    throw "Unable to query latest release on $Repo. Check network connectivity or download directly from https://github.com/$Repo/releases/latest"
}
Write-Host "[EEG Workstation Installer] Latest release: $Tag"

if ($DryRun) {
    Write-Host "[EEG Workstation Installer] DryRun OK -> Tag=$Tag InstallDir=$InstallDir"
    exit 0
}

$StageDl = Join-Path $env:TEMP ("eeg-ws-dl-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $StageDl | Out-Null

try {
    & gh release download $Tag --repo $Repo --pattern "*-win64*-portable.zip" --pattern "SHA256SUMS.txt" --dir $StageDl --clobber
    if ($LASTEXITCODE -ne 0) {
        throw "Failed downloading release artifacts for $Tag"
    }

    $PortableFiles = @(Get-ChildItem -LiteralPath $StageDl -Filter "*-win64*-portable.zip" -File)
    $SumFile = Join-Path $StageDl "SHA256SUMS.txt"
    if ($PortableFiles.Count -ne 1 -or -not (Test-Path -LiteralPath $SumFile -PathType Leaf)) {
        throw "Expected one portable ZIP and its checksum manifest."
    }
    $ZipFile = $PortableFiles[0]
    $ChecksumPattern = '^[a-fA-F0-9]{64}\s+' + [regex]::Escape($ZipFile.Name) + '$'
    $ChecksumLines = @(Get-Content -LiteralPath $SumFile | Where-Object { $_ -cmatch $ChecksumPattern })
    if ($ChecksumLines.Count -ne 1) {
        throw "Expected one SHA-256 entry for $($ZipFile.Name)."
    }
    $ExpectedHash = ($ChecksumLines[0] -split '\s+')[0]
    $ActualHash = (Get-FileHash -LiteralPath $ZipFile.FullName -Algorithm SHA256).Hash
    if ($ActualHash -ne $ExpectedHash) {
        throw "SHA-256 mismatch for $($ZipFile.Name)."
    }
    Write-Host "[EEG Workstation Installer] SHA-256 verified: $ActualHash"

    if (Test-Path $InstallDir) {
        $KeepVenv = Join-Path $InstallDir "resources\python\eeg_worker\.venv"
        if (Test-Path $KeepVenv) {
            $TempVenv = Join-Path $StageDl "preserved_venv"
            Move-Item $KeepVenv $TempVenv
        }
    }
    New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
    Expand-Archive -Path $ZipFile.FullName -DestinationPath $InstallDir -Force

    $Preserved = Join-Path $StageDl "preserved_venv"
    if (Test-Path $Preserved) {
        $TargetVenvParent = Join-Path $InstallDir "resources\python\eeg_worker"
        New-Item -ItemType Directory -Force -Path $TargetVenvParent | Out-Null
        if (-not (Test-Path (Join-Path $TargetVenvParent ".venv"))) {
            Move-Item $Preserved (Join-Path $TargetVenvParent ".venv")
        }
    }

    if (-not $SkipShortcut) {
        $Desktop = [Environment]::GetFolderPath("Desktop")
        $ShortcutPath = Join-Path $Desktop "EEG Research Workstation.lnk"
        $Shell = New-Object -ComObject WScript.Shell
        $Shortcut = $Shell.CreateShortcut($ShortcutPath)
        $Shortcut.TargetPath = (Join-Path $InstallDir "Run-EEG-Workstation.bat")
        $Shortcut.WorkingDirectory = $InstallDir
        $Shortcut.IconLocation = (Join-Path $InstallDir "eeg-research-workstation.exe") + ",0"
        $Shortcut.Save()
        Write-Host "[EEG Workstation Installer] Desktop shortcut created: $ShortcutPath"
    }

    $LaunchOptions = @()
    if ($ZipFile.Name -like "*-offline-portable.zip") { $LaunchOptions += "-Offline" }
    if ($NoLaunch) { $LaunchOptions += "-DryRun" }
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $InstallDir "run-workstation.ps1") @LaunchOptions
    if ($LASTEXITCODE -ne 0) {
        throw "The installed workstation launcher exited with code $LASTEXITCODE."
    }
}
finally {
    if (Test-Path $StageDl) {
        Remove-Item -Recurse -Force $StageDl -ErrorAction SilentlyContinue
    }
}
