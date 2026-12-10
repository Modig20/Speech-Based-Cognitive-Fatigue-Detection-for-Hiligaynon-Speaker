# Render deployment

1. Push this repository to a GitHub repository you control.
2. In Render, choose **New + → Web Service**, connect the repository, and select the **Docker** runtime.
3. Choose the free instance type and deploy. The Dockerfile uses Render's `PORT` value and defaults to 8000 locally.
4. In the service's **Environment** tab, add `SUPABASE_URL` and `SUPABASE_KEY` using your Supabase project values.
5. The Docker image includes `models/fatigue_cnn_attention.tflite` from the repository's `models/` directory. The image build fails if that file is missing. `MODEL_PATH` can override its runtime path when needed.
6. Set Render's **Health Check Path** to `/healthz`. This endpoint stays HTTP 200 when the model is unavailable and reports the model load state in its JSON response.
7. Open the deployed service URL. `/` redirects to `/collect`; check `/collect`, `/diagnose`, and `/healthz`.

The free instance sleeps after 15 minutes idle and can take about 60 seconds to wake. Open the URL a minute before a demo.

## Local run

Install FFmpeg and `libsndfile`, then run:

```sh
python -m pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

The root URL redirects to `/collect`. The health endpoint is `/healthz`; configure the Render Health Check Path to `/healthz`.

Set `SUPABASE_URL` and `SUPABASE_KEY` in the environment for collection and researcher session data. The pages and audio preprocessing run without credentials; Supabase-backed operations return a clear 503 if credentials are missing. Without the TFLite model, `/api/predict` returns 503.
