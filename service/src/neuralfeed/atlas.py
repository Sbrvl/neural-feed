"""Schaefer-2018 (200 parcels, 7 networks) on the fsaverage5 surface.

The labels ship with the package as `data/schaefer2018_200p_7n_fsaverage5.npz`: one
parcel id per fsaverage5 vertex (left hemisphere, then right; 0 is the medial wall)
and the 200 parcel names. They were read from the native fsaverage5 annotation files
published by the CBIG lab (MIT license), so no volume-to-surface projection is
involved:

https://github.com/ThomasYeoLab/CBIG/tree/master/stable_projects/brain_parcellation/Schaefer2018_LocalGlobal/Parcellations/FreeSurfer5.3/fsaverage5/label

To rebuild the file from `lh.` and `rh.Schaefer2018_200Parcels_7Networks_order.annot`:
`uv run --group atlas python -m neuralfeed.atlas LH_ANNOT RH_ANNOT`.
"""

from __future__ import annotations

import sys
from collections.abc import Sequence
from functools import cache
from importlib.resources import files
from pathlib import Path
from typing import Final

import numpy as np
from numpy.typing import NDArray

from neuralfeed.scoring import NETWORKS, Atlas, Network

FSAVERAGE5_VERTICES: Final = 20484
HEMISPHERE_VERTICES: Final = 10242
PARCELS_PER_HEMISPHERE: Final = 100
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


def network_parcels(parcel_names: Sequence[str]) -> dict[Network, tuple[int, ...]]:
    """Group parcel ids by network from Schaefer names such as '7Networks_LH_Vis_1'.

    Parcel ids are 1-based positions in `parcel_names`.
    """
    grouped: dict[Network, list[int]] = {net: [] for net in NETWORKS}
    for index, name in enumerate(parcel_names, start=1):
        parts = name.split("_")
        if len(parts) < 3 or parts[2] not in SCHAEFER_NAMES:
            raise ValueError(f"unrecognised Schaefer parcel name: {name!r}")
        grouped[SCHAEFER_NAMES[parts[2]]].append(index)
    return {net: tuple(ids) for net, ids in grouped.items()}


@cache
def load_schaefer_fsaverage5() -> Atlas:
    """The packaged atlas. Raises ValueError if the file is malformed."""
    with files("neuralfeed").joinpath("data", ATLAS_FILE).open("rb") as handle:
        stored = np.load(handle)
        labels = stored["labels"].astype(np.int_)
        names = [str(name) for name in stored["names"]]
    if labels.size != FSAVERAGE5_VERTICES or len(names) != 2 * PARCELS_PER_HEMISPHERE:
        raise ValueError(f"{ATLAS_FILE} has {labels.size} vertices and {len(names)} parcels")
    return Atlas(labels=labels, network_parcels=network_parcels(names))


def labels_from_annotations(lh_annot: Path, rh_annot: Path) -> tuple[NDArray[np.int_], list[str]]:
    """Combine the two hemisphere annotations into global parcel ids 1-200 and names."""
    from nibabel.freesurfer import read_annot  # noqa: PLC0415 - only needed to rebuild

    hemispheres = []
    names: list[str] = []
    for offset, path in ((0, lh_annot), (PARCELS_PER_HEMISPHERE, rh_annot)):
        labels, _, annot_names = read_annot(str(path))
        if labels.size != HEMISPHERE_VERTICES or len(annot_names) != PARCELS_PER_HEMISPHERE + 1:
            raise ValueError(f"{path} is not a Schaefer 200-parcel fsaverage5 annotation")
        hemispheres.append(np.where(labels > 0, labels + offset, 0))
        names.extend(n.decode() if isinstance(n, bytes) else str(n) for n in annot_names[1:])
    return np.concatenate(hemispheres).astype(np.int_), names


if __name__ == "__main__":
    lh, rh = (Path(arg) for arg in sys.argv[1:3])
    vertex_labels, parcel_names = labels_from_annotations(lh, rh)
    target = Path(__file__).parent / "data" / ATLAS_FILE
    np.savez_compressed(target, labels=vertex_labels.astype(np.int16), names=np.array(parcel_names))
