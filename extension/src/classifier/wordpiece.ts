/**
 * A WordPiece tokenizer that matches Hugging Face's `BertNormalizer` (lowercase, strip accents,
 * clean text, pad CJK ideographs), `BertPreTokenizer` and `WordPiece` model, as used by the
 * potion models. Words that cannot be split into known pieces are skipped, as model2vec drops
 * the unknown token before pooling.
 */

export interface WordPieceConfig {
  /** Pieces by id. Continuation pieces start with `continuingSubwordPrefix`. */
  vocab: readonly string[];
  continuingSubwordPrefix: string;
  /** Longer words, counted in code points, are unknown. */
  maxInputCharsPerWord: number;
}

const CONTROL = /\p{C}/u;
const MARK_NONSPACING = /\p{Mn}/gu;
const PUNCTUATION = /^[\p{P}!-/:-@[-`{-~]$/u;
const WHITESPACE = /\s/u;

/** The CJK Unified Ideographs blocks that BERT splits into single-character words. */
const CJK_RANGES: readonly (readonly [number, number])[] = [
  [0x4e00, 0x9fff],
  [0x3400, 0x4dbf],
  [0x20000, 0x2a6df],
  [0x2a700, 0x2b73f],
  [0x2b740, 0x2b81f],
  [0x2b820, 0x2ceaf],
  [0xf900, 0xfaff],
  [0x2f800, 0x2fa1f],
];

const isCjk = (codePoint: number) =>
  CJK_RANGES.some(([low, high]) => codePoint >= low && codePoint <= high);

const isWhitespace = (char: string) =>
  char === '\t' || char === '\n' || char === '\r' || WHITESPACE.test(char);

const isControl = (char: string) =>
  char !== '\t' && char !== '\n' && char !== '\r' && CONTROL.test(char);

/** `BertNormalizer` with clean_text, handle_chinese_chars, strip_accents and lowercase on. */
export function normalizeBert(text: string): string {
  let cleaned = '';
  for (const char of text) {
    const codePoint = char.codePointAt(0) ?? 0;
    if (codePoint === 0 || codePoint === 0xfffd || isControl(char)) continue;
    if (isWhitespace(char)) cleaned += ' ';
    else if (isCjk(codePoint)) cleaned += ` ${char} `;
    else cleaned += char;
  }
  const stripped = cleaned.normalize('NFD').replace(MARK_NONSPACING, '');
  // Per code point, like Rust's char::to_lowercase: no context-dependent final sigma.
  let lowered = '';
  for (const char of stripped) lowered += char.toLowerCase();
  return lowered;
}

/** `BertPreTokenizer`: split on whitespace and isolate every punctuation character. */
export function splitWords(normalized: string): string[] {
  const words: string[] = [];
  let current = '';
  for (const char of normalized) {
    if (isWhitespace(char)) {
      if (current) words.push(current);
      current = '';
    } else if (PUNCTUATION.test(char)) {
      if (current) words.push(current);
      words.push(char);
      current = '';
    } else {
      current += char;
    }
  }
  if (current) words.push(current);
  return words;
}

export class WordPieceTokenizer {
  private readonly ids: ReadonlyMap<string, number>;
  private readonly prefix: string;
  private readonly maxChars: number;

  constructor(config: WordPieceConfig) {
    this.ids = new Map(config.vocab.map((piece, id) => [piece, id]));
    this.prefix = config.continuingSubwordPrefix;
    this.maxChars = config.maxInputCharsPerWord;
  }

  /** Token ids for `text`, with unknown words left out. */
  encode(text: string): number[] {
    const ids: number[] = [];
    for (const word of splitWords(normalizeBert(text))) this.encodeWord(word, ids);
    return ids;
  }

  /** Greedy longest-match-first; a word with any unmatched remainder adds nothing. */
  private encodeWord(word: string, out: number[]): void {
    const chars = Array.from(word);
    if (chars.length > this.maxChars) return;
    const pieces: number[] = [];
    let start = 0;
    while (start < chars.length) {
      let end = chars.length;
      let match: number | undefined;
      while (start < end) {
        const piece = chars.slice(start, end).join('');
        match = this.ids.get(start > 0 ? this.prefix + piece : piece);
        if (match !== undefined) break;
        end -= 1;
      }
      if (match === undefined) return;
      pieces.push(match);
      start = end;
    }
    out.push(...pieces);
  }
}
