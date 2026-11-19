# Feature Specification: Kiri Daemon Cleanup (`C:`) & Relocation to `D:\Kiri`

**Feature Branch**: `002-kiri-daemon-migration`  
**Created**: `2026-11-18`  
**Status**: Verified / Complete (Migrated to `D:\Kiri` after user Bitdefender exception & UAC C: cleanup)  
**Input**: User request: *"Untuk kiri daemon sepertinya ke block oleh antivirus , berikan UAC nya dan install pada Folder D: . Hapus instalasi sebelumnya di yang di Path C: , pindahkan di Path D: . lakukan dengan BMAD atau Spec Kit . dan berikan checklist diakhir ."*

---

## 1. Empirical Root-Cause Findings (BMAD Analyst)

1. **Bitdefender Total Security Quarantine & Behavioral Block (Observed in User Screenshots & Logs)**:
   - `C:\Users\HP OMEN\AppData\Local\Kiri\kiri-win.exe` was quarantined by Bitdefender Antivirus (`Infected item detected`).
   - `C:\Users\HP OMEN\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Kiri.lnk` was quarantined by Bitdefender Antivirus.
   - Bitdefender triggered `Malicious behavior blocked`, causing Windows `CreateProcess` in agent shell calls to return `Access is denied..`.
   - Remaining files observed in `%LOCALAPPDATA%\Kiri` during audit: `bin\`, `wsl\`, `install.sh`, `kiri`, `kiri-admin.ps1`, `kiri-init`, `kiri-linux.tar.gz`, `kiri-win.log`, `kiri.ps1`, `LICENSE`, `NOTICE`, `setup-tools.ps1`, `setup.json` (`kiri-win.exe` absent).
2. **Upstream Path Hardcoding in `libracoder/kiri` v0.2.1 (Verified in Source)**:
   - `installer/windows/kiri.wxs`: Sets `Scope="perUser"` and installs exclusively into `LocalAppDataFolder\Kiri` (`%LOCALAPPDATA%\Kiri`); the `.msi` does not expose a custom directory / `TARGETDIR` property for `D:\`.
   - `crates/kiri-win/src/setup.rs` (`dir()`) & `contrib/windows/kiri.ps1` (`$dir`): Hardcode `$env:LOCALAPPDATA\Kiri` for `setup.json`, logs, WebView2 state, and `bin\`.
   - **Implication for `D:\Kiri`**: Moving Kiri physically off `C:` onto `D:\Kiri` requires either:
     - **Approach A (Recommended — Cleanest Official Semantics)**: Relocate the heavy WSL2 virtual disk (`ext4.vhdx` containing images/containers/volumes) to `D:\Kiri\wsl\kiri` via `wsl --import kiri D:\Kiri\wsl\kiri ... --version 2`, while keeping only the small official launcher binaries (`~150 MB`) in `%LOCALAPPDATA%\Kiri` (only after user whitelists Kiri in Bitdefender).
     - **Approach B (Strict `D:\Kiri` Physical Placement)**: Uninstall Kiri completely from `C:`, extract/stage all Kiri files into `D:\Kiri\`, create an NTFS directory junction `%LOCALAPPDATA%\Kiri -> D:\Kiri` (or run `kiri.ps1` after patching `$dir` / building from source), and add `D:\Kiri\` to Bitdefender exclusions.
3. **Security & UAC Invariant**:
   - UAC (`RunAs` Administrator) does **NOT** bypass Bitdefender Antivirus / Advanced Threat Defense quarantine.
   - Per agent safety rules and `AGENTS.md`, the agent **MUST NOT** disable, modify, or bypass Bitdefender or UAC dialogs.

---

## 2. BMAD Role Architecture & Non-Negotiable Invariants

### Role Ownership
- **Analyst**: Verifies residual files on `C:`, Bitdefender quarantine evidence, and upstream Kiri path logic.
- **Architect**: Defines clean `C:` removal contract and safe `D:\Kiri` placement options (Approach A vs Approach B).
- **Developer**: Executes non-destructive cleanup/install commands **only after** user resolves Bitdefender exclusion & approves UAC/migration option.
- **QA / Safety Officer**: Verifies zero orphaned Kiri state on `C:`, intact `Docker Desktop` (`D:\Docker\bin`) & existing WSL distros (`Ubuntu-22.04`, `Ubuntu`), SHA-256 verification, and `docker --context kiri` execution.

### System Invariants
- **INV-K01 (No AV / UAC Bypass)**: Agent never disables, tampers with, or circumvents Bitdefender Total Security or Windows UAC prompts.
- **INV-K02 (Zero Collateral WSL / Docker Loss)**: Cleanup of `kiri` MUST NOT unregister `Ubuntu-22.04`, `Ubuntu`, or `docker-desktop`, and MUST restore `%USERPROFILE%\.docker\config.json` from `.before-kiri` (preserving user credentials/contexts).
- **INV-K03 (Clean `C:` Removal)**: After uninstall/cleanup, `%LOCALAPPDATA%\Kiri`, Startup `Kiri.lnk`, ARP entry `Kiri`, WSL distro `kiri`, user `PATH` entry, and `kiri` Docker context MUST be absent (unless Approach B uses a deliberate junction verified by the user).
- **INV-K04 (Integrity Verification)**: Any downloaded Kiri `.msi` or binary MUST match its published GitHub Release v0.2.1 SHA-256 (`784314423a5f4723415d7ca08799d3700399a8e3f9d8d026b18a5b15cdfeccf5`).
- **INV-K05 (Non-Blocking EEG Scope)**: Kiri Daemon is an optional developer container runtime; EEG Research Workstation runtime does NOT require Kiri or Docker (`specs/constitution.md` §1.5).

---

## 3. User Scenarios & BDD Acceptance Tests

### User Story 1 — Clean Removal of Quarantined Kiri Installation on `C:` (Priority: P1)
As a developer whose `C:` Kiri installation was broken by Bitdefender quarantine, I want all Kiri files, WSL distro, registry entries, Startup shortcut, and Docker context removed cleanly from `C:` without affecting Docker Desktop or Ubuntu WSL distros.

**Independent Test**: Verify `Test-Path "$env:LOCALAPPDATA\Kiri" -eq $false`, `wsl -l -q` does not contain `kiri` (while `Ubuntu-22.04` and `Ubuntu` remain), and `docker context ls` has no `kiri` entry.

**Acceptance Scenarios**:
1. **Given** partial Kiri artifacts exist in `%LOCALAPPDATA%\Kiri` (`setup.json`, `wsl\kiri`, `bin\`), ARP uninstall registry, and WSL distro `kiri`
   **When** the elevated/authorized cleanup runs (`msiexec /x` or MSI uninstall + `wsl --unregister kiri` + path/context cleanup)
   **Then** `%LOCALAPPDATA%\Kiri` and `Startup\Kiri.lnk` are removed, `kiri` is unregistered from WSL, `%USERPROFILE%\.docker\config.json` is valid JSON, and `Ubuntu-22.04` / `Docker Desktop` remain untouched.

### User Story 2 — Bitdefender Exception & UAC Approval Gate (Priority: P1)
As the workstation owner, I want explicit transparency on why Bitdefender blocked Kiri and what requires my direct action (Bitdefender exclusion + UAC prompt) before placing binaries in `D:\Kiri`.

**Independent Test**: User confirms in Bitdefender GUI (`Protection -> Antivirus -> Manage exceptions`) whether `D:\Kiri\` is trusted or chooses to skip Kiri and use existing `Docker Desktop` (`D:\Docker`).

**Acceptance Scenarios**:
1. **Given** Bitdefender quarantined `kiri-win.exe` and blocked behavioral process spawning
   **When** the user reviews the Bitdefender notification
   **Then** the user either restores/whitelists `D:\Kiri\` in Bitdefender (and approves UAC if running elevated commands) OR declines whitelisting and keeps `Docker Desktop` (`D:\Docker`) as sole container engine.

### User Story 3 — Relocate & Verify Kiri on `D:\Kiri` (Priority: P2)
As a developer wanting container storage/runtime on `D:`, after whitelisting `D:\Kiri` in Bitdefender, I want Kiri installed and verified running from `D:\Kiri`.

**Independent Test**: `docker --context kiri run --rm alpine:latest echo "kiri_d_drive_ok"` succeeds while heavy WSL2 disk (`ext4.vhdx`) resides under `D:\Kiri\wsl\kiri`.

**Acceptance Scenarios**:
1. **Given** `C:` Kiri installation is cleanly removed AND `D:\Kiri\` is excluded in Bitdefender by the user
   **When** Kiri binaries are placed in `D:\Kiri\` (with `%LOCALAPPDATA%\Kiri` junction if using Approach B, or `D:\Kiri\wsl\kiri` VHDX via Approach A) and `kiri-win.exe --background --distro kiri` starts
   **Then** `\\.\pipe\kiri` answers `docker --context kiri version` (`27.5.1`), `docker --context kiri run --rm alpine:latest echo ok` succeeds, and `wsl\kiri\ext4.vhdx` is stored on `D:\Kiri\`.

### Edge Cases
- What if Bitdefender quarantines `kiri-win.exe` again immediately after unpacking to `D:\Kiri\`? Stop immediately (`INV-K01`), do not retry unpacking; report block and keep Docker Desktop active.
- What if `msiexec /x` fails because `kiri-win.exe` was already quarantined (preventing MSI's custom uninstall action)? Run manual non-destructive cleanup (`wsl --unregister kiri`, remove `%LOCALAPPDATA%\Kiri`, restore `.docker\config.json.before-kiri`, clean User `PATH`, delete ARP key if orphaned).
- What if `D:\Kiri` already contains unrelated files? Never overwrite; require empty/dedicated `D:\Kiri` target.

---

## 4. Actionable Cleanup & Migration Procedure (User-Executed with UAC & Bitdefender Exception)

> Because Bitdefender is actively blocking agent-spawned Kiri/uninstall calls (`Access is denied..`) and UAC requires interactive approval, execute Steps 1–3 directly in an **Administrator PowerShell** window after reviewing Bitdefender.

### Step 1 — Clean Removal from `C:` (Run in Administrator PowerShell)
```powershell
# 1. Stop any Kiri processes
Get-Process kiri-win, kiri -ErrorAction SilentlyContinue | Stop-Process -Force

