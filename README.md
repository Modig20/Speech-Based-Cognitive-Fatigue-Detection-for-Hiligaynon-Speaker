# Speech-Based Cognitive Fatigue Detection for Hiligaynon Speakers

An undergraduate Computer Science thesis project presented to the Faculty of the College of Information and Communications Technology (CICT), **West Visayas State University (WVSU)**, Iloilo City.

## Project Overview

This repository implements a lexically independent, non-invasive web system for detecting cognitive fatigue levels (**Low**, **Moderate**, and **High**) from continuous Hiligaynon speech. Rather than transcribing words, the system analyzes paralinguistic acoustic cues—such as pitch flattening, speech-rate decay, pause distribution, and spectral energy—while remaining invariant to Hiligaynon morphological reduplication.

The application is built with **FastAPI**, **HTML/Tailwind CSS**, and **Plotly.js**, powered by a lightweight **LiteRT (`.tflite`)** runtime for low-memory cloud deployment and backed by **Supabase** (PostgreSQL & Cloud Storage). It provides two integrated portals:

* **Participant Data Collection Portal (`/collect`):** A bilingual (English / Hiligaynon) multi-step workflow covering informed consent, native Hiligaynon demographic screening (1–5 usage frequency), three progressive cognitive-load speaking tasks (*Easy*, *Moderate*, *Intensive*), 7-point Samn–Perelli fatigue ratings, and post-debriefing withdrawal with automated cloud data deletion.
* **Researcher Diagnostic Studio (`/diagnose`):** Upload-based multi-format audio analysis (`.wav`, `.mp3`, `.m4a`, `.ogg`) using **multi-window full-recording inference** (up to 8 evenly spaced 15.0s segments aggregated via progressive late-window weighting), returning a plain-English fatigue verdict, full-recording fatigue progression timeline, zoomed peak-fatigue 128-bin Viridis Mel-spectrogram, 375-step Temporal Attention curve, tailored recovery tips, and live Supabase session logs with CSV export.

## Authors

* **Arthur John A. Pagayon**
* **Bonn Jouie P. Sasana**
* **Zen Anthony P. Pastolero**

## Tech Stack

* **Web Backend & API:** FastAPI, Uvicorn, Jinja2
* **Frontend & Visual Analytics:** HTML5, Tailwind CSS, Vanilla JavaScript, Plotly.js
* **Acoustic Signal Processing:** PyDub, FFmpeg, Librosa, SoundFile, NumPy
* **Deep Learning Training:** TensorFlow / Keras 3 (Google Colab T4 GPU)
* **Production Inference Runtime:** LiteRT (`ai-edge-litert` / `.tflite`) for sub-512 MB RAM deployment
* **Cloud Database & Storage:** Supabase (PostgreSQL & public `audio-recordings` bucket)
* **Containerization & Hosting:** Docker on Render (`plan: free`)

## Repository Structure

```text
Speech-Based-Cognitive-Fatigue-Detection-for-Hiligaynon-Speaker/
├── main.py                              # FastAPI server, LiteRT inference & API routes
├── Dockerfile                           # Python 3.11 + FFmpeg + libsndfile1 container
├── render.yaml                          # Render Free Web Service configuration
├── requirements.txt                     # Production dependencies (no Streamlit / TensorFlow)
├── src/
│   ├── __init__.py
│   ├── audio_processor.py               # 16 kHz mono WAV standardization, VAD & Mel-spectrogram DSP
│   ├── database.py                      # Supabase PostgreSQL & Storage handlers (env vars)
│   └── model_architecture.py            # Locked 281,735-param Dual Conv2D + TemporalAttention graph
├── templates/                           # HTML portals (index.html, collect.html, diagnose.html)
├── static/                              # Client-side JS (collect.js, diagnose.js)
├── models/
│   └── fatigue_cnn_attention.tflite     # Dual-output LiteRT production model (~1.1 MB)
├── notebooks/
│   └── train_colab.ipynb                # Dynamic Supabase ingestion, MD5 audit, 5-fold CV & export
└── exports/                             # Final Chapter 3 & 4 evaluation tables (CSV + Markdown)
```

*(Full `.keras` checkpoints and raw audio files are excluded via `.gitignore`; `models/fatigue_cnn_attention.tflite` is whitelisted for deployment.)*

## Model Architecture & Evaluation Summary

