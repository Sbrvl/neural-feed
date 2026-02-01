"""The contract models accept scoring output and the published example stays current."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
from pydantic import ValidationError

from neuralfeed.schema import AnalysisResult, ErrorBody
from neuralfeed.scoring import SCORING_VERSION, Atlas, score
from tests.test_regression import CASES, assert_close

EXAMPLE = Path(__file__).parents[1] / "examples" / "analysis_result.json"


def build_example(atlas: Atlas) -> AnalysisResult:
    seed, recipe, modality, step_s = CASES["sensory_drive"]
    preds = recipe(atlas, np.random.default_rng(seed))
    return AnalysisResult.from_scores(
        score(preds, atlas, modality=modality, step_s=step_s),
        clip_id="example-clip-01",
        scoring_version=SCORING_VERSION,
        backend="mock",
        modality=modality,
        duration_s=45.0,
    )


def test_example_is_current(atlas: Atlas, regenerate: bool) -> None:
    example = build_example(atlas)
    if regenerate:
        EXAMPLE.write_text(example.model_dump_json(indent=2) + "\n")
    stored = AnalysisResult.model_validate_json(EXAMPLE.read_text())
    assert_close(stored.model_dump(), example.model_dump(), "example")


def test_result_rejects_out_of_range_values(atlas: Atlas) -> None:
    payload = json.loads(build_example(atlas).model_dump_json())
    payload["sensory_share"] = 1.5
    with pytest.raises(ValidationError):
        AnalysisResult.model_validate(payload)


@pytest.mark.parametrize("clip_id", ["", "has space", "x" * 65, "semi;colon"])
def test_result_rejects_bad_clip_ids(atlas: Atlas, clip_id: str) -> None:
    payload = json.loads(build_example(atlas).model_dump_json())
    payload["clip_id"] = clip_id
    with pytest.raises(ValidationError):
        AnalysisResult.model_validate(payload)


def test_result_rejects_unknown_fields(atlas: Atlas) -> None:
    payload = json.loads(build_example(atlas).model_dump_json())
    payload["health_score"] = 1.0
    with pytest.raises(ValidationError):
        AnalysisResult.model_validate(payload)


def test_error_body_shape() -> None:
    body = ErrorBody.model_validate(
        {"error": {"code": "queue_full", "message": "Busy.", "request_id": "abc"}}
    )
    assert body.error.code == "queue_full"


def test_non_finite_floats_are_rejected() -> None:
    payload = json.loads(EXAMPLE.read_text())
    payload["timeseries"]["step_s"] = float("inf")
    with pytest.raises(ValidationError):
        AnalysisResult.model_validate(payload)
