from __future__ import annotations

import pytest
from pydantic import ValidationError

from neuralfeed.settings import Settings


def test_defaults_run_the_mock_without_a_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("API_KEY", raising=False)
    settings = Settings()
    assert settings.backend == "mock"
    assert settings.api_key is None
    assert settings.max_upload_bytes == 25 * 1024 * 1024


def test_real_backend_refuses_to_start_without_a_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BACKEND", "tribe")
    monkeypatch.setenv("API_KEY", "")
    with pytest.raises(ValidationError, match="API_KEY is required"):
        Settings()


def test_environment_is_parsed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BACKEND", "tribe")
    monkeypatch.setenv("API_KEY", "k" * 32)
    monkeypatch.setenv("HF_TOKEN", "hf_test")
    monkeypatch.setenv("ALLOWED_ORIGINS", "chrome-extension://abc, chrome-extension://def")
    monkeypatch.setenv("RATE_LIMIT", "5/minute")
    settings = Settings()
    assert settings.allowed_origins == ["chrome-extension://abc", "chrome-extension://def"]
    assert settings.rate_limit == "5/minute"


@pytest.mark.parametrize(
    ("name", "value"),
    [("RATE_LIMIT", "lots"), ("MAX_UPLOAD_MB", "0"), ("BACKEND", "gpu"), ("LOG_LEVEL", "LOUD")],
)
def test_invalid_values_are_rejected(
    monkeypatch: pytest.MonkeyPatch, name: str, value: str
) -> None:
    monkeypatch.setenv(name, value)
    with pytest.raises(ValidationError):
        Settings()


def test_transcription_needs_uvx(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BACKEND", "tribe")
    monkeypatch.setenv("API_KEY", "k" * 32)
    monkeypatch.setenv("HF_TOKEN", "hf_test")
    monkeypatch.setenv("TRIBE_TRANSCRIBE", "true")
    monkeypatch.setenv("PATH", "")
    with pytest.raises(ValidationError, match="uvx"):
        Settings()
