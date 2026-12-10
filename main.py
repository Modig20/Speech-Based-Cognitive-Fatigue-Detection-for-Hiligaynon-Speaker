import os
import logging
import threading
import uuid
from contextlib import asynccontextmanager
from io import BytesIO, StringIO
from pathlib import Path
from typing import Optional

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import HTMLResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.requests import Request

from src.audio_processor import (
    TARGET_DURATION,
    extract_mel_from_waveform,
    iter_audio_windows,
    load_and_trim_audio_with_metadata,
    prepare_model_tensor,
    standardize_audio,
)
from src.database import delete_participant_data, fetch_all_sessions, log_session, save_respondent, upload_audio_blob

PROJECT_ROOT = Path(__file__).resolve().parent
logger = logging.getLogger(__name__)
MODEL_PATH = Path(os.getenv("MODEL_PATH", str(PROJECT_ROOT / "models" / "fatigue_cnn_attention.tflite")))
if not MODEL_PATH.is_absolute():
    MODEL_PATH = PROJECT_ROOT / MODEL_PATH
MODEL_MISSING = f"Model file not found: add models/fatigue_cnn_attention.tflite"
MAX_UPLOAD_MB = 50
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
CLASS_DETAILS = [
    {"label": "Low Fatigue", "hiligaynon": "Gamay lang nga kapoy"},
    {"label": "Moderate Fatigue", "hiligaynon": "Sakto-sakto nga kapoy"},
    {"label": "High Fatigue", "hiligaynon": "Grabe nga kapoy"},
]
_interpreter = None
_input_index = None
_interpreter_lock = threading.Lock()
# Serialize full audio pipelines so concurrent uploads cannot exceed Render's 512 MB RAM limit.
_prediction_semaphore = threading.Semaphore(1)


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
    global _interpreter, _input_index
    app.state.model_error = None
    try:
        interpreter = load_model()
        if interpreter is None:
            app.state.model_error = MODEL_MISSING
            logger.error("LiteRT model unavailable path=%s: %s", MODEL_PATH, MODEL_MISSING)
        else:
            with _interpreter_lock:
                output_details = interpreter.get_output_details()
                probs_out = next((o for o in output_details if len(o["shape"]) and int(o["shape"][-1]) == 3), None)
                attn_out = next((o for o in output_details if len(o["shape"]) and int(o["shape"][-1]) == 375), None)
                if probs_out is None or attn_out is None:
                    raise RuntimeError("Model outputs must include shapes ending in 3 and 375")
                warmup_input = np.zeros((1, 128, 1500, 1), dtype=np.float32)
                interpreter.set_tensor(_input_index, warmup_input)
                interpreter.invoke()
                warmup_probs = np.asarray(interpreter.get_tensor(probs_out["index"]))
                warmup_attention = np.asarray(interpreter.get_tensor(attn_out["index"]))
            logger.info(
                "LiteRT model ready path=%s input_shape=%s probabilities_shape=%s attention_shape=%s",
                MODEL_PATH,
                tuple(warmup_input.shape),
                tuple(warmup_probs.shape),
                tuple(warmup_attention.shape),
            )
            del warmup_input, warmup_probs, warmup_attention
    except Exception as exc:
        _interpreter = None
        _input_index = None
        app.state.model_error = str(exc)
        logger.exception("LiteRT model startup failed path=%s: %s", MODEL_PATH, exc)
    yield


app = FastAPI(title="Hiligaynon Cognitive Fatigue Detection", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=PROJECT_ROOT / "static"), name="static")
templates = Jinja2Templates(directory=PROJECT_ROOT / "templates")


