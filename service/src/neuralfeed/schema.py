"""Pydantic models for API contract v1 (see docs/plan.md).

These models are the single source of the response shapes; service/openapi.json and
the extension's zod schemas are derived from them.
"""

from __future__ import annotations

from typing import Annotated, Final, Literal

from pydantic import BaseModel, ConfigDict, Field

from neuralfeed.scoring import Modality, Profile, Scores

API_VERSION: Final = "1"
CLIP_ID_PATTERN: Final = r"^[A-Za-z0-9_-]{1,64}$"

ClipId = Annotated[str, Field(pattern=CLIP_ID_PATTERN)]
UnitInterval = Annotated[float, Field(ge=0.0, le=1.0)]
Magnitude = Annotated[float, Field(ge=0.0)]
Backend = Literal["tribe", "mock"]
ErrorCode = Literal[
    "bad_request",
    "unauthorized",
    "payload_too_large",
    "unsupported_media_type",
    "validation_error",
    "clip_too_long",
    "rate_limited",
    "queue_full",
    "internal_error",
    "not_ready",
    "not_found",
    "method_not_allowed",
]


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)


class NetworkMagnitudes(_Model):
    """RMS magnitude of each Schaefer-2018 network's mean predicted timeseries."""

    visual: Magnitude
    somatomotor: Magnitude
    dorsal_attention: Magnitude
    salience: Magnitude
    limbic: Magnitude
    control: Magnitude
    default_mode: Magnitude


class NetworkSeries(_Model):
    """Z-scored (clipped to +-10) mean timeseries of each network."""

    visual: list[float]
    somatomotor: list[float]
    dorsal_attention: list[float]
    salience: list[float]
    limbic: list[float]
    control: list[float]
    default_mode: list[float]


class Metrics(_Model):
    """The five bounded, scale-free metrics; formulas in docs/methodology.md."""

    dmn_control_correlation: UnitInterval
    control_vs_sensory: UnitInterval
    dmn_control_balance: UnitInterval
    cognitive_variability_share: UnitInterval
    salience_vs_control: UnitInterval


class Timeseries(_Model):
    step_s: Annotated[float, Field(gt=0.0)]
    series: NetworkSeries


class AnalysisResult(_Model):
    """Response of POST /v1/analyze. A model estimate, not a measurement."""

    clip_id: ClipId
    scoring_version: str
    backend: Backend
    modality: Modality
    duration_s: Magnitude
    networks: NetworkMagnitudes
    sensory_share: UnitInterval
    metrics: Metrics
    profile: Profile
    timeseries: Timeseries

    @classmethod
    def from_scores(
        cls,
        scores: Scores,
        *,
        clip_id: str,
        scoring_version: str,
        backend: Backend,
        modality: Modality,
        duration_s: float,
    ) -> AnalysisResult:
        return cls(
            clip_id=clip_id,
            scoring_version=scoring_version,
            backend=backend,
            modality=modality,
            duration_s=duration_s,
            networks=NetworkMagnitudes.model_validate(scores.networks),
            sensory_share=scores.sensory_share,
            metrics=Metrics.model_validate(scores.metrics),
            profile=scores.profile,
            timeseries=Timeseries(
                step_s=scores.step_s, series=NetworkSeries.model_validate(scores.series)
            ),
        )


class ErrorDetail(_Model):
    code: ErrorCode
    message: str
    request_id: str


class ErrorBody(_Model):
    """Body of every non-2xx response."""

    error: ErrorDetail


class Info(_Model):
    """Response of GET /v1/info: what this deployment runs and accepts."""

    api_version: Literal["1"]
    scoring_version: str
    backend: Backend
    modalities: list[Modality]
    max_upload_mb: Annotated[int, Field(gt=0)]
    max_duration_s: Annotated[int, Field(gt=0)]
    accepted_media_types: list[str]


class Health(_Model):
    """Response of GET /healthz and GET /readyz."""

    status: Literal["ok", "ready"]