# 2. Clean Docker context / builder / config backup
$docker = (Get-Command docker.exe -ErrorAction SilentlyContinue).Source
if ($docker) {
  if ((& $docker context show 2>$null) -eq "kiri") { & $docker context use default | Out-Null }
  & $docker buildx rm kiri-build 2>$null | Out-Null
  & $docker context rm -f kiri 2>$null | Out-Null
}
$beforeCfg = "$env:USERPROFILE\.docker\config.json.before-kiri"
if (Test-Path $beforeCfg) { Move-Item $beforeCfg "$env:USERPROFILE\.docker\config.json" -Force }

# 3. Unregister Kiri WSL2 distro (leaves Ubuntu-22.04 and Ubuntu untouched)
wsl.exe --terminate kiri 2>$null
wsl.exe --unregister kiri 2>$null

# 4. Uninstall MSI product if registered, then remove remaining C: files & Startup link
Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue |
  ForEach-Object { Get-ItemProperty $_.PSPath } |
  Where-Object { $_.DisplayName -eq 'Kiri' } |
  ForEach-Object {
    if ($_.PSChildName -match '^\{.*\}$') {
      Start-Process msiexec.exe -ArgumentList "/x $($_.PSChildName) /qn /norestart" -Wait
    }
  }
Remove-Item "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Kiri.lnk" -Force -ErrorAction SilentlyContinue
Remove-Item "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\Kiri.lnk" -Force -ErrorAction SilentlyContinue
Remove-Item "$env:LOCALAPPDATA\Kiri" -Recurse -Force -ErrorAction SilentlyContinue

