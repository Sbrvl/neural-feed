"""The HTTP API (contract v1). create_app() wires settings, backend and atlas together."""

from __future__ import annotations

import asyncio
import contextlib
import hmac
import math
import re
import time
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from functools import partial
from importlib.metadata import version
from pathlib import Path
from typing import Annotated, Any, Final

import structlog
from fastapi import APIRouter, Depends, FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from limits import RateLimitItem, parse
from limits.storage import MemoryStorage
from limits.strategies import MovingWindowRateLimiter
from starlette.datastructures import UploadFile

from neuralfeed.atlas import load_schaefer_fsaverage5
from neuralfeed.backends import InferenceBackend
from neuralfeed.cache import TTLCache, cache_key
from neuralfeed.errors import ApiError, install_error_handlers
from neuralfeed.media import ClipTooLongError, MediaError, PreparedClip, is_webm, prepare, workspace
from neuralfeed.middleware import RequestContextMiddleware
from neuralfeed.queue import InferenceQueue, QueueFullError
from neuralfeed.schema import (
    CLIP_ID_PATTERN,
    AnalysisResult,
    ErrorBody,
    Health,
    Info,
)
from neuralfeed.scoring import SCORING_VERSION, Atlas, score
from neuralfeed.settings import Settings

MULTIPART_OVERHEAD_BYTES: Final = 64 * 1024
QUEUE_RETRY_AFTER_S: Final = 30
STARTING_RETRY_AFTER_S: Final = 10
ATLAS_ATTEMPTS: Final = 5
ATLAS_BACKOFF_S = 2.0
ACCEPTED_MEDIA_TYPES: Final = ["video/webm", "audio/webm"]
ANALYZE_BODY: Final[dict[str, Any]] = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["clip", "clip_id"],
                    "properties": {
                        "clip": {"type": "string", "format": "binary", "description": "WebM clip"},
                        "clip_id": {"type": "string", "pattern": CLIP_ID_PATTERN},
                    },
                }
            }
        },
    }
}
ERROR_RESPONSES: Final[dict[int | str, dict[str, Any]]] = {
    status: {"model": ErrorBody} for status in (400, 401, 413, 415, 422, 429, 500, 503)
}

log = structlog.get_logger(__name__)
bearer = HTTPBearer(auto_error=False)
router = APIRouter()


@dataclass
class Runtime:
    """Per-app state shared by the request handlers."""

    settings: Settings
    backend: InferenceBackend
    queue: InferenceQueue
    cache: TTLCache[AnalysisResult]
    limit: RateLimitItem
    limiter: MovingWindowRateLimiter = field(
        default_factory=lambda: MovingWindowRateLimiter(MemoryStorage())
    )
    atlas: Atlas | None = None
    admitted: int = 0

    def check_rate(self, client: str) -> None:
        if self.limiter.hit(self.limit, client):
            return
        reset_at = self.limiter.get_window_stats(self.limit, client).reset_time
        retry_after = max(1, math.ceil(reset_at - time.time()))
        raise ApiError(429, "rate_limited", "Too many requests.", retry_after_s=retry_after)

    @contextlib.contextmanager
    def admission(self) -> Iterator[None]:
        """Admit a clip to decoding and inference, or answer 503 at once.

        At most one running clip plus QUEUE_SIZE waiting ones are held, so excess
        requests never wait in memory with their uploads.
        """
        if self.admitted > self.settings.queue_size:
            raise _busy()
        self.admitted += 1
        try:
            yield
        finally:
            self.admitted -= 1

    def require_atlas(self) -> Atlas:
        if self.atlas is None or not self.queue.running:
            raise ApiError(
                503, "not_ready", "The service is starting.", retry_after_s=STARTING_RETRY_AFTER_S
            )
        return self.atlas


