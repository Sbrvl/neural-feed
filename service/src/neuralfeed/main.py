"""Process entry point: `uvicorn --factory neuralfeed.main:build_app`."""

from __future__ import annotations

from fastapi import FastAPI

from neuralfeed.api import create_app
from neuralfeed.backends import InferenceBackend, MockBackend
from neuralfeed.logs import configure_logging
from neuralfeed.settings import Settings


class ConfigurationError(RuntimeError):
    """The settings ask for something this build cannot provide."""


def build_backend(settings: Settings) -> InferenceBackend:
    if settings.backend == "mock":
        return MockBackend()
    raise ConfigurationError(f"BACKEND={settings.backend} is not available in this build")


def build_app() -> FastAPI:
    """Read settings from the environment; invalid settings stop the process here."""
    settings = Settings()
    configure_logging(settings.log_level)
    return create_app(settings, build_backend(settings))
