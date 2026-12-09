"""
src/database.py

Supabase client initialization, storage ingestion, and session logging
for the Hiligaynon speech-based cognitive fatigue detection study.
"""

import os
from functools import lru_cache
from urllib.parse import unquote, urlparse
from typing import Optional

from supabase import Client, create_client


@lru_cache(maxsize=1)
def get_supabase_client() -> Client:
    """Connect securely to Supabase using environment variables."""
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_KEY")
    if not url or not key:
        raise RuntimeError(
            "Missing Supabase credentials. Set SUPABASE_URL and SUPABASE_KEY."
        )
    return create_client(url, key)


def save_respondent(
    respondent_id: str, birthplace: str, native_lang: str, freq_score: int
):
    """Upserts demographic verification data into the respondents table."""
    supabase = get_supabase_client()
    data = {
        "respondent_id": respondent_id,
        "birthplace": birthplace,
        "native_language": native_lang,
        "hiligaynon_frequency_score": freq_score,
    }
    return supabase.table("respondents").upsert(data).execute()


def upload_audio_blob(file_bytes: bytes, filename: str) -> str:
    """Uploads audio bytes into audio-recordings storage bucket and returns public URL."""
    supabase = get_supabase_client()
    bucket_name = "audio-recordings"

    # Upload audio file bytes
    suffix = filename.lower().rsplit(".", 1)[-1]
    content_type = {
        "wav": "audio/wav",
        "mp3": "audio/mpeg",
        "m4a": "audio/mp4",
        "ogg": "audio/ogg",
    }.get(suffix, "application/octet-stream")
    supabase.storage.from_(bucket_name).upload(
        path=filename,
        file=file_bytes,
        file_options={"content-type": content_type, "upsert": "true"},
    )

    # Retrieve public URL
    return supabase.storage.from_(bucket_name).get_public_url(filename)


def log_session(
    respondent_id: str,
    task_level: str,
    ground_truth: int,
    predicted: Optional[str] = None,
    audio_url: Optional[str] = None,
    session_id: Optional[str] = None,
):
    """Records session entries into the fatigue_session table."""
    supabase = get_supabase_client()
    data = {
        "respondent_id": respondent_id,
        "task_level": task_level,
        "ground_truth_score": ground_truth,
        "predicted_fatigue": predicted,
        "audio_storage_url": audio_url,
    }
    if session_id:
        data["session_id"] = session_id

    table = supabase.table("fatigue_session")
    if session_id:
        existing = (
            table.select("session_id")
            .eq("session_id", session_id)
            .eq("respondent_id", respondent_id)
            .eq("task_level", task_level)
            .execute()
        )
        if existing.data:
            return (
                table.update(data)
                .eq("session_id", session_id)
                .eq("respondent_id", respondent_id)
                .eq("task_level", task_level)
                .execute()
            )

    return table.insert(data).execute()


def fetch_all_sessions() -> "pd.DataFrame":
    """Returns logged records as a Pandas DataFrame for analysis."""
    import pandas as pd
    supabase = get_supabase_client()
    response = supabase.table("fatigue_session").select("*").execute()
    return pd.DataFrame(response.data)


def delete_participant_data(respondent_id: str) -> None:
    """Delete a participant's session rows, respondent row, and stored recordings."""
    supabase = get_supabase_client()
    query = (
        supabase.table("fatigue_session")
        .select("audio_storage_url")
        .eq("respondent_id", respondent_id)
        .execute()
    )

    storage_paths = []
    for row in query.data or []:
        audio_url = row.get("audio_storage_url")
        if not audio_url:
            continue
        path = unquote(urlparse(audio_url).path)
        marker = "/audio-recordings/"
        if marker in path:
            storage_paths.append(path.split(marker, 1)[1])

    if storage_paths:
        supabase.storage.from_("audio-recordings").remove(sorted(set(storage_paths)))

    (
        supabase.table("fatigue_session")
        .delete()
        .eq("respondent_id", respondent_id)
        .execute()
    )
    (
        supabase.table("respondents")
        .delete()
        .eq("respondent_id", respondent_id)
        .execute()
    )
