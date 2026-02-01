# syntax=docker/dockerfile:1.7
# NeuralFeed service. Default build: mock backend, small image, runs on any CPU.
# With --build-arg WITH_TRIBE=true it adds TRIBE v2 and torch for NVIDIA GPUs.

FROM ghcr.io/astral-sh/uv:0.11.21@sha256:ff07b86af50d4d9391d9daf4ff89ce427bc544f9aae87057e69a1cc0aa369946 AS uv

FROM python:3.11-slim-bookworm@sha256:239247b4474bd06f64928957080b8b3f0e6b889288c1d1c9cbe77ad489628254 AS build
ARG WITH_TRIBE=false
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=0
COPY --from=uv /uv /usr/local/bin/uv
# git fetches the pinned tribev2 commit when WITH_TRIBE=true.
RUN apt-get update \
    && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=uv.lock,target=uv.lock \
    --mount=type=bind,source=pyproject.toml,target=pyproject.toml \
    uv sync --locked --no-default-groups --group atlas --no-install-project \
        $([ "$WITH_TRIBE" = "true" ] && echo --extra tribe)
COPY pyproject.toml uv.lock README.md ./
COPY src ./src
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked --no-default-groups --group atlas --no-editable \
        $([ "$WITH_TRIBE" = "true" ] && echo --extra tribe)
# Project the public Schaefer atlas once so the container starts offline, then drop
# nilearn and its dependencies from the environment.
RUN /app/.venv/bin/python -c "from pathlib import Path; from neuralfeed.atlas import load_schaefer_fsaverage5 as load; load(Path('/app/atlas'))" \
    && find /app/atlas -mindepth 1 ! -name '*.npz' -delete
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked --no-default-groups --no-editable \
        $([ "$WITH_TRIBE" = "true" ] && echo --extra tribe)

FROM python:3.11-slim-bookworm@sha256:239247b4474bd06f64928957080b8b3f0e6b889288c1d1c9cbe77ad489628254
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 1000 --create-home app \
    && install -d -o 1000 -g 1000 /home/app/.cache
COPY --from=build --chown=1000:1000 /app/.venv /app/.venv
COPY --from=build --chown=1000:1000 /app/atlas /app/atlas
ENV PATH=/app/.venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    ATLAS_DIR=/app/atlas \
    TRIBE_CACHE_DIR=/home/app/.cache/neuralfeed \
    HF_HOME=/home/app/.cache/huggingface \
    UVICORN_HOST=0.0.0.0 \
    UVICORN_PORT=8000
USER 1000
WORKDIR /home/app
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["python", "-c", "import os, urllib.request; urllib.request.urlopen(f\"http://127.0.0.1:{os.environ['UVICORN_PORT']}/healthz\", timeout=3)"]
CMD ["uvicorn", "--factory", "neuralfeed.main:build_app", "--no-access-log"]
