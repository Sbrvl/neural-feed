"""Pinned outputs for fixed seeded inputs.

Each fixture in tests/fixtures/regression stores the full output and the
SCORING_VERSION it was recorded with. If the numbers move, either the change is a
bug or SCORING_VERSION must be bumped and the fixtures regenerated with
`uv run pytest --regenerate`.
"""

from __future__ import annotations

import dataclasses
import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from neuralfeed.scoring import SCORING_VERSION, Atlas, FloatArray, Modality, score
from tests.conftest import preds_from_networks

FIXTURES = Path(__file__).parent / "fixtures" / "regression"
TOLERANCE = 1e-6


def _gaussian(atlas: Atlas, rng: np.random.Generator) -> FloatArray:
    return rng.standard_normal((30, atlas.labels.size))


def _sensory_drive(atlas: Atlas, rng: np.random.Generator) -> FloatArray:
    t = np.arange(45) / 2.0
    signals = {"visual": 3 * np.sin(t) + 1, "somatomotor": 2 * np.cos(1.3 * t)}
    return preds_from_networks(atlas, signals, 45) + rng.normal(0, 0.3, (45, atlas.labels.size))


def _control_drive(atlas: Atlas, rng: np.random.Generator) -> FloatArray:
    t = np.arange(25.0)
    signals = {
        "control": 2 * np.sin(t / 3),
        "dorsal_attention": 1.5 * np.sin(t / 3 + 0.4),
        "default_mode": -1.2 * np.sin(t / 3),
    }
    return preds_from_networks(atlas, signals, 25) + rng.normal(0, 0.5, (25, atlas.labels.size))


def _short_audio(atlas: Atlas, rng: np.random.Generator) -> FloatArray:
    return rng.normal(0.5, 1.0, (3, atlas.labels.size))


def _default_mode_drift(atlas: Atlas, rng: np.random.Generator) -> FloatArray:
    signals = {"default_mode": np.linspace(-2, 4, 60), "limbic": np.full(60, 0.8)}
    return preds_from_networks(atlas, signals, 60) + rng.normal(0, 0.2, (60, atlas.labels.size))


Recipe = Callable[[Atlas, np.random.Generator], FloatArray]
CASES: dict[str, tuple[int, Recipe, Modality, float]] = {
    "gaussian": (11, _gaussian, "audiovisual", 1.0),
    "sensory_drive": (12, _sensory_drive, "audiovisual", 1.0),
    "control_drive": (13, _control_drive, "audiovisual", 1.0),
    "short_audio": (14, _short_audio, "audio", 1.0),
    "default_mode_drift": (15, _default_mode_drift, "audio", 1.49),
}


def run_case(name: str, atlas: Atlas) -> dict[str, Any]:
    seed, recipe, modality, step_s = CASES[name]
    preds = recipe(atlas, np.random.default_rng(seed))
    return dataclasses.asdict(score(preds, atlas, modality=modality, step_s=step_s))


def _assert_close(actual: Any, expected: Any, path: str) -> None:
    if isinstance(expected, dict):
        assert actual.keys() == expected.keys(), path
        for key in expected:
            _assert_close(actual[key], expected[key], f"{path}.{key}")
    elif isinstance(expected, list):
        assert len(actual) == len(expected), path
        np.testing.assert_allclose(actual, expected, atol=TOLERANCE, rtol=0, err_msg=path)
    elif isinstance(expected, float):
        assert actual == pytest.approx(expected, abs=TOLERANCE), path
    else:
        assert actual == expected, path


@pytest.mark.parametrize("name", sorted(CASES))
def test_regression(name: str, atlas: Atlas, regenerate: bool) -> None:
    path = FIXTURES / f"{name}.json"
    output = run_case(name, atlas)
    if regenerate:
        record = {"scoring_version": SCORING_VERSION, "seed": CASES[name][0], "output": output}
        path.write_text(json.dumps(record, indent=2) + "\n")
    stored = json.loads(path.read_text())
    assert stored["scoring_version"] == SCORING_VERSION, (
        f"{path.name} was recorded with scoring {stored['scoring_version']}; "
        "run `uv run pytest --regenerate` after reviewing the change"
    )
    try:
        _assert_close(output, stored["output"], name)
    except AssertionError as error:
        raise AssertionError(
            f"scoring output changed without a SCORING_VERSION bump ({SCORING_VERSION})"
        ) from error