def create_app(
    settings: Settings,
    backend: InferenceBackend,
    atlas_loader: Callable[[], Atlas] | None = None,
) -> FastAPI:
    """Build the app. The atlas loads in the background; /readyz reports when it is done."""
    runtime = Runtime(
        settings=settings,
        backend=backend,
        queue=InferenceQueue(settings.queue_size),
        cache=TTLCache(settings.cache_max_entries, settings.cache_ttl_s),
        limit=parse(settings.rate_limit),
    )
    loader = atlas_loader or load_schaefer_fsaverage5

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        runtime.queue.start()
        loading = asyncio.create_task(_load_atlas(runtime, loader))
        yield
        loading.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await loading
        await runtime.queue.stop()

    app = FastAPI(
        title="NeuralFeed",
        version=version("neuralfeed"),
        summary="Scores clips with TRIBE v2 cortical predictions. Model estimates only.",
        lifespan=lifespan,
        docs_url="/docs" if settings.debug else None,
        redoc_url=None,
        openapi_url="/openapi.json" if settings.debug else None,
    )
    app.state.runtime = runtime
    install_error_handlers(app)
    app.add_middleware(
        RequestContextMiddleware,
        max_body_bytes=settings.max_upload_bytes + MULTIPART_OVERHEAD_BYTES,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization", "Content-Type"],
        expose_headers=["Retry-After", "X-Request-ID"],
    )
    app.include_router(router)
    return app


async def _load_atlas(runtime: Runtime, loader: Callable[[], Atlas]) -> None:
    """Load the atlas, retrying with backoff; /readyz stays 503 until it succeeds."""
    for attempt in range(1, ATLAS_ATTEMPTS + 1):
        try:
            runtime.atlas = await asyncio.to_thread(loader)
        except Exception:
            log.exception("atlas_load_failed", attempt=attempt, of=ATLAS_ATTEMPTS)
            await asyncio.sleep(ATLAS_BACKOFF_S * 2 ** (attempt - 1))
        else:
            log.info("atlas_ready")
            return


def get_runtime(request: Request) -> Runtime:
    runtime = request.app.state.runtime
    if not isinstance(runtime, Runtime):
        raise TypeError("app.state.runtime is not set; build the app with create_app()")
    return runtime


RuntimeDep = Annotated[Runtime, Depends(get_runtime)]
Credentials = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]


@router.get("/healthz", response_model=Health)
async def healthz() -> Health:
    """Liveness: the process is serving requests."""
    return Health(status="ok")


@router.get("/readyz", response_model=Health, responses={503: {"model": ErrorBody}})
async def readyz(runtime: RuntimeDep) -> Health:
    """Readiness: the atlas is loaded and the inference worker is running."""
    runtime.require_atlas()
    return Health(status="ready")


@router.get("/v1/info", response_model=Info)
async def info(runtime: RuntimeDep) -> Info:
    """What this deployment runs and accepts. No authentication."""
    settings = runtime.settings
    return Info(
        api_version="1",
        scoring_version=SCORING_VERSION,
        backend=runtime.backend.name,
        modalities=["audiovisual", "audio"],
        max_upload_mb=settings.max_upload_mb,
        max_duration_s=settings.max_duration_s,
        accepted_media_types=ACCEPTED_MEDIA_TYPES,
    )


@router.get("/v1/auth-check", status_code=204, responses={401: {"model": ErrorBody}})
async def auth_check(runtime: RuntimeDep, credentials: Credentials) -> Response:
    """204 when the request's key is accepted, or when the server needs none.

    Not rate-limited, so clients can check a key during setup without spending the
    analyze quota. The key comparison is constant-time.
    """
    _authorize(runtime.settings, credentials)
    return Response(status_code=204)


