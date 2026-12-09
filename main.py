import os
import uuid
from io import BytesIO, StringIO
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import HTMLResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.requests import Request

from src.audio_processor import TARGET_DURATION, extract_mel_spectrogram, prepare_model_tensor
from src.database import delete_participant_data, fetch_all_sessions, log_session, save_respondent, upload_audio_blob


PROJECT_ROOT = Path(__file__).resolve().parent
MODEL_PATH = Path(os.getenv("FATIGUE_MODEL_PATH", "fatigue_cnn_attention.keras"))
if not MODEL_PATH.is_absolute():
    MODEL_PATH = PROJECT_ROOT / MODEL_PATH

CLASS_DETAILS = [
    {"label": "Low Fatigue", "hiligaynon": "Gamay lang nga kapoy"},
    {"label": "Moderate Fatigue", "hiligaynon": "Sakto-sakto nga kapoy"},
    {"label": "High Fatigue", "hiligaynon": "Grabe nga kapoy"},
]

app = FastAPI(title="Hiligaynon Cognitive Fatigue Detection")
app.mount("/static", StaticFiles(directory=PROJECT_ROOT / "static"), name="static")
templates = Jinja2Templates(directory=PROJECT_ROOT / "templates")

_inference_model = None


def load_inference_model():
    global _inference_model
    if _inference_model is not None:
        return _inference_model
    if not MODEL_PATH.is_file():
        return None

    try:
        import tensorflow as tf
        from src.model_architecture import TemporalAttention, get_inference_model

        custom_objects = {
            "TemporalAttention": TemporalAttention,
            "CustomLayers>TemporalAttention": TemporalAttention,
        }
        trained_model = tf.keras.models.load_model(
            MODEL_PATH,
            custom_objects=custom_objects,
            compile=False,
        )
        if len(trained_model.outputs) == 2:
            _inference_model = trained_model
        else:
            _inference_model = get_inference_model(trained_model)
        return _inference_model
    except (OSError, ValueError, TypeError, RuntimeError, ImportError) as exc:
        raise RuntimeError(f"Unable to load model: {exc}") from exc


def summarize_mel(mel: np.ndarray) -> dict:
    frame_energy = mel.mean(axis=0)
    threshold = float(np.quantile(frame_energy, 0.15))
    silent = frame_energy <= threshold
    return {
        "peak_db": float(np.max(mel)),
        "mean_db": float(np.mean(mel)),
        "low_freq_mean_db": float(np.mean(mel[:40, :])),
        "high_freq_mean_db": float(np.mean(mel[40:, :])),
        "silent_frame_pct": float(np.mean(silent) * 100.0),
        "silent_threshold_db": threshold,
    }


def recovery_tips(label: str) -> dict:
    tips = {
        "Low Fatigue": {
            "title_en": "Maintain steady performance",
            "body_en": "Keep a steady pace and use brief hydration and micro-recovery breaks every 25–40 minutes.",
            "title_hil": "Padayon sa malinong paghagas",
            "body_hil": "Padayon sa malinong tempo kag maghatag sing sinag-ulang nga pahulay matag 25–40 minutos.",
        },
        "Moderate Fatigue": {
            "title_en": "Reduce cognitive load",
            "body_en": "Break the next task into smaller steps and take a 3–5 minute structured pause every 15–20 minutes.",
            "title_hil": "Pakunhod ang bug-at sang hunahuna",
            "body_hil": "Bahina ang sunod nga buluhaton kag magpahulay sing 3–5 minutos matag 15–20 minutos.",
        },
        "High Fatigue": {
            "title_en": "Prioritize rest and support",
            "body_en": "Pause demanding tasks, rest in a quiet environment, and seek qualified support if this persists.",
            "title_hil": "Unaon ang pahulay kag bulig",
            "body_hil": "Untaton anay ang mabug-at nga buluhaton, magpahuway sa malinong lugar, kag magpangita sang kwalipikado nga bulig.",
        },
    }
    return tips[label]


def graph_interpreter(stats: dict) -> dict:
    peak = stats["peak_db"]
    mean = stats["mean_db"]
    silent = stats["silent_frame_pct"]
    return {
        "summary_en": (
            f"This file peaks at {peak:.2f} dB with a mean of {mean:.2f} dB. "
            f"Approximately {silent:.1f}% of time frames are low-energy."
        ),
        "summary_hil": (
            f"Ang ini nga file naga-peak sa {peak:.2f} dB kag may mean nga {mean:.2f} dB. "
            f"Mga {silent:.1f}% sang panahon ang gamay ang enerhiya."
        ),
        "low_frequency_db": stats["low_freq_mean_db"],
        "high_frequency_db": stats["high_freq_mean_db"],
        "silent_frame_pct": silent,
        "silent_threshold_db": stats["silent_threshold_db"],
    }


@app.get("/", response_class=HTMLResponse)
async def index(request: Request):
    return templates.TemplateResponse(request, "index.html")


@app.get("/collect", response_class=HTMLResponse)
async def collect(request: Request):
    return templates.TemplateResponse(request, "collect.html")


@app.get("/diagnose", response_class=HTMLResponse)
async def diagnose(request: Request):
    return templates.TemplateResponse(request, "diagnose.html")


@app.post("/api/respondent")
async def create_respondent(payload: dict):
    respondent_id = payload.get("respondent_id") or f"WVSU-{uuid.uuid4().hex}"
    required = ("birthplace", "native_language", "hiligaynon_frequency_score")
    if any(payload.get(field) in (None, "") for field in required):
        raise HTTPException(status_code=422, detail="Incomplete respondent information")
    try:
        result = save_respondent(
            respondent_id,
            str(payload["birthplace"]),
            str(payload["native_language"]),
            int(payload["hiligaynon_frequency_score"]),
        )
        return {"respondent_id": respondent_id, "saved": True, "data": result.data}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not save respondent: {exc}") from exc


