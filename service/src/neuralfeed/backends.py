"""Inference backends: anything that turns a prepared clip into a cortical prediction."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from pathlib import Path
from typing import Final, Protocol

import numpy as np
from numpy.typing import NDArray

from neuralfeed.atlas import FSAVERAGE5_VERTICES
from neuralfeed.schema import Backend
from neuralfeed.scoring import Modality


@dataclass(frozen=True)
class Prediction:
    """Predicted cortical response, shape (n_timesteps, 20484), float32."""

    values: NDArray[np.float32]
    step_s: float


class InferenceBackend(Protocol):
    @property
    def name(self) -> Backend: ...

    def predict(self, clip_path: Path, modality: Modality) -> Prediction:
        """Run the model on one clip. Called from a worker thread, one clip at a time."""
        ...


class MockBackend:
    """Deterministic synthetic predictions seeded by the clip bytes.

    The output has the real shape and dtype and a few shared slow components, so
    the real scoring code runs on it. It means nothing about the clip.
    """

    name: Final = "mock"
    _COMPONENTS: Final = 6

    def __init__(self, n_vertices: int = FSAVERAGE5_VERTICES) -> None:
        self._n_vertices = n_vertices

    def predict(self, clip_path: Path, modality: Modality) -> Prediction:
        digest = hashlib.sha256(clip_path.read_bytes() + modality.encode()).digest()
        rng = np.random.default_rng(int.from_bytes(digest[:8], "big"))
        n_timesteps = int(rng.integers(15, 46))
        t = np.arange(n_timesteps)[:, None]
        periods = rng.uniform(4.0, 20.0, self._COMPONENTS)
        phases = rng.uniform(0.0, 2 * np.pi, self._COMPONENTS)
        components = np.sin(2 * np.pi * t / periods + phases)
        loadings = rng.normal(0.0, 1.0, (self._COMPONENTS, self._n_vertices))
        noise = rng.normal(0.0, 0.5, (n_timesteps, self._n_vertices))
        # einsum, not @: numpy 2.2 matmul on macOS Accelerate raises spurious FP warnings
        values = np.einsum("tc,cv->tv", components, loadings) + noise
        return Prediction(values=values.astype(np.float32), step_s=1.0)