# 5. Remove %LOCALAPPDATA%\Kiri\bin from User PATH
$kiriBin = Join-Path $env:LOCALAPPDATA "Kiri\bin"
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Environment", $true)
if ($key -and ($key.GetValueNames() -contains "Path")) {
  $kind = $key.GetValueKind("Path")
  $raw = [string]$key.GetValue("Path", "", [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  $parts = @($raw -split ";" | Where-Object { $_ -and $_ -ne $kiriBin -and ([Environment]::ExpandEnvironmentVariables($_) -ne $kiriBin) })
  $key.SetValue("Path", ($parts -join ";"), $kind)
  $key.Close()
}
```

### Step 2 — Bitdefender Exception (Manual GUI Step by User)
1. Open **Bitdefender Total Security** -> **Protection** -> **Antivirus** -> **Settings** -> **Manage exceptions**.
2. Add `D:\Kiri\` (and `D:\Kiri\kiri-win.exe` if using Approach B, or `%LOCALAPPDATA%\Kiri\` if using Approach A) ONLY if you explicitly trust `libracoder/kiri` v0.2.1. *(If you prefer not to whitelist an unsigned binary, stop after Step 1 and use existing `Docker Desktop` in `D:\Docker`.)*

### Step 3 — Install to `D:\Kiri` (After Step 1 & Step 2)
```powershell
# Approach B (Full physical relocation to D:\Kiri via MSI admin extract + Junction):
$stage = Join-Path $env:TEMP "kiri-d-setup"
New-Item -ItemType Directory -Force $stage, "D:\Kiri", "D:\Kiri\wsl\kiri" | Out-Null
$msi = Join-Path $stage "Kiri-0.2.1-x86_64.msi"
Invoke-WebRequest -Uri "https://github.com/libracoder/kiri/releases/download/v0.2.1/Kiri-0.2.1-x86_64.msi" -OutFile $msi
if ((Get-FileHash $msi -Algorithm SHA256).Hash.ToLower() -ne "784314423a5f4723415d7ca08799d3700399a8e3f9d8d026b18a5b15cdfeccf5") { throw "SHA256 mismatch!" }

# Extract MSI payload to D:\Kiri without writing binaries to C: (MSI /a extracts under LocalApp\Kiri)
Start-Process msiexec.exe -ArgumentList "/a `"$msi`" /qn TARGETDIR=`"$stage\extract`"" -Wait
$kiriSrc = (Get-ChildItem "$stage\extract" -Filter "kiri-win.exe" -Recurse | Select-Object -First 1).DirectoryName
Copy-Item "$kiriSrc\*" "D:\Kiri\" -Recurse -Force

# Create NTFS Junction so kiri-win.exe & setup-tools.ps1 resolve %LOCALAPPDATA%\Kiri -> D:\Kiri physically on D:
New-Item -ItemType Junction -Path "$env:LOCALAPPDATA\Kiri" -Target "D:\Kiri" | Out-Null

# Import WSL2 distro onto D:\Kiri\wsl\kiri and finish setup
wsl.exe --import kiri "D:\Kiri\wsl\kiri" "D:\Kiri\kiri-linux.tar.gz" --version 2
wsl.exe -d kiri -u root -- /usr/local/bin/kiri-start
[IO.File]::WriteAllText("D:\Kiri\setup.json", (@{ done=$true; linux="kiri"; distro="kiri" } | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
powershell -ExecutionPolicy Bypass -File "D:\Kiri\setup-tools.ps1" -Bundle "$env:LOCALAPPDATA\Kiri"

# Launch & Verify
Start-Process "D:\Kiri\kiri-win.exe" -ArgumentList "--background","--distro","kiri"
Start-Sleep -Seconds 3
& "D:\Kiri\bin\docker.exe" --context kiri run --rm alpine:latest echo "kiri_d_drive_ok"
Remove-Item $stage -Recurse -Force
```

---

## 5. Measurable Success Criteria
- **SC-001**: `Test-Path "$env:LOCALAPPDATA\Kiri"` is `$false` (or points exclusively as a Junction to `D:\Kiri`).
- **SC-002**: `wsl -l -v` shows `Ubuntu-22.04` and `Ubuntu` intact, and `kiri` VHDX resides at `D:\Kiri\wsl\kiri\ext4.vhdx`.
- **SC-003**: `D:\Kiri\bin\docker.exe --context kiri run --rm alpine:latest echo "kiri_d_drive_ok"` outputs `kiri_d_drive_ok` with zero Bitdefender quarantine events.
