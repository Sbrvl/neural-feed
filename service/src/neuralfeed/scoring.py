"""Pure NumPy scoring of predicted cortical responses.

Input is a TRIBE v2 prediction, shape (n_timesteps, n_vertices), and an `Atlas` that
assigns each vertex to a Schaefer-2018 parcel. Output is a `Scores` value: one RMS
magnitude per network, the sensory share, seven bounded metrics, a coarse profile and
z-scored network timeseries. The formulas are documented in docs/methodology.md; any
change to the numbers this module produces requires a SCORING_VERSION bump.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Final, Literal

import numpy as np
from numpy.typing import NDArray

SCORING_VERSION: Final = "2.0.0"

Network = Literal[
    "visual",
    "somatomotor",
    "dorsal_attention",
    "salience",
    "limbic",
    "control",
    "default_mode",
]
NETWORKS: Final[tuple[Network, ...]] = (
    "visual",
    "somatomotor",
    "dorsal_attention",
    "salience",
    "limbic",
    "control",
    "default_mode",
)
Modality = Literal["audiovisual", "audio"]
Profile = Literal["sensory_led", "control_led", "default_mode_led", "balanced"]
Metric = Literal[
    "dmn_control_correlation",
    "control_vs_sensory",
    "dmn_control_balance",
    "cognitive_variability_share",
    "salience_vs_control",
]

FloatArray = NDArray[np.float64]

# Below this a magnitude counts as zero; far under any real signal, far above underflow.
TINY: Final = 1e-12
# A signal is flat when its variation is this small relative to its own peak (round-off).
FLAT_RTOL: Final = 1e-9
Z_LIMIT: Final = 10.0
# The leading composite must exceed the runner-up by this factor to name a profile.
PROFILE_LEAD: Final = 1.15
# Control composite: frontoparietal control plus dorsal attention.
CONTROL_WEIGHTS: Final[Mapping[Network, float]] = {"control": 0.65, "dorsal_attention": 0.35}
# Sensory composite per modality; audio-only input leans on somatomotor cortex.
SENSORY_WEIGHTS: Final[Mapping[Modality, Mapping[Network, float]]] = {
    "audiovisual": {"visual": 0.70, "somatomotor": 0.30},
    "audio": {"visual": 0.20, "somatomotor": 0.80},
}


@dataclass(frozen=True)
class Atlas:
    """Vertex-to-parcel labels (0 means unassigned) and the parcels of each network."""

    labels: NDArray[np.int_]
    network_parcels: Mapping[Network, tuple[int, ...]]

    def __post_init__(self) -> None:
        if self.labels.ndim != 1:
            raise ValueError(f"atlas labels must be 1-D, got shape {self.labels.shape}")
        missing = set(NETWORKS) - set(self.network_parcels)
        if missing:
            raise ValueError(f"atlas has no parcels for networks: {sorted(missing)}")


@dataclass(frozen=True)
class Scores:
    """Everything the scoring step derives from one prediction."""

    networks: dict[Network, float]
    sensory_share: float
    metrics: dict[Metric, float]
    profile: Profile
    step_s: float
    series: dict[Network, list[float]]


def score(
    preds: NDArray[np.floating],
    atlas: Atlas,
    *,
    modality: Modality,
    step_s: float,
) -> Scores:
    """Score one prediction. Raises ValueError on malformed input."""
    _validate(preds, atlas, modality, step_s)
    raw = network_timeseries(preds, atlas)
    # Everything except the reported magnitudes is computed on series divided by one
    # common scale: the results are scale-free and np.square cannot overflow.
    scale = max(float(np.max(np.abs(ts))) for ts in raw.values())
    unit = scale if scale > 0 else 1.0
    series = {net: ts / unit for net, ts in raw.items()}
    relative = {net: rms(ts) for net, ts in series.items()}
    return Scores(
        networks={net: value * unit for net, value in relative.items()},
        sensory_share=share(relative["visual"] + relative["somatomotor"], sum(relative.values())),
        metrics=compute_metrics(series, modality),
        profile=classify_profile(series, modality),
        step_s=step_s,
        series={net: _clipped_zscore(ts) for net, ts in series.items()},
    )


def network_timeseries(preds: NDArray[np.floating], atlas: Atlas) -> dict[Network, FloatArray]:
    """Mean timeseries over the vertices of each network; zeros if a network has none."""
    values = np.asarray(preds, dtype=np.float64)
    result: dict[Network, FloatArray] = {}
    for net in NETWORKS:
        mask = np.isin(atlas.labels, atlas.network_parcels[net])
        result[net] = values[:, mask].mean(axis=1) if mask.any() else np.zeros(values.shape[0])
    return result


def compute_metrics(
    series: Mapping[Network, FloatArray], modality: Modality
) -> dict[Metric, float]:
    """The five bounded metrics, each in [0, 1] and unchanged by rescaling the input."""
    control = _composite(series, CONTROL_WEIGHTS)
    sensory = _composite(series, SENSORY_WEIGHTS[modality])
    default_mode = series["default_mode"]
    salience = series["salience"]
    control_power, dmn_power = rms(control), rms(default_mode)
    control_var = float(np.std(control))
    cognitive_var = control_var + 0.5 * float(np.std(default_mode))
    return {
        "dmn_control_correlation": abs(safe_corr(default_mode, control)),
        "control_vs_sensory": bounded_share(control_power, rms(sensory)),
        "dmn_control_balance": 1.0
        - share(abs(dmn_power - control_power), dmn_power + control_power),
        "cognitive_variability_share": bounded_share(cognitive_var, float(np.std(sensory))),
        "salience_vs_control": bounded_share(
            rms(salience) + 0.5 * float(np.std(salience)), control_power + 0.5 * control_var
        ),
    }


def classify_profile(series: Mapping[Network, FloatArray], modality: Modality) -> Profile:
    """Name the composite (sensory, control, default mode) that clearly leads, else balanced."""
    powers: list[tuple[float, Profile]] = sorted(
        [
            (rms(_composite(series, SENSORY_WEIGHTS[modality])), "sensory_led"),
            (rms(_composite(series, CONTROL_WEIGHTS)), "control_led"),
            (rms(series["default_mode"]), "default_mode_led"),
        ],
        reverse=True,
    )
    (lead_power, lead), (runner_up, _) = powers[0], powers[1]
    if lead_power > TINY and lead_power >= PROFILE_LEAD * runner_up:
        return lead
    return "balanced"


def rms(ts: FloatArray) -> float:
    """Root-mean-square magnitude."""
    return float(np.sqrt(np.mean(np.square(ts))))


def is_flat(ts: FloatArray) -> bool:
    """True when the signal's variation is round-off relative to its own peak.

    Relative to the signal itself, so a large constant in another network cannot
    make a varying signal count as flat.
    """
    return float(np.std(ts)) <= FLAT_RTOL * float(np.max(np.abs(ts)))


def safe_corr(a: FloatArray, b: FloatArray) -> float:
    """Pearson correlation, 0.0 when either signal is too short or flat."""
    if a.size < 2 or is_flat(a) or is_flat(b):
        return 0.0
    return float(np.clip(np.corrcoef(a, b)[0, 1], -1.0, 1.0))


def share(part: float, total: float) -> float:
    """part / total, or 0.0 when the total is effectively zero."""
    return part / total if total > TINY else 0.0


def bounded_share(primary: float, comparison: float) -> float:
    """primary / (primary + comparison), in [0, 1]; negative inputs count as zero."""
    primary, comparison = max(primary, 0.0), max(comparison, 0.0)
    return share(primary, primary + comparison)


def zscore(ts: FloatArray) -> FloatArray:
    """Z-score a 1-D signal; a flat signal becomes zeros."""
    if is_flat(ts):
        return np.zeros_like(ts)
    return (ts - np.mean(ts)) / float(np.std(ts))


def _clipped_zscore(ts: FloatArray) -> list[float]:
    return [float(v) for v in np.clip(zscore(ts), -Z_LIMIT, Z_LIMIT)]


def _composite(
    series: Mapping[Network, FloatArray], weights: Mapping[Network, float]
) -> FloatArray:
    return np.asarray(sum(w * series[net] for net, w in weights.items()), dtype=np.float64)


def _validate(preds: NDArray[np.floating], atlas: Atlas, modality: Modality, step_s: float) -> None:
    if preds.ndim != 2:
        raise ValueError(f"preds must be 2-D (n_timesteps, n_vertices), got shape {preds.shape}")
    if preds.shape[0] == 0:
        raise ValueError("preds must contain at least one timestep")
    if preds.shape[1] != atlas.labels.size:
        raise ValueError(
            f"preds have {preds.shape[1]} vertices but the atlas labels {atlas.labels.size}"
        )
    if not np.all(np.isfinite(preds)):
        raise ValueError("preds contain NaN or infinite values")
    if modality not in SENSORY_WEIGHTS:
        raise ValueError(f"unsupported modality: {modality!r}")
    if not (math.isfinite(step_s) and step_s > 0):
        raise ValueError(f"step_s must be finite and positive, got {step_s}")
