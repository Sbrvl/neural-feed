"""Properties that must hold for any input the service can receive."""

from __future__ import annotations

import math

import numpy as np
import pytest

from neuralfeed.scoring import NETWORKS, Atlas, Scores, score
from tests.conftest import preds_from_networks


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
    assert result.metrics["dmn_control_correlation"] == 0.0
    assert result.profile == "balanced"
    assert all(v == 0.0 for series in result.series.values() for v in series)


def test_single_timestep_is_accepted(atlas: Atlas) -> None:
    preds = np.random.default_rng(1).normal(size=(1, atlas.labels.size))
    result = score(preds, atlas, modality="audio", step_s=1.0)
    assert _all_values_finite(result)
    assert set(result.series) == set(NETWORKS)


@pytest.mark.parametrize("factor", [1e-9, 1e-3, 1e3, 1e150])
def test_rescaling_the_input_changes_only_the_magnitudes(atlas: Atlas, factor: float) -> None:
    preds = np.random.default_rng(2).normal(0.3, 1.0, size=(25, atlas.labels.size))
    base = score(preds, atlas, modality="audiovisual", step_s=1.0)
    scaled = score(preds * factor, atlas, modality="audiovisual", step_s=1.0)
    assert scaled.metrics == pytest.approx(base.metrics, abs=1e-9)
    assert scaled.sensory_share == pytest.approx(base.sensory_share, abs=1e-9)
    assert scaled.profile == base.profile
    for net in NETWORKS:
        assert scaled.networks[net] == pytest.approx(base.networks[net] * factor, rel=1e-9)
        assert scaled.series[net] == pytest.approx(base.series[net], abs=1e-6)


def test_huge_finite_input_does_not_overflow(atlas: Atlas) -> None:
    preds = np.random.default_rng(3).normal(size=(10, atlas.labels.size)) * 1e300
    assert _all_values_finite(score(preds, atlas, modality="audio", step_s=1.0))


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


def test_a_huge_constant_network_does_not_flatten_the_others(atlas: Atlas) -> None:
    t = np.arange(40, dtype=np.float64)
    signals = {
        "limbic": np.full(40, 1e10),
        "default_mode": np.sin(t / 3),
        "control": np.sin(t / 3),
        "dorsal_attention": np.sin(t / 3),
    }
    result = score(preds_from_networks(atlas, signals, 40), atlas, modality="audio", step_s=1.0)
    assert result.metrics["dmn_control_correlation"] == pytest.approx(1.0)
    assert np.std(result.series["default_mode"]) == pytest.approx(1.0, rel=1e-3)
    assert all(v == 0.0 for v in result.series["limbic"])


@pytest.mark.parametrize("step_s", [math.inf, math.nan, 0.0, -1.0])
def test_step_must_be_finite_and_positive(atlas: Atlas, step_s: float) -> None:
    preds = np.ones((5, atlas.labels.size))
    with pytest.raises(ValueError, match="finite and positive"):
        score(preds, atlas, modality="audio", step_s=step_s)
