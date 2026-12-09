# Speech-Based Cognitive Fatigue Detection for Hiligaynon Speakers

An undergraduate thesis project presented to the Faculty of the College of Information and Communications Technology, West Visayas State University (WVSU), Iloilo City.

## 📌 Project Overview
This repository implements an automated, non-invasive system to detect cognitive fatigue levels (Low, Moderate, High) in native Hiligaynon speakers using acoustic features. Speech signals are standardized to 16 kHz mono WAV, converted to 128-bin Mel-spectrograms, and classified through a dual-block Conv2D network equipped with a Temporal Attention mechanism.

## 👥 Authors
* Arthur John A. Pagayon
* Bonn Jouie P. Sasana
* Zen Anthony P. Pastolero

## 🛠️ Tech Stack
* **Frontend & Dashboard:** FastAPI, HTML, Tailwind CSS, and vanilla JavaScript
* **Acoustic Signal Processing:** Librosa, Pydub, SoundFile, FFmpeg
* **Deep Learning Engine:** TensorFlow / Keras (Conv2D + Temporal Attention)
* **Backend & Cloud Database:** Supabase (PostgreSQL & `audio-recordings` bucket)

## 🚀 Local Development Setup

### 1. Clone Repository & Create Virtual Environment
```powershell
git clone [https://github.com/ZenzenAnthony/Speech-Based-Cognitive-Fatigue-Detection-for-Hiligaynon-Speaker.git](https://github.com/ZenzenAnthony/Speech-Based-Cognitive-Fatigue-Detection-for-Hiligaynon-Speaker.git)
cd Speech-Based-Cognitive-Fatigue-Detection-for-Hiligaynon-Speaker
python -m venv venv
.\venv\Scripts\Activate.ps1
```

### 2. Enable Researcher Diagnostic Studio inference
Place the trained `fatigue_cnn_attention.keras` model in the project root. The FastAPI Diagnostic Studio at `/diagnose` will show the predicted fatigue class, confidence scores for Low/Moderate/High, and a temporal-attention plot after audio analysis completes. To use a model stored elsewhere, set `FATIGUE_MODEL_PATH` to its path before starting the server. Model files are excluded from Git, so they must be provided separately.

## FastAPI Web Deployment

Run the non-Streamlit application locally:

```powershell
$env:SUPABASE_URL = "https://YOUR-PROJECT.supabase.co"
$env:SUPABASE_KEY = "YOUR-SUPABASE-KEY"
uvicorn main:app --host 0.0.0.0 --port 7860
```

Open `http://localhost:7860`, `/collect`, or `/diagnose`.

## Deploy to Render

The repository includes a Render Blueprint in `render.yaml`. To deploy:

1. Sign in to Render and choose **New → Blueprint**.
2. Connect `Modig20/Speech-Based-Cognitive-Fatigue-Detection-for-Hiligaynon-Speaker`.
3. Review the `standard` instance plan and its current price before applying the Blueprint. It is a paid plan chosen to provide more memory for TensorFlow than a free instance.
4. When prompted, provide `SUPABASE_URL` and `SUPABASE_KEY` as secret environment values in Render. Do not commit credentials.
5. Apply the Blueprint and wait for the Docker build and health check to finish.

Render supplies `PORT` at runtime; the Dockerfile uses it automatically and falls back to port `7860` for local runs.

Optional: set `FATIGUE_MODEL_PATH` in the Render service environment if the model is stored outside the project root.