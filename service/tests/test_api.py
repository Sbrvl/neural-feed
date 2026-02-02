"""The HTTP contract, end to end against create_app with fake backends and a synthetic atlas."""

from __future__ import annotations

import asyncio
import threading
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Final

import httpx
import pytest
from fastapi import FastAPI

from neuralfeed.api import Runtime, create_app
from neuralfeed.backends import MockBackend, Prediction
from neuralfeed.schema import AnalysisResult, ErrorBody, Info
from neuralfeed.scoring import Atlas, Modality
from neuralfeed.settings import Settings
from tests.conftest import make_synthetic_atlas

pytestmark = pytest.mark.anyio

KEY: Final = "test-key-0123456789"
AUTH: Final = {"Authorization": f"Bearer {KEY}"}


class CountingBackend(MockBackend):
    def __init__(self, atlas: Atlas) -> None:
        super().__init__(n_vertices=atlas.labels.size)
        self.calls = 0

    def predict(self, clip_path: Path, modality: Modality) -> Prediction:
        self.calls += 1
        return super().predict(clip_path, modality)


class BlockingBackend(CountingBackend):
    def __init__(self, atlas: Atlas) -> None:
        super().__init__(atlas)
        self.started = threading.Event()
        self.release = threading.Event()

    def predict(self, clip_path: Path, modality: Modality) -> Prediction:
        self.started.set()
        self.release.wait(5)
        return super().predict(clip_path, modality)


class FailingBackend(CountingBackend):
    def predict(self, clip_path: Path, modality: Modality) -> Prediction:
        raise RuntimeError(f"secret internal detail about {clip_path.name} ({modality})")


@asynccontextmanager
async def serve_app(
    backend: Any = None,
    atlas_loader: Callable[[], Atlas] = make_synthetic_atlas,
    **overrides: Any,
) -> AsyncIterator[tuple[httpx.AsyncClient, FastAPI]]:
    settings = Settings.model_validate({"api_key": KEY, **overrides})
    backend = backend or CountingBackend(make_synthetic_atlas())
    app = create_app(settings, backend, atlas_loader=atlas_loader)
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=transport, base_url="http://test") as client,
    ):
        for _ in range(100):
            if (await client.get("/readyz")).status_code == 200:
                break
            await asyncio.sleep(0.01)
        yield client, app


@asynccontextmanager
async def serve(
    backend: Any = None,
    atlas_loader: Callable[[], Atlas] = make_synthetic_atlas,
    **overrides: Any,
) -> AsyncIterator[httpx.AsyncClient]:
    async with serve_app(backend, atlas_loader, **overrides) as (client, _):
        yield client


async def wait_until(condition: Callable[[], bool]) -> None:
    for _ in range(500):
        if condition():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("condition not reached")


def get_runtime_of(app: FastAPI) -> Runtime:
    runtime = app.state.runtime
    assert isinstance(runtime, Runtime)
    return runtime


def upload(clip: bytes, clip_id: str = "clip-1") -> dict[str, Any]:
    return {"files": {"clip": ("clip.webm", clip, "video/webm")}, "data": {"clip_id": clip_id}}


