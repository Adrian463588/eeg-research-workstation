param(
    [switch]$SkipSync,
    [switch]$DryRun,
    [switch]$Offline
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

function Resolve-AppContext {
    # Case A: Running from a portable release bundle (<bundle>/Run-EEG-Workstation.bat -> run-workstation.ps1)
    if (Test-Path (Join-Path $ScriptDir "eeg-research-workstation.exe")) {
        return @{
            Mode = "portable"
            Root = $ScriptDir
            ExePath = (Join-Path $ScriptDir "eeg-research-workstation.exe")
            PyProject = (Join-Path $ScriptDir "resources\python\eeg_worker")
        }
    }

    # Case B: Running from a cloned Git repository (<repo>/scripts/run-workstation.ps1)
    $RepoRoot = Resolve-Path (Join-Path $ScriptDir "..")
    $ReleaseExe = Join-Path $RepoRoot "target\release\eeg-research-workstation.exe"
    return @{
        Mode = "repo"
        Root = $RepoRoot.Path
        ExePath = $ReleaseExe
        PyProject = (Join-Path $RepoRoot "python\eeg_worker")
    }
}

$ctx = Resolve-AppContext
Write-Host "[EEG Workstation] Mode: $($ctx.Mode) | Root: $($ctx.Root)"

if (-not (Test-Path (Join-Path $ctx.PyProject "pyproject.toml"))) {
    throw "Python sidecar manifest missing at $($ctx.PyProject)"
}

$VenvPython = Join-Path $ctx.PyProject ".venv\Scripts\python.exe"
$BundledPython = Join-Path $ctx.Root "resources\python\runtime\python.exe"
if (Test-Path -LiteralPath $BundledPython -PathType Leaf) {
    $VenvPython = $BundledPython
}
if (-not (Test-Path -LiteralPath $VenvPython -PathType Leaf)) {
    if ($SkipSync -or $DryRun -or $Offline) {
        throw "Python runtime is missing. Use the bundled portable release or provision the locked Python runtime."
    }
    $uvCmd = Get-Command uv -ErrorAction SilentlyContinue
    if (-not $uvCmd) {
        $wingetCmd = Get-Command winget -ErrorAction SilentlyContinue
        if (-not $wingetCmd) {
            throw "'uv' is not installed and 'winget' is unavailable. Install uv from https://docs.astral.sh/uv/ and re-run."
        }
        Write-Host "[EEG Workstation] Installing Astral 'uv' via official winget..."
        winget install -e --id astral-sh.uv --accept-source-agreements --accept-package-agreements
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to install uv via winget."
        }
        $env:Path = "$env:USERPROFILE\.local\bin;$env:LOCALAPPDATA\Microsoft\WinGet\Links;$env:Path"
    }

    Write-Host "[EEG Workstation] Provisioning locked Python 3.12 + MNE/SciPy/PyTorch/ONNX environment..."
    uv sync --project $ctx.PyProject --locked
    if ($LASTEXITCODE -ne 0) {
        throw "uv sync failed with exit code $LASTEXITCODE"
    }
}

if ($ctx.Mode -eq "repo" -and -not $DryRun -and -not $Offline -and -not (Test-Path $ctx.ExePath)) {
    Write-Host "[EEG Workstation] Release binary not found locally. Building via scripts/package-windows.ps1..."
    & (Join-Path $ctx.Root "scripts\package-windows.ps1")
    if ($LASTEXITCODE -ne 0) {
        throw "Release build failed."
    }
}

if (-not (Test-Path $ctx.ExePath)) {
    throw "Desktop binary missing at $($ctx.ExePath)"
}

if ($DryRun) {
    Write-Host "[EEG Workstation] DryRun OK -> Exe=$($ctx.ExePath) | Python=$VenvPython"
    exit 0
}

$wv2Keys = @(
    "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
    "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
    "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
)
$hasWebView2 = $false
foreach ($k in $wv2Keys) {
    $pv = (Get-ItemProperty -Path $k -ErrorAction SilentlyContinue).pv
    if ($pv) { $hasWebView2 = $true; break }
}
if (-not $hasWebView2) {
    throw "Microsoft Edge WebView2 x64 Runtime was not detected. Install Evergreen WebView2 Runtime (or use the .exe / .msi installer) and retry."
}

Write-Host "[EEG Workstation] Launching desktop application..."
Start-Process -FilePath $ctx.ExePath -WorkingDirectory $ctx.Root