def read_upload_limited(audio: UploadFile, request: Request) -> bytes:
    """Read an upload in bounded chunks, rejecting oversized bodies before decoding."""
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            # Content-Length includes multipart boundaries and form fields, not just the audio bytes.
            if int(content_length) > MAX_UPLOAD_BYTES + 1024 * 1024:
                raise HTTPException(413, f"Audio upload exceeds the {MAX_UPLOAD_MB} MB limit")
        except ValueError:
            raise HTTPException(400, "Invalid Content-Length header")
    if audio.size is not None and audio.size > MAX_UPLOAD_BYTES:
        raise HTTPException(413, f"Audio upload exceeds the {MAX_UPLOAD_MB} MB limit")
    chunks = bytearray()
    while True:
        chunk = audio.file.read(min(1024 * 1024, MAX_UPLOAD_BYTES + 1 - len(chunks)))
        if not chunk:
            break
        chunks.extend(chunk)
        if len(chunks) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, f"Audio upload exceeds the {MAX_UPLOAD_MB} MB limit")
    if not chunks:
        raise HTTPException(400, "Empty audio upload")
    return bytes(chunks)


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


@app.api_route("/", methods=["GET", "HEAD"], include_in_schema=False)
async def root_redirect():
    return RedirectResponse(url="/collect")


@app.get("/collect", response_class=HTMLResponse)
async def collect(request: Request):
    return templates.TemplateResponse(request, "collect.html", {"max_upload_mb": MAX_UPLOAD_MB})


@app.get("/healthz")
async def healthz(request: Request):
    model_error = getattr(request.app.state, "model_error", None)
    return {
        "status": "ok",
        "model_loaded": _interpreter is not None and model_error is None,
        "model_path": str(MODEL_PATH),
        "error": model_error,
    }


@app.get("/diagnose", response_class=HTMLResponse)
async def diagnose(request: Request):
    model_error = request.app.state.model_error
    model_missing_message = MODEL_MISSING if not model_error or model_error == MODEL_MISSING else f"Model at models/fatigue_cnn_attention.tflite failed to load: {model_error}"
    return templates.TemplateResponse(request, "diagnose.html", {"model_available": _interpreter is not None and not model_error, "model_missing_message": model_missing_message, "max_upload_mb": MAX_UPLOAD_MB})


@app.post("/api/respondent")
def create_respondent(payload: dict):
    respondent_id = payload.get("respondent_id") or f"WVSU-{uuid.uuid4().hex}"
    required = ("birthplace", "native_language", "hiligaynon_frequency_score")
    if any(payload.get(f) in (None, "") for f in required):
        raise HTTPException(422, "Incomplete respondent information")
    if payload["native_language"] != "Hiligaynon":
        raise HTTPException(
            422,
            "This study is currently limited to native Hiligaynon speakers. "
            "Para lamang ini subong sa mga lumad nga manughambal sang Hiligaynon. "
            "Indi ka makapadayon sa napilian nga lenguahe.",
        )
    try:
        frequency_score = int(payload["hiligaynon_frequency_score"])
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, "hiligaynon_frequency_score must be an integer from 1 to 5") from exc
    if not 1 <= frequency_score <= 5:
        raise HTTPException(422, "hiligaynon_frequency_score must be between 1 and 5")
    try:
        result = save_respondent(respondent_id, str(payload["birthplace"]), str(payload["native_language"]), frequency_score)
        return {"respondent_id": respondent_id, "saved": True, "data": result.data}
    except Exception as exc:
        raise HTTPException(503, f"Could not save respondent: {exc}") from exc


@app.post("/api/session")
def create_session(request: Request, respondent_id: str = Form(...), task_level: str = Form(...), ground_truth_score: int = Form(...), session_id: Optional[str] = Form(None), predicted_fatigue: Optional[str] = Form(None), audio: UploadFile = File(...)):
    resolved_session_id = session_id or str(uuid.uuid4())
    if task_level not in {"Easy", "Moderate", "Intensive"}:
        raise HTTPException(422, "task_level must be Easy, Moderate, or Intensive")
    if ground_truth_score < 1 or ground_truth_score > 7:
        raise HTTPException(422, "ground_truth_score must be between 1 and 7")
    ext = Path(audio.filename or "").suffix.lower()
    if ext not in {".wav", ".mp3", ".m4a", ".ogg"}:
        raise HTTPException(415, "Unsupported audio format")
    content = read_upload_limited(audio, request)
    try:
        standardized = standardize_audio(content)
        safe_name = f"{respondent_id}/{resolved_session_id}/{task_level.lower()}.wav"
        url = upload_audio_blob(standardized, safe_name)
        log_session(respondent_id, task_level, ground_truth_score, predicted_fatigue, url, resolved_session_id)
        return {"session_id": resolved_session_id, "respondent_id": respondent_id, "audio_url": url, "saved": True}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(503, f"Could not standardize/store session: {exc}") from exc


