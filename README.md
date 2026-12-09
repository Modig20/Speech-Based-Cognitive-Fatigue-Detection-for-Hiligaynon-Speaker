# Speech-Based Cognitive Fatigue Detection for Hiligaynon Speakers

An undergraduate thesis project presented to the Faculty of the College of Information and Communications Technology, West Visayas State University (WVSU), Iloilo City.

The FastAPI research app provides a bilingual participant collection portal and researcher diagnostic studio. Audio is standardized to 16 kHz mono WAV, processed into a 128-bin Mel-spectrogram, and formatted as a `(1, 128, 1500, 1)` float32 tensor. Inference uses LiteRT, with outputs for three fatigue classes and 375 temporal attention steps.

## Authors

- Arthur John A. Pagayon
- Bonn Jouie P. Sasana
- Zen Anthony P. Pastolero

## Run locally

Install FFmpeg and `libsndfile`, then install dependencies and start the server:

```powershell
python -m pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

Open `http://localhost:8000`. Set `SUPABASE_URL` and `SUPABASE_KEY` to enable Supabase-backed collection and session records. Add `fatigue_cnn_attention.tflite` to the repository root to enable predictions; without it, the app starts and `/api/predict` returns a clear HTTP 503 response.

## Deploy on Render

See [DEPLOY.md](DEPLOY.md) for the Docker deployment steps, required environment variables, and free-instance notes.
