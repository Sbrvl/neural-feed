# Evals

NeuralFeed has no LLM step, so its "evals" are checks on the scoring code and on what the scores track. This page lists what runs in CI today, the thresholds, and the baseline eval that tests the main confound.

## 1. In CI on every change to `service/`

Workflow: [`.github/workflows/service.yml`](../.github/workflows/service.yml). Scoring tests use a synthetic 150-vertex atlas built in `service/tests/conftest.py`. The real atlas ships with the package and `service/tests/test_atlas.py` checks it against the published parcellation (parcels per network, hemisphere split, coverage), so nothing is downloaded.

### Regression suite

`service/tests/test_regression.py` scores five fixed, seeded inputs and compares the full output (network magnitudes, sensory share, the five metrics, profile and every timeseries point) with `service/tests/fixtures/regression/*.json`.

| Case | Input | Modality | step_s |
|---|---|---|---|
| `gaussian` | standard normal noise, 30 steps | audiovisual | 1.0 |
| `sensory_drive` | oscillating visual and somatomotor signals plus noise, 45 steps | audiovisual | 1.0 |
| `control_drive` | control and dorsal attention anti-correlated with default mode, 25 steps | audiovisual | 1.0 |
| `short_audio` | 3 noisy steps | audio | 1.0 |
| `default_mode_drift` | linear default-mode drift with a constant limbic offset, 60 steps | audio | 1.49 |

- **Tolerance:** absolute 1e-6 on every number; exact match on the profile.
- **Version gate:** each fixture stores the `scoring_version` it was recorded with. If outputs move while `SCORING_VERSION` is unchanged, the test fails with "scoring output changed without a SCORING_VERSION bump", and `--regenerate` refuses to overwrite the fixture in that case. After a deliberate change, bump the version per [the versioning policy](methodology.md#6-versioning-policy) and run `uv run pytest --regenerate`; review the fixture diff in the pull request. Two tests prove the gate cannot be bypassed.
- `service/examples/analysis_result.json` is regenerated the same way and checked against the `AnalysisResult` model.

### Invariants

`service/tests/test_scoring_invariants.py`:

- For 50 random inputs (25 seeds × 2 modalities, 1-59 time steps, scales from 1e-6 to 1e3): sensory share and all five metrics lie in [0, 1], magnitudes are ≥ 0, every series has one point per time step and lies within ±10, and every output is finite.
- Flat inputs (all zeros or any constant) give finite output, `dmn_control_correlation = 0`, the `balanced` profile and all-zero series.
- A single time step is accepted.
- Rescaling the whole prediction by 1e-9 to 1e150 leaves every metric, the sensory share, the profile and the series unchanged and multiplies the magnitudes by the factor; inputs around 1e300 do not overflow.
- NaN or infinite input, wrong dimensionality, zero time steps, a vertex count that does not match the atlas, an unknown modality and a non-positive step are rejected with `ValueError`.

### Unit tests per metric

`service/tests/test_scoring_metrics.py` builds predictions whose network means are known exactly and checks each metric, the profile rule and the helpers against hand-computed values.

## 2. Baseline eval: does sensory share only track motion and loudness?

This is the eval that matters most for honesty ([decision D1](decisions.md)). It needs the real backend (GPU) and is run by hand, not in CI. Status: **designed, not yet run.** Results will be added here with the date, clip set, TRIBE commit and scoring version.

**Clip set.** 60 fixed clips of 15-60 s under licences that allow analysis (for example Creative Commons clips from Wikimedia Commons and the Internet Archive), balanced across: talking head, lecture or screen recording, music video, sport or action, nature footage, fast-cut compilation. Store each clip's source URL, licence and SHA-256 in `service/evals/clips.csv`; the clips themselves are not committed.

**Features per clip.**

- *Motion:* decode at 4 fps, 160 px wide, greyscale; mean absolute difference between consecutive frames, averaged over the clip.
- *Loudness:* RMS of the mono 16 kHz soundtrack in 1 s windows, averaged over the clip (in dBFS).
- *Sensory share:* from `/v1/analyze` with the `tribe` backend, `modality=audiovisual`.

**Analysis.** Report Spearman ρ between sensory share and each feature with bootstrap 95% confidence intervals (10,000 resamples), and R² of an ordinary least-squares fit of sensory share on both features. Repeat per network magnitude to see where the effect sits.

**Reading the result.**

| Outcome | What we do |
|---|---|
| R² ≥ 0.8 | Sensory share is effectively a motion/loudness meter. Say so in the UI and README; consider showing the residual instead. |
| 0.4 ≤ R² < 0.8 | Partly confounded. Keep the disclaimer; report the residual alongside. |
| R² < 0.4 | The model adds something beyond the two features; that still does not show it tracks anything about viewers. |

## 3. If an LLM step is ever added

There is none today (decision D13). If one is added, for example to write a plain-language summary of a result, it would need before merging:

- a fixed set of at least 50 results with reference summaries written by a person, stored in the repo;
- automated checks on every output: no claims about the viewer's brain or health, no terms outside the methodology's vocabulary, every number quoted matches the input result;
- a pinned model id and prompt version recorded with each output, and the eval rerun on any change to either;
- a pass threshold agreed in the pull request (for example 100% on the factual checks and ≥ 90% on a rubric graded by two reviewers), with failures listed;
- tracing of prompts and responses kept local, consistent with the no-retention promise.
