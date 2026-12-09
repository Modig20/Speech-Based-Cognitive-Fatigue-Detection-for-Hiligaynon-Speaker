import os
import uuid
from contextlib import asynccontextmanager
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

from src.audio_processor import TARGET_DURATION, extract_mel_spectrogram, prepare_model_tensor, standardize_audio
from src.database import delete_participant_data, fetch_all_sessions, log_session, save_respondent, upload_audio_blob

PROJECT_ROOT = Path(__file__).resolve().parent
MODEL_PATH = Path(os.getenv("FATIGUE_MODEL_PATH", str(PROJECT_ROOT / "fatigue_cnn_attention.tflite")))
if not MODEL_PATH.is_absolute():
    MODEL_PATH = PROJECT_ROOT / MODEL_PATH
MODEL_MISSING = f"Model file not found: add fatigue_cnn_attention.tflite to the repo root"
CLASS_DETAILS = [
    {"label": "Low Fatigue", "hiligaynon": "Gamay lang nga kapoy"},
    {"label": "Moderate Fatigue", "hiligaynon": "Sakto-sakto nga kapoy"},
    {"label": "High Fatigue", "hiligaynon": "Grabe nga kapoy"},
]
_interpreter = None
_input_index = None


def load_model():
    global _interpreter, _input_index
    if _interpreter is not None:
        return _interpreter
    if not MODEL_PATH.is_file():
        return None
    from ai_edge_litert.interpreter import Interpreter
    _interpreter = Interpreter(model_path=str(MODEL_PATH), num_threads=1)
    _interpreter.allocate_tensors()
    inputs = _interpreter.get_input_details()
    if len(inputs) != 1 or tuple(inputs[0]["shape"]) != (1, 128, 1500, 1):
        _interpreter = None
        raise RuntimeError("Model input must have shape (1, 128, 1500, 1)")
    _input_index = inputs[0]["index"]
    return _interpreter


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        load_model()
    except Exception as exc:
        app.state.model_error = str(exc)
    yield


app = FastAPI(title="Hiligaynon Cognitive Fatigue Detection", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=PROJECT_ROOT / "static"), name="static")
templates = Jinja2Templates(directory=PROJECT_ROOT / "templates")


def summarize_mel(mel: np.ndarray) -> dict:
    frame_energy = mel.mean(axis=0)
    threshold = float(np.max(frame_energy) - 20.0)
    return {"peak_db": float(np.max(mel)), "mean_db": float(np.mean(mel)),
            "low_freq_mean_db": float(np.mean(mel[:40, :])),
            "high_freq_mean_db": float(np.mean(mel[40:, :])),
            "silent_frame_pct": float(np.mean(frame_energy <= threshold) * 100),
            "silent_threshold_db": threshold}


def recovery_tips(label: str) -> dict:
    return {
        "Low Fatigue": {"title_en": "Maintain steady performance", "body_en": "Keep a steady pace and take brief hydration and recovery breaks.", "title_hil": "Padayon sa malinong paghagas", "body_hil": "Padayon sa malinong tempo kag maghatag sing tion sa pagpahuway."},
        "Moderate Fatigue": {"title_en": "Reduce cognitive load", "body_en": "Break the next task into smaller steps and take a short structured pause.", "title_hil": "Pakunhod ang bug-at sang hunahuna", "body_hil": "Bahina ang sunod nga buluhaton kag magpahuway sing makadali."},
        "High Fatigue": {"title_en": "Prioritize rest and support", "body_en": "Pause demanding tasks, rest, and seek qualified support if this persists.", "title_hil": "Unaon ang pahulay kag bulig", "body_hil": "Untaton anay ang mabug-at nga buluhaton kag magpahuway."},
    }[label]


def graph_interpreter(stats: dict, probabilities: np.ndarray, peak_time: float) -> dict:
    return {"summary_en": f"The strongest attended moment is around {peak_time:.2f} seconds. Low-energy frames account for {stats['silent_frame_pct']:.1f}% of this file; model probabilities are {probabilities[0]:.0%} low, {probabilities[1]:.0%} moderate, and {probabilities[2]:.0%} high fatigue.",
            "summary_hil": f"Ang pinakabantayan nga bahin ara sa mga {peak_time:.2f} segundo. Ang low-energy nga frames amo ang {stats['silent_frame_pct']:.1f}% sang file.", **stats}


@app.get("/", response_class=HTMLResponse)
async def index(request: Request):
    return templates.TemplateResponse(request, "index.html")


@app.get("/collect", response_class=HTMLResponse)
async def collect(request: Request):
    return templates.TemplateResponse(request, "collect.html")


@app.get("/diagnose", response_class=HTMLResponse)
async def diagnose(request: Request):
    return templates.TemplateResponse(request, "diagnose.html", {"model_available": MODEL_PATH.is_file(), "model_missing_message": MODEL_MISSING})


@app.post("/api/respondent")
async def create_respondent(payload: dict):
    respondent_id = payload.get("respondent_id") or f"WVSU-{uuid.uuid4().hex}"
    required = ("birthplace", "native_language", "hiligaynon_frequency_score")
    if any(payload.get(f) in (None, "") for f in required):
        raise HTTPException(422, "Incomplete respondent information")
    try:
        result = save_respondent(respondent_id, str(payload["birthplace"]), str(payload["native_language"]), int(payload["hiligaynon_frequency_score"]))
        return {"respondent_id": respondent_id, "saved": True, "data": result.data}
    except Exception as exc:
        raise HTTPException(503, f"Could not save respondent: {exc}") from exc


