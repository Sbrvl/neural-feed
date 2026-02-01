"""Runtime configuration, read from environment variables and validated at startup."""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Annotated, Literal

from limits import parse
from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    """Every setting maps to an upper-case environment variable of the same name."""

    model_config = SettingsConfigDict(frozen=True, extra="ignore")

    api_key: SecretStr | None = None
    backend: Literal["mock", "tribe"] = "mock"
    allowed_origins: Annotated[list[str], NoDecode] = Field(default_factory=list)
    max_upload_mb: Annotated[int, Field(gt=0, le=500)] = 25
    max_duration_s: Annotated[int, Field(gt=0, le=600)] = 90
    rate_limit: str = "30/hour"
    queue_size: Annotated[int, Field(gt=0)] = 4
    cache_ttl_s: Annotated[int, Field(ge=0)] = 3600
    cache_max_entries: Annotated[int, Field(ge=0)] = 256
    hf_token: SecretStr | None = None
    tribe_cache_dir: Path = Path("/tmp/neuralfeed-tribe")  # noqa: S108 - feature cache
    tribe_transcribe: bool = False
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    debug: bool = False

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("rate_limit")
    @classmethod
    def _check_rate_limit(cls, value: str) -> str:
        parse(value)
        return value

    @field_validator("api_key", "hf_token")
    @classmethod
    def _empty_secret_is_none(cls, value: SecretStr | None) -> SecretStr | None:
        return value if value is not None and value.get_secret_value() else None

    @model_validator(mode="after")
    def _require_key_for_real_backend(self) -> Settings:
        if self.backend != "mock" and self.api_key is None:
            raise ValueError("API_KEY is required unless BACKEND=mock")
        if self.backend == "tribe" and self.hf_token is None:
            raise ValueError("HF_TOKEN is required for BACKEND=tribe (gated Llama 3.2 weights)")
        if self.backend == "tribe" and self.tribe_transcribe and shutil.which("uvx") is None:
            raise ValueError(
                "TRIBE_TRANSCRIBE=true runs WhisperX through uvx, which is not on PATH; "
                "install uv or set TRIBE_TRANSCRIBE=false"
            )
        return self

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024
