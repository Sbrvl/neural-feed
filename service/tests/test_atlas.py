"""Atlas parsing without downloads; the real projection runs only on request."""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from neuralfeed.atlas import FSAVERAGE5_VERTICES, load_schaefer_fsaverage5, network_parcels
from neuralfeed.scoring import NETWORKS

NAMES = [
    "7Networks_LH_Vis_1",
    "7Networks_LH_SomMot_1",
    "7Networks_LH_DorsAttn_Post_1",
    "7Networks_LH_SalVentAttn_ParOper_1",
    "7Networks_LH_Limbic_OFC_1",
    "7Networks_LH_Cont_Par_1",
    "7Networks_LH_Default_Temp_1",
    "7Networks_RH_Vis_1",
]


def test_parcel_ids_are_one_based_positions() -> None:
    parcels = network_parcels(NAMES)
    assert parcels["visual"] == (1, 8)
    assert parcels["default_mode"] == (7,)
    assert set(parcels) == set(NETWORKS)


def test_background_entry_keeps_id_zero() -> None:
    parcels = network_parcels(["Background", *NAMES])
    assert parcels["visual"] == (1, 8)
    assert parcels["salience"] == (4,)


def test_unknown_parcel_name_is_rejected() -> None:
    with pytest.raises(ValueError, match="unrecognised"):
        network_parcels(["7Networks_LH_Auditory_1"])


@pytest.mark.skipif(
    os.environ.get("NEURALFEED_ATLAS_TEST") != "1",
    reason="downloads the Schaefer atlas and fsaverage5; set NEURALFEED_ATLAS_TEST=1",
)
def test_real_atlas_projection(tmp_path: Path) -> None:
    atlas = load_schaefer_fsaverage5(tmp_path)
    assert atlas.labels.size == FSAVERAGE5_VERTICES
    assert sum(len(ids) for ids in atlas.network_parcels.values()) == 200
    assert (atlas.labels > 0).mean() > 0.8