@app.post("/api/session")
async def create_session(respondent_id: str = Form(...), task_level: str = Form(...), ground_truth_score: int = Form(...), session_id: Optional[str] = Form(None), predicted_fatigue: Optional[str] = Form(None), audio: UploadFile = File(...)):
    if task_level not in {"Easy", "Moderate", "Intensive"}:
        raise HTTPException(422, "task_level must be Easy, Moderate, or Intensive")
    if ground_truth_score < 1 or ground_truth_score > 7:
        raise HTTPException(422, "ground_truth_score must be between 1 and 7")
    ext = Path(audio.filename or "").suffix.lower()
    if ext not in {".wav", ".mp3", ".m4a", ".ogg"}:
        raise HTTPException(415, "Unsupported audio format")
    content = await audio.read()
    if not content:
        raise HTTPException(422, "Empty audio upload")
    try:
        standardized = standardize_audio(content)
        safe_name = f"{session_id or uuid.uuid4()}/{respondent_id}/{task_level}.wav"
        url = upload_audio_blob(standardized, safe_name)
        result = log_session(respondent_id, task_level, ground_truth_score, predicted_fatigue, url, session_id)
        return {"session_id": session_id, "respondent_id": respondent_id, "audio_url": url, "saved": True}
    except Exception as exc:
        raise HTTPException(503, f"Could not standardize/store session: {exc}") from exc


@app.delete("/api/respondent/{respondent_id}")
async def withdraw(respondent_id: str):
    try:
        delete_participant_data(respondent_id)
        return {"respondent_id": respondent_id, "deleted": True}
    except Exception as exc:
        raise HTTPException(503, f"Could not delete participant data: {exc}") from exc


@app.post("/api/predict")
async def predict(audio: UploadFile = File(...)):
    extension = Path(audio.filename or "").suffix.lower()
    if extension not in {".wav", ".mp3", ".m4a", ".ogg"}:
        raise HTTPException(415, "Unsupported audio format")
    if not MODEL_PATH.is_file():
        raise HTTPException(503, MODEL_MISSING)
    try:
        content = await audio.read()
        if not content:
            raise HTTPException(422, "Empty audio upload")
        standardized = standardize_audio(content)
        mel = extract_mel_spectrogram(standardized)
        interpreter = load_model()
    except Exception as exc:
        raise HTTPException(503 if not MODEL_PATH.is_file() else 422, f"Audio/model processing failed: {exc}") from exc
    tensor = prepare_model_tensor(mel)
    interpreter.set_tensor(_input_index, tensor)
    interpreter.invoke()
    outs = interpreter.get_output_details()
    probs_out = next((o for o in outs if len(o["shape"]) and int(o["shape"][-1]) == 3), None)
    attn_out = next((o for o in outs if len(o["shape"]) and int(o["shape"][-1]) == 375), None)
    if probs_out is None or attn_out is None:
        raise HTTPException(500, "Model outputs must include shapes ending in 3 and 375")
    prediction = np.asarray(interpreter.get_tensor(probs_out["index"])).reshape(-1, 3)[0].astype(float)
    weights = np.asarray(interpreter.get_tensor(attn_out["index"])).reshape(-1, 375)[0].astype(float)
    if not np.isfinite(prediction).all() or not np.isfinite(weights).all():
        raise HTTPException(500, "Model returned non-finite outputs")
    if np.any(prediction < 0) or not np.isclose(float(prediction.sum()), 1.0, atol=1e-3):
        raise HTTPException(500, "Model returned invalid fatigue probabilities")
    idx = int(np.argmax(prediction)); label = CLASS_DETAILS[idx]["label"]
    top = np.sort(prediction)[-2:]; gap = float(top[1] - top[0])
    peak = int(np.argmax(weights)); peak_time = float((peak + 0.5) * TARGET_DURATION / 375)
    stats = summarize_mel(mel)
    return {"predicted_class": label, "predicted_class_hiligaynon": CLASS_DETAILS[idx]["hiligaynon"], "confidence": float(prediction[idx]),
            "probabilities": {"low": float(prediction[0]), "moderate": float(prediction[1]), "high": float(prediction[2])},
            "borderline_split": gap <= .15, "borderline_gap": gap, "mel_spectrogram_db": mel.tolist(), "mel_stats": stats,
            "graph_interpreter": graph_interpreter(stats, prediction, peak_time),
            "temporal_attention": {"weights": weights.tolist(), "peak_timestamp_seconds": peak_time, "peak_weight": float(weights[peak])},
            "recovery_tips": recovery_tips(label), "disclaimer": "This is an acoustic screening result, not a clinical or medical diagnosis."}


@app.get("/api/sessions")
async def sessions():
    try:
        frame = fetch_all_sessions()
        return frame.where(pd.notnull(frame), None).to_dict(orient="records")
    except Exception as exc:
        raise HTTPException(503, f"Could not fetch sessions: {exc}") from exc


@app.get("/api/export-csv")
async def export_csv():
    try:
        frame = fetch_all_sessions()
    except Exception as exc:
        raise HTTPException(503, f"Could not export sessions: {exc}") from exc
    buf = StringIO(); frame.to_csv(buf, index=False)
    return StreamingResponse(BytesIO(buf.getvalue().encode()), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="fatigue_session_logs.csv"'})