* **Acoustic Feature Contract:** 16 kHz 16-bit mono WAV $\rightarrow$ Librosa VAD silence trim (`top_db=20`) $\rightarrow$ peak normalization $\rightarrow$ 15.0s window (`240,000` samples) $\rightarrow$ 128-bin log-Mel-spectrogram (`n_fft=400`, `hop_length=160`) locked to **`(128, 1500, 1)`**.
* **Architecture (`281,735` Parameters):** `mel_spectrogram_input (128, 1500, 1)` $\rightarrow$ `BatchNormalization(momentum=0.8)` $\rightarrow$ Dual `Conv2D` blocks (`32` & `64` filters, `3×3`, BN, ReLU, `MaxPool 2×2`, Dropout `0.2`, L2 `1e-4`) $\rightarrow$ `Permute((2, 1, 3))` $\rightarrow$ `Reshape((375, 2048))` $\rightarrow$ custom `TemporalAttention(units=64)` (`tanh` + Softmax over 375 steps, 40 ms resolution) $\rightarrow$ `Dense(64, ReLU, Dropout 0.3)` $\rightarrow$ `Dense(3, Softmax)`.
* **Dataset & Validation:** **21 unique native Hiligaynon speakers** (`63` clean sessions after purging 2 duplicate submissions via automated MD5 hash audit; `504` clean 15.0s slices across 8 relative timeline anchors) evaluated under strict speaker-independent **5-Fold `StratifiedGroupKFold`** grouped by `respondent_id` with fold-safe augmentation (fatigue-safe waveform perturbation, SpecAugment, and Spectrogram Mixup), `AdamW (3e-4)` + `CosineDecay`, and `LabelSmoothing (0.05)`.

| Evaluation Task (5-Fold Speaker-Independent CV, N = 63) | Mean Acc (%) | Peak Fold (%) | OOF Acc (%) | OOF Macro F1 (%) | Key Sensitivity Metric |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Primary 3-Class** (`Low [1–2]` / `Mod [3–4]` / `High [5–7]`) | `44.33 ± 9.17` | `58.33` | `44.44` | `43.49` | High-Fatigue Recall: `45.00%` *(Severe blindness halved to `20.00%`)* |
| **Secondary 2-Class Binary** (`Alert [1–3]` vs. `Fatigued [4–7]`) | `54.66 ± 8.20` | `58.33` | `53.97` | `53.55` | Fatigued Recall: `64.52%` *(4 of 5 unseen folds at `58.33%`)* |

Full hyperparameter comparison tables, per-class reports, and confusion matrices are archived in [`exports/chapter3_4_tables.md`](exports/chapter3_4_tables.md).

## Local Development Setup

### Prerequisites
* Python **3.11**
* **FFmpeg** (`winget install Gyan.FFmpeg` on Windows; `sudo apt install ffmpeg libsndfile1` on Linux)

### 1. Clone Repository & Create Virtual Environment (Windows PowerShell)
```powershell
git clone [https://github.com/ZenzenAnthony/Speech-Based-Cognitive-Fatigue-Detection-for-Hiligaynon-Speaker.git](https://github.com/ZenzenAnthony/Speech-Based-Cognitive-Fatigue-Detection-for-Hiligaynon-Speaker.git)
cd Speech-Based-Cognitive-Fatigue-Detection-for-Hiligaynon-Speaker
python -m venv .venv
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
pip install --upgrade pip
pip install -r requirements.txt
```

### 2. Configure Environment Variables
Set your Supabase credentials (and optional custom model path) before launching:
```powershell
$env:SUPABASE_URL="https://<your-project>.supabase.co"
$env:SUPABASE_KEY="<your-supabase-key>"
$env:FATIGUE_MODEL_PATH="models/fatigue_cnn_attention.tflite"
```
*(The UI pages and audio preprocessing run without Supabase credentials; database-backed endpoints return HTTP 503 until credentials are set.)*

### 3. Start the FastAPI Server
```powershell
uvicorn main:app --host 0.0.0.0 --port 8000 --workers 1
```
Open **`http://localhost:8000`** in your browser (`/` landing page, `/collect` Participant Portal, `/diagnose` Researcher Diagnostic Studio).

## Deployment on Render (Free Tier)

1. Push the repository (including `models/fatigue_cnn_attention.tflite`, `Dockerfile`, and `render.yaml`) to GitHub.
2. In **Render**, select **New + $\rightarrow$ Web Service**, connect this repository, choose **Docker**, and select the **Free** plan (`512 MB` RAM, no credit card required).
3. Under the service's **Environment** tab, configure:
   * `SUPABASE_URL`
   * `SUPABASE_KEY`
   * `FATIGUE_MODEL_PATH=models/fatigue_cnn_attention.tflite`
4. Deploy and verify `/`, `/collect`, and `/diagnose` on both desktop and mobile.

> **Free-Tier Note:** Render Free instances sleep after 15 minutes of inactivity and take ~50–60 seconds to cold-start. Open the live URL 2 minutes before demonstrations.

## Academic Disclaimer

This software is an undergraduate academic research prototype developed for speech-based cognitive fatigue screening in Hiligaynon speakers. It is **not** a clinical or medical diagnostic tool.