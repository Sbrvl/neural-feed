"""Runtime adjustments to tribev2 and its dependencies, applied by TribeBackend.

Each patch wraps or replaces one upstream attribute, explains why, and links the
upstream discussion. They are applied explicitly by `apply_patches()` when the
backend starts, never at import, and each raises `CompatError` if its target no
longer exists, so an upstream change fails loudly at startup instead of silently.
This module contains only original code that calls upstream objects.

The patches were carried over from the first deployment, which ran on Hugging Face
ZeroGPU. Whether each is still needed on a dedicated GPU has not been measured.
"""

from __future__ import annotations

import importlib
from collections.abc import Callable
from typing import Any

import structlog

log = structlog.get_logger(__name__)

TRANSCRIPT_COLUMNS = ["text", "start", "duration", "sequence_id", "sentence"]


class CompatError(RuntimeError):
    """An upstream object a patch relies on has changed or disappeared."""


def _attribute(module_name: str, attribute: str) -> Any:
    try:
        module = importlib.import_module(module_name)
    except ImportError as error:
        raise CompatError(
            f"cannot import {module_name}; install the tribe extra (uv sync --extra tribe)"
        ) from error
    if not hasattr(module, attribute):
        raise CompatError(f"{module_name}.{attribute} not found; tribe_compat is stale")
    return getattr(module, attribute)


def skip_transcription() -> None:
    """Replace WhisperX transcription with an empty transcript.

    tribev2 transcribes speech by shelling out to `uvx whisperx` with float16
    compute (`tribev2/eventstransforms.py`, ExtractWordsFromAudio). That needs uv
    and network access at request time, and float16 fails off CUDA
    (https://github.com/facebookresearch/tribev2/pull/20,
    https://github.com/facebookresearch/tribev2/pull/58). With this patch the text
    pathway receives no words, so predictions are driven by audio and video only.
    It also sidesteps the transcript duplication for clips of 90 s or more
    (https://github.com/facebookresearch/tribev2/issues/85).
    """
    extractor = _attribute("tribev2.eventstransforms", "ExtractWordsFromAudio")
    if not hasattr(extractor, "_get_transcript_from_audio"):
        raise CompatError("ExtractWordsFromAudio._get_transcript_from_audio not found")

    import pandas as pd  # noqa: PLC0415 - comes with the tribe extra only

    def empty_transcript(*_: Any) -> pd.DataFrame:
        return pd.DataFrame(columns=TRANSCRIPT_COLUMNS)

    extractor._get_transcript_from_audio = staticmethod(empty_transcript)


def audio_extractor_on_cpu() -> None:
    """Run the Wav2Vec-BERT audio feature extractor on the CPU.

    The released config pins the audio extractor to CUDA while the video extractor
    follows the model device. The first deployment ran on ZeroGPU, which does not
    hold a CUDA context for that extractor (TRIBE on ZeroGPU:
    https://github.com/facebookresearch/tribev2/issues/24). Keeping it on the CPU
    also lowers peak GPU memory; a 15 GB T4 runs out of memory
    (https://github.com/facebookresearch/tribev2/issues/28).
    """
    wav2vec_bert = _attribute("neuralset.extractors.audio", "Wav2VecBert")
    original: Callable[[Any, Any], None] = wav2vec_bert.model_post_init

    def post_init_on_cpu(self: Any, context: Any) -> None:
        original(self, context)
        self.device = "cpu"

    wav2vec_bert.model_post_init = post_init_on_cpu


def sequential_feature_jobs() -> None:
    """Make exca run feature-extraction jobs in the calling thread.

    exca's MapInfra can dispatch work to a thread pool. On ZeroGPU the GPU context
    of the calling thread does not carry over into pool threads (TRIBE on ZeroGPU:
    https://github.com/facebookresearch/tribev2/issues/24). The service already
    runs one clip at a time, so a pool adds nothing.
    """
    map_infra = _attribute("exca", "MapInfra")
    original: Callable[..., None] = map_infra.__init__

    def init_sequential(self: Any, *args: Any, **kwargs: Any) -> None:
        kwargs["cluster"] = None
        original(self, *args, **kwargs)

    map_infra.__init__ = init_sequential


def apply_patches(*, transcribe: bool) -> list[str]:
    """Apply every patch; returns the names applied. Raises CompatError."""
    patches = [audio_extractor_on_cpu, sequential_feature_jobs]
    if not transcribe:
        patches.insert(0, skip_transcription)
    for patch in patches:
        patch()
    applied = [patch.__name__ for patch in patches]
    log.info("tribe_patches_applied", patches=applied)
    return applied
