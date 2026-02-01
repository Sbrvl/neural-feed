"""Properties that must hold for any input the service can receive."""

from __future__ import annotations

import math

import numpy as np
import pytest

from neuralfeed.scoring import NETWORKS, Atlas, Scores, score


def _all_values_finite(result: Scores) -> bool:
    scalars = [*result.networks.values(), result.sensory_share, *result.metrics.values()]
    points = [v for series in result.series.values() for v in series]
    return all(math.isfinite(v) for v in scalars + points)


@pytest.mark.parametrize("seed", range(25))
@pytest.mark.parametrize("modality", ["audiovisual", "audio"])
def test_bounded_outputs_on_random_inputs(atlas: Atlas, seed: int, modality: str) -> None:
    rng = np.random.default_rng(seed)
    n_timesteps = int(rng.integers(1, 60))
    scale = float(rng.choice([1e-6, 1.0, 1e3]))
    preds = rng.normal(rng.normal(0, 2), scale, (n_timesteps, atlas.labels.size))
    result = score(preds, atlas, modality=modality, step_s=1.0)  # type: ignore[arg-type]
    assert 0.0 <= result.sensory_share <= 1.0
    assert all(0.0 <= value <= 1.0 for value in result.metrics.values())
    assert all(value >= 0.0 for value in result.networks.values())
    assert all(len(series) == n_timesteps for series in result.series.values())
    assert all(abs(v) <= 10.0 for series in result.series.values() for v in series)
    assert _all_values_finite(result)


@pytest.mark.parametrize("level", [0.0, 1.0, -4.0])
def test_flat_signal_is_finite_and_balanced(atlas: Atlas, level: float) -> None:
    preds = np.full((20, atlas.labels.size), level)
    result = score(preds, atlas, modality="audiovisual", step_s=1.0)
    assert _all_values_finite(result)
    assert result.metrics["coordination"] == 0.0
    assert all(v == 0.0 for series in result.series.values() for v in series)


def test_single_timestep_is_accepted(atlas: Atlas) -> None:
    preds = np.random.default_rng(1).normal(size=(1, atlas.labels.size))
    result = score(preds, atlas, modality="audio", step_s=1.0)
    assert _all_values_finite(result)
    assert set(result.series) == set(NETWORKS)


def test_float32_input_matches_float64(atlas: Atlas) -> None:
    preds = np.random.default_rng(2).normal(size=(15, atlas.labels.size))
    as32 = score(preds.astype(np.float32), atlas, modality="audio", step_s=1.0)
    as64 = score(preds.astype(np.float32).astype(np.float64), atlas, modality="audio", step_s=1.0)
    assert as32 == as64


@pytest.mark.parametrize("bad", [np.nan, np.inf, -np.inf])
def test_non_finite_input_is_rejected(atlas: Atlas, bad: float) -> None:
    preds = np.zeros((5, atlas.labels.size))
    preds[2, 3] = bad
    with pytest.raises(ValueError, match="NaN or infinite"):
        score(preds, atlas, modality="audio", step_s=1.0)


@pytest.mark.parametrize(
    ("shape", "message"),
    [((10,), "must be 2-D"), ((0, 150), "at least one timestep"), ((5, 149), "vertices")],
)
def test_shape_errors(atlas: Atlas, shape: tuple[int, ...], message: str) -> None:
    with pytest.raises(ValueError, match=message):
        score(np.zeros(shape), atlas, modality="audio", step_s=1.0)


def test_bad_modality_and_step_are_rejected(atlas: Atlas) -> None:
    preds = np.zeros((3, atlas.labels.size))
    with pytest.raises(ValueError, match="modality"):
        score(preds, atlas, modality="video", step_s=1.0)  # type: ignore[arg-type]
    with pytest.raises(ValueError, match="step_s"):
        score(preds, atlas, modality="audio", step_s=0.0)


def test_atlas_requires_every_network() -> None:
    with pytest.raises(ValueError, match="no parcels"):
        Atlas(labels=np.zeros(4, dtype=np.int_), network_parcels={"visual": (1,)})
