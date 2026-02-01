# Scoring methodology

Scoring version: **2.0.0** (`neuralfeed.scoring.SCORING_VERSION`). Source: [`service/src/neuralfeed/scoring.py`](../service/src/neuralfeed/scoring.py).

This document says what NeuralFeed computes, from what, and what the numbers can and cannot support. Every result in the product carries the line "Model estimate, not a measurement." This page explains why.

## 1. What the model predicts

NeuralFeed runs clips through [TRIBE v2](https://github.com/facebookresearch/tribev2) (d'Ascoli et al. 2026, [arXiv 2605.04326](https://arxiv.org/abs/2605.04326)), a multimodal encoding model trained to predict fMRI responses to naturalistic video, audio and speech.

- **Output.** A predicted BOLD response for an *average* participant, as an array `preds[t, v]` of shape `(n_timesteps, 20484)`: one value per time step and per vertex of the fsaverage5 cortical surface (10,242 vertices per hemisphere, left then right). The prediction is shifted by about 5 s to account for hemodynamic lag.
- **Group average, not you.** Nothing about the viewer enters the model. Two people watching the same clip get the same prediction. NeuralFeed never measures anyone's brain.
- **Cortex only.** The released checkpoint predicts the cortical surface. There are no subcortical structures in the output (no striatum, nucleus accumbens, amygdala or brainstem), so nothing here can speak to subcortical systems. A separate subcortical checkpoint exists upstream; NeuralFeed does not use it.
- **Transcription.** TRIBE v2 transcribes speech with WhisperX, hard-coded to English (`tribev2/eventstransforms.py`); clips in other languages are outside what the model was validated on. By default the service turns transcription off (`TRIBE_TRANSCRIBE=false`, see `service/src/neuralfeed/tribe_compat.py`), so the model's text pathway receives no words and predictions come from the audio and video streams only. Turning it on requires `uvx` and network access at request time.
- **Inputs.** `audiovisual` uses the video and audio streams; `audio` uses the soundtrack only. The modality is returned with every result because it changes the sensory composite (section 4.2).

## 2. What it does not show

### Reverse inference

A brain region being active during a task does not tell you which mental process is running: most regions take part in many processes (Poldrack 2006). Reading "salience network up, therefore the clip grabbed attention" is reverse inference, and here it is doubly indirect, because the activity itself is a model prediction. NeuralFeed therefore names networks by their atlas labels and reports magnitudes and ratios. It does not translate them into feelings, cravings, focus or wellbeing.

### Behaviour

The best available test of whether TRIBE's predicted signal tracks viewer behaviour is negative. [arXiv 2607.01400](https://arxiv.org/abs/2607.01400) correlated TRIBE predictions with YouTube "most replayed" moments and found no relationship (partial r = +0.058, p = 0.23, BF01 = 3.2), and TRIBE did no better than simple loudness or motion baselines. A pre-registered pilot ([tribe-social](https://github.com/rippere/tribe-social)) also failed its own gate (r = 0.26, p = 0.23, n = 24).

### The motion and loudness confound

Visual cortex responds to visual change and auditory-adjacent cortex to sound energy, so a clip with fast cuts and loud audio will drive the sensory networks in the prediction almost by construction. **Sensory share may largely be a proxy for on-screen motion and audio loudness.** [`docs/evals.md`](evals.md) defines a baseline eval that reports how much of sensory share those two simple features explain. Until it has run on a real clip set, treat sensory share as "how sensory-driven the model's prediction is", not as anything beyond that.

### What NeuralFeed deliberately avoids

Earlier versions of this project reported a "brain rot" score, a "reward" channel and a health score. Those were removed in scoring 2.0.0 because:

- reward, dopamine and addiction are subcortical or neurochemical constructs the cortical output cannot see;
- a single good/bad score is reverse inference stacked on a signal that does not predict behaviour;
- absolute TRIBE values are not calibrated across clips, so a fixed 0-10 scale implied precision that does not exist.

## 3. From vertices to networks

Vertices are grouped with the Schaefer 2018 atlas, 200 parcels in the 7-network solution (Schaefer et al. 2018). nilearn distributes it as a volume, so `neuralfeed.atlas` projects it onto the fsaverage5 pial surface with `nilearn.surface.vol_to_surf` (nearest most frequent label) and caches the vertex labels. Vertices that receive no parcel (mostly the medial wall) are ignored.

| Network (API name) | Schaefer label |
|---|---|
| `visual` | Vis |
| `somatomotor` | SomMot |
| `dorsal_attention` | DorsAttn |
| `salience` | SalVentAttn (salience / ventral attention) |
| `limbic` | Limbic |
| `control` | Cont (frontoparietal control) |
| `default_mode` | Default |

The 7-network solution has no separate auditory or language network; auditory cortex falls mostly in the somatomotor network. The projection from volume to surface is approximate at parcel borders.

For each network *N*, its timeseries is the mean prediction over its vertices:

```text
N(t) = mean over v in N of preds[t, v]
```

## 4. Quantities

Notation: `rms(x) = sqrt(mean(x²))`, `std(x)` is the population standard deviation over time, `ε = 1e-6`, and

```text
share(a, b) = max(a, 0) / (max(a, 0) + max(b, 0) + ε)      ∈ [0, 1]
```

### 4.1 Network magnitudes and sensory share

`networks[N] = rms(N(t))` for each of the seven networks.

```text
sensory_share = (rms(visual) + rms(somatomotor)) / (Σ over the seven networks of rms(N) + ε)
```

Sensory share is the headline number. It is the most literal quantity available: the fraction of predicted network magnitude that sits in the two sensory networks. It needs no reverse inference, and section 2 states its main confound.

### 4.2 Composites

```text
control(t) = 0.65 · control_net(t) + 0.35 · dorsal_attention(t)
sensory(t) = 0.70 · visual(t) + 0.30 · somatomotor(t)      (audiovisual)
sensory(t) = 0.20 · visual(t) + 0.80 · somatomotor(t)      (audio)
cognitive_var = std(control) + 0.5 · std(default_mode)
```

The weights are design choices carried over from scoring 1.x, not fitted coefficients. Audio-only input leans on somatomotor cortex because the visual stream is absent.

### 4.3 The seven metrics

All seven lie in [0, 1].

| Metric | Formula | Reads as |
|---|---|---|
| `coordination` | `|corr(default_mode, control)|` (0 if either signal is flat or shorter than 2 steps) | how tightly the default-mode and control composites move together, in either direction |
| `control_share` | `share(rms(control), rms(sensory))` | control composite magnitude relative to the sensory composite |
| `dynamism` | `share(cognitive_var, std(sensory))` | how much of the variability over time sits in control and default-mode rather than sensory networks |
| `balance` | `1 − |rms(default_mode) − rms(control)| / (rms(default_mode) + rms(control) + ε)` | whether default-mode and control magnitudes are similar |
| `sensory_dominance` | `share(rms(sensory), rms(control))` | complement of `control_share` (they sum to 1 up to ε) |
| `fragmentation` | `share(std(sensory), cognitive_var)` | complement of `dynamism` |
| `salience_capture` | `share(rms(salience) + 0.5·std(salience), rms(control) + 0.5·std(control))` | salience/ventral-attention drive relative to the control composite |

Shares are used instead of per-clip min-max scaling so a metric depends on relative magnitudes, not on the arbitrary scale of one clip.

### 4.4 Profile

The three composite magnitudes `rms(sensory)`, `rms(control)` and `rms(default_mode)` are ranked. If the largest is at least 1.15 times the second, the profile is `sensory_led`, `control_led` or `default_mode_led`; otherwise (including an all-zero prediction) it is `balanced`. The 1.15 margin is a heuristic chosen so that near-ties are not given a label.

### 4.5 Timeseries

`timeseries.series[N]` is `N(t)` z-scored over the clip and clipped to ±10; a flat series becomes zeros. `timeseries.step_s` is the spacing between predictions in seconds, as reported by the backend.

### 4.6 Input validation

Scoring rejects, with a clear error, predictions that are not 2-D, have no time steps, have a vertex count different from the atlas, or contain NaN or infinite values. It never pads or truncates.

## 5. Why the interface is relative to your own baseline

Absolute TRIBE outputs are not calibrated across clips or content types: there is no population norm that says a sensory share of 0.4 is "high". What is meaningful, if anything, is change against a stable reference. The extension therefore shows a clip's sensory share as a percentage difference from the median of the user's last 50 clips ("+18% vs your usual") and shows "Calibrating" until 10 clips exist. The comparison is between clips the user chose to watch, scored by the same model; it says nothing about the user.

## 6. Versioning policy

`SCORING_VERSION` follows semantic versioning and ships in every response.

- **Patch:** refactors and fixes that change no output beyond floating-point noise (≤ 1e-6).
- **Minor:** new output fields; existing fields keep their meaning and values.
- **Major:** any change to an existing number or its meaning (a weight, a formula, the atlas, the profile rule).

Regression tests pin the full output of five seeded inputs at tolerance 1e-6 together with the version they were recorded under; changing an output without bumping the version fails CI (see [`docs/evals.md`](evals.md)). Results with different major versions must not be compared; the extension stores the version with each result.

## 7. Known limitations

- Group-average cortical prediction only; no individual differences and no subcortex.
- The signal has not been shown to predict viewing behaviour, and sensory share is likely confounded by motion and loudness.
- Composite weights and the profile margin are heuristic, not fitted.
- Schaefer-7 has no auditory or language network; the volume-to-surface projection blurs parcel borders.
- Non-English speech is outside the model's validated range.
- TRIBE v2 is licensed CC BY-NC 4.0, so deployments that run it must be non-commercial.

## References

- d'Ascoli S. et al. 2026. TRIBE v2. [arXiv 2605.04326](https://arxiv.org/abs/2605.04326); model card: https://huggingface.co/facebook/tribev2
- [arXiv 2607.01400](https://arxiv.org/abs/2607.01400). TRIBE predictions versus YouTube "most replayed" moments, with loudness and motion baselines.
- tribe-social pre-registered pilot: https://github.com/rippere/tribe-social
- Schaefer A. et al. 2018. Local-global parcellation of the human cerebral cortex from intrinsic functional connectivity MRI. *Cerebral Cortex*. https://pubmed.ncbi.nlm.nih.gov/28981612/
- Yeo B.T.T. et al. 2011. The organization of the human cerebral cortex estimated by intrinsic functional connectivity. *J Neurophysiol*. https://pubmed.ncbi.nlm.nih.gov/21653723/
- Poldrack R.A. 2006. Can cognitive processes be inferred from neuroimaging data? *Trends Cogn Sci*. https://pubmed.ncbi.nlm.nih.gov/16406760/
- Fox M.D. et al. 2005. The human brain is intrinsically organized into dynamic, anticorrelated functional networks. *PNAS*. https://pubmed.ncbi.nlm.nih.gov/15976020/
- Menon V. 2023. 20 years of the default mode network. *Neuron*. https://pubmed.ncbi.nlm.nih.gov/37167968/
- Seeley W.W. et al. 2007. Dissociable intrinsic connectivity networks for salience processing and executive control. *J Neurosci*. https://pubmed.ncbi.nlm.nih.gov/17329432/
- nilearn `vol_to_surf`: https://nilearn.github.io/stable/modules/generated/nilearn.surface.vol_to_surf.html
