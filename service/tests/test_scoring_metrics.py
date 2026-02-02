"""One test per metric, on hand-built network signals with known answers."""

from __future__ import annotations

import numpy as np
import pytest
from numpy.typing import NDArray

from neuralfeed.scoring import (
    Atlas,
    bounded_share,
    network_timeseries,
    rms,
    safe_corr,
    score,
    zscore,
)
from tests.conftest import preds_from_networks

N = 40
T = np.linspace(0, 4 * np.pi, N)


def test_network_timeseries_ignores_unassigned_vertices(atlas: Atlas) -> None:
    preds = preds_from_networks(atlas, {"visual": np.sin(T)}, N)
    series = network_timeseries(preds, atlas)
    np.testing.assert_allclose(series["visual"], np.sin(T))
    np.testing.assert_allclose(series["limbic"], np.zeros(N))


def test_network_magnitude_is_rms(atlas: Atlas) -> None:
    preds = preds_from_networks(atlas, {"salience": np.full(N, 3.0)}, N)
    result = score(preds, atlas, modality="audiovisual", step_s=1.0)
    assert result.networks["salience"] == pytest.approx(3.0)


def test_sensory_share_counts_visual_and_somatomotor(atlas: Atlas) -> None:
    signals = {
        "visual": np.full(N, 1.0),
        "somatomotor": np.full(N, 1.0),
        "control": np.full(N, 2.0),
    }
    result = score(preds_from_networks(atlas, signals, N), atlas, modality="audio", step_s=1.0)
    assert result.sensory_share == pytest.approx(0.5, abs=1e-6)


def test_coordination_is_absolute_dmn_control_correlation(atlas: Atlas) -> None:
    signals = {"default_mode": np.sin(T), "control": -np.sin(T), "dorsal_attention": -np.sin(T)}
    result = score(preds_from_networks(atlas, signals, N), atlas, modality="audio", step_s=1.0)
    assert result.metrics["coordination"] == pytest.approx(1.0)


def test_control_share_and_sensory_dominance_are_complements(atlas: Atlas) -> None:
    signals = {
        "control": np.full(N, 1.0),
        "dorsal_attention": np.full(N, 1.0),
        "visual": np.full(N, 3.0),
        "somatomotor": np.full(N, 3.0),
    }
    result = score(
        preds_from_networks(atlas, signals, N), atlas, modality="audiovisual", step_s=1.0
    )
    assert result.metrics["control_share"] == pytest.approx(0.25, abs=1e-6)
    assert result.metrics["sensory_dominance"] == pytest.approx(0.75, abs=1e-6)


def test_dynamism_and_fragmentation_compare_variability(atlas: Atlas) -> None:
    signals = {
        "control": 2 * np.sin(T),
        "dorsal_attention": 2 * np.sin(T),
        "visual": np.full(N, 5.0),
        "somatomotor": np.full(N, 5.0),
    }
    result = score(
        preds_from_networks(atlas, signals, N), atlas, modality="audiovisual", step_s=1.0
    )
    assert result.metrics["dynamism"] == pytest.approx(1.0, abs=1e-6)
    assert result.metrics["fragmentation"] == pytest.approx(0.0, abs=1e-6)


def test_balance_is_one_when_dmn_and_control_match(atlas: Atlas) -> None:
    signals = {
        "default_mode": np.full(N, 2.0),
        "control": np.full(N, 2.0),
        "dorsal_attention": np.full(N, 2.0),
    }
    result = score(preds_from_networks(atlas, signals, N), atlas, modality="audio", step_s=1.0)
    assert result.metrics["balance"] == pytest.approx(1.0, abs=1e-6)


def test_balance_drops_when_one_side_is_silent(atlas: Atlas) -> None:
    preds = preds_from_networks(atlas, {"default_mode": np.full(N, 2.0)}, N)
    result = score(preds, atlas, modality="audio", step_s=1.0)
    assert result.metrics["balance"] == pytest.approx(0.0, abs=1e-6)


def test_salience_capture_rises_with_salience(atlas: Atlas) -> None:
    base = {"control": np.full(N, 1.0), "dorsal_attention": np.full(N, 1.0)}
    quiet = score(
        preds_from_networks(atlas, {**base, "salience": np.full(N, 0.5)}, N),
        atlas,
        modality="audio",
        step_s=1.0,
    )
    loud = score(
        preds_from_networks(atlas, {**base, "salience": np.full(N, 4.0)}, N),
        atlas,
        modality="audio",
        step_s=1.0,
    )
    assert quiet.metrics["salience_capture"] == pytest.approx(1 / 3, abs=1e-6)
    assert loud.metrics["salience_capture"] == pytest.approx(0.8, abs=1e-6)


@pytest.mark.parametrize(
    ("signals", "expected"),
    [
        ({"visual": np.full(N, 3.0), "somatomotor": np.full(N, 3.0)}, "sensory_led"),
        ({"control": np.full(N, 3.0), "dorsal_attention": np.full(N, 3.0)}, "control_led"),
        ({"default_mode": np.full(N, 3.0)}, "default_mode_led"),
        (
            {
                "default_mode": np.full(N, 3.0),
                "control": np.full(N, 3.0),
                "dorsal_attention": np.full(N, 3.0),
            },
            "balanced",
        ),
        ({}, "balanced"),
    ],
)
def test_profile(atlas: Atlas, signals: dict[str, NDArray[np.float64]], expected: str) -> None:
    preds = preds_from_networks(atlas, signals, N)
    assert score(preds, atlas, modality="audiovisual", step_s=1.0).profile == expected


def test_audio_modality_weights_somatomotor_more(atlas: Atlas) -> None:
    preds = preds_from_networks(
        atlas,
        {
            "somatomotor": np.full(N, 2.0),
            "control": np.full(N, 1.0),
            "dorsal_attention": np.full(N, 1.0),
        },
        N,
    )
    audio = score(preds, atlas, modality="audio", step_s=1.0)
    visual = score(preds, atlas, modality="audiovisual", step_s=1.0)
    assert audio.metrics["sensory_dominance"] > visual.metrics["sensory_dominance"]


def test_series_are_zscored(atlas: Atlas) -> None:
    preds = preds_from_networks(atlas, {"limbic": 5 + 3 * np.sin(T)}, N)
    series = np.array(score(preds, atlas, modality="audio", step_s=1.0).series["limbic"])
    assert series.mean() == pytest.approx(0.0, abs=1e-9)
    assert series.std() == pytest.approx(1.0)


def test_helpers_on_known_values() -> None:
    assert rms(np.array([3.0, -3.0])) == pytest.approx(3.0)
    assert bounded_share(1.0, 3.0) == pytest.approx(0.25, abs=1e-6)
    assert bounded_share(-1.0, 3.0) == 0.0
    assert safe_corr(np.array([1.0, 2.0, 3.0]), np.array([2.0, 4.0, 6.0])) == pytest.approx(1.0)
    np.testing.assert_allclose(zscore(np.array([1.0, 2.0, 3.0])), [-1.2247449, 0.0, 1.2247449])
