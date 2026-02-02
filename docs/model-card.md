# Model card: how NeuralFeed uses TRIBE v2

Structured after Mitchell et al., *Model Cards for Model Reporting* (2019).

## Model details

- **Model:** TRIBE v2, Meta FAIR, 2026 ([paper](https://arxiv.org/abs/2605.04326), [code](https://github.com/facebookresearch/tribev2), [weights](https://huggingface.co/facebook/tribev2)).
- **What it does:** from video (V-JEPA 2 features), audio (w2v-BERT 2.0) and transcribed speech (Llama 3.2 3B), predicts the fMRI BOLD response of an average subject on the fsaverage5 cortical surface (20,484 vertices), shifted for hemodynamic lag.
- **License:** CC BY-NC 4.0 (non-commercial). Llama 3.2 Community License for the text encoder.
- **NeuralFeed's layer:** `neuralfeed.scoring` (version 2.0.0) aggregates vertex predictions into seven Schaefer-2018 networks and computes bounded descriptive metrics. See [methodology.md](methodology.md).

## Intended use

- Personal curiosity and education: exploring what a public research model predicts about the videos you choose to watch, compared with your own feed.
- Demonstrating, in the open, how such models can and cannot be interpreted.

## Out of scope

- Any statement about a specific person's brain, health, attention, mood or wellbeing.
- Diagnosis, screening, therapy, or any clinical or safety-critical decision.
- Ranking, moderating or optimising content, including advertising.
- Commercial use of any kind (license).

## Factors

- **Language:** transcription is English-only; other languages are out of the validated range.
- **Duration:** clips over 90 s hit an upstream transcript bug and are rejected.
- **Capture:** NeuralFeed records the whole tab, including overlays and captions, which the model was not trained on.
- **Modality:** if the video path fails on a deployment, results are audio-only and labelled `modality: audio`.

## Metrics and evaluation

- The scoring layer is tested with fixed seeded inputs whose outputs are pinned (regression), and with invariants (bounds, flat signals, NaN safety). See [evals.md](evals.md).
- A baseline evaluation reports how strongly sensory share correlates with simple motion and loudness features. A high correlation means the number mostly reflects those low-level properties.
- No evaluation links NeuralFeed's numbers to any viewer outcome. An independent study found TRIBE's predictions no better than loudness or motion baselines for predicting replay behaviour ([arXiv 2607.01400](https://arxiv.org/abs/2607.01400)).

## Ethical considerations

- Brain imagery invites over-reading. The UI shows relative numbers with the line "Model estimate, not a measurement", avoids mental-state words, and never shows an absolute score.
- Recording video from social platforms carries privacy and terms-of-service risk; capture is user-started, visible, limited to one tab and transient.

## Caveats

- Predictions are cortical only; subcortical structures are absent.
- Network labels come from a volumetric atlas projected to the surface, which blurs boundaries.
- Metric weights are heuristic and uncalibrated against any external measure.
