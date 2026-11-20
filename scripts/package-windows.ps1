$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Push-Location (Join-Path $RepoRoot "apps\desktop")
try {
    npm run typecheck
    npm run build
    Push-Location (Join-Path $RepoRoot "apps\desktop\src-tauri")
    try {
        cargo tauri build --bundles nsis --ci --no-sign
        if ($LASTEXITCODE -ne 0) {
            throw "cargo tauri build failed with exit code $LASTEXITCODE"
        }
    }
    finally {
        Pop-Location
    }
}
finally {
    Pop-Location
}
