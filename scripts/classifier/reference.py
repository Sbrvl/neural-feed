"""Reference outputs from the Python model2vec implementation.

  pnpm reference fixture
      Token ids and embeddings of fixed strings for the bundled model, written to
      extension/src/classifier/fixtures/reference.json for the parity tests.
  pnpm reference embed <repo@revision> <out.json>
      Embeddings of every text in docs/evals/topics.jsonl, for the benchmark.
"""

import json
import sys
from pathlib import Path

from huggingface_hub import snapshot_download
from model2vec import StaticModel

ROOT = Path(__file__).resolve().parents[2]
BUNDLED = "minishlab/potion-base-8M@bf8b056651a2c21b8d2565580b8569da283cab23"

# Latin-script text only: the bundled vocabulary drops other scripts (English is gated first).
STRINGS = [
    "Hello, world!",
    "The quick brown fox jumps over the lazy dog.",
    "UNBELIEVABLE comeback in the final quarter!!!",
    "Just shipped v2.3.1 of our open-source CLI — changelog below",
    "Café crème brûlée, naïve résumé and piñata",
    "What's the best way to learn Rust in 2026?",
    "#MondayMotivation: show up, even when it's hard",
    "Breaking: parliament passes the budget 312-287 after a late-night vote",
    "I can't stop laughing \N{FACE WITH TEARS OF JOY}\N{FACE WITH TEARS OF JOY}",
    "Top 10 hidden gems in Lisbon you NEED to visit",
    "e = mc^2 and other equations that changed physics",
    "Stocks fell 3.4% on Tuesday; the S&P 500 closed at 5,812.",
    "self-driving cars, well-being and state-of-the-art AI",
    "don't won't isn't they're y'all",
    "Supercalifragilisticexpialidocious",
    "antidisestablishmentarianism pneumonoultramicroscopicsilicovolcanoconiosis",
    "a" * 120,
    "tabs\tand\nnewlines\r\nand  double  spaces",
    "zero\N{ZERO WIDTH SPACE}width and soft\N{SOFT HYPHEN}hyphen",
    "Mixed CASE WiTh StRaNgE capitalisation",
    "email me at someone at example dot com",
    "(parentheses) [brackets] {braces} <angles>",
    "quotes “curly” and ‘single’ and \"straight\"",
    "ellipsis… and em—dash and en–dash",
    "100% organic, £12.99 or $15 or €14",
    "C++ vs C# vs F# for game engines",
    "ok",
    "",
    "   ",
    "!!!",
    "1234567890",
    "Ångström æsthetic øresund straße",
    "İstanbul and ışık",
    "Ligatures ﬁne ﬂow and full-width ＡＢＣ",
    "SHOUTING ABOUT THE NEW iPhone 17 Pro Max",
    "TIL octopuses have three hearts",
    "ELI5: how do vaccines train the immune system?",
    "My toddler just said her first full sentence and I'm crying",
    "Minimalist living room makeover on a $500 budget",
    "Weekly meal prep: 5 high-protein lunches under 600 calories",
    "Leaked trailer breakdown: every Easter egg you missed",
    "Ranked grind to Diamond in one weekend, no sleep",
    "Messi-esque solo goal from a 17-year-old academy kid",
    "When your cat knocks the plant off the shelf AGAIN",
    "The 1967 fastback restoration is finally done",
    "Gratitude journaling changed my mornings",
    "Red carpet looks from last night's premiere, ranked",
    "Sunday sermon notes: patience as a practice",
    "Watercolour landscape tutorial for complete beginners",
    "Interview tips: answer the question behind the question",
]

EMBEDDING_STRINGS = STRINGS[:20]


def load(spec: str) -> StaticModel:
    repo, revision = spec.split("@")
    return StaticModel.from_pretrained(snapshot_download(repo, revision=revision))


def fixture() -> None:
    assert len(STRINGS) == 50, len(STRINGS)
    model = load(BUNDLED)
    ids = model.tokenize(STRINGS, max_length=512)
    vectors = model.encode(EMBEDDING_STRINGS)
    out = {
        "model": BUNDLED,
        "tokens": [
            {"text": text, "ids": row, "pieces": [model.tokenizer.id_to_token(i) for i in row]}
            for text, row in zip(STRINGS, ids)
        ],
        "embeddings": [
            {"text": text, "vector": [round(float(x), 7) for x in vector]}
            for text, vector in zip(EMBEDDING_STRINGS, vectors)
        ],
    }
    path = ROOT / "extension/src/classifier/fixtures/reference.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {path}", file=sys.stderr)


def embed(spec: str, out_path: str) -> None:
    rows = [json.loads(line) for line in (ROOT / "docs/evals/topics.jsonl").read_text().splitlines()]
    vectors = load(spec).encode([row["text"] for row in rows])
    out = {row["id"]: [round(float(x), 6) for x in vector] for row, vector in zip(rows, vectors)}
    Path(out_path).write_text(json.dumps(out), encoding="utf-8")
    print(f"wrote {out_path}", file=sys.stderr)


if __name__ == "__main__":
    if sys.argv[1:] == ["fixture"]:
        fixture()
    elif len(sys.argv) == 4 and sys.argv[1] == "embed":
        embed(sys.argv[2], sys.argv[3])
    else:
        sys.exit(__doc__)
