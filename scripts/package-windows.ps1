$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Push-Location (Join-Path $RepoRoot "apps\desktop")
try {
    npm run typecheck
    npm run build
    Push-Location (Join-Path $RepoRoot "apps\desktop\src-tauri")
    try {
        cargo tauri build --bundles nsis --ci --no-sign
    }
    finally {
        Pop-Location
    }
}
finally {
    Pop-Location
}