@router.post(
    "/v1/analyze",
    response_model=AnalysisResult,
    responses=ERROR_RESPONSES,
    openapi_extra=ANALYZE_BODY,
)
async def analyze(
    request: Request, runtime: RuntimeDep, credentials: Credentials
) -> AnalysisResult:
    """Score one WebM clip. A model estimate, not a measurement."""
    runtime.check_rate(request.client.host if request.client else "unknown")
    _authorize(runtime.settings, credentials)
    clip_id, clip = await _read_upload(request, runtime.settings)
    key = cache_key(clip_id, clip)
    cached = runtime.cache.get(key)
    if cached is not None:
        log.info("cache_hit")
        return cached
    atlas = runtime.require_atlas()
    with runtime.admission():
        async with workspace() as workdir:
            prepared = await _prepare(clip, workdir, runtime.settings.max_duration_s)
            result = await _run_inference(runtime, atlas, prepared, clip_id)
    runtime.cache.put(key, result)
    return result


async def _run_inference(
    runtime: Runtime, atlas: Atlas, prepared: PreparedClip, clip_id: str
) -> AnalysisResult:
    try:
        return await runtime.queue.submit(
            partial(_analyse, runtime.backend, atlas, prepared, clip_id)
        )
    except QueueFullError:
        raise _busy() from None
    except Exception as error:
        # Raised as ApiError so the response passes through CORS like any other error.
        log.exception("inference_failed")
        raise ApiError(500, "internal_error", "Internal error.") from error


def _busy() -> ApiError:
    return ApiError(503, "queue_full", "The service is busy.", retry_after_s=QUEUE_RETRY_AFTER_S)


def _authorize(settings: Settings, credentials: HTTPAuthorizationCredentials | None) -> None:
    if settings.api_key is None:
        return
    expected = settings.api_key.get_secret_value().encode()
    supplied = credentials.credentials.encode() if credentials else b""
    if not hmac.compare_digest(supplied, expected):
        raise ApiError(
            401,
            "unauthorized",
            "Missing or invalid API key.",
            headers={"WWW-Authenticate": "Bearer"},
        )


async def _read_upload(request: Request, settings: Settings) -> tuple[str, bytes]:
    if not request.headers.get("content-type", "").startswith("multipart/form-data"):
        raise ApiError(415, "unsupported_media_type", "Send the clip as multipart/form-data.")
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > settings.max_upload_bytes + MULTIPART_OVERHEAD_BYTES:
        raise ApiError(413, "payload_too_large", f"The clip exceeds {settings.max_upload_mb} MB.")
    async with request.form(max_files=1, max_fields=1) as form:
        clip_id, upload = form.get("clip_id"), form.get("clip")
        if not isinstance(clip_id, str) or not re.fullmatch(CLIP_ID_PATTERN, clip_id):
            raise ApiError(422, "validation_error", f"clip_id must match {CLIP_ID_PATTERN}.")
        if not isinstance(upload, UploadFile):
            raise ApiError(422, "validation_error", "The clip file is missing.")
        clip = await upload.read(settings.max_upload_bytes + 1)
    if len(clip) > settings.max_upload_bytes:
        raise ApiError(413, "payload_too_large", f"The clip exceeds {settings.max_upload_mb} MB.")
    if not is_webm(clip):
        raise ApiError(415, "unsupported_media_type", "The clip must be WebM.")
    return clip_id, clip


async def _prepare(clip: bytes, workdir: Path, max_duration_s: int) -> PreparedClip:
    try:
        return await prepare(clip, workdir, max_duration_s)
    except ClipTooLongError as error:
        raise ApiError(
            422, "clip_too_long", f"The clip is longer than {error.limit_s} s."
        ) from None
    except MediaError as error:
        log.info("media_rejected", reason=str(error))
        raise ApiError(400, "bad_request", "The clip could not be decoded.") from None


def _analyse(
    backend: InferenceBackend, atlas: Atlas, clip: PreparedClip, clip_id: str
) -> AnalysisResult:
    prediction = backend.predict(clip.path, clip.modality)
    scores = score(prediction.values, atlas, modality=clip.modality, step_s=prediction.step_s)
    return AnalysisResult.from_scores(
        scores,
        clip_id=clip_id,
        scoring_version=SCORING_VERSION,
        backend=backend.name,
        modality=clip.modality,
        duration_s=round(clip.duration_s, 3),
    )