def assert_error(response: httpx.Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    body = ErrorBody.model_validate(response.json())
    assert body.error.code == code
    assert body.error.request_id == response.headers["X-Request-ID"]


async def test_analyze_returns_a_valid_result(clips: dict[str, Path]) -> None:
    async with serve() as client:
        response = await client.post(
            "/v1/analyze", headers=AUTH, **upload(clips["av"].read_bytes())
        )
    assert response.status_code == 200, response.text
    result = AnalysisResult.model_validate(response.json())
    assert result.clip_id == "clip-1"
    assert result.backend == "mock"
    assert result.modality == "audiovisual"
    assert result.duration_s == pytest.approx(2.0, abs=0.2)


async def test_audio_only_clip_is_scored_as_audio(clips: dict[str, Path]) -> None:
    async with serve() as client:
        response = await client.post(
            "/v1/analyze", headers=AUTH, **upload(clips["audio"].read_bytes())
        )
    assert response.json()["modality"] == "audio"


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer wrong"}, {"Authorization": KEY}])
async def test_missing_or_wrong_key_is_rejected(headers: dict[str, str]) -> None:
    async with serve() as client:
        response = await client.post("/v1/analyze", headers=headers, **upload(b"x"))
    assert_error(response, 401, "unauthorized")
    assert response.headers["WWW-Authenticate"] == "Bearer"


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer wrong"}])
async def test_auth_check_rejects_a_missing_or_wrong_key(headers: dict[str, str]) -> None:
    async with serve() as client:
        response = await client.get("/v1/auth-check", headers=headers)
    assert_error(response, 401, "unauthorized")


async def test_auth_check_accepts_the_key_without_spending_the_rate_limit() -> None:
    async with serve(rate_limit="1/minute") as client:
        for _ in range(3):
            response = await client.get("/v1/auth-check", headers=AUTH)
            assert response.status_code == 204
        first_analyze = await client.post("/v1/analyze", headers=AUTH, **upload(b"x"))
    assert first_analyze.status_code != 429


async def test_auth_check_is_open_when_no_key_is_set() -> None:
    async with serve(api_key=None) as client:
        response = await client.get("/v1/auth-check")
    assert response.status_code == 204


async def test_mock_without_key_is_open(clips: dict[str, Path]) -> None:
    async with serve(api_key=None) as client:
        response = await client.post("/v1/analyze", **upload(clips["av"].read_bytes()))
    assert response.status_code == 200


async def test_declared_oversize_upload_is_rejected() -> None:
    oversize = b"\x1a\x45\xdf\xa3" + b"\x00" * (2 * 1024 * 1024)
    async with serve(max_upload_mb=1) as client:
        response = await client.post("/v1/analyze", headers=AUTH, **upload(oversize))
    assert_error(response, 413, "payload_too_large")


async def test_streamed_oversize_upload_is_cut_off() -> None:
    boundary = "nfboundary"

    async def body() -> AsyncIterator[bytes]:
        yield (
            f'--{boundary}\r\nContent-Disposition: form-data; name="clip"; filename="c.webm"\r\n'
            "Content-Type: video/webm\r\n\r\n"
        ).encode()
        for _ in range(40):
            yield b"\x00" * 65536

    headers = {**AUTH, "Content-Type": f"multipart/form-data; boundary={boundary}"}
    async with serve(max_upload_mb=1) as client:
        response = await client.post("/v1/analyze", headers=headers, content=body())
    assert_error(response, 413, "payload_too_large")


async def test_non_webm_clip_is_rejected() -> None:
    async with serve() as client:
        response = await client.post(
            "/v1/analyze", headers=AUTH, **upload(b"\x00\x00\x00 ftypmp42")
        )
    assert_error(response, 415, "unsupported_media_type")


async def test_non_multipart_body_is_rejected() -> None:
    async with serve() as client:
        response = await client.post("/v1/analyze", headers=AUTH, json={"clip": "x"})
    assert_error(response, 415, "unsupported_media_type")


@pytest.mark.parametrize("clip_id", ["", "has space", "x" * 65])
async def test_bad_clip_id_is_rejected(clips: dict[str, Path], clip_id: str) -> None:
    async with serve() as client:
        response = await client.post(
            "/v1/analyze", headers=AUTH, **upload(clips["av"].read_bytes(), clip_id)
        )
    assert_error(response, 422, "validation_error")


async def test_missing_clip_is_rejected() -> None:
    async with serve() as client:
        response = await client.post(
            "/v1/analyze", headers=AUTH, data={"clip_id": "a"}, files={"other": ("x", b"x")}
        )
    assert_error(response, 422, "validation_error")


async def test_too_long_clip_is_rejected(clips: dict[str, Path]) -> None:
    async with serve(max_duration_s=1) as client:
        response = await client.post(
            "/v1/analyze", headers=AUTH, **upload(clips["av"].read_bytes())
        )
    assert_error(response, 422, "clip_too_long")


async def test_undecodable_clip_is_a_bad_request() -> None:
    async with serve() as client:
        response = await client.post(
            "/v1/analyze", headers=AUTH, **upload(b"\x1a\x45\xdf\xa3" + b"\x00" * 1024)
        )
    assert_error(response, 400, "bad_request")
    assert "ffmpeg" not in response.text


async def test_rate_limit_answers_429_with_retry_after() -> None:
    async with serve(rate_limit="2/minute") as client:
        for _ in range(2):
            await client.post("/v1/analyze", headers=AUTH, **upload(b"x"))
        response = await client.post("/v1/analyze", headers=AUTH, **upload(b"x"))
    assert_error(response, 429, "rate_limited")
    assert 1 <= int(response.headers["Retry-After"]) <= 60


async def test_decoding_is_admitted_only_up_to_the_queue_budget(
    clips: dict[str, Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    release = asyncio.Event()

    async def slow_prepare(*_: Any) -> Any:
        await release.wait()
        raise AssertionError("released")

    monkeypatch.setattr("neuralfeed.api._prepare", slow_prepare)
    clip = clips["av"].read_bytes()
    async with serve_app(queue_size=1) as (client, app):
        runtime = get_runtime_of(app)
        held = [
            asyncio.create_task(client.post("/v1/analyze", headers=AUTH, **upload(clip, name)))
            for name in ("a", "b")
        ]
        await wait_until(lambda: runtime.admitted == 2)
        rejected = await client.post("/v1/analyze", headers=AUTH, **upload(clip, "c"))
        release.set()
        await asyncio.gather(*held)
    assert_error(rejected, 503, "queue_full")
    assert rejected.headers["Retry-After"] == "30"
    assert runtime.admitted == 0


async def test_full_queue_answers_503_with_retry_after(clips: dict[str, Path]) -> None:
    backend = BlockingBackend(make_synthetic_atlas())
    clip = clips["av"].read_bytes()
    async with serve_app(backend=backend, queue_size=1) as (client, app):
        queue = get_runtime_of(app).queue
        first = asyncio.create_task(client.post("/v1/analyze", headers=AUTH, **upload(clip, "a")))
        await wait_until(backend.started.is_set)
        second = asyncio.create_task(client.post("/v1/analyze", headers=AUTH, **upload(clip, "b")))
        await wait_until(lambda: queue.pending == 1)
        third = await client.post("/v1/analyze", headers=AUTH, **upload(clip, "c"))
        backend.release.set()
        statuses = sorted([(await first).status_code, (await second).status_code])
    assert_error(third, 503, "queue_full")
    assert third.headers["Retry-After"] == "30"
    assert statuses == [200, 200]


async def test_retry_with_same_clip_and_id_hits_the_cache(clips: dict[str, Path]) -> None:
    backend = CountingBackend(make_synthetic_atlas())
    clip = clips["av"].read_bytes()
    async with serve(backend=backend) as client:
        first = await client.post("/v1/analyze", headers=AUTH, **upload(clip, "same"))
        again = await client.post("/v1/analyze", headers=AUTH, **upload(clip, "same"))
        assert backend.calls == 1
        other = await client.post("/v1/analyze", headers=AUTH, **upload(clip, "other"))
    assert again.json() == first.json()
    assert other.json()["clip_id"] == "other"
    assert backend.calls == 2


async def test_backend_failure_gives_a_generic_500(clips: dict[str, Path]) -> None:
    async with serve(backend=FailingBackend(make_synthetic_atlas())) as client:
        response = await client.post(
            "/v1/analyze", headers=AUTH, **upload(clips["av"].read_bytes())
        )
    assert response.status_code == 500
    body = ErrorBody.model_validate(response.json())
    assert body.error.code == "internal_error"
    assert "secret" not in response.text


async def test_backend_failure_keeps_cors_headers(clips: dict[str, Path]) -> None:
    origin = "chrome-extension://abcdef"
    backend = FailingBackend(make_synthetic_atlas())
    async with serve(backend=backend, allowed_origins=[origin]) as client:
        response = await client.post(
            "/v1/analyze",
            headers={**AUTH, "Origin": origin},
            **upload(clips["av"].read_bytes()),
        )
    assert_error(response, 500, "internal_error")
    assert response.headers["access-control-allow-origin"] == origin


async def test_atlas_load_is_retried(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("neuralfeed.api.ATLAS_BACKOFF_S", 0.0)
    attempts = 0

    def flaky_loader() -> Atlas:
        nonlocal attempts
        attempts += 1
        if attempts < 3:
            raise OSError("download failed")
        return make_synthetic_atlas()

    async with serve(atlas_loader=flaky_loader) as client:
        await wait_until(lambda: attempts == 3)
        for _ in range(100):
            if (await client.get("/readyz")).status_code == 200:
                break
            await asyncio.sleep(0.01)
        assert (await client.get("/readyz")).status_code == 200


async def test_unknown_route_uses_the_error_body() -> None:
    async with serve() as client:
        response = await client.get("/nope")
    assert_error(response, 404, "not_found")


async def test_info_needs_no_key() -> None:
    async with serve(max_upload_mb=7, max_duration_s=30) as client:
        response = await client.get("/v1/info")
    info = Info.model_validate(response.json())
    assert info.backend == "mock"
    assert (info.max_upload_mb, info.max_duration_s) == (7, 30)


async def test_healthz() -> None:
    async with serve() as client:
        response = await client.get("/healthz")
    assert response.json() == {"status": "ok"}


async def test_readyz_waits_for_the_atlas() -> None:
    loaded = threading.Event()

    def slow_loader() -> Atlas:
        loaded.wait(5)
        return make_synthetic_atlas()

    async with serve(atlas_loader=slow_loader) as client:
        assert_error(await client.get("/readyz"), 503, "not_ready")
        loaded.set()
        for _ in range(100):
            response = await client.get("/readyz")
            if response.status_code == 200:
                break
            await asyncio.sleep(0.01)
    assert response.json() == {"status": "ready"}


async def test_docs_only_in_debug() -> None:
    async with serve() as client:
        assert (await client.get("/docs")).status_code == 404
        assert (await client.get("/openapi.json")).status_code == 404
    async with serve(debug=True) as client:
        assert (await client.get("/openapi.json")).status_code == 200


async def test_cors_allows_only_configured_origins() -> None:
    allowed = "chrome-extension://abcdef"
    async with serve(allowed_origins=[allowed]) as client:
        ok = await client.get("/v1/info", headers={"Origin": allowed})
        other = await client.get("/v1/info", headers={"Origin": "https://evil.example"})
    assert ok.headers["access-control-allow-origin"] == allowed
    assert "access-control-allow-origin" not in other.headers
