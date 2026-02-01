"""The packaged Schaefer atlas, checked against the published parcellation."""

from __future__ import annotations

import numpy as np
import pytest

from neuralfeed.atlas import (
    FSAVERAGE5_VERTICES,
    HEMISPHERE_VERTICES,
    load_schaefer_fsaverage5,
    network_parcels,
)
from neuralfeed.scoring import NETWORKS

# Parcels per network in the Schaefer 2018 200-parcel, 7-network solution.
EXPECTED_PARCELS = {
    "visual": 29,
    "somatomotor": 35,
    "dorsal_attention": 26,
    "salience": 22,
    "limbic": 12,
    "control": 30,
    "default_mode": 46,
}


def test_packaged_atlas_matches_the_published_parcellation() -> None:
    atlas = load_schaefer_fsaverage5()
    assert atlas.labels.size == FSAVERAGE5_VERTICES
    assert {net: len(ids) for net, ids in atlas.network_parcels.items()} == EXPECTED_PARCELS
    assert set(np.unique(atlas.labels)) == set(range(201))
    # Everything but the medial wall is labelled (measured: 91.5%).
    assert 0.90 < (atlas.labels > 0).mean() < 0.93


def test_hemispheres_keep_their_own_parcels() -> None:
    labels = load_schaefer_fsaverage5().labels
    left, right = labels[:HEMISPHERE_VERTICES], labels[HEMISPHERE_VERTICES:]
    assert left.max() == 100
    assert right[right > 0].min() == 101


def test_every_network_covers_vertices() -> None:
    atlas = load_schaefer_fsaverage5()
    for net in NETWORKS:
        assert np.isin(atlas.labels, atlas.network_parcels[net]).sum() > 1000


def test_parcel_ids_are_one_based_positions() -> None:
    names = ["7Networks_LH_Vis_1", "7Networks_LH_Default_Temp_1", "7Networks_RH_Vis_1"]
    parcels = network_parcels(names)
    assert parcels["visual"] == (1, 3)
    assert parcels["default_mode"] == (2,)
    assert set(parcels) == set(NETWORKS)


def test_unknown_parcel_name_is_rejected() -> None:
    with pytest.raises(ValueError, match="unrecognised"):
        network_parcels(["7Networks_LH_Auditory_1"])
