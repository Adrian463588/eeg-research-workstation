$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Push-Location $RepoRoot
try {
    git config core.hooksPath .githooks
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to configure core.hooksPath"
    }
    Write-Output "Configured local Git pre-commit DevSecOps hook (.githooks)."
}
finally {
    Pop-Location
}