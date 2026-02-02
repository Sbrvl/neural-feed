"""Process entry point: `uvicorn --factory neuralfeed.main:build_app`."""

from __future__ import annotations

from fastapi import FastAPI

from neuralfeed.api import create_app
from neuralfeed.backends import InferenceBackend, MockBackend
from neuralfeed.logs import configure_logging
from neuralfeed.settings import Settings


def build_backend(settings: Settings) -> InferenceBackend:
    if settings.backend == "tribe":
        # Imported here so the mock backend runs without the tribe extra installed.
        from neuralfeed.tribe import TribeBackend  # noqa: PLC0415

        return TribeBackend(settings.tribe_cache_dir, transcribe=settings.tribe_transcribe)
    return MockBackend()


def build_app() -> FastAPI:
    """Read settings from the environment; invalid settings stop the process here."""
    settings = Settings()
    configure_logging(settings.log_level)
    return create_app(settings, build_backend(settings))