@app.post("/api/session")
async def create_session(
    respondent_id: str = Form(...),
    task_level: str = Form(...),
    ground_truth_score: int = Form(...),
    session_id: Optional[str] = Form(None),
    predicted_fatigue: Optional[str] = Form(None),
    audio: UploadFile = File(...),
):
    extension = Path(audio.filename or "").suffix.lower()
    if extension not in {".wav", ".mp3", ".m4a", ".ogg"}:
        raise HTTPException(status_code=415, detail="Unsupported audio format")
    audio_bytes = await audio.read()
    if not audio_bytes:
        raise HTTPException(status_code=422, detail="Empty audio upload")

    safe_name = f"{session_id or uuid.uuid4()}/{respondent_id}/{task_level}{extension}"
    content_type = {
        ".wav": "audio/wav", ".mp3": "audio/mpeg",
        ".m4a": "audio/mp4", ".ogg": "audio/ogg",
    }[extension]
    try:
        url = upload_audio_blob(audio_bytes, safe_name)
        log_session(
            respondent_id=respondent_id,
            task_level=task_level,
            ground_truth=ground_truth_score,
            predicted=predicted_fatigue,
            audio_url=url,
            session_id=session_id,
        )
        return {"session_id": session_id, "respondent_id": respondent_id, "audio_url": url}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not store session: {exc}") from exc


@app.delete("/api/respondent/{respondent_id}")
async def withdraw(respondent_id: str):
    try:
        delete_participant_data(respondent_id)
        return {"respondent_id": respondent_id, "deleted": True}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not delete participant data: {exc}") from exc


@app.post("/api/predict")
async def predict(audio: UploadFile = File(...)):
    extension = Path(audio.filename or "").suffix.lower()
    if extension not in {".wav", ".mp3", ".m4a", ".ogg"}:
        raise HTTPException(status_code=415, detail="Unsupported audio format")
    audio_bytes = await audio.read()
    if not audio_bytes:
        raise HTTPException(status_code=422, detail="Empty audio upload")

    try:
        mel = extract_mel_spectrogram(audio_bytes)
    except (RuntimeError, ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=f"Audio processing failed: {exc}") from exc

    stats = summarize_mel(mel)
    try:
        inference_model = load_inference_model()
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if inference_model is None:
        raise HTTPException(status_code=503, detail="Fatigue model is not available on this server")

    model_output = inference_model.predict(prepare_model_tensor(mel), verbose=0)
    if isinstance(model_output, (list, tuple)):
        probabilities = np.asarray(model_output[0])
        attention = np.asarray(model_output[1]) if len(model_output) > 1 else None
    else:
        probabilities = np.asarray(model_output)
        attention = None

    if probabilities.shape != (1, 3):
        raise HTTPException(status_code=500, detail="Model must return 3 class probabilities")
    prediction = probabilities[0].astype(float)
    if not np.isfinite(prediction).all() or not np.isclose(prediction.sum(), 1.0, atol=1e-3):
        raise HTTPException(status_code=500, detail="Model returned invalid class probabilities")

    predicted_index = int(np.argmax(prediction))
    predicted_label = CLASS_DETAILS[predicted_index]["label"]
    top_two = np.sort(prediction)[::-1][:2]
    top_gap = float(top_two[0] - top_two[1])
    borderline = top_gap <= 0.15

    attention_list = None
    attention_peak_time = None
    attention_peak_weight = None
    if attention is not None:
        if attention.ndim != 2 or attention.shape[0] != 1:
            raise HTTPException(status_code=500, detail="Model returned invalid attention weights")
        weights = attention[0].astype(float)
        if not np.isfinite(weights).all() or weights.size == 0:
            raise HTTPException(status_code=500, detail="Model returned invalid attention weights")
        attention_list = weights.tolist()
        peak_index = int(np.argmax(weights))
        attention_peak_time = float((peak_index + 0.5) * TARGET_DURATION / len(weights))
        attention_peak_weight = float(np.max(weights))

    return {
        "predicted_class": predicted_label,
        "predicted_class_hiligaynon": CLASS_DETAILS[predicted_index]["hiligaynon"],
        "confidence": float(prediction[predicted_index]),
        "probabilities": {
            "low": float(prediction[0]),
            "moderate": float(prediction[1]),
            "high": float(prediction[2]),
        },
        "borderline_split": borderline,
        "borderline_gap": top_gap,
        "mel_spectrogram_db": mel.tolist(),
        "mel_stats": stats,
        "graph_interpreter": graph_interpreter(stats),
        "temporal_attention": {
            "weights": attention_list,
            "peak_timestamp_seconds": attention_peak_time,
            "peak_weight": attention_peak_weight,
        },
        "recovery_tips": recovery_tips(predicted_label),
        "disclaimer": "This is an acoustic screening result, not a clinical or medical diagnosis.",
    }


@app.get("/api/sessions")
async def sessions():
    try:
        frame = fetch_all_sessions()
        return frame.where(pd.notnull(frame), None).to_dict(orient="records")
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not fetch sessions: {exc}") from exc


@app.get("/api/export-csv")
async def export_csv():
    try:
        frame = fetch_all_sessions()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not export sessions: {exc}") from exc
    buffer = StringIO()
    frame.to_csv(buffer, index=False)
    buffer.seek(0)
    return StreamingResponse(
        BytesIO(buffer.getvalue().encode("utf-8")),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="fatigue_session_logs.csv"'},
    )
