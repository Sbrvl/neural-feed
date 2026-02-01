"""The real backend: TRIBE v2 (facebook/tribev2) on the local GPU.

Needs the optional dependency group: `uv sync --extra tribe`. The model and its
feature extractors download on first use; the text extractor uses the gated
Llama 3.2 weights, so HF_TOKEN must belong to an account that accepted that license.
TRIBE v2 is CC BY-NC 4.0: deployments running it must be non-commercial.
"""

from __future__ import annotations

import shutil
import subprocess
import threading
from pathlib import Path
from typing import Any, Final

import numpy as np
import structlog

from neuralfeed.atlas import FSAVERAGE5_VERTICES
from neuralfeed.backends import Prediction
from neuralfeed.media import SAFE_INPUT
from neuralfeed.scoring import Modality
from neuralfeed.tribe_compat import apply_patches

MODEL_REPO: Final = "facebook/tribev2"
AUDIO_TIMEOUT_S: Final = 60

log = structlog.get_logger(__name__)


class TribeBackend:
    """Applies the compatibility patches at construction and loads the model on the
    first clip, then reuses it."""

    name: Final = "tribe"

    def __init__(self, cache_dir: Path, *, transcribe: bool) -> None:
        apply_patches(transcribe=transcribe)
        self._cache_dir = cache_dir
        self._model: Any = None
        self._load_lock = threading.Lock()

    def predict(self, clip_path: Path, modality: Modality) -> Prediction:
        model = self._loaded_model()
        try:
            if modality == "audiovisual":
                events = model.get_events_dataframe(video_path=str(clip_path))
            else:
                events = model.get_events_dataframe(audio_path=str(_extract_wav(clip_path)))
            preds, _segments = model.predict(events, verbose=False)
            return to_prediction(preds, step_s=float(model.data.TR))
        finally:
            evict_features(self._cache_dir)

    def _loaded_model(self) -> Any:
        with self._load_lock:
            if self._model is None:
                from tribev2 import TribeModel  # noqa: PLC0415 - optional dependency

                log.info("tribe_loading", repo=MODEL_REPO)
                self._model = TribeModel.from_pretrained(
                    MODEL_REPO, cache_folder=str(self._cache_dir)
                )
                log.info("tribe_loaded")
            return self._model


def evict_features(cache_dir: Path) -> None:
    """Delete the features tribev2 cached for a clip, so nothing derived from a user's
    clip outlives its request. Model weights live in HF_HOME, not here."""
    if not cache_dir.is_dir():
        return
    for entry in cache_dir.iterdir():
        if entry.is_dir() and not entry.is_symlink():
            shutil.rmtree(entry)
        else:
            entry.unlink()


def to_prediction(preds: Any, step_s: float) -> Prediction:
    """Convert TRIBE output (array or tensor, (n_segments, n_vertices)) to a Prediction."""
    values = np.asarray(preds.numpy() if hasattr(preds, "numpy") else preds, dtype=np.float32)
    if values.ndim != 2 or values.shape[1] != FSAVERAGE5_VERTICES:
        raise ValueError(
            f"TRIBE returned shape {values.shape}, expected (n, {FSAVERAGE5_VERTICES})"
        )
    if values.shape[0] == 0:
        raise ValueError("TRIBE returned no time steps; the clip may be silent and blank")
    return Prediction(values=values, step_s=step_s)


def _extract_wav(clip_path: Path) -> Path:
    """tribev2 accepts audio only as .wav/.mp3/.flac/.ogg, so audio-only clips are decoded."""
    wav = clip_path.with_suffix(".wav")
    subprocess.run(  # noqa: S603 - fixed argument list, local files only
        ["ffmpeg", *SAFE_INPUT, "-v", "error", "-y", "-i", str(clip_path), "-vn", str(wav)],  # noqa: S607
        check=True,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        timeout=AUDIO_TIMEOUT_S,
    )
    return wav
