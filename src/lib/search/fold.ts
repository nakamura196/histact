/**
 * Search folding (U-35): what counts as "the same text" when searching.
 *
 * 1. NFKC + lower case: full-width ⇄ half-width (ｶﾞ → ガ, Ａ → a, ① → 1).
 * 2. Kana: katakana → hiragana (シュウモン = しゅうもん), small kana → full size
 *    (しよう = しょう, as old documents and many readings are written), ゐ/ゑ → い/え,
 *    and the long-vowel mark after a kana becomes that kana's vowel, written the way
 *    readings are usually written (トーキョー = とうきょう, ケーザイ = けいざい).
 *
 * Every step maps one UTF-16 unit to one unit, so offsets survive (snippets) and
 * a query without kana matches exactly the same texts with or without step 2.
 * The SQL side (searchFoldSql in src/lib/store/search.ts) is generated from the
 * tables below, so both sides agree.
 *
 * Not handled (no dictionary): kanji ⇄ reading (宗門 ⇄ しゅうもん — that needs a
 * よみ value), おお/おう and えい/ええ written out (おおさか ≠ おうさか), 旧仮名
 * spellings (てふ ≠ ちょう), voiced marks (はし ≠ はじ).
 *
 * Client-safe: no server imports.
 */

/** Katakana (ァ–ヶ) and ヽヾ → hiragana; small kana → full size; ゐゑ → いえ. Pairs of equal length. */
function buildKanaTable(): { from: string; to: string } {
  let from = '';
  let to = '';
  for (let c = 0x30a1; c <= 0x30f6; c++) {
    from += String.fromCharCode(c);
    to += String.fromCharCode(c - 0x60);
  }
  from += 'ヽヾ';
  to += 'ゝゞ';
  const small = 'ぁぃぅぇぉっゃゅょゎゕゖゐゑ';
  const large = 'あいうえおつやゆよわかけいえ';
  // Apply the small → large step to the katakana targets too (ァ → ぁ → あ).
  const smallMap = new Map([...small].map((ch, i) => [ch, large[i]]));
  to = [...to].map((ch) => smallMap.get(ch) ?? ch).join('');
  from += small;
  to += large;
  return { from, to };
}

export const KANA_TABLE = buildKanaTable();
const KANA_MAP = new Map([...KANA_TABLE.from].map((ch, i) => [ch, KANA_TABLE.to[i]]));

export const LONG_VOWEL = 'ー';

/**
 * Hiragana (after the kana table) grouped by the vowel a following ー becomes.
 * え-row → い and お-row → う, as in readings of words (けいざい, とうきょう).
 */
export const LONG_VOWEL_ROWS: Array<{ kana: string; vowel: string }> = [
  { kana: 'あかさたなはまやらわがざだばぱ', vowel: 'あ' },
  { kana: 'いきしちにひみりぎじぢびぴ', vowel: 'い' },
  { kana: 'うくすつぬふむゆるぐずづぶぷゔ', vowel: 'う' },
  { kana: 'えけせてねへめれげぜでべぺ', vowel: 'い' },
  { kana: 'おこそとのほもよろをごぞどぼぽ', vowel: 'う' },
];
const VOWEL_OF = new Map(LONG_VOWEL_ROWS.flatMap((r) => [...r.kana].map((k) => [k, r.vowel] as const)));

/** Step 1 only. */
export const foldWidthCase = (s: string): string => s.normalize('NFKC').toLowerCase();

/** Step 2 on text that already went through step 1. `prev` is the (folded) character before `s`. */
export function foldKana(s: string, prev = ''): string {
  let out = '';
  let before = prev ? (KANA_MAP.get(prev) ?? prev) : '';
  for (const ch of s) {
    const k = KANA_MAP.get(ch) ?? ch;
    // ー looks at the character before it as it stands after the kana table (not at an earlier ー).
    out += k === LONG_VOWEL ? (VOWEL_OF.get(before) ?? k) : k;
    before = k;
  }
  return out;
}

/** Full search folding (steps 1 and 2). */
export const foldForSearch = (s: string): string => foldKana(foldWidthCase(s));

/** Characters (after step 1) that fold to each kana; vowels also take ー, which may fold to them. */
const PREIMAGE = (() => {
  const m = new Map<string, Set<string>>();
  const add = (target: string, ch: string) => {
    if (!m.has(target)) m.set(target, new Set([target]));
    m.get(target)!.add(ch);
  };
  for (const [ch, target] of KANA_MAP) add(target, ch);
  for (const row of LONG_VOWEL_ROWS) add(row.vowel, LONG_VOWEL);
  return m;
})();

const escapeRe = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A POSIX regular expression that matches, on text folded by step 1 only, every text whose
 * full folding contains `folded` (a superset: ー is allowed wherever a vowel is). `loose`
 * allows anything between the characters. Used as a cheap SQL prefilter so that the
 * kana step (translate + regexp_replace) runs only on candidate values.
 */
export function kanaSearchRegex(folded: string, loose = false): string {
  const parts = [...folded]
    .filter((c) => !loose || c.trim())
    .map((c) => {
      const pre = PREIMAGE.get(c);
      return pre ? `[${[...pre].join('')}]` : escapeRe(c);
    });
  return parts.join(loose ? '.*' : '');
}

/** Hiragana, katakana (incl. half-width, after NFKC) or the long-vowel mark. */
const KANA_RE = /[ぁ-ゟ゠-ヿ]/;

/** True when kana folding can change the result for this (folded or raw) query. */
export const hasKana = (q: string): boolean => KANA_RE.test(q.normalize('NFKC'));

/** Only kana (and spaces / ・): a query that may be a reading. */
export const isKanaOnly = (q: string): boolean => {
  const t = q.normalize('NFKC').replace(/[\s・]/g, '');
  return t.length > 0 && /^[ぁ-ゟ゠-ヿ]+$/.test(t);
};
