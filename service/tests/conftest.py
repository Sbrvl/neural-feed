"""Shared fixtures: a small synthetic atlas, so no test downloads anything."""

from __future__ import annotations

import shutil
import subprocess
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from numpy.typing import NDArray

from neuralfeed.scoring import NETWORKS, Atlas, FloatArray

PARCELS_PER_NETWORK = 2
VERTICES_PER_PARCEL = 10
UNASSIGNED_VERTICES = 10


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--regenerate",
        action="store_true",
        help="rewrite regression fixtures and examples from the current scoring code",
    )


@pytest.fixture
def regenerate(request: pytest.FixtureRequest) -> bool:
    return bool(request.config.getoption("--regenerate"))


def make_synthetic_atlas() -> Atlas:
    """Networks own consecutive parcels; the last vertices are unassigned (label 0)."""
    parcels = {
        net: tuple(range(i * PARCELS_PER_NETWORK + 1, (i + 1) * PARCELS_PER_NETWORK + 1))
        for i, net in enumerate(NETWORKS)
    }
    assigned = np.repeat(np.arange(1, len(NETWORKS) * PARCELS_PER_NETWORK + 1), VERTICES_PER_PARCEL)
    labels = np.concatenate([assigned, np.zeros(UNASSIGNED_VERTICES, dtype=np.int_)])
    return Atlas(labels=labels.astype(np.int_), network_parcels=parcels)


@pytest.fixture
def atlas() -> Atlas:
    return make_synthetic_atlas()


def preds_from_networks(
    atlas: Atlas,
    signals: Mapping[str, NDArray[Any]],
    n_timesteps: int,
    seed: int = 0,
) -> FloatArray:
    """Predictions whose network means equal `signals` (zeros for networks not given).

    Unassigned vertices get large noise so tests prove they are ignored.
    """
    preds = np.zeros((n_timesteps, atlas.labels.size))
    for net in NETWORKS:
        mask = np.isin(atlas.labels, atlas.network_parcels[net])
        preds[:, mask] = np.asarray(signals.get(net, np.zeros(n_timesteps)))[:, None]
    unassigned = atlas.labels == 0
    noise = np.random.default_rng(seed).normal(0, 100, (n_timesteps, int(unassigned.sum())))
    preds[:, unassigned] = noise
    return preds


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


def _ffmpeg(*args: str) -> None:
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", *args], check=True)  # noqa: S603, S607


@pytest.fixture(scope="session")
def clips(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Path]:
    """Tiny WebM clips generated with ffmpeg's test sources."""
    if shutil.which("ffmpeg") is None:
        pytest.skip("ffmpeg is not installed")
    root = tmp_path_factory.mktemp("clips")
    video = ["-f", "lavfi", "-i", "testsrc=size=160x120:rate=10"]
    audio = ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000"]
    codecs = ["-c:v", "libvpx", "-b:v", "200k", "-c:a", "libopus"]
    _ffmpeg(*video, *audio, "-t", "2", *codecs, str(root / "av.webm"))
    _ffmpeg(*video, *audio, "-t", "4", *codecs, str(root / "av_long.webm"))
    _ffmpeg(*audio, "-t", "2", "-c:a", "libopus", str(root / "audio.webm"))
    return {path.stem: path for path in root.glob("*.webm")}
