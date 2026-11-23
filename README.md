# EEG Research Workstation (Windows Offline)

[![DevSecOps Guard & CI Verification](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/devsecops.yml/badge.svg)](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/devsecops.yml)
[![Build & Publish Windows Release](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/release.yml/badge.svg)](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/release.yml)
[![Latest Release](https://img.shields.io/github/v/release/Adrian463588/eeg-research-workstation?label=Release)](https://github.com/Adrian463588/eeg-research-workstation/releases/latest)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%2011%20x64-0B0C0F)](#install--rilis-terbaru-1-klik--windows-11-x64)

Aplikasi desktop riset EEG **offline-first** untuk Windows 11 x64 yang mencakup ingesti rekaman EEG multi-format (1–32+ channel), inspeksi sinyal multichannel real-time, preprocessing MNE deterministik, ekstraksi fitur Apache Parquet, analisis EDA & korelasi `32×32`, uji hipotesis / ANOVA bebas pseudoreplikasi, pelatihan model ML & Deep Learning (*subject-disjoint* LOSO), hingga inferensi **ONNX Runtime** lokal tanpa layanan cloud.

> **Peringatan Scope Riset:** **RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS.** Hasil klasifikasi, korelasi sensor-space, dan uji statistik tidak dimaksudkan untuk diagnosis medis maupun penggunaan komersial klinis.

---

## Daftar Isi

1. [Install & Rilis Terbaru (1-Klik — Windows 11 x64)](#install--rilis-terbaru-1-klik--windows-11-x64)
2. [Tentang Project](#tentang-project)
3. [Alur Pengguna (User Flow Diagram)](#alur-pengguna-user-flow-diagram)
4. [Arsitektur Sistem](#arsitektur-sistem)
5. [Cara Menggunakan Aplikasi (End-to-End)](#cara-menggunakan-aplikasi-end-to-end)
6. [Fitur Lengkap & Screenshot](#fitur-lengkap--screenshot)
7. [Struktur Repositori](#struktur-repositori)
8. [Pengembangan & Pengujian Lokal](#pengembangan--pengujian-lokal)
9. [Lisensi & Ketentuan Penggunaan](#lisensi--ketentuan-penggunaan)

---

## Install & Rilis Terbaru (1-Klik — Windows 11 x64)

> **Target Rilis Terbaru — [`v0.8.0` (`EEG Research Workstation v0.8.0 — Interactive QEEG Explorer, Brain Movie & 5-Step Batch Workflow`)](https://github.com/Adrian463588/eeg-research-workstation/releases/tag/v0.8.0)** · [*Catatan Rilis (`CHANGELOG.md`)*](CHANGELOG.md) · [*Panduan PDF Offline (`docs/manual/`)*](docs/manual/USER_MANUAL.md) · *(Publikasi GitHub Release `v0.8.0` menunggu merge ke `main`; rilis publik terbaru saat ini di Releases dapat dilihat di halaman Releases.)*
> - **Pembaruan v0.8.0 (Sprint 11–12 & Batch Redesign):** Perbaikan validasi record biner EDF/BDF (`CORRUPT_SOURCE`), pemetaan lokasi sensor tervalidasi (`standard_1020`, `MONTAGE_REVIEW_REQUIRED` -> 1-klik proposal 10–20, isolasi `Add_lead`), **EEG32 sub-band preset** (`Delta`, `Theta`, `Alpha1/2`, `Beta1/2`), **Interactive QEEG Explorer** (seleksi interval waveform -> recompute Welch PSD, topomap & tabel daya, overlay *Raw vs Cleaned* berpenjaga, mode *Butterfly*, kursor ganda + spektrogram STFT, dan *Brain Movie* skala tetap), serta **Batch EEG 5-Step Guided Workflow** (`Step 1` Scan -> `Step 5` Review & Start).
> - **Pembaruan v0.6.0 (Sprint 10):** Kontinuitas **Batch -> Research Workbench** otomatis via verifikasi SHA-256 (`find_linked_research_workspaces`), inspeksi cepat peserta `SKIPPED/FAILED`, onboarding kontekstual non-modal, serta **Offline Help Center (`F1`)** + [**Manual PDF 15 halaman (`EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`)**](docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf).

Unduhan rilis tersedia di [**GitHub Releases**](https://github.com/Adrian463588/eeg-research-workstation/releases) setelah tag `v0.8.0` dipublikasikan dari `main`.

### Opsi 1 — Download Langsung Portable App (Paling Mudah, Tanpa Rust / Node.js)

1. Unduh portable Windows x64 (`v0.8.0`):
   - [**Download `EEG-Research-Workstation-v0.8.0-win64-offline-portable.zip`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.8.0/EEG-Research-Workstation-v0.8.0-win64-offline-portable.zip)
   - [*Checksums (`SHA256SUMS.txt`)*](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.8.0/SHA256SUMS.txt) · [*Semua Release*](https://github.com/Adrian463588/eeg-research-workstation/releases)
2. Ekstrak folder ZIP ke lokasi kerja Anda (misalnya `Desktop` atau `Documents`).
3. Klik ganda **`Run-EEG-Workstation.bat`**. Paket menyertakan Python 3.12, dependensi ilmiah yang dikunci, serta **`resources/docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`**. Windows perlu WebView2 x64 agar aplikasi dapat dibuka.

### Opsi 2 — Windows Installer (`.exe` Setup)

1. [**Download `EEG-Research-Workstation-v0.8.0-win64-setup.exe`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.8.0/EEG-Research-Workstation-v0.8.0-win64-setup.exe)
2. Klik ganda installer `.exe` dan ikuti wizard (`Next -> Install`). Bundel source sidecar Python ikut terpasang di folder aplikasi (`resources/python/eeg_worker/`).
3. Jalankan `run-workstation.ps1` dari folder instalasi untuk menyiapkan dependensi Python. Jika dependensi belum tersedia di cache lokal, tahap ini membutuhkan jaringan.

### Opsi 3 — 1-Baris PowerShell Installer + Shortcut Desktop (`gh` CLI)

Untuk kolaborator yang telah memiliki akses ke repositori private melalui `gh` CLI:

```powershell
gh repo clone Adrian463588/eeg-research-workstation
cd eeg-research-workstation
powershell -ExecutionPolicy Bypass -File .\scripts\install-latest.ps1
```

Skrip `install-latest.ps1` otomatis mengunduh release terbaru, memverifikasi integritas `SHA256SUMS.txt`, mengekstrak ke `%LOCALAPPDATA%\EEG-Research-Workstation`, membuat shortcut Desktop **`EEG Research Workstation`**, menyiapkan sidecar Python, dan langsung membuka aplikasi. *(Untuk menjalankan dari source lokal secara langsung, gunakan `.\scripts\run-workstation.ps1`.)*

---

## Tentang Project

**EEG Research Workstation** dirancang sebagai platform analisis EEG riset end-to-end berbasis arsitektur **modular monolith** offline dengan prinsip **Spec-Driven Development** (Spec Kit + BMAD) serta jaminan ilmiah dan keamanan data:

- **Integritas Data Mentah (`INV-01`)**: File rekaman asli (`.edf`, `.bdf`, `.vhdr`, `.set`, `.fif`, `.csv`, `.xlsx`, atau arsip `.rar` terkontrol) disalin dengan izin baca-saja (*read-only*) dan dicatat digest **SHA-256** pada database SQLite sebelum pemrosesan apa pun.
- **Pemisahan Asinkron UI & Komputasi Berat**: Pemrosesan sinyal MNE, ICA, pelatihan PyTorch/scikit-learn, dan analisis statistik berjalan di proses pekerja terpisah di latar belakang via `JobManager` Rust + event progress streaming agar jendela Windows tidak mengalami *Not Responding*.
- **Pencegahan Pseudoreplikasi & Kebocoran Data (`INV-04`)**:
  - Split pelatihan (`LeaveOneGroupOut` / `GroupKFold`) dikelompokkan ketat berdasarkan `participant_id` **sebelum** pembuatan jendela waktu (*overlapping epochs*).
  - Uji inferensi statistik dan ANOVA diagregasi di tingkat `participant_id`; rekaman tunggal tak berlabel otomatis berstatus **`NOT_ESTIMABLE`** daripada mensintesis label fiktif.
- **Kepatuhan Unit Fisik & Paritas ONNX (`INV-05`)**: Seluruh sinyal internal dinormalisasi ke SI Volts (`µV` pada tampilan), rasio asimetri frontal menangani derivasi *linked-ear* (`F3-A1` / `F4-A2`), dan ekspor ONNX wajib lolos uji paritas `max_abs_diff <= 1e-5` serta mendukung guardrail **`ABSTAIN`** bila QC gagal atau urutan channel tidak cocok.

---

## Alur Pengguna (User Flow Diagram)

```mermaid
flowchart TD
    Start(["Entry Point<br/>eeg-research-workstation.exe / Run-EEG-Workstation.bat<br/>main.rs -> lib.rs::run -> App.tsx"]) --> Boot["Hidrasi Offline SQLite WAL<br/>OverviewSkeleton + Muat Preferensi & Workspace Aktif"]
    Boot --> EmptyOrSession{"SQLite Punya Rekaman<br/>atau Rute Tersimpan?"}

    EmptyOrSession -->|"Kosong / First Launch"| Goal["Welcome Goal Selector + EmptyState<br/>Single EEG · Multiple Participants · Continue Research · Maybe Later"]
    EmptyOrSession -->|"Terisi / Sesi Aktif"| S3["02 Overview<br/>Pipeline Stepper · Recommended Next Step<br/>Saved Recording Switcher & Clear Session"]

    Goal -->|"Process a Single EEG Recording"| S1["01 Import<br/>Drag-and-Drop / Browse EDF, BDF, VHDR, SET, FIF, CSV, XLSX, RAR / Sampel"]
    Goal -->|"Process Multiple Participants"| B1["Batch EEG 5-Step Wizard<br/>Step 1 Scan · Step 2 Overview · Step 3 Participants<br/>Step 4 Configure & Output · Step 5 Review & Start"]
    Goal -->|"Continue Previous Research / Recent"| RW["Research Workbench<br/>Active Research Workspace · Readiness Checklist<br/>Overview · Timeline · Metadata · QC Review · Features · Statistics · Report"]

    S1 -->|"> 1 File / Folder"| B1
    S1 --> S2["Probe & SHA-256 Read-Only Lock<br/>Wizard Mapping CSV/XLSX 50 Baris"]
    S2 --> S3

    Nav(["Global Shell Navigation<br/>Sidebar · Dockable Checklist · Anchored Spotlight <=3 Steps"]) -.-> S1
    Nav -.-> S3
    Nav -.-> B1
    Nav -.-> RW
    Nav -.-> Help["Offline Help Center F1 + PDF User Manual<br/>open_user_manual -> resources/docs/*.pdf"]
    Nav -.-> Sys["10 Settings<br/>Sidecar Python/MNE/ORT · Restart Guidance<br/>Offline Manual Card · Backup SQLite DB"]

    S3 -->|"Recommended / Tab"| S4["03 Signal Explorer<br/>Window 5s/10s/20s · Scrubber · Gain · Montage<br/>Toggle Bad Channel & Modal Anotasi"]
    S4 --> S5["04 Preprocessing<br/>Stack 7-Step MNE Reversibel<br/>JobProgress Cancel / Retry · Before vs After"]
    S5 -->|"Opsional QC Pass"| ExpClean["Export Clean EEG Package<br/>FIF, NPY Epoch & ZIP + Open Folder"]
    S5 -->|"Clean EDF/BDF"| QEEG["QEEG Brain Mapping<br/>Montage review · Welch band power · Paired maps<br/>PNG / SVG / PDF / CSV / Parquet"]
    QEEG --> Linked["Interactive QEEG Explorer<br/>Pilih kanal dan interval EEG · PSD dan peta terhubung<br/>Raw/cleaned · Brain movie · Ekspor interval"]
    S5 --> S6["05 Feature Explorer<br/>Welch PSD Ter-Cache · Time-Domain Stats<br/>Parquet/CSV Schema & Export + Open Folder"]
    S6 --> S7["06 Statistics & EDA<br/>EDA Ter-Cache · Heatmap 32x32 · Uji Guarded NOT_ESTIMABLE<br/>Export CSV / XLSX / PDF / HTML + Open Folder"]
    S6 --> S8["07 Datasets & Labels<br/>Skor PSS & Tahap / 6-Subjek Demo<br/>Audit Split LOSO / GroupKFold 0 Shared Subjects"]

    B1 --> B2["Review Inventaris + Spotlight Step 1-2<br/>Disambiguasi EDF/BDF · Exclude/Skipped · Approval"]
    B2 --> B3["COMPLETED / COMPLETED_WITH_ERRORS<br/>Inspect N Skipped/Failed · Auto SHA-256 Workspace Lookup"]
    B3 -->|"Continue Research: 1 VALID"| RW
    B3 -->|"Map band power"| QEEG
    B3 -->|"Continue Research: >1 / 0 / Recovery"| RWPick["Explicit Chooser · 1-Click Pre-filled Create<br/>atau Recovery MISSING/STALE/CORRUPT"]
    RWPick --> RW
    RW -->|"Apply Existing ONNX"| InfExt["Evaluasi Model Eksternal<br/>PREDICTED / ABSTAIN Guard"]
    RW -->|"Build Phase Dataset"| S9
    RW -->|"Verified timeline / matched sessions"| QEEG

    S8 -->|"Proceed to Model Training"| S9["08 Models Workbench<br/>Track A SVM-RBF / RF / LDA · Track B EEGNet-v4<br/>Leaderboard SQLite & Inspect in Results"]
    S9 --> S10["09 Results & Guard<br/>Banner Non-Diagnostik · Paritas ONNX <= 1e-5<br/>Ref Test PREDICTED / Mismatch ABSTAIN · PDF/CSV/Parquet + Open Folder"]
```

---

## Arsitektur Sistem

Aplikasi dibagi ke dalam tiga lapisan terisolasi dengan batas kontrak yang jelas antara antarmuka pengguna, *control plane* Rust, dan *worker* ilmiah Python:

```mermaid
flowchart TD
    subgraph Desktop["Lapisan 1: Desktop Host (Windows 11 x64)"]
        direction LR
        UI["React 19 + TS + Tailwind<br/>12 Halaman Workstation"] <--> IPC["Tauri v2 IPC<br/>Command & JobProgress"]
    end

    subgraph RustCore["Lapisan 2: Rust Control Plane (crates/core & src-tauri)"]
        direction LR
        JM["Async JobManager<br/>Watchdog & Cancel Tree"] --- SB["Path Sandbox<br/>SHA-256 Read-Only Lock"]
        SB --- DB["SQLite WAL Ledger<br/>19 Tabel + Batch State"]
        DB --- SC["SidecarRunner JSONL<br/>Batas 64KB, Zero Shell"]
    end

    subgraph PyWorker["Lapisan 3: Isolated Python 3.12 Worker (python/eeg_worker)"]
        direction LR
        MNE["MNE + edfio + rarfile<br/>Ingest, Clean & Batch"] ~~~ SCI["SciPy + statsmodels<br/>PSD, EDA, Corr & ANOVA"]
        SCI ~~~ ML["sklearn + PyTorch + ORT<br/>LOSO & Paritas <= 1e-5"]
    end

    Desktop <--> RustCore
    RustCore <--> PyWorker
```

| Komponen | Teknologi & Peran |
| --- | --- |
| **Desktop Shell** | `Tauri v2`, `React 19`, `TypeScript 5.8`, `Tailwind CSS v4`, `Lucide Icons` (`#0B0C0F` / `#17191E` / `#E5484D`) |
| **Rust Core** | `rusqlite` (SQLite WAL `001_init.sql` 12 tabel + `002_statistics_eda.sql` 7 tabel), path canonicalization guard, process-tree cancellation (`taskkill /T /F`), hash SHA-256 |
| **Python Sidecar** | `uv` locked Python 3.12 (`mne`, `edfio`, `rarfile`, `scipy`, `statsmodels`, `pandas`, `pyarrow`, `openpyxl`, `scikit-learn`, `torch`, `braindecode`, `onnx`, `onnxruntime`, `skl2onnx`) |
| **CI & Packaging** | GitHub Actions (`devsecops.yml` + `release.yml`), Tauri NSIS x64 bundler + portable ZIP & `SHA256SUMS.txt` |

---

## Cara Menggunakan Aplikasi (End-to-End)

### Jika validasi EDF/BDF tertahan

Klik **Inspect File Details** untuk melihat format biner, jumlah record, durasi tervalidasi, dan SHA-256. File yang lengkap dapat dilanjutkan melalui **Validate & Import**. Format yang tidak cocok dengan ekstensi memerlukan ekspor yang benar melalui **Choose Alternative Recording**. Gunakan **Retry Validation** setelah memilih atau memperbaiki sumber dari perangkat.

Jika muncul **Review Partial Import**, peneliti dapat menyetujui pengambilan record utuh yang tersedia. Aplikasi menyimpan FIF dan manifest berlabel tidak lengkap di `data/partial/`. Analisis standar dan batch tetap memerlukan rekaman lengkap. [Audit dan batas verifikasi](docs/EEG32_IMPORT_FINAL_VERIFICATION.md).

### Interactive QEEG Explorer (Sprint 12)

Setelah cleaning EDF/BDF atau membuka hasil batch, buka **QEEG Brain Mapping** dan klik **Inspect electrodes**. Untuk label seperti `Fp1-A1`, periksa usulan lokasi dan referensi di **Review channel positions and reference labels**. Jika sesuai dengan pemasangan, pilih montage standar, isi peninjau, lalu aktifkan penggunaan usulan dan pengecualian posisi yang tidak terverifikasi. Lead yang belum punya posisi tetap dapat diperiksa secara numerik.

Klik **Open linked signal explorer**. Pilih kanal, seret pada waveform atau isi waktu awal/akhir, lalu tunggu status **UPDATING** selesai. Peta, PSD, dan tabel memakai sampel pada interval yang sama. Mode **Both** tersedia bila sampel, kanal, unit, dan referensi raw/cleaned sejajar. **Waveform tools** membuka spektrogram, kursor pengukuran, filter band, dan penanda QC. **Brain movie** menghitung maksimal 24 jendela yang diukur dengan skala warna tetap.

File EDF/BDF dengan jumlah record yang tidak sesuai akan dilaporkan sebagai `CORRUPT_SOURCE`. Gunakan ekspor sumber yang terverifikasi. Ekspor interval melalui **Open interval exports**.

### QEEG Brain Mapping (Sprint 11)

Setelah membersihkan EDF/BDF, pilih **Map band power** di Preprocessing, lalu **Use current cleaned recording**. Untuk beberapa peserta, buka batch yang sudah selesai atau lanjutkan dari **Research Workbench**. Peta kondisi memerlukan interval yang sudah disetujui di **Timeline**.

Periksa elektroda, konfigurasi Welch, dan rentang referensi sebelum menjalankan analisis. Jika koordinat rekaman belum lengkap, pilih montage standar hanya setelah peneliti memeriksa kecocokan setiap label. Tabel daya tersedia saat peta tidak dapat dibuat. Band di luar passband dilaporkan tidak tersedia. Untuk perbandingan, tambahkan dua pilihan peserta yang sama dalam urutan sebelum dan sesudah, lalu isikan peninjau pasangan.

Titik pada topomap menandai elektroda yang dipakai. Setiap pita punya colorbar sendiri. Area dekat tepi kepala memakai ekstrapolasi yang dicatat di manifest. Peta sebelum/sesudah memakai skala bersama, sementara peta selisih memakai skala simetris terhadap nol. Selisih daya relatif memakai poin persentase (`pp`).

Pilih **View results**, lalu **Open export folder** untuk PNG, SVG, PDF, CSV, Parquet, dan manifest reproduksibilitas. **Resume latest job** memeriksa ulang masukan serta menggunakan kembali keluaran lengkap dengan checksum yang cocok. Skor-Z normatif memerlukan referensi yang tervalidasi.

### Batch EEG (5-Step Guided Workflow)

Buka **Batch EEG**, ikuti 5 langkah terpandu: **Step 1 (Import / Scan)** memindai folder, `.zip`, `.rar`, atau beberapa file `.edf`/`.bdf`/`.fif`; **Step 2 (Research Overview)** menampilkan ringkasan channel dan durasi; **Step 3 (Review Participants)** menyediakan tabel padat 30+ baris yang dapat disaring serta disambiguasi EDF/BDF & penandaan grup/visit massal atau per baris; **Step 4 (Configure & Output)** menentukan direktori hasil terpisah dan prasyarat opsional; **Step 5 (Review & Start)** menampilkan *blocker jump* sebelum mengeksekusi **Start batch processing**. **Resume saved batch** memverifikasi dan menggunakan kembali keluaran yang sudah selesai pada folder `batch-*`.

RAR menggunakan UnRAR lokal atau `tar.exe` Windows apabila format arsipnya didukung. Arsip bersarang dan file vendor dicatat di inventaris tanpa dibuka otomatis. Hasil EEG, QC, Parquet, CSV dan HTML tersimpan di komputer pengguna.

Folder `cohort/` menyimpan statistik deskriptif berdasarkan rerata peserta, korelasi fitur kanal, dataset Parquet dan indeks epoch untuk ML. Untuk uji beda/ANOVA, gunakan template pemetaan `participant_id`, `recording_id`, dan `condition` yang telah diverifikasi. Korelasi gelombang antarpartisipan memerlukan `alignment_group` dan `alignment_offset_s`. Offset positif berarti sampel pertama rekaman itu terjadi lebih lambat dalam waktu bersama. Laju sampling harus sama.

1. **Impor Rekaman (`01 Import`)**: Klik **Browse Native File** / pilih folder rekaman untuk memindai `.edf`, `.bdf`, `.vhdr`, `.set`, `.fif`, `.csv`, `.xlsx`, atau arsip `.rar`. Untuk file CSV/XLSX, petakan kolom waktu, unit (`µV`/`mV`/`V`), dan sampling rate lewat **CSV Time-Series Mapping Wizard** lalu klik **Validate & Import**.
2. **Tinjau Metadata & Sinyal (`02 Overview` & `03 Signal Explorer`)**: Verifikasi durasi, frekuensi sampling (`sfreq`), jumlah channel, preview waveform single-stroke bebas distorsi garis ganda, ubah montage (`As recorded`, `Average Reference`, `Bipolar Longitudinal`), atau tandai channel rusak (*bad*) dan marker anotasi.
3. **Pembersihan Sinyal (`04 Preprocessing`)**: Atur langkah pipeline (Auto QC, Interpolasi bila posisi sensor valid, Band-pass 1–40 Hz, Notch 50 Hz, CAR, FastICA bila channel EOG valid tersedia, serta Windowing Epoch) dan klik **Run Auto-Cleaning**. Anda juga dapat mengekspor arsip **Clean EEG Package ZIP** jika QC lulus.
4. **Analisis Spektral & Fitur (`05 Feature Explorer`)**: Tinjau Welch PSD terkalibrasi (`µV²/Hz` atau `%/Hz`), periksa tabel deskriptif fitur per domain, dan klik **Export Features (Parquet / CSV)**.
5. **Statistik Deskriptif, Korelasi `32×32` & Uji Hipotesis (`06 Statistics & EDA`)**: Tinjau histogram/boxplot kuartil per channel, inspeksi pasangan channel pada heatmap korelasi Pearson/Spearman (`496` pasangan untuk 32 channel), jalankan uji statistik tingkat partisipan / ANOVA (dengan guard `NOT_ESTIMABLE` bila label belum tersedia), serta ekspor laporan ke **CSV, XLSX, PDF, dan HTML**.
6. **Susun Dataset & Pelatihan Model (`07 Datasets & Labels` & `08 Models`)**: Tetapkan label kondisi/skor PSS (atau generate studi sintetis multi-subjek), verifikasi split LOSO bebas kebocoran (`0 shared subjects`), lalu latih Classical ML (`SVM-RBF`, `Random Forest`, `LDA`) atau Deep Learning (`CleanEEGNet`).
7. **Verifikasi ONNX & Ekspor Laporan (`09 Results` & `10 Settings`)**: Validasi paritas model Python vs ONNX (`<= 1e-5`), uji penolakan otomatis (`ABSTAIN`) saat channel atau QC menyimpang, ekspor laporan riset PDF/CSV, atau buat cadangan database SQLite via **Backup SQLite DB**.

---

## Fitur Lengkap & Screenshot

> Catatan: Tangkapan layar di bawah berasal dari arsitektur desain antarmuka [FigCraft](design/EEG-Research-Workstation.figcraft) pada [`design/exports/`](design/exports/). Urutan sidebar pada aplikasi rilis menempatkan **`06 Statistics & EDA`** setelah `05 Feature Explorer`, diikuti `07 Datasets & Labels` hingga `10 Settings`.

### Batch · Multi-Participant Batch Pipeline 5-Step (`Batch EEG`)
Wizard 5 langkah (*Scan Sources -> Research Overview -> Review Participants -> Configure & Output -> Review & Start*) dengan pemindaian aman folder lokal, `.zip`, `.rar`, maupun multi-file `.edf`/`.bdf`/`.fif` (`batch_sources.py`), perlindungan traversal/bom kompresi, tabel peserta terkompaksi dengan paginasi, pencarian, Undo metadata, disambiguasi eksplisit pasangan EDF/BDF, tombol lompat ke *blocker* dari Step 5, checkpoint SQLite (`Resume saved batch`), serta agregasi `cohort/`. *(Antarmuka pada [`BatchScreen.tsx`](apps/desktop/src/screens/BatchScreen.tsx) & [`components/batch/`](apps/desktop/src/components/batch/); spesifikasi [`specs/batch-eeg-uiux-redesign/`](specs/batch-eeg-uiux-redesign/).)*

![Batch EEG 5-Step Review](design/exports/after-batch-step3.png)

### QEEG Brain Mapping & Interactive Signal Explorer (`QEEG Brain Mapping`)
Perbaikan pemeriksaan jumlah record biner EDF/BDF (`CORRUPT_SOURCE`), pemisahan peninjauan posisi scalp dari referensi elektrik (`Review channel positions and reference labels`), preset pita **EEG32 sub-band** (`Delta`, `Theta`, `Alpha1`, `Alpha2`, `Beta1`, `Beta2`) di samping pita standar 5-band, panel **Channels and QC** terfilter region dengan lencana `GOOD/REVIEW/BAD/UNKNOWN` dan tombol `Select valid EEG`, serta **Interactive QEEG Explorer** yang menghubungkan drag/input rentang waktu waveform dengan Welch PSD (`Linear` / `Log₁₀`), peta topografi *GridSpec* tanpa tumpang tindih label skala, perbandingan *Raw vs Cleaned* berpenjaga, mode *Butterfly*, kursor ganda (`~Hz`), spektrogram STFT, dan pemutaran *Brain Movie* skala tetap (`<= 24` jendela). *(Spesifikasi [`specs/sprint-12-qeeg-interactive/`](specs/sprint-12-qeeg-interactive/).)*

![Interactive QEEG Explorer](design/exports/s12-native-overlay-spectrogram.png)

[Lihat topomap dari uji Windows dengan sinyal sintetis](design/exports/s12-native-topomap.png).

### 01 · Multi-Format Ingestion & SHA-256 Lock (`01 Import`)
Validasi file native & tabular (`.edf`, `.bdf`, `.vhdr`, `.set`, `.fif`, `.csv`, `.xlsx`, arsip `.rar` & pemindaian folder rekursif), deteksi tanda tangan container, preview 50 baris awal CSV, serta penyalinan read-only berhash SHA-256.

![01 Import](design/exports/01-import.png)

### 02 · Session Overview & Pipeline Stepper (`02 Overview`)
Pelacak progres alur kerja (`Raw Ingested` -> `Signal Read` -> `Epochs Saved` -> `EDA Features`), kartu KPI rekaman, pratinjau sinyal 4 channel (`µV`) bebas garis ganda, inventaris RMS channel, dan linimasa anotasi.

![02 Overview](design/exports/02-overview.png)

### 03 · Multichannel Signal Explorer (`03 Signal Explorer`)
Browser trace multichannel berbasis *decimated min-max* (`< 1 MB` per jendela pan/zoom), pengatur gain (`µV/div`), switch montage (*As recorded*, *Average Reference*, *Bipolar Longitudinal*), scrubber linimasa, inspector bad-channel, dan modal penandaan event SQLite.

![03 Signal Explorer](design/exports/03-signal-explorer.png)

### 04 · Reversible Auto-Cleaning & Clean EEG Export (`04 Preprocessing`)
Tumpukan pembersihan MNE yang dapat dibalik per tahap (`Auto QC`, `Interpolation`, `Band-pass`, `Notch`, `CAR`, `FastICA` tergating EOG, `Epoching`), pratinjau *Before vs After* (dashed baseline vs solid cleaned trace), progres job asinkron dengan tombol **Cancel Job**, serta **Clean EEG Package ZIP**.

![04 Preprocessing](design/exports/04-preprocessing.png)

### 05 · Welch PSD & Feature Explorer (`05 Feature Explorer`)
Kurva kepadatan spektral daya Welch (`µV²/Hz` / `%/Hz`, batas Nyquist terkalibrasi), ringkasan pita frekuensi (`delta`–`gamma`), fitur time-domain (*mean*, *SD*, *variance*, *RMS*, *PTP*, *line length*, *ZCR*, Hjorth *Activity/Mobility/Complexity*, entropi spektral, dan asimetri frontal `faa_f4_f3`), serta ekspor Apache Parquet & CSV.

![05 Feature Explorer](design/exports/05-feature-explorer.png)

### 06 · Statistics, Correlation `32×32` & EDA (`06 Statistics & EDA`)
Statistik deskriptif per channel (dengan histogram & kuartil Q1/Median/Q3), heatmap korelasi `N×N` Pearson/Spearman (`496` pasangan unik pada EEG 32-channel dengan flag *zero-variance* dan caveat non-kausal), uji hipotesis & ANOVA berbasis `participant_id` (`t`-test, Mann-Whitney, Wilcoxon, 1-Way/Welch/RM-ANOVA, MixedLM, Tukey HSD, koreksi FDR-BH/Holm/Bonferroni), serta ekspor multi-format **CSV, XLSX, PDF, dan HTML**.

![06 Statistics and EDA](design/exports/10-statistics-eda.png)

### 07 · Datasets, Stress Labels & Leakage Guard (`07 Datasets & Labels`)
Registrasi pseudonim partisipan, penetapan tahap protokol & ambang PSS, generator studi sintetis multi-subjek, serta pembangun snapshot dataset dengan audit wajib **0 shared subjects** sebelum windowing.

![07 Datasets and Labels](design/exports/06-datasets-labels.png)

### 08 · Models Workbench — Classical ML & Deep Learning (`08 Models`)
Pelatihan dual-track **CPU Baseline** offline: Track A (*SVM-RBF*, *Random Forest*, *Shrinkage LDA*) dan Track B (*CleanEEGNet* PyTorch) lengkap dengan seed deterministik, kurva loss/F1 per fold, dan leaderboard metrik LOSO.

![08 Models](design/exports/07-models.png)

### 09 · Results Dashboard, ONNX Parity & Safeguards (`09 Results`)
Banner persisten non-diagnostik (`INV-07`), matriks konfusi bebas kebocoran subjek, metrik *Macro F1*, *Balanced Accuracy*, *ECE*, pemeriksaan paritas PyTorch/sklearn vs ONNX (`<= 1e-5`), simulasi `ABSTAIN` saat QC gagal atau urutan channel bergeser, serta ekspor laporan PDF/CSV/Parquet.

![09 Results](design/exports/08-results-onnx.png)

### 10 · Workspace Settings, Privacy & Diagnostics (`10 Settings`)
Pengaturan sandbox direktori lokal, inspeksi versi & kesehatan sidecar Python/MNE/ORT, status *deferred* akuisisi hardware P2, diagnostik JSON, dan **Backup SQLite DB** (`VACUUM INTO`).

![10 Settings](design/exports/09-settings.png)

---

## Struktur Repositori

```text
EEGPROJECT/
├── .githooks/                    # Guard pre-commit DevSecOps (memblokir reference/ & raw EEG)
├── .github/workflows/
│   ├── devsecops.yml               # CI DevSecOps guard (git hygiene, secrets, Ruff/Pytest/Rust/React)
│   └── release.yml                 # Build & publish Windows x64 NSIS + Portable ZIP pada tag v*
├── apps/desktop/
│   ├── src/
│   │   ├── components/             # Komponen SVG waveform, modal, primitif UI & wizard Batch (`batch/`)
│   │   ├── data/                   # Konfigurasi navigasi layar & preset pipeline
│   │   ├── lib/                    # Wrapper Tauri IPC, onboarding, cache sesi & job progress tracker
│   │   ├── screens/                # Halaman workstation (01 Import, BatchScreen, 02..06, Research Workbench, QeegScreen & InteractiveQeeg, 07..10)
│   │   ├── types/                  # Kontrak tipe TypeScript EEG/Jobs/Stats/Models
│   │   └── __tests__/              # Unit & integration test Vitest (React Testing Library)
│   └── src-tauri/                  # Host Tauri v2, konfigurasi bundle & command IPC Rust (`lib.rs`, `qeeg.rs`)
├── crates/core/
│   ├── migrations/                 # Skema SQLite (001_init.sql & 002_statistics_eda.sql)
│   ├── src/                        # Modul Rust: storage, sidecar, jobs, inference, acquisition
│   └── tests/                      # Tes kontrak Core Rust, E2E SQLite & streaming sidecar
├── python/eeg_worker/              # Sidecar ilmiah Python 3.12 (MNE, SciPy, statsmodels, PyTorch, ONNX)
│   ├── cli.py                      # Dispatcher subcommand JSONL terisolasi
│   ├── batch_sources.py, batch.py, batch_analysis.py
│   ├── importer.py & clean_export.py
│   ├── viewer.py, spectral.py & preprocess.py
│   ├── qeeg.py, qeeg_spectral.py, qeeg_figures.py & qeeg_explorer.py
│   ├── features.py & eda_corr.py
│   ├── statistics.py & reports_stats.py
│   ├── dataset.py, trainer.py, onnx_export.py, infer.py, reports.py
│   └── pyproject.toml & uv.lock
├── design/                         # File master FigCraft (.figcraft), tokens & PNG export
├── docs/                           # Audit toolchain, packaging offline, reference-manifest & laporan
├── specs/ & openspec/specs/        # Artefak Spec-Driven Development (Spec Kit & BMAD)
├── scripts/
│   ├── install-git-hooks.ps1       # Aktivasi guard .githooks/pre-commit secara lokal
│   ├── install-latest.ps1          # Installer 1-baris dari GitHub Release + shortcut Desktop
│   ├── package-windows.ps1         # Pembentuk NSIS setup.exe, portable ZIP & SHA256SUMS.txt
│   └── run-workstation.ps1         # Bootstrap & launcher universal (repo / portable)
├── tests/                          # Suite pengujian Pytest (paritas DSP/SciPy, anti-leakage, ONNX)
├── AGENTS.md                       # Kontrak rekayasa & aturan verifikasi proyek
├── Cargo.toml                      # Root workspace Rust
├── LICENSE                         # Teks resmi GNU General Public License v3.0
└── SECURITY.md                     # Kebijakan keamanan & privasi data riset EEG
```

---

## Pengembangan & Pengujian Lokal

### 0. Setup Awal & Guard DevSecOps (Wajib untuk Kolaborator Baru)

```powershell
# 1. Sinkronkan dependensi Python terkunci (uv.lock)
uv sync --project python/eeg_worker --locked

# 2. Pasang dependensi frontend
npm --prefix apps/desktop ci

# 3. Aktifkan pre-commit hook anti-leak (memblokir reference/, raw EEG & secret)
powershell -ExecutionPolicy Bypass -File .\scripts\install-git-hooks.ps1
```

> Catatan: Direktori `reference/` dikecualikan total via `.gitignore` dan riwayat Git; daftar SHA repositori acuan tersimpan di [`docs/setup/reference-manifest.md`](docs/setup/reference-manifest.md), dan kebijakan keamanan tercatat di [`SECURITY.md`](SECURITY.md).

### 1. Python Scientific Worker & Lint

```powershell
.\python\eeg_worker\.venv\Scripts\python.exe -m ruff check python/eeg_worker tests/ --ignore E501
.\python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -v
```

### 2. Frontend (`apps/desktop`)

```powershell
cd apps\desktop
npm test
npm run typecheck
npm run build
```

### 3. Rust Core & Tauri Workspace

```powershell
cargo test --workspace
```

### 4. Build Release Windows & Portable Bundle

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython
```

> Hasil build mencakup `*-win64-setup.exe`, `*-win64-offline-portable.zip`, dan `SHA256SUMS.txt` di `target\release\bundle\`. Lihat [panduan WebView2 offline](docs/setup/packaging-offline.md) serta laporan integritas EDF/BDF (`VALID`, `RECOVERABLE_PARTIAL` berpersetujuan peneliti, dan blokir keras `CORRUPT_UNSUPPORTED`) pada [`docs/EEG32_IMPORT_FINAL_VERIFICATION.md`](docs/EEG32_IMPORT_FINAL_VERIFICATION.md).

---

## Lisensi & Ketentuan Penggunaan

Repositori ini menggunakan lisensi **GNU General Public License v3.0 (`GPL-3.0-only`)** — lihat berkas lengkap di [`LICENSE`](LICENSE).

- **Terbuka & Copyleft**: Siapa pun bebas menggunakan, mempelajari, memodifikasi, dan mendistribusikan ulang kode ini dengan syarat karya turunan tetap dirilis secara terbuka di bawah **GPL v3.0** (tidak diperbolehkan dijadikan perangkat lunak tertutup/proprietary).
- **Ketentuan Scope Penggunaan (Individu & Riset Non-Komersial)**: Penulis menerbitkan dan memelihara aplikasi ini **khusus untuk penggunaan individu, edukasi, serta riset akademik non-komersial dan non-diagnostik**. Penggunaan komersial maupun pemanfaatan sebagai alat diagnosis medis klinis **tidak didukung maupun diotorisasi**. *Catatan hukum: Teks standar FSF GPLv3 sendiri secara teknis tidak memberlakukan pembatasan hukum terhadap penggunaan komersial selama source code dibuka; untuk kerja sama atau lisensi komersial/institusional terpisah, silakan hubungi pemilik repositori.*

---

<p align="center">
  Dibuat oleh <strong>Adrian Syah Abidin</strong> (<a href="https://github.com/Adrian463588">@Adrian463588</a>)
</p>
