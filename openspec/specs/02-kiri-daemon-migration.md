# OpenSpec / BMAD Contract 02: Kiri Daemon Cleanup (`C:`) & `D:\Kiri` Migration

- **Canonical Spec**: [specs/002-kiri-daemon-migration.md](../../specs/002-kiri-daemon-migration.md)
- **Status**: `PASS / Verified` (`2026-11-18`)
- **BMAD Gates**:
  1. **Analyst**: Verified Bitdefender quarantined earlier `C:` installation (`kiri-win.exe`, `Kiri.lnk`) and verified `libracoder/kiri` v0.2.1 hardcodes `%LOCALAPPDATA%\Kiri`.
  2. **Architect**: Defined clean `C:` teardown + physical `D:\Kiri` relocation via MSI `/a` extraction (`extract\LocalApp\Kiri`), NTFS Junction (`%LOCALAPPDATA%\Kiri -> D:\Kiri`), and `D:\Kiri\wsl\kiri\ext4.vhdx`.
  3. **Developer**: After user cleaned `C:` with UAC and allowed Bitdefender, extracted verified v0.2.1 payload (`SHA256` match) to `D:\Kiri`, imported WSL2 `kiri` distro onto `D:\Kiri\wsl\kiri`, executed `setup-tools.ps1` (`TASK 0`–`TASK 4`), and launched `D:\Kiri\kiri-win.exe`.
  4. **QA / Safety**: Verified `D:\Kiri\kiri-win.exe` running (PID `44708`), `Kiri Server READY: 27.5.1`, `wsl -l -v` (`kiri Running 2` alongside intact `Ubuntu-22.04`, `docker-desktop`, `Ubuntu`), `D:\Kiri\wsl\kiri\ext4.vhdx` present, and `docker --context kiri run --rm alpine:latest echo "kiri_d_drive_ok"` passing.
