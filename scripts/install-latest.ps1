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
    throw "GitHub CLI ('gh') is required to fetch releases from the private repository. Install via: winget install GitHub.cli && gh auth login"
}

$Tag = (& gh release view --repo $Repo --json tagName --jq ".tagName")
if ($LASTEXITCODE -ne 0 -or -not $Tag) {
    throw "Unable to query latest release on $Repo. Ensure 'gh auth login' is active and your account has repository access."
}
Write-Host "[EEG Workstation Installer] Latest release: $Tag"

if ($DryRun) {
    Write-Host "[EEG Workstation Installer] DryRun OK -> Tag=$Tag InstallDir=$InstallDir"
    exit 0
}

$StageDl = Join-Path $env:TEMP ("eeg-ws-dl-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $StageDl | Out-Null

try {
    & gh release download $Tag --repo $Repo --pattern "*-win64-portable.zip" --pattern "SHA256SUMS.txt" --dir $StageDl --clobber
    if ($LASTEXITCODE -ne 0) {
        throw "Failed downloading release artifacts for $Tag"
    }

    $ZipFile = Get-ChildItem (Join-Path $StageDl "*-win64-portable.zip") | Select-Object -First 1
    $SumFile = Join-Path $StageDl "SHA256SUMS.txt"
    if (-not $ZipFile) {
        throw "Portable ZIP missing in downloaded assets."
    }
    if (Test-Path $SumFile) {
        $ActualHash = (Get-FileHash -Path $ZipFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        $ExpectedLine = Get-Content $SumFile | Where-Object { $_ -match [regex]::Escape($ZipFile.Name) } | Select-Object -First 1
        if ($ExpectedLine) {
            $ExpectedHash = ($ExpectedLine -split '\s+')[0].ToLowerInvariant()
            if ($ActualHash -ne $ExpectedHash) {
                throw "SHA-256 mismatch for $($ZipFile.Name)! Expected $ExpectedHash, got $ActualHash"
            }
            Write-Host "[EEG Workstation Installer] SHA-256 verified: $ActualHash"
        }
    }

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

    if ($NoLaunch) {
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $InstallDir "run-workstation.ps1") -DryRun
    }
    else {
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $InstallDir "run-workstation.ps1")
    }
}
finally {
    if (Test-Path $StageDl) {
        Remove-Item -Recurse -Force $StageDl -ErrorAction SilentlyContinue
    }
}