@app.delete("/api/respondent/{respondent_id}")
def withdraw(respondent_id: str):
    try:
        delete_participant_data(respondent_id)
        return {"respondent_id": respondent_id, "deleted": True}
    except Exception as exc:
        raise HTTPException(503, f"Could not delete participant data: {exc}") from exc


@app.post("/api/predict")
def predict(request: Request, audio: UploadFile = File(...)):
    extension = Path(audio.filename or "").suffix.lower()
    if extension not in {".wav", ".mp3", ".m4a", ".ogg"}:
        raise HTTPException(415, "Unsupported audio format")
    content = read_upload_limited(audio, request)
    if _interpreter is None:
        model_error = getattr(request.app.state, "model_error", None) or MODEL_MISSING
        raise HTTPException(503, f"Model not loaded: {model_error}")
    try:
        with _prediction_semaphore:
            standardized = standardize_audio(content)
            y_trimmed, original_duration_sec, leading_offset_sec = load_and_trim_audio_with_metadata(
                standardized, top_db=20
            )
            del standardized, content
            analyzed_duration_sec = len(y_trimmed) / 16000.0
            interpreter = _interpreter
            if interpreter is None:
                raise HTTPException(503, f"Model not loaded: {getattr(request.app.state, 'model_error', None) or MODEL_MISSING}")

            raw_session_weights = np.array(
                [0.85, 0.90, 0.95, 1.00, 1.05, 1.10, 1.15, 1.20], dtype=np.float64
            )
            window_probabilities = []
            window_timeline = []
            peak_window = None
            peak_high_probability = -1.0
            peak_mel = None
            peak_attention = None
            peak_attention_time_sec = None
            for window_index, start_trimmed_sec, end_trimmed_sec, waveform in iter_audio_windows(y_trimmed):
                mel = extract_mel_from_waveform(waveform)
                tensor = prepare_model_tensor(mel)
                with _interpreter_lock:
                    outs = interpreter.get_output_details()
                    probs_out = next((o for o in outs if len(o["shape"]) and int(o["shape"][-1]) == 3), None)
                    attn_out = next((o for o in outs if len(o["shape"]) and int(o["shape"][-1]) == 375), None)
                    if probs_out is None or attn_out is None:
                        raise HTTPException(500, "Model outputs must include shapes ending in 3 and 375")
                    interpreter.set_tensor(_input_index, tensor)
                    interpreter.invoke()
                    window_probs = np.asarray(
                        interpreter.get_tensor(probs_out["index"])
                    ).reshape(-1, 3)[0].astype(np.float64)
                    attention = np.asarray(
                        interpreter.get_tensor(attn_out["index"])
                    ).reshape(-1, 375)[0].astype(np.float64)

                if not np.isfinite(window_probs).all() or np.any(window_probs < 0) or not np.isclose(window_probs.sum(), 1.0, atol=0.05):
                    raise HTTPException(500, "Model returned invalid fatigue probabilities")
                if not np.isfinite(attention).all() or np.any(attention < 0) or not np.isclose(attention.sum(), 1.0, atol=0.05):
                    raise HTTPException(500, "Model returned invalid attention weights; expected finite non-negative weights summing to 1.0")

                window_probabilities.append(window_probs)
                window_tier_index = int(np.argmax(window_probs))
                start_original_sec = leading_offset_sec + start_trimmed_sec
                end_original_sec = leading_offset_sec + end_trimmed_sec
                window_timeline.append({
                    "index": window_index,
                    "start_sec": float(start_original_sec),
                    "end_sec": float(end_original_sec),
                    "probs": [float(p) for p in window_probs],
                    "p_high": float(window_probs[2]),
                    "tier": CLASS_DETAILS[window_tier_index]["label"],
                })

                if window_probs[2] > peak_high_probability:
                    peak_high_probability = float(window_probs[2])
                    peak_window = {
                        "index": window_index,
                        "start_sec": float(start_original_sec),
                        "end_sec": float(end_original_sec),
                    }
                    peak_mel = mel.copy()
                    peak_attention = attention.copy()
                    peak_index = int(np.argmax(attention))
                    peak_attention_time_sec = float((peak_index + 0.5) * TARGET_DURATION / 375)

                del waveform, tensor, mel, attention, window_probs

            n_windows = len(window_timeline)
            if n_windows == 1:
                normalized_weights = np.ones(1, dtype=np.float64)
            else:
                normalized_weights = raw_session_weights[:n_windows]
                normalized_weights = normalized_weights / normalized_weights.sum()
            prediction = np.average(np.stack(window_probabilities), axis=0, weights=normalized_weights)
            weights = peak_attention
            mel = peak_mel
    except Exception as exc:
        if isinstance(exc, HTTPException):
            raise
        raise HTTPException(422, f"Audio/model processing failed: {exc}") from exc
    if not np.isfinite(prediction).all():
        raise HTTPException(500, "Model returned non-finite fatigue probabilities")
    if np.any(prediction < 0) or not np.isclose(float(prediction.sum()), 1.0, atol=0.05):
        raise HTTPException(500, "Model returned invalid fatigue probabilities")
    if not np.isfinite(weights).all() or np.any(weights < 0) or not np.isclose(float(weights.sum()), 1.0, atol=0.05):
        raise HTTPException(500, "Model returned invalid attention weights; expected finite non-negative weights summing to 1.0")
    idx = int(np.argmax(prediction)); label = CLASS_DETAILS[idx]["label"]
    top = np.sort(prediction)[-2:]; gap = float(top[1] - top[0])
    peak = int(np.argmax(weights))
    peak_time = float(peak_attention_time_sec)
    stats = summarize_mel(mel)
    peak_window_start = peak_window["start_sec"]
    peak_attention_recording_sec = min(
        max(float(peak_window_start + peak_time), 0.0), float(original_duration_sec)
    )
    return {"predicted_class": label, "predicted_class_hiligaynon": CLASS_DETAILS[idx]["hiligaynon"], "confidence": float(prediction[idx]),
            "probabilities": {"low": float(prediction[0]), "moderate": float(prediction[1]), "high": float(prediction[2])},
            "borderline_split": gap <= .15, "borderline_gap": gap, "mel_spectrogram_db": np.round(mel, 2).tolist(), "mel_stats": stats,
            "graph_interpreter": graph_interpreter(stats, prediction, peak_time),
            "temporal_attention": {"weights": weights.tolist(), "peak_timestamp_seconds": peak_time, "peak_weight": float(weights[peak])},
            "recovery_tips": recovery_tips(label), "disclaimer": "This is an acoustic screening result, not a clinical or medical diagnosis.",
            "original_duration_sec": float(original_duration_sec),
            "analyzed_duration_sec": float(analyzed_duration_sec),
            "n_windows": n_windows,
            "sampled_total_sec": float(n_windows * TARGET_DURATION),
            "window_timeline": window_timeline,
            "peak_window": peak_window,
            "peak_attention_time_in_window_sec": peak_time,
            "peak_attention_time_in_recording_sec": peak_attention_recording_sec,
            "timestamps_refer_to": "original_recording"}


@app.get("/api/sessions")
def sessions():
    try:
        frame = fetch_all_sessions()
        import pandas as pd
        return frame.where(pd.notnull(frame), None).to_dict(orient="records")
    except Exception as exc:
        raise HTTPException(503, f"Could not fetch sessions: {exc}") from exc


@app.get("/api/export-csv")
def export_csv():
    try:
        frame = fetch_all_sessions()
    except Exception as exc:
        raise HTTPException(503, f"Could not export sessions: {exc}") from exc
    buf = StringIO(); frame.to_csv(buf, index=False)
    return StreamingResponse(BytesIO(buf.getvalue().encode()), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="fatigue_session_logs.csv"'})
