import os

import src.database as database


def test_database_requires_environment_credentials(monkeypatch):
    database.get_supabase_client.cache_clear()
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_KEY", raising=False)
    try:
        database.get_supabase_client()
        raise AssertionError("Expected missing credentials to fail")
    except RuntimeError as exc:
        assert "SUPABASE_URL" in str(exc)
        assert "SUPABASE_KEY" in str(exc)


def test_database_module_has_no_streamlit_import():
    source = open(database.__file__, "r", encoding="utf-8").read()
    assert "streamlit" not in source.lower()
