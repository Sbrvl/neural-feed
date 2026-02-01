"""Schaefer-2018 (200 parcels, 7 networks) on the fsaverage5 surface.

nilearn ships the atlas as a volume, so it is projected onto the fsaverage5 pial
surface with `vol_to_surf` (nearest most frequent label). The result is saved as a
small .npz next to the nilearn download cache, so later starts skip the projection.
"""

from __future__ import annotations

from collections.abc import Sequence
from functools import cache
from pathlib import Path
from typing import Final

import numpy as np
import structlog
from numpy.typing import NDArray

from neuralfeed.scoring import NETWORKS, Atlas, Network

FSAVERAGE5_VERTICES: Final = 20484
ATLAS_FILE: Final = "schaefer2018_200p_7n_fsaverage5.npz"
SCHAEFER_NAMES: Final[dict[str, Network]] = {
    "Vis": "visual",
    "SomMot": "somatomotor",
    "DorsAttn": "dorsal_attention",
    "SalVentAttn": "salience",
    "Limbic": "limbic",
    "Cont": "control",
    "Default": "default_mode",
}

log = structlog.get_logger(__name__)


def network_parcels(parcel_names: Sequence[str]) -> dict[Network, tuple[int, ...]]:
    """Group parcel ids by network from Schaefer names such as '7Networks_LH_Vis_1'.

    Parcel ids are 1-based positions in `parcel_names`; a leading 'Background'
    entry (added by recent nilearn versions) keeps id 0 and is skipped.
    """
    offset = 0 if parcel_names and parcel_names[0] == "Background" else 1
    grouped: dict[Network, list[int]] = {net: [] for net in NETWORKS}
    for index, name in enumerate(parcel_names):
        if index == 0 and offset == 0:
            continue
        parts = name.split("_")
        if len(parts) < 3 or parts[2] not in SCHAEFER_NAMES:
            raise ValueError(f"unrecognised Schaefer parcel name: {name!r}")
        grouped[SCHAEFER_NAMES[parts[2]]].append(index + offset)
    return {net: tuple(ids) for net, ids in grouped.items()}


@cache
def load_schaefer_fsaverage5(cache_dir: Path) -> Atlas:
    """Load the projected atlas from cache_dir, building and saving it on first use."""
    path = cache_dir / ATLAS_FILE
    if not path.exists():
        cache_dir.mkdir(parents=True, exist_ok=True)
        labels, names = _project_schaefer(cache_dir)
        np.savez_compressed(path, labels=labels, names=np.array(names))
        log.info("atlas_built", path=str(path))
    with np.load(path) as stored:
        labels = stored["labels"].astype(np.int_)
        names = [str(name) for name in stored["names"]]
    if labels.size != FSAVERAGE5_VERTICES:
        raise ValueError(f"{path} has {labels.size} vertices, expected {FSAVERAGE5_VERTICES}")
    return Atlas(labels=labels, network_parcels=network_parcels(names))


def _project_schaefer(data_dir: Path) -> tuple[NDArray[np.int_], list[str]]:
    from nilearn import datasets, surface  # noqa: PLC0415 - heavy import, only needed once

    schaefer = datasets.fetch_atlas_schaefer_2018(
        n_rois=200, yeo_networks=7, resolution_mm=1, data_dir=str(data_dir)
    )
    fsaverage5 = datasets.fetch_surf_fsaverage("fsaverage5", data_dir=str(data_dir))
    hemispheres = [
        surface.vol_to_surf(
            schaefer.maps, fsaverage5[f"pial_{side}"], interpolation="nearest_most_frequent"
        )
        for side in ("left", "right")
    ]
    labels = np.round(np.concatenate(hemispheres)).astype(np.int_)
    names = [n.decode() if isinstance(n, bytes) else str(n) for n in schaefer.labels]
    return labels, names
