# **15 Repository GitHub EEG Processing, Stress Detection & Desktop AI**

Riset per 18 November 2026

GitHub

Windows Offline

Rust / Python / Tauri

Adrian, hasil penelusuran menunjukkan bahwa **sudah ada beberapa proyek open-source yang sangat mirip dengan aplikasi EEG yang ingin Anda bangun**. Bahkan, ada proyek yang menggabungkan desktop GUI, preprocessing EEG, machine learning, dan klasifikasi berbasis deep learning.

Saya membagi 15 referensi menjadi empat kelompok berdasarkan relevansinya terhadap arsitektur kita:

- Aplikasi EEG desktop yang paling mendekati kebutuhan.
- Aplikasi berbasis Tauri/Rust.
- Library pemrosesan sinyal EEG.
- Proyek klasifikasi stres dan deep learning.

## **A. Lima proyek paling relevan**

[EDFbrowser - Download - Softpedia](https://images.openai.com/static-rsc-4/OM28tE29LNIAy8uTgLc2cFidCefePLTqKPdhGusvnA6B7iNfaVlaiII3eMRs1SkEQL8BVHTHlyDywYBP_h0E0--XLMFtEjqh__l4LlUX5qvwA-zpqvYEaR7_yVpPmj7Y4uG0fKkZjWbiNMW_hW7vkvXnYCWhNYJj831CZU6KsUw?purpose=inline)

1\. EEG-Classifier-DesktopApp

Sangat relevan

Aplikasi analisis EEG offline dengan preprocessing, klasifikasi AI, dan model deep learning. Menggunakan MNE-Python dan PyTorch.

Referensi utama untuk modul AI dalam desktop.

[GitHub Repository](https://github.com/Eyad-Mostafa/EEG-Classifier-DesktopApp?utm_source=chatgpt.com)

[image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)

GitHub

[GitHub - cbrnr/mnelab: MNELAB – a GUI for MNE-Python · GitHub](https://images.openai.com/static-rsc-4/uILNBR39_gFFwhavUVR-Gt8XNnOGtQ50kinlDr2FT2mpyLyVur-nObneG7aUkgF4URzNMw-O6v9cxpPF2sOH6nTeRTBjHwYUT3jj_545Qvr3ts2z36nnb1qa2_XSe3H1zIAhXPZ99EfuP6d30bpzE5t3Tg7JpZ1ct-x06PKRllU?purpose=inline)

2\. MNELAB

Sangat relevan

GUI berbasis MNE untuk impor, eksplorasi, preprocessing, dan ekspor data EEG dalam berbagai format.

Referensi utama untuk workflow peneliti dan signal processing.

[GitHub Repository](https://github.com/cbrnr/mnelab?utm_source=chatgpt.com)

[image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)

a GUI for MNE-Python · GitHub

[Neuphony Desktop | Real-Time EEG Data, Cognitive Insights & Analysis](https://images.openai.com/static-rsc-4/yf4Xf6yaLgGAMM-Z3CBjZq5VtOqOhRqjqY7eKDnG9LBI6KYJmw9w7waAMLd-cTKWD8QlsNbNIaGo221LMYnPb3sCWiPWMM6OdH6vX8o5P39m44vat4CpvUJOXcSq9xlBPwluzRdYj0KBAygR1S4xdqrILhCEFs2qzUEZe4D1Xzo?purpose=inline)

3\. EEG-EDF-Visualizer

Sangat relevan

Desktop EEG viewer dengan waveform multikanal, statistik sinyal, PSD, band power per channel, serta filtering. Repository juga menjelaskan distribusi executable Windows.

Referensi terbaik untuk viewer Fp1, Fp2, F3, F4 dan channel lainnya.

[GitHub Repository](https://github.com/RuthJamir/EEG-EDF-Visualizer?utm_source=chatgpt.com)

[image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)

GitHub

[뇌 신호로 마음까지 읽는다](https://images.openai.com/static-rsc-4/QON4hJJnfvZinddfhZkDJysV46PJhqPH6xWed5iPFV4cdN_2J_Y9ooTzjlipdvMeldU14rdoJWQ7suCuJsfIjFTbhZG3kBrsbHfkg_TTqT3wLJiRkfNdKlvGteJJSvnEADMWXklHvHQceXJ75Y_fUApUiuS9SzkFQR2pArLlwUU?purpose=inline)

4\. NeuroSkill

Tauri + Rust

Aplikasi BCI desktop _local-first_ menggunakan Tauri v2, Rust, dan SvelteKit. Menyediakan streaming serta visualisasi sinyal biopotensial.

Referensi paling dekat untuk arsitektur desktop berbasis Rust yang kita rencanakan.

[GitHub Repository](https://github.com/NeuroSkill-com/skill?utm_source=chatgpt.com)

[image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)

GitHub

[Biosensing Starter Bundle (Ganglion + headband): Noisy Data — OpenBCI Forum](https://images.openai.com/static-rsc-4/S0qAP7-ecoep7jBMpRIeEnMo0Zm4ELOr_vefDyvb5RIPet1Te_BuhWWWjPxhu6T6ry8OzXocpu9h7sl3aXX-U8QHP6SYNa_ekWAado9SFRnNHgkeYawRiq-zWAx-gJjSMim_5TLxedu0cD_80L9__foE6BEMoV5hHDCJ7JcmUOg?purpose=inline)

5\. OpenBCI GUI

Windows Desktop

Software resmi OpenBCI untuk visualisasi EEG, recording, filtering, playback, dan streaming. Dapat digunakan sebagai referensi desain software pengoperasian perangkat EEG.

Referensi untuk integrasi perangkat EEG dan monitoring real-time.

[GitHub Repository](https://github.com/OpenBCI/OpenBCI_GUI?utm_source=chatgpt.com)

[image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)

GitHub

Gambar di atas adalah ilustrasi visual dari jenis antarmuka EEG, bukan screenshot terverifikasi dari masing-masing repository.

## **B. Sepuluh repository tambahan**

| No. | Repository                                                                                                  | Teknologi utama          | Kegunaan untuk proyek                                  |
| --- | ----------------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------ |
| 6   | [Chords-LSL-Visualizer](https://github.com/upsidedownlabs/Chords-LSL-Visualizer?utm_source=chatgpt.com)     | Rust, Tauri, Next.js     | Streaming dan visualisasi EEG/EMG/ECG multichannel     |
| 7   | [MNE-Python](https://github.com/mne-tools/mne-python?utm_source=chatgpt.com)                                | Python, NumPy, SciPy     | Core preprocessing, filtering, ICA, feature extraction |
| 8   | [BrainFlow](https://github.com/brainflow-dev/brainflow?utm_source=chatgpt.com)                              | C++, Rust, Python        | Akuisisi EEG langsung dari perangkat                   |
| 9   | [Braindecode](https://github.com/braindecode/braindecode?utm_source=chatgpt.com)                            | Python, PyTorch          | Training deep learning EEG                             |
| 10  | [MNE Qt Browser](https://github.com/mne-tools/mne-qt-browser?utm_source=chatgpt.com)                        | Python, Qt               | Visualisasi time series multichannel                   |
| 11  | [EEGPrep](https://github.com/sccn/eegprep?utm_source=chatgpt.com)                                           | Python, EEGLAB ecosystem | Automated EEG preprocessing                            |
| 12  | [EEG-Toolbox](https://github.com/dmasciola/EEG-Toolbox?utm_source=chatgpt.com)                              | Python                   | DSP, filter, analisis, laporan PDF                     |
| 13  | [EEG-Stress-Classification](https://github.com/NTarun-111/EEG-Stress-Classification?utm_source=chatgpt.com) | Python, PyTorch          | Penelitian klasifikasi stres dari dataset SAM40        |
| 14  | [Neuriq](https://github.com/sujal-GITHUB/Neuriq?utm_source=chatgpt.com)                                     | Python, ML/DL            | Pipeline penelitian stres dan kecemasan berbasis EEG   |
| 15  | [EEGNet-PyTorch](https://github.com/chalee88/EEGNet-PyTorch?utm_source=chatgpt.com)                         | PyTorch                  | Implementasi arsitektur EEGNet                         |

Referensi tersebut mencakup library ilmiah yang relatif matang maupun proyek riset individual.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)

GitHub+8

## **C. Mana yang sebaiknya digunakan untuk arsitektur kita?**

Saya tidak merekomendasikan menyalin satu repository secara keseluruhan. Lebih baik menggunakan beberapa proyek sesuai tanggung jawab modulnya.

| Modul aplikasi kita   | Repository referensi utama         | Prioritas |
| --------------------- | ---------------------------------- | --------- |
| Desktop Windows       | NeuroSkill                         | P0        |
| EEG waveform viewer   | EEG-EDF-Visualizer, MNE Qt Browser | P0        |
| Import EEG            | MNE-Python, MNELAB                 | P0        |
| Preprocessing         | MNE-Python, EEGPrep                | P0        |
| Feature extraction    | MNE-Python, EEG-Toolbox            | P0        |
| Stress classification | EEG-Stress-Classification          | P1        |
| Deep learning         | Braindecode, EEGNet-PyTorch        | P1        |
| Real-time acquisition | BrainFlow, OpenBCI GUI             | P2        |
| Live visualization    | Chords-LSL-Visualizer              | P2        |
| ONNX deployment       | Integrasi ONNX Runtime tersendiri  | P1        |

`P0` berarti komponen inti MVP, `P1` fitur AI berikutnya, dan `P2` integrasi lanjutan.

### **Kombinasi yang paling saya rekomendasikan**

\#chatgpt-mermaid-\_r_299\_{font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";font-size:16px;fill:rgb(13, 13, 13);}@keyframes edge-animation-frame{from{stroke-dashoffset:0;}}@keyframes dash{to{stroke-dashoffset:0;}}#chatgpt-mermaid-\_r_299\_ .edge-animation-slow{stroke-dasharray:9,5!important;stroke-dashoffset:900;animation:dash 50s linear infinite;stroke-linecap:round;}#chatgpt-mermaid-\_r_299\_ .edge-animation-fast{stroke-dasharray:9,5!important;stroke-dashoffset:900;animation:dash 20s linear infinite;stroke-linecap:round;}#chatgpt-mermaid-\_r_299\_ .error-icon{fill:rgb(243, 243, 243);}#chatgpt-mermaid-\_r_299\_ .error-text{fill:rgb(13, 13, 13);stroke:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_299\_ .edge-thickness-normal{stroke-width:1px;}#chatgpt-mermaid-\_r_299\_ .edge-thickness-thick{stroke-width:3.5px;}#chatgpt-mermaid-\_r_299\_ .edge-pattern-solid{stroke-dasharray:0;}#chatgpt-mermaid-\_r_299\_ .edge-thickness-invisible{stroke-width:0;fill:none;}#chatgpt-mermaid-\_r_299\_ .edge-pattern-dashed{stroke-dasharray:3;}#chatgpt-mermaid-\_r_299\_ .edge-pattern-dotted{stroke-dasharray:2;}#chatgpt-mermaid-\_r_299\_ .marker{fill:rgb(143, 143, 143);stroke:rgb(143, 143, 143);}#chatgpt-mermaid-\_r_299\_ .marker.cross{stroke:rgb(143, 143, 143);}#chatgpt-mermaid-\_r_299\_ svg{font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";font-size:16px;}#chatgpt-mermaid-\_r_299\_ p{margin:0;}#chatgpt-mermaid-\_r_299\_ .label{font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";color:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_299\_ .cluster-label text{fill:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_299\_ .cluster-label span{color:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_299\_ .cluster-label span p{background-color:transparent;}#chatgpt-mermaid-\_r_299\_ .label text,#chatgpt-mermaid-\_r_299\_ span{fill:rgb(13, 13, 13);color:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_299\_ .node rect,#chatgpt-mermaid-\_r_299\_ .node circle,#chatgpt-mermaid-\_r_299\_ .node ellipse,#chatgpt-mermaid-\_r_299\_ .node polygon,#chatgpt-mermaid-\_r_299\_ .node path{fill:rgb(222, 234, 251);stroke:rgb(83, 154, 248);stroke-width:1px;}#chatgpt-mermaid-\_r_299\_ .rough-node .label text,#chatgpt-mermaid-\_r_299\_ .node .label text,#chatgpt-mermaid-\_r_299\_ .image-shape .label,#chatgpt-mermaid-\_r_299\_ .icon-shape .label{text-anchor:middle;}#chatgpt-mermaid-\_r_299\_ .node .katex path{fill:#000;stroke:#000;stroke-width:1px;}#chatgpt-mermaid-\_r_299\_ .rough-node .label,#chatgpt-mermaid-\_r_299\_ .node .label,#chatgpt-mermaid-\_r_299\_ .image-shape .label,#chatgpt-mermaid-\_r_299\_ .icon-shape .label{text-align:center;}#chatgpt-mermaid-\_r_299\_ .node.clickable{cursor:pointer;}#chatgpt-mermaid-\_r_299\_ .root .anchor path{fill:rgb(143, 143, 143)!important;stroke-width:0;stroke:rgb(143, 143, 143);}#chatgpt-mermaid-\_r_299\_ .arrowheadPath{fill:rgb(143, 143, 143);}#chatgpt-mermaid-\_r_299\_ .edgePath .path{stroke:rgb(143, 143, 143);stroke-width:1px;}#chatgpt-mermaid-\_r_299\_ .flowchart-link{stroke:rgb(143, 143, 143);fill:none;}#chatgpt-mermaid-\_r_299\_ .edgeLabel{background-color:rgb(252, 252, 252);text-align:center;}#chatgpt-mermaid-\_r_299\_ .edgeLabel p{background-color:rgb(252, 252, 252);}#chatgpt-mermaid-\_r_299\_ .edgeLabel rect{opacity:0.5;background-color:rgb(252, 252, 252);fill:rgb(252, 252, 252);}#chatgpt-mermaid-\_r_299\_ .labelBkg{background-color:rgba(252, 252, 252, 0.5);}#chatgpt-mermaid-\_r_299\_ .cluster rect{fill:rgb(243, 243, 243);stroke:rgba(0, 0, 0, 0.1);stroke-width:1px;}#chatgpt-mermaid-\_r_299\_ .cluster text{fill:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_299\_ .cluster span{color:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_299\_ div.mermaidTooltip{position:absolute;text-align:center;max-width:200px;padding:2px;font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";font-size:12px;background:rgb(243, 243, 243);border:1px solid rgba(0, 0, 0, 0.1);border-radius:2px;pointer-events:none;z-index:100;}#chatgpt-mermaid-\_r_299\_ .flowchartTitleText{text-anchor:middle;font-size:18px;fill:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_299\_ rect.text{fill:none;stroke-width:0;}#chatgpt-mermaid-\_r_299\_ .icon-shape,#chatgpt-mermaid-\_r_299\_ .image-shape{background-color:rgb(252, 252, 252);text-align:center;}#chatgpt-mermaid-\_r_299\_ .icon-shape p,#chatgpt-mermaid-\_r_299\_ .image-shape p{background-color:rgb(252, 252, 252);padding:2px;}#chatgpt-mermaid-\_r_299\_ .icon-shape .label rect,#chatgpt-mermaid-\_r_299\_ .image-shape .label rect{opacity:0.5;background-color:rgb(252, 252, 252);fill:rgb(252, 252, 252);}#chatgpt-mermaid-\_r_299\_ .label-icon{display:inline-block;height:1em;overflow:visible;vertical-align:-0.125em;}#chatgpt-mermaid-\_r_299\_ .node .label-icon path{fill:currentColor;stroke:revert;stroke-width:revert;}#chatgpt-mermaid-\_r_299\_ .node .neo-node{stroke:rgb(83, 154, 248);}#chatgpt-mermaid-\_r_299\_ [data-look="neo"].node rect,#chatgpt-mermaid-\_r_299\_ [data-look="neo"].cluster rect,#chatgpt-mermaid-\_r_299\_ [data-look="neo"].node polygon{stroke:url(#chatgpt-mermaid-\_r_299\_-gradient);filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_299\_ [data-look="neo"].swimlane.cluster rect{filter:none;}#chatgpt-mermaid-\_r_299\_ [data-look="neo"].node path{stroke:url(#chatgpt-mermaid-\_r_299\_-gradient);stroke-width:1px;}#chatgpt-mermaid-\_r_299\_ [data-look="neo"].node .outer-path{filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_299\_ [data-look="neo"].node .neo-line path{stroke:rgb(83, 154, 248);filter:none;}#chatgpt-mermaid-\_r_299\_ [data-look="neo"].node circle{stroke:url(#chatgpt-mermaid-\_r_299\_-gradient);filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_299\_ [data-look="neo"].node circle .state-start{fill:#000000;}#chatgpt-mermaid-\_r_299\_ [data-look="neo"].icon-shape .icon{fill:url(#chatgpt-mermaid-\_r_299\_-gradient);filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_299\_ [data-look="neo"].icon-shape .icon-neo path{stroke:url(#chatgpt-mermaid-\_r_299\_-gradient);filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_299\_ .node text{font-size:14px;font-weight:600;letter-spacing:normal;fill:rgb(0, 79, 153);}#chatgpt-mermaid-\_r_299\_ .edgeLabels text{font-size:13px;font-weight:600;letter-spacing:-0.08px;fill:rgb(0, 79, 153);}#chatgpt-mermaid-\_r_299\_ .node tspan[font-weight="normal"],#chatgpt-mermaid-\_r_299\_ .edgeLabels tspan[font-weight="normal"]{font-weight:600;}#chatgpt-mermaid-\_r_299\_ .edgeLabel .label rect{opacity:1;rx:13px;ry:13px;fill:rgb(245, 250, 255);stroke:rgb(206, 219, 229);stroke-width:1px;}#chatgpt-mermaid-\_r_299\_ .node rect,#chatgpt-mermaid-\_r_299\_ .node circle,#chatgpt-mermaid-\_r_299\_ .node ellipse,#chatgpt-mermaid-\_r_299\_ .node polygon,#chatgpt-mermaid-\_r_299\_ .node path{fill:rgb(229, 243, 255);stroke:rgba(0, 0, 0, 0.1);stroke-width:1px;}#chatgpt-mermaid-\_r_299\_ .node rect{rx:16px;ry:16px;}#chatgpt-mermaid-\_r_299\_ .mermaid-decision .label-container{fill:rgb(245, 250, 255);stroke:rgb(206, 219, 229);stroke-dasharray:2,2;}#chatgpt-mermaid-\_r_299\_ .edgePaths .flowchart-link{stroke:rgb(143, 143, 143);stroke-width:1px;stroke-linecap:round;stroke-linejoin:round;}#chatgpt-mermaid-\_r_299\_ .marker{fill:rgb(143, 143, 143);stroke:rgb(143, 143, 143);}#chatgpt-mermaid-\_r_299\_ :root{--mermaid-font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";}NeuroSkill — ArsitekturTauri/RustEEG-EDF-Visualizer — UIWaveformMNE-Python — EEG ProcessingBraindecode — Deep LearningEEG-Stress-Classification —Research BaselineAplikasi EEG Windows Kita

Ini berarti kita mempelajari implementasi masing-masing proyek, kemudian membangun aplikasi dengan arsitektur sendiri. Lisensi dan kewajiban atribusi setiap repository harus diperiksa sebelum menggunakan atau mendistribusikan kodenya.

## **D. Temuan penting dari repository EEG-Stress-Classification**

Salah satu repository yang menarik adalah [NTarun-111/EEG-Stress-Classification](https://github.com/NTarun-111/EEG-Stress-Classification?utm_source=chatgpt.com).

Penulisnya melaporkan pengujian klasifikasi stres dengan pembagian berdasarkan subjek yang tidak terlihat selama training. Dalam eksperimennya, baseline machine learning berbasis fitur memperoleh skor lebih tinggi daripada varian deep learning yang dicoba.

Ini merupakan temuan proyek tersebut, bukan bukti bahwa classical ML selalu lebih unggul. Namun, hasil tersebut memperkuat alasan untuk membangun dua jalur:

1. Feature extraction per channel → classical ML.
2. EEG multichannel time series → deep learning.

[image](https://www.google.com/s2/favicons?domain=https://github.com&sz=32)

GitHub

## **E. Kesimpulan riset GitHub**

Rekomendasi prioritas untuk dipelajari terlebih dahulu

1. **MNELAB** — untuk memahami workflow EEG research workstation.
2. **EEG-EDF-Visualizer** — untuk membuat waveform viewer, PSD, dan fitur tiap channel.
3. **NeuroSkill** — untuk arsitektur desktop Rust + Tauri.
4. **MNE-Python** — sebagai scientific processing engine.
5. **Braindecode** — untuk pelatihan model deep learning EEG.

**Kesimpulan utama:** kita tidak perlu membangun seluruh sistem EEG dari nol. Komponen EEG viewer, preprocessing, pengolahan time series, dan deep learning sudah memiliki referensi implementasi open-source yang dapat dipelajari.

Namun, dari 15 repository ini, saya belum menemukan satu proyek yang terverifikasi menyediakan seluruh kombinasi **Tauri + Rust + MNE-Python + training EEG stress + ekspor ONNX + installer Windows offline** dalam satu aplikasi.

Itulah celah yang bisa diisi oleh aplikasi Anda.

_Catatan cakupan:_ daftar ini berasal dari penelusuran GitHub dan dokumentasi repository yang tersedia per 18 November 2026, bukan audit menyeluruh terhadap seluruh kode, keamanan, lisensi, performa, atau keberhasilan build Windows masing-masing. Sebelum menentukan repository dasar, tahap berikutnya adalah memeriksa source code, dependency, aktivitas pemeliharaan, lisensi, dan menjalankan proof-of-concept secara lokal.
