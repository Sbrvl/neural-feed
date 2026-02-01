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

## 3. Topic classifier (NeuralFeed 3)

The extension sorts the text of what you read into 24 topics (`packages/core/src/taxonomy.ts`) or `unclassified`, in the service worker, on a bundled static-embedding model ([D26](decisions.md)). The text is classified in memory and dropped ([D22](decisions.md)).

**Pipeline.** BERT WordPiece tokenizer (lowercase, accents stripped) → int8 embedding lookup → mean pooling → L2 normalisation → subtract the mean train embedding and renormalise → a softmax linear head over 25 classes (the 24 topics and `unclassified`). When the most probable class is below the confidence threshold the text is `unclassified`. Text is skipped only when `chrome.i18n.detectLanguage` reliably (or with at least an 80% share) reports a language other than English; an empty, `und` or unsure answer, common for tweet-length text, is classified. Code: `extension/src/classifier/`.

**Labelled data.** [`docs/evals/topics.jsonl`](evals/topics.jsonl): 3,426 short self-written texts (no copied posts, no real people's posts), 130 per topic plus 246 `unclassified` negatives (engagement bait, greetings, boilerplate, chatter), in six styles: LinkedIn posts, tweets, Reddit titles, video captions, article ledes and long-form article paragraphs. Fixed, disjoint splits:

| Split | Per topic | Unclassified | Total | Used for |
|---|--:|--:|--:|---|
| train | 74 | 90 | 1,866 | the head's weights |
| dev | 22 | 78 | 606 | model choice, regularisation, threshold |
| test | 34 | 78 | 894 | reported once, below, for the shipped model |
| realistic | | | 60 | feed-like snippets (hashtags, emoji, truncation, mixed topics), reported separately |

### Benchmark (dev split)

Every model gets the same method: a softmax head trained on train, its L2 penalty and threshold chosen for macro-F1 on dev, scored on dev. The model is chosen from this table; the test split is not looked at until the choice is made. Accuracy and macro-F1 count `unclassified` as a 25th class. "Centroid dev macro-F1" is the first version's method (cosine to topic means) for comparison. Load and latency are in Node v26 on an Apple-silicon laptop, one text at a time, so only their ratios carry over to Chrome.

| Model | Runtime | Dims | Dev accuracy | Dev macro-F1 | Centroid dev macro-F1 | Size | Gzipped | Load (ms) | Per text (ms) |
|---|---|--:|--:|--:|--:|--:|--:|--:|--:|
| potion-base-8M | TypeScript, int8 | 256 | 77.1% | 0.787 | 0.744 | 7.6 MB | 6.6 MB | 7 | 0.024 |
| potion-base-8M, first 192 dims | TypeScript, int8 | 192 | 76.6% | 0.779 | 0.740 | 5.8 MB | 5.1 MB | 16 | 0.032 |
| potion-base-4M | TypeScript, int8 | 128 | 75.4% | 0.760 | 0.709 | 4.0 MB | 3.6 MB | 17 | 0.033 |
| potion-base-2M | TypeScript, int8 | 64 | 62.9% | 0.650 | 0.602 | 2.2 MB | 1.9 MB | 9 | 0.029 |
| potion-multilingual-128M | Python model2vec, float32 | 256 | 77.7% | 0.773 | 0.701 | 512.4 MB | n/a | n/a | n/a |
| all-MiniLM-L6-v2 | transformers.js (ONNX, fp32) | 384 | 86.1% | 0.856 | 0.822 | 90.4 MB | n/a | 77 | 2.491 |
| all-MiniLM-L6-v2, int8 | transformers.js (ONNX, q8) | 384 | 86.5% | 0.856 | 0.824 | 23.0 MB | n/a | 109 | 4.798 |

Notes: potion-base-4M is exactly the first 128 dimensions of potion-base-8M, and potion matrices are PCA-ordered, so dropping trailing dimensions is a size dial. The multilingual model was scored through the Python reference; it is no better on English and is 512 MB. The softmax head beats centroids by 0.03 to 0.07 macro-F1 for every model.

**Choice: potion-base-8M, first 192 dimensions, int8, with the softmax head.** MiniLM is about 10 points more accurate on dev, but it needs ONNX Runtime (WebAssembly, a CSP change and an offscreen document, which D26 rules out), is 23 MB even quantised and about 100 times slower per text. Among the static models, 8M is ahead of 4M and well ahead of 2M; all 256 dimensions gain half a point of dev accuracy (about 3 of 606 items, within noise) for 1.8 MB more, so 192 are kept.

**Quantisation and pruning.** `scripts/classifier/build-model.ts` downloads the pinned model once from Hugging Face, drops special tokens and pieces in non-Latin scripts (only English is classified; 28,169 of 29,528 pieces kept), keeps the leading 192 dimensions and stores each row as int8 with its own float32 scale. Against the float32 Python reference the cosine is above 0.9999 on the fixture strings.

### Shipped classifier on the test and realistic splits

Model `potion-base-8M-192d-int8-softmax-1d5aca87`, threshold 0.24.

| Metric | Value |
|---|--:|
| Test accuracy (894 items) | 72.3% |
| Test macro-F1 (25 classes) | 0.734 |
| Realistic accuracy (60 items) | 91.7% |
| Bundled size (model, tokenizer, head) | 5.52 + 0.27 + 0.04 MB |
| Load time in Node | 27 ms |
| Per-text latency in Node | 0.035 ms |

| Topic | F1 |
|---|--:|
| News and politics | 0.86 |
| Business and finance | 0.85 |
| Careers and work | 0.67 |
| Technology | 0.73 |
| Science | 0.68 |
| Health and fitness | 0.77 |
| Food and drink | 0.75 |
| Travel | 0.88 |
| Fashion and beauty | 0.73 |
| Home and garden | 0.59 |
| Family and parenting | 0.79 |
| Relationships | 0.69 |
| Education | 0.81 |
| Music | 0.84 |
| Film and TV | 0.85 |
| Gaming | 0.60 |
| Sports | 0.72 |
| Comedy | 0.64 |
| Art and design | 0.66 |
| Animals and nature | 0.74 |
| Cars and vehicles | 0.72 |
| Self-improvement | 0.66 |
| Celebrities | 0.79 |
| Religion and spirituality | 0.77 |
| Unclassified | 0.58 |

Confusion matrix (rows: actual, columns: predicted; blank is 0):

| | news | busin | caree | techn | scien | healt | food | trave | fashi | home | famil | relat | educa | music | film | gamin | sport | comed | art | anima | cars | self | celeb | relig | uncla |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| news | 27 |  | 1 |  |  |  |  |  |  |  |  |  |  |  |  |  |  | 2 |  |  |  | 1 | 1 |  | 2 |
| busin |  | 30 | 1 |  |  |  | 1 |  |  |  |  |  |  |  |  |  |  |  |  |  | 1 |  |  |  | 1 |
| caree |  | 1 | 21 | 1 |  |  |  | 1 |  |  |  |  |  |  |  | 1 |  |  |  |  |  | 3 |  |  | 6 |
| techn |  |  |  | 26 | 3 |  |  |  |  |  |  |  | 1 |  |  |  |  |  | 1 |  | 1 |  |  |  | 2 |
| scien |  |  |  |  | 23 |  | 1 | 1 |  |  |  |  |  |  |  |  |  |  | 2 | 1 | 1 | 1 |  |  | 4 |
| healt |  |  | 1 |  |  | 24 |  |  | 1 |  | 1 |  | 1 | 1 |  |  | 1 |  |  | 1 |  | 1 |  | 1 | 1 |
| food |  | 2 |  |  |  |  | 27 |  | 1 |  |  |  | 1 | 1 |  |  |  |  |  |  |  |  |  |  | 2 |
| trave |  |  |  |  |  |  |  | 30 |  |  |  |  |  |  |  |  |  | 1 |  |  |  |  |  |  | 3 |
| fashi |  |  |  |  | 1 |  |  |  | 26 |  |  |  |  |  |  | 1 |  |  | 3 |  |  |  |  |  | 3 |
| home |  |  |  | 2 | 1 |  | 3 |  | 3 | 18 |  |  |  |  |  |  |  |  | 3 |  |  |  |  |  | 4 |
| famil |  |  |  |  |  | 1 | 1 |  | 1 |  | 27 | 1 |  |  |  |  |  | 1 |  |  |  |  |  |  | 2 |
| relat |  | 1 |  |  |  |  |  |  |  |  |  | 22 |  |  |  |  | 1 | 1 |  | 2 | 1 | 1 |  |  | 5 |
| educa |  |  |  |  | 2 |  |  |  |  | 1 | 1 |  | 27 |  |  | 1 |  |  |  |  |  | 1 |  |  | 1 |
| music |  |  |  | 1 |  |  |  | 1 |  | 1 |  |  |  | 26 |  | 1 |  |  | 1 |  | 2 |  |  |  | 1 |
| film |  |  |  |  |  |  |  |  |  |  |  | 1 |  |  | 28 |  |  | 2 | 1 |  |  |  |  |  | 2 |
| gamin |  | 1 |  | 2 |  |  |  |  |  |  |  |  |  |  | 1 | 18 | 4 | 1 |  |  |  |  |  |  | 7 |
| sport |  |  | 2 |  |  | 1 |  |  |  |  |  |  | 1 |  |  | 1 | 23 | 3 |  |  |  |  |  |  | 3 |
| comed |  |  |  |  |  |  | 3 |  |  | 1 |  |  | 2 |  | 1 | 1 | 1 | 22 |  |  |  |  | 1 |  | 2 |
| art |  |  |  | 1 | 1 |  |  |  | 1 | 4 |  |  |  |  |  |  |  |  | 24 |  |  | 1 |  |  | 2 |
| anima |  |  |  | 1 | 2 |  | 1 |  |  | 1 | 1 |  |  |  |  |  |  |  |  | 23 |  |  |  | 2 | 3 |
| cars |  | 1 |  | 1 |  | 1 |  | 1 | 2 |  | 2 |  |  |  | 1 |  |  |  | 1 |  | 23 |  |  | 1 |  |
| self |  |  | 2 | 1 |  | 1 | 1 |  |  |  |  | 1 |  |  |  | 1 |  |  |  |  |  | 24 |  |  | 3 |
| celeb |  |  |  |  |  |  |  |  | 1 |  | 1 | 3 |  |  | 1 |  |  |  | 1 |  |  |  | 24 |  | 3 |
| relig |  |  | 1 |  | 1 |  |  |  |  | 1 | 1 |  |  |  |  |  |  |  |  | 1 |  | 1 |  | 24 | 4 |
| uncla | 2 | 1 |  | 1 |  |  |  |  | 1 |  |  | 2 |  |  |  | 1 |  | 2 | 2 |  | 1 | 5 | 1 |  | 59 |

**Reading it.** Test accuracy is 72.3%, up from 62.8% with centroids on the first, smaller set; macro-F1 0.734. Topics with a concrete vocabulary (travel, news, business, film) score best; home and garden, gaming, comedy and art blur into neighbours (home and art, gaming and sports). The realistic split scores 91.7%, but it has only 60 items written for this eval, mostly with clear topic words, so read it as a sanity check that feed-like noise does not break the classifier, not as the expected accuracy. The UI shows only the top 5 topics, and the topic never feeds a headline number.

**Size.** The extension zip grows from 516 kB (clean-main) to about 5.7 MB: the model is 5.5 MB and int8 values barely compress; the tokenizer, head, domain lists and Public Suffix List add the rest.

### Tests and reproducing

- `extension/src/classifier/classifier.test.ts`: tokenizer parity with the Python `model2vec` reference on 50 fixed strings, embedding cosine parity within 1e-3 on 20, head validation and softmax properties, the language gate (including tweet-length text CLD cannot place), lazy loading, and a regression floor of 69% test accuracy. Properties (fast-check) cover normalisation stability and order-invariant unit embeddings.
- `extension/src/classifier/licences.test.ts` builds the zip and checks it carries `NOTICE.txt`.
- Regenerate, from `scripts/` (`pnpm install` first; models are cached in `~/.cache/neuralfeed`, never committed):

```
pnpm build:model        # extension/public/models/topic-model.bin and topic-tokenizer.json
pnpm build:head         # extension/public/models/topic-head.json, from train and dev
pnpm eval               # the report above (test and realistic, scored once)
pnpm bench              # the dev benchmark table; also writes docs/evals/topic-benchmark.json (needs uv)
pnpm reference fixture  # the parity fixture, from Python model2vec (needs uv)
```

## 4. Site categories (NeuralFeed 3)

`extension/src/categories/` maps a site's registrable domain to a category (social, news, long-form, reference, learning, video, work, communication, AI, shopping, entertainment, banking, health, adult, other). Banking, health and adult are `SENSITIVE_CATEGORIES`, excluded by default (D34).

- **Curated:** about 560 hand-picked hosts for the most visited sites and health services (`curated.ts`). They win, and a key may be a subdomain (`mail.google.com` is communication) or a private suffix (`blogspot.com`).
- **Generated:** about 4,100 domains plus 3,550 banking and adult domains (`lists/*.json`), from the [UT1 web categorisation lists](https://dsi.ut-capitole.fr/blacklists/) (Université Toulouse Capitole, CC BY-SA 4.0, via the [olbat/ut1-blacklists](https://github.com/olbat/ut1-blacklists) mirror at a pinned commit), keeping per category the domains Chrome users visit most according to the [CrUX top-million list](https://github.com/zakird/crux-top-lists) (Chrome UX Report, CC BY 4.0, November 2026). Only UT1 entries that are registrable domains themselves are kept: a subdomain entry (an adult page on a large host) would otherwise file the whole site. Country variants of curated brands are left out. The build fails if a CrUX top-1000 domain is filed as adult while another list files it elsewhere, unless reviewed by hand (`NOT_ADULT`, `REVIEWED_ADULT` in `scripts/categories/build-categories.ts`). Built by `pnpm build:categories`.
- **Fallback:** unknown sites get a category from page signals (`signals.ts`): an editor means work, a main video means video, 600 or more words of main content means long-form, a short article means news, else other.
- **Registrable domains** come from the full Public Suffix List (Mozilla Public License 2.0), bundled as data in `packages/core/src/public-suffixes.ts` by `pnpm build:psl` and used by `packages/core/src/hosts.ts` in the content scripts and at ingest. IP addresses, localhost and bare suffixes have none and are not tracked.

Public lists contain errors; the curated entries fix the top sites, and a user can exclude any domain.
