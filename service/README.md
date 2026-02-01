# NeuralFeed service

FastAPI service that scores short WebM clips with TRIBE v2 cortical predictions. Every result is a model estimate, not a measurement; see [docs/methodology.md](../docs/methodology.md).

To run it in Docker (mock or GPU), see [docs/deploy.md](../docs/deploy.md).

## Run locally (mock backend)

```bash
cd service
uv sync
uv run uvicorn --factory neuralfeed.main:build_app --port 8000 --no-access-log
```

The mock backend needs no GPU and no key: it produces deterministic synthetic predictions from the clip bytes and runs them through the real scoring code. The Schaefer atlas ships with the package; `/readyz` answers 200 once it is loaded.

```bash
ffmpeg -f lavfi -i testsrc=size=320x240:rate=15 -f lavfi -i sine=frequency=440 -t 5 \
  -c:v libvpx -c:a libopus clip.webm
curl -F clip=@clip.webm -F clip_id=demo-1 localhost:8000/v1/analyze
```

## Real backend (TRIBE v2)

Needs an NVIDIA GPU (24 GB or more in practice), the optional dependencies and a Hugging Face token from an account that accepted the [Llama 3.2 license](https://huggingface.co/meta-llama/Llama-3.2-3B):

```bash
uv sync --extra tribe
BACKEND=tribe API_KEY=$(openssl rand -hex 32) HF_TOKEN=hf_... \
  uv run uvicorn --factory neuralfeed.main:build_app --port 8000 --no-access-log
```

tribev2 is pinned to one upstream commit in `pyproject.toml`. Runtime adjustments to it live in [`tribe_compat.py`](src/neuralfeed/tribe_compat.py), each linked to its upstream issue, and are applied when the backend starts. The model loads on the first clip, which takes minutes. TRIBE v2 is CC BY-NC 4.0: a deployment that runs it must be non-commercial.

## API (contract v1)

| Method | Path | Auth | Returns |
|---|---|---|---|
| POST | `/v1/analyze` | Bearer | `AnalysisResult` for a multipart upload with `clip` (WebM) and `clip_id` (`^[A-Za-z0-9_-]{1,64}$`) |
| GET | `/v1/info` | none | backend, scoring version and limits |
| GET | `/healthz` | none | liveness |
| GET | `/readyz` | none | 200 when the atlas is loaded and the worker runs, else 503 |

The schema is in [`openapi.json`](openapi.json) and [`src/neuralfeed/schema.py`](src/neuralfeed/schema.py); an example response is in [`examples/analysis_result.json`](examples/analysis_result.json). Errors always have the body `{"error": {"code", "message", "request_id"}}`; 429 and 503 carry `Retry-After`. Whether the clip is scored as `audiovisual` or `audio` is decided by whether it has a video stream.

## Configuration

Environment variables, validated at startup ([`settings.py`](src/neuralfeed/settings.py)):

| Variable | Default | Meaning |
|---|---|---|
| `API_KEY` | none | Bearer key. Required unless `BACKEND=mock`. |
| `BACKEND` | `mock` | `mock` or `tribe` |
| `ALLOWED_ORIGINS` | none | Comma-separated CORS origins, e.g. `chrome-extension://<id>`. CORS is not authentication. |
| `MAX_UPLOAD_MB` | 25 | Upload cap, enforced while the body streams in |
| `MAX_DURATION_S` | 90 | Longest accepted clip |
| `RATE_LIMIT` | `30/hour` | Per client IP, in memory ([limits syntax](https://limits.readthedocs.io/en/stable/quickstart.html#rate-limit-string-notation)) |
| `QUEUE_SIZE` | 4 | Clips waiting for the worker before 503 |
| `CACHE_TTL_S` / `CACHE_MAX_ENTRIES` | 3600 / 256 | Result cache keyed by clip id and bytes |
| `HF_TOKEN` | none | Hugging Face token; required for `BACKEND=tribe` (the text extractor uses gated Llama 3.2 weights) |
| `TRIBE_CACHE_DIR` | `/tmp/neuralfeed-tribe` | Scratch folder for features the real model derives from a clip. It is emptied after every clip, so nothing derived from a user's clip outlives the request; use a dedicated directory. |
| `TRIBE_TRANSCRIBE` | false | Run WhisperX transcription (needs `uvx` and network at request time) |
| `LOG_LEVEL` | `INFO` | JSON logs with a request id; clip content and URLs are never logged |
| `DEBUG` | false | Serves `/docs` and `/openapi.json` |

## Develop

```bash
uv run ruff check . && uv run ruff format --check .
uv run mypy
uv run pytest                      # needs ffmpeg on PATH for the media and API tests
uv run pytest --regenerate         # after a deliberate scoring change and version bump
uv run python -m neuralfeed.openapi  # refresh openapi.json
```
