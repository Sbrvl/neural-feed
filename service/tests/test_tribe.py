"""TribeBackend and tribe_compat against faked upstream modules: no GPU, no downloads."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any

import numpy as np
import pytest
from numpy.typing import NDArray

from neuralfeed.atlas import FSAVERAGE5_VERTICES
from neuralfeed.main import build_backend
from neuralfeed.settings import Settings
from neuralfeed.tribe import TribeBackend, to_prediction
from neuralfeed.tribe_compat import TRANSCRIPT_COLUMNS, CompatError, apply_patches


class FakeTensor:
    def __init__(self, values: NDArray[np.float64]) -> None:
        self.values = values

    def numpy(self) -> NDArray[np.float64]:
        return self.values


class FakeModel:
    def __init__(self) -> None:
        self.data = SimpleNamespace(TR=1.49)
        self.events_from: dict[str, str] = {}

    def get_events_dataframe(self, **paths: str) -> str:
        self.events_from = paths
        return "events"

    def predict(self, events: str, verbose: bool) -> tuple[FakeTensor, list[Any]]:
        assert events == "events"
        assert verbose is False
        return FakeTensor(np.ones((7, FSAVERAGE5_VERTICES), dtype=np.float64)), []


def _module(name: str, **attributes: Any) -> ModuleType:
    module = ModuleType(name)
    for key, value in attributes.items():
        setattr(module, key, value)
    return module


@pytest.fixture
def upstream(monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    """Stand-ins for the tribev2, neuralset and exca objects the patches touch."""

    class ExtractWordsFromAudio:
        @staticmethod
        def _get_transcript_from_audio(*_: Any) -> Any:
            raise AssertionError("would shell out to uvx whisperx")

    class Wav2VecBert:
        device = "cuda"

        def model_post_init(self, *_: Any) -> None:
            self.device = "cuda"

    class MapInfra:
        def __init__(self, **kwargs: Any) -> None:
            self.cluster = kwargs.get("cluster", "threadpool")

    class TribeModel:
        loads: list[dict[str, Any]] = []  # noqa: RUF012 - per-fixture class

        @classmethod
        def from_pretrained(cls, repo: str, **kwargs: Any) -> FakeModel:
            cls.loads.append({"repo": repo, **kwargs})
            return FakeModel()

    modules = {
        "tribev2": _module("tribev2", TribeModel=TribeModel),
        "tribev2.eventstransforms": _module(
            "tribev2.eventstransforms", ExtractWordsFromAudio=ExtractWordsFromAudio
        ),
        "neuralset": _module("neuralset"),
        "neuralset.extractors": _module("neuralset.extractors"),
        "neuralset.extractors.audio": _module(
            "neuralset.extractors.audio", Wav2VecBert=Wav2VecBert
        ),
        "exca": _module("exca", MapInfra=MapInfra),
    }
    for name, module in modules.items():
        monkeypatch.setitem(sys.modules, name, module)
    return SimpleNamespace(
        words=ExtractWordsFromAudio, wav2vec=Wav2VecBert, map_infra=MapInfra, model=TribeModel
    )


def test_all_patches_apply(upstream: SimpleNamespace) -> None:
    applied = apply_patches(transcribe=False)
    assert applied == ["skip_transcription", "audio_extractor_on_cpu", "sequential_feature_jobs"]
    transcript = upstream.words._get_transcript_from_audio(Path("a.wav"), "english")
    assert list(transcript.columns) == TRANSCRIPT_COLUMNS
    assert transcript.empty
    extractor = upstream.wav2vec()
    extractor.model_post_init(None)
    assert extractor.device == "cpu"
    assert upstream.map_infra(cluster="threadpool").cluster is None


def test_transcription_is_kept_when_enabled(upstream: SimpleNamespace) -> None:
    assert "skip_transcription" not in apply_patches(transcribe=True)
    with pytest.raises(AssertionError, match="whisperx"):
        upstream.words._get_transcript_from_audio(Path("a.wav"), "english")


@pytest.mark.usefixtures("upstream")
def test_stale_target_fails_loudly(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(sys.modules, "exca", _module("exca"))
    with pytest.raises(CompatError, match=r"exca\.MapInfra not found"):
        apply_patches(transcribe=False)


@pytest.mark.usefixtures("upstream")
def test_missing_extra_is_explained(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(sys.modules, "neuralset.extractors.audio", None)
    with pytest.raises(CompatError, match="install the tribe extra"):
        apply_patches(transcribe=False)


def test_backend_patches_at_init_and_loads_lazily(
    upstream: SimpleNamespace, tmp_path: Path
) -> None:
    backend = TribeBackend(tmp_path / "features", transcribe=False)
    extractor = upstream.wav2vec()
    extractor.model_post_init(None)
    assert extractor.device == "cpu"
    assert upstream.model.loads == []

    first = backend.predict(tmp_path / "clip.mp4", "audiovisual")
    backend.predict(tmp_path / "clip.mp4", "audiovisual")
    assert upstream.model.loads == [
        {"repo": "facebook/tribev2", "cache_folder": str(tmp_path / "features")}
    ]
    assert first.values.dtype == np.float32
    assert first.values.shape == (7, FSAVERAGE5_VERTICES)
    assert first.step_s == pytest.approx(1.49)


@pytest.mark.usefixtures("upstream")
def test_audio_clips_are_decoded_to_wav(clips: dict[str, Path], tmp_path: Path) -> None:
    clip = tmp_path / "clip.webm"
    shutil.copy(clips["audio"], clip)
    backend = TribeBackend(tmp_path / "features", transcribe=False)
    backend.predict(clip, "audio")
    model = backend._loaded_model()
    wav = Path(model.events_from["audio_path"])
    assert wav.suffix == ".wav"
    assert wav.stat().st_size > 0


def test_to_prediction_accepts_arrays_and_tensors() -> None:
    array = np.zeros((3, FSAVERAGE5_VERTICES))
    for preds in (array, FakeTensor(array)):
        prediction = to_prediction(preds, step_s=1.0)
        assert prediction.values.dtype == np.float32
        assert prediction.values.shape == (3, FSAVERAGE5_VERTICES)


@pytest.mark.parametrize(
    ("shape", "message"), [((3, 100), "expected"), ((0, FSAVERAGE5_VERTICES), "no time steps")]
)
def test_to_prediction_rejects_bad_shapes(shape: tuple[int, int], message: str) -> None:
    with pytest.raises(ValueError, match=message):
        to_prediction(np.zeros(shape), step_s=1.0)


@pytest.mark.usefixtures("upstream")
def test_build_backend_picks_tribe(tmp_path: Path) -> None:
    settings = Settings.model_validate(
        {"backend": "tribe", "api_key": "k", "hf_token": "t", "tribe_cache_dir": tmp_path}
    )
    assert build_backend(settings).name == "tribe"


def test_tribe_needs_hf_token(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("HF_TOKEN", raising=False)
    with pytest.raises(ValueError, match="HF_TOKEN is required"):
        Settings.model_validate({"backend": "tribe", "api_key": "k"})


@pytest.mark.skipif(
    os.environ.get("NEURALFEED_TRIBE_TEST") != "1",
    reason="runs the real model: needs the tribe extra, a CUDA GPU and HF_TOKEN",
)
def test_real_model(clips: dict[str, Path], tmp_path: Path) -> None:
    clip = tmp_path / "clip.webm"
    shutil.copy(clips["av"], clip)
    prediction = TribeBackend(tmp_path / "features", transcribe=False).predict(clip, "audiovisual")
    assert prediction.values.shape[1] == FSAVERAGE5_VERTICES
    assert np.isfinite(prediction.values).all()


def test_mock_app_starts_without_the_tribe_dependencies() -> None:
    check = (
        "import sys; from neuralfeed.main import build_app; build_app(); "
        "loaded = {'pandas', 'tribev2', 'torch', 'neuralfeed.tribe'} & set(sys.modules); "
        "assert not loaded, loaded"
    )
    env = {**os.environ, "BACKEND": "mock"}
    result = subprocess.run(  # noqa: S603 - fixed arguments
        [sys.executable, "-c", check], env=env, capture_output=True, text=True, check=False
    )
    assert result.returncode == 0, result.stderr


def test_cached_features_are_deleted_after_each_clip(
    upstream: SimpleNamespace, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cache_dir = tmp_path / "features"
    cache_dir.mkdir()
    original = FakeModel.predict

    def predict_and_cache(self: FakeModel, events: str, verbose: bool) -> Any:
        (cache_dir / "exca-step").mkdir()
        (cache_dir / "exca-step" / "features.npy").write_bytes(b"derived")
        return original(self, events, verbose)

    monkeypatch.setattr(FakeModel, "predict", predict_and_cache)
    backend = TribeBackend(cache_dir, transcribe=False)
    clip = tmp_path / "clip.mp4"
    clip.write_bytes(b"")
    backend.predict(clip, "audiovisual")
    assert upstream.model.loads[-1]["cache_folder"] == str(cache_dir)
    assert list(cache_dir.iterdir()) == []
