/**
 * Local sequence alignment (Smith-Waterman with affine gaps) plus k-mer seeding, used by the
 * auto-annotation engine to find approximate matches of known features.
 * @module core/align
 */

const AMINO_ORDER = 'ARNDCQEGHILKMFPSTWYV';
const BLOSUM62_ROWS = [
  [4, -1, -2, -2, 0, -1, -1, 0, -2, -1, -1, -1, -1, -2, -1, 1, 0, -3, -2, 0],
  [-1, 5, 0, -2, -3, 1, 0, -2, 0, -3, -2, 2, -1, -3, -2, -1, -1, -3, -2, -3],
  [-2, 0, 6, 1, -3, 0, 0, 0, 1, -3, -3, 0, -2, -3, -2, 1, 0, -4, -2, -3],
  [-2, -2, 1, 6, -3, 0, 2, -1, -1, -3, -4, -1, -3, -3, -1, 0, -1, -4, -3, -3],
  [0, -3, -3, -3, 9, -3, -4, -3, -3, -1, -1, -3, -1, -2, -3, -1, -1, -2, -2, -1],
  [-1, 1, 0, 0, -3, 5, 2, -2, 0, -3, -2, 1, 0, -3, -1, 0, -1, -2, -1, -2],
  [-1, 0, 0, 2, -4, 2, 5, -2, 0, -3, -3, 1, -2, -3, -1, 0, -1, -3, -2, -2],
  [0, -2, 0, -1, -3, -2, -2, 6, -2, -4, -4, -2, -3, -3, -2, 0, -2, -2, -3, -3],
  [-2, 0, 1, -1, -3, 0, 0, -2, 8, -3, -3, -1, -2, -1, -2, -1, -2, -2, 2, -3],
  [-1, -3, -3, -3, -1, -3, -3, -4, -3, 4, 2, -3, 1, 0, -3, -2, -1, -3, -1, 3],
  [-1, -2, -3, -4, -1, -2, -3, -4, -3, 2, 4, -2, 2, 0, -3, -2, -1, -2, -1, 1],
  [-1, 2, 0, -1, -3, 1, 1, -2, -1, -3, -2, 5, -1, -3, -1, 0, -1, -3, -2, -2],
  [-1, -1, -2, -3, -1, 0, -2, -3, -2, 1, 2, -1, 5, 0, -2, -1, -1, -1, -1, 1],
  [-2, -3, -3, -3, -2, -3, -3, -3, -1, 0, 0, -3, 0, 6, -4, -2, -2, 1, 3, -1],
  [-1, -2, -2, -1, -3, -1, -1, -2, -2, -3, -3, -1, -2, -4, 7, -1, -1, -4, -3, -2],
  [1, -1, 1, 0, -1, 0, 0, 0, -1, -2, -2, 0, -1, -2, -1, 4, 1, -3, -2, -2],
  [0, -1, 0, -1, -1, -1, -1, -2, -2, -1, -1, -1, -1, -2, -1, 1, 5, -2, -2, 0],
  [-3, -3, -4, -4, -2, -2, -3, -2, -2, -3, -2, -3, -1, 1, -4, -3, -2, 11, 2, -3],
  [-2, -2, -2, -3, -2, -1, -2, -3, 2, -1, -1, -2, -1, 3, -3, -2, -2, 2, 7, -1],
  [0, -3, -3, -3, -1, -2, -2, -3, -3, 3, 1, -2, 1, -1, -2, -2, 0, -3, -1, 4],
];

/** BLOSUM62 as a lookup of [row_letter][col_letter] for the 20 standard amino acids. */
export const BLOSUM62 = Object.fromEntries(
  [...AMINO_ORDER].map((row, i) => [
    row,
    Object.fromEntries([...AMINO_ORDER].map((col, j) => [col, BLOSUM62_ROWS[i][j]])),
  ]),
);
const TABLE_SIZE = 128;

/**
 * @typedef {Object} Scoring
 * @property {Int8Array} table  flat 128x128 score lookup indexed by (char_code_a << 7) | char_code_b
 * @property {number} gap_open   extra cost of starting a gap
 * @property {number} gap_extend cost of each gap position
 */

function make_table(fill, score_for, letters) {
  const table = new Int8Array(TABLE_SIZE * TABLE_SIZE).fill(fill);
  for (const a of letters) {
    for (const b of letters) table[(a.charCodeAt(0) << 7) | b.charCodeAt(0)] = score_for(a, b);
  }
  return table;
}

/** Protein scoring: BLOSUM62, gap cost 11 + 1 per position. */
export const PROTEIN_SCORING = {
  table: make_table(-4, (a, b) => BLOSUM62[a][b], AMINO_ORDER),
  gap_open: 11,
  gap_extend: 1,
};

/** DNA scoring: +2 match, -3 mismatch, ambiguity codes score -1 against anything. */
export const DNA_SCORING = {
  table: make_table(-1, (a, b) => (a === b ? 2 : -3), 'ACGT'),
  gap_open: 5,
  gap_extend: 2,
};
const to_codes = (text) => {
  const codes = new Uint8Array(text.length);
  for (let i = 0; i < codes.length; i++) codes[i] = text.charCodeAt(i) & 127;
  return codes;
};
const REF_CODES = new Map();
/** Character codes of a library sequence, kept: the same few hundred references are aligned again and again. */
function cached_codes(ref) {
  let codes = REF_CODES.get(ref);
  if (!codes) {
    codes = to_codes(ref);
    REF_CODES.set(ref, codes);
  }
  return codes;
}
const DNA_CODE = { A: 0, C: 1, G: 2, T: 3 };

/** A 2-bit word for k bases, or -1 when a base is not A/C/G/T. */
function dna_word(text, i, k) {
  let word = 0;
  for (let b = 0; b < k; b++) {
    const code = typeof text.code === 'function' ? text.code(i + b) : DNA_CODE[text[i + b]];
    if (code === undefined || code < 0) return -1;
    word = (word << 2) | code;
  }
  return word;
}

/**
 * The 2-bit word of every k-mer of a DNA text in one rolling pass (-1 where it holds a base other
 * than A/C/G/T), so many library entries can seed against the same text without re-reading it.
 * @param {string|{ code: Function, length: number }} text
 * @param {number} k  at most 15
 * @returns {Int32Array}  entry i is the word starting at base i
 */
export function kmer_words(text, k) {
  const n = text.length;
  const words = new Int32Array(Math.max(0, n - k + 1)).fill(-1);
  const mask = (1 << (2 * k)) - 1;
  const coded = typeof text.code === 'function';
  let word = 0;
  let valid = 0;
  for (let i = 0; i < n; i++) {
    const code = coded ? text.code(i) : (DNA_CODE[text[i]] ?? -1);
    if (code < 0) {
      valid = 0;
      word = 0;
      continue;
    }
    word = ((word << 2) | code) & mask;
    if (++valid >= k) words[i - k + 1] = word;
  }
  return words;
}

/**
 * @typedef {Object} Alignment
 * @property {number} score
 * @property {number} query_start  0-based
 * @property {number} query_end    exclusive
 * @property {number} ref_start
 * @property {number} ref_end
 * @property {number} matches     identical aligned positions
 * @property {number} length      alignment columns, gaps included
 * @property {number} identity    matches / length
 */

const FROM_ZERO = 0;
const FROM_DIAGONAL = 1;
const FROM_GAP_REF = 2; // E: gap in query, consumes a reference residue
const FROM_GAP_QUERY = 3; // F: gap in reference, consumes a query residue
const E_EXTENDS = 4;
const F_EXTENDS = 8;

/**
 * Smith-Waterman local alignment with affine gaps (Gotoh) and full traceback.
 * @param {Uint8Array} query  character codes
 * @param {Uint8Array} ref    character codes
 * @param {Scoring} scoring
 * @returns {Alignment|null}  null when nothing scores above zero
 */
export function local_align(query, ref, scoring) {
  const n = query.length;
  const m = ref.length;
  const { table, gap_open, gap_extend } = scoring;
  const width = m + 1;
  const trace = new Uint8Array((n + 1) * width);
  let prev_h = new Int32Array(width);
  let curr_h = new Int32Array(width);
  const col_f = new Int32Array(width).fill(-1e9);
  let best = 0;
  let best_i = 0;
  let best_j = 0;
  for (let i = 1; i <= n; i++) {
    const q_code = query[i - 1] << 7;
    let row_e = -1e9;
    curr_h[0] = 0;
    for (let j = 1; j <= m; j++) {
      let flags = 0;
      const e_open = curr_h[j - 1] - gap_open - gap_extend;
      const e_extend = row_e - gap_extend;
      if (e_extend > e_open) {
        row_e = e_extend;
        flags |= E_EXTENDS;
      } else {
        row_e = e_open;
      }
      const f_open = prev_h[j] - gap_open - gap_extend;
      const f_extend = col_f[j] - gap_extend;
      if (f_extend > f_open) {
        col_f[j] = f_extend;
        flags |= F_EXTENDS;
      } else {
        col_f[j] = f_open;
      }
      const diagonal = prev_h[j - 1] + table[q_code | ref[j - 1]];
      let h = 0;
      let source = FROM_ZERO;
      if (diagonal > h) {
        h = diagonal;
        source = FROM_DIAGONAL;
      }
      if (row_e > h) {
        h = row_e;
        source = FROM_GAP_REF;
      }
      if (col_f[j] > h) {
        h = col_f[j];
        source = FROM_GAP_QUERY;
      }
      curr_h[j] = h;
      trace[i * width + j] = flags | source;
      if (h > best) {
        best = h;
        best_i = i;
        best_j = j;
      }
    }
    [prev_h, curr_h] = [curr_h, prev_h];
  }
  if (best <= 0) return null;
  let i = best_i;
  let j = best_j;
  let matches = 0;
  let length = 0;
  let state = 'H';
  while (i > 0 && j > 0) {
    const cell = trace[i * width + j];
    if (state === 'H') {
      const source = cell & 3;
      if (source === FROM_ZERO) break;
      if (source === FROM_DIAGONAL) {
        if (query[i - 1] === ref[j - 1]) matches++;
        length++;
        i--;
        j--;
      } else {
        state = source === FROM_GAP_REF ? 'E' : 'F';
      }
    } else if (state === 'E') {
      length++;
      j--;
      if (!(cell & E_EXTENDS)) state = 'H';
    } else {
      length++;
      i--;
      if (!(cell & F_EXTENDS)) state = 'H';
    }
  }
  return {
    score: best,
    query_start: i,
    query_end: best_i,
    ref_start: j,
    ref_end: best_j,
    matches,
    length,
    identity: length ? matches / length : 0,
  };
}

/**
 * Index every k-mer of a reference sequence.
 * @param {string} ref
 * @param {number} k
 * @returns {Map<string, number[]>}
 */
function build_kmer_index(ref, k, { dna = false } = {}) {
  const index = new Map();
  index.numeric = dna;
  for (let j = 0, ref_len = ref.length; j + k <= ref_len; j++) {
    const word = dna ? dna_word(ref, j, k) : ref.slice(j, j + k);
    if (word === -1) continue;
    const list = index.get(word);
    if (list) list.push(j);
    else index.set(word, [j]);
  }
  return index;
}

const KMER_CACHE = new Map();

/** Like `build_kmer_index`, but reuses the index for a fixed library sequence. */
export function cached_kmer_index(ref, k, { dna = false } = {}) {
  const key = `${dna ? 'd' : 'p'}:${k}:${ref}`;
  let index = KMER_CACHE.get(key);
  if (!index) {
    index = build_kmer_index(ref, k, { dna });
    KMER_CACHE.set(key, index);
  }
  return index;
}

/**
 * Seeding step: find regions of the query worth aligning against the reference.
 * Exact k-mer hits are bucketed by diagonal; buckets with enough hits become query windows
 * just wide enough to contain one full copy of the reference.
 * @param {string} query
 * @param {Map<string, number[]>} index
 * @param {{ k: number, ref_length: number, min_hits?: number, bucket_size?: number, words?: Int32Array }} params
 *   `words` are the query's precomputed `kmer_words` (DNA only)
 * @returns {{ start: number, end: number }[]}  merged windows into the query
 */
function seed_windows(
  query,
  index,
  { k, ref_length, min_hits = 2, bucket_size = 32, words = null },
) {
  const buckets = new Map();
  const query_len = query.length;
  const numeric = Boolean(index.numeric);
  for (let i = 0; i + k <= query_len; i++) {
    const word = words ? words[i] : numeric ? dna_word(query, i, k) : query.slice(i, i + k);
    if (word === -1) continue;
    const positions = index.get(word);
    if (!positions) continue;
    for (const j of positions) {
      const bucket = Math.floor((i - j) / bucket_size);
      buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1);
    }
  }
  const pad = Math.max(bucket_size, Math.ceil(ref_length * 0.1));
  const windows = [];
  for (const [bucket, hits] of buckets) {
    // Count neighboring buckets too, so a hit cluster split across a boundary still qualifies.
    const support = hits + (buckets.get(bucket - 1) ?? 0) + (buckets.get(bucket + 1) ?? 0);
    if (support < min_hits) continue;
    const start = Math.max(0, bucket * bucket_size - pad);
    const end = Math.min(query_len, (bucket + 1) * bucket_size + ref_length + pad);
    windows.push({
      start,
      end,
    });
  }
  return merge_windows(windows);
}
function merge_windows(windows) {
  const sorted = windows.sort((a, b) => a.start - b.start);
  const merged = [];
  for (const w of sorted) {
    const last = merged[merged.length - 1];
    if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
    else
      merged.push({
        ...w,
      });
  }
  return merged;
}

/**
 * Find every approximate copy of `ref` inside `query`.
 * Copies are found one at a time: after each accepted hit its query region is masked out.
 *
 * @param {string} query
 * @param {string} ref
 * @param {Object} options
 * @param {Scoring} options.scoring
 * @param {number} options.k                  seed word size
 * @param {number} options.min_identity       0..1
 * @param {number} options.min_coverage       0..1, fraction of the reference that must align
 * @param {Map<string, number[]>} [options.index]  precomputed k-mer index of `ref`
 * @param {Int32Array} [options.query_words]  precomputed `kmer_words(query, k)` (DNA)
 * @param {number} [options.max_hits]
 * @returns {Alignment[]}  coordinates relative to `query`
 */
/** Exact DNA seed length: longer queries use a longer k-mer. */
export const dna_seed_length = (length) => (length >= 200 ? 12 : length >= 80 ? 10 : 8);

export function find_approximate_matches(query, ref, options) {
  const { scoring, k, min_identity, min_coverage, max_hits = 4 } = options;
  const index = options.index ?? build_kmer_index(ref, k, { dna: Boolean(options.dna) });
  const ref_len = ref.length;
  const hits = [];
  // A long reference shares many short seeds with unrelated sequence by chance, so demand support
  // in proportion to the part of it that must align (a real hit shares far more).
  // DNA seeds are exact k-mers, so a copy at the identity cutoff still shares (length - k + 1) *
  // identity^k of them; a quarter of that is a safe floor that rejects most chance clusters.
  const min_hits = options.dna
    ? Math.max(2, Math.floor(0.25 * (ref_len * min_coverage - k + 1) * min_identity ** k))
    : Math.max(2, Math.floor(ref_len * min_coverage * 0.1));
  for (const window of seed_windows(query, index, {
    k,
    ref_length: ref_len,
    min_hits,
    words: options.query_words,
  })) {
    const ref_codes = cached_codes(ref);
    const codes = to_codes(query.slice(window.start, window.end));
    for (let attempt = 0; attempt < max_hits; attempt++) {
      const aln = local_align(codes, ref_codes, scoring);
      if (!aln) break;
      const coverage = (aln.ref_end - aln.ref_start) / ref_len;
      if (aln.identity >= min_identity && coverage >= min_coverage) {
        hits.push({
          ...aln,
          query_start: aln.query_start + window.start,
          query_end: aln.query_end + window.start,
          coverage,
        });
        codes.fill(0, aln.query_start, aln.query_end); // mask so the next pass finds another copy
      } else {
        break;
      }
    }
  }
  return hits;
}

/**
 * Hamming-distance scan for short sequences (primers). The last `exact3` bases (the 3' end of
 * the pattern) must match exactly; ambiguity codes in the target count as mismatches.
 * @param {string} text
 * @param {string} pattern
 * @param {{ max_mismatches: number, exact3?: number }} options
 * @returns {{ start: number, end: number, mismatches: number }[]}
 */
export function scan_mismatches(text, pattern, { max_mismatches, exact3 = 0 }) {
  const hits = [];
  const m = pattern.length;
  for (let start = 0, text_len = text.length; start + m <= text_len; start++) {
    let mismatches = 0;
    for (let k = 0; k < m && mismatches <= max_mismatches; k++) {
      const base = typeof text.base === 'function' ? text.base(start + k) : text[start + k];
      if (base !== pattern[k]) {
        mismatches++;
        if (k >= m - exact3) mismatches = max_mismatches + 1;
      }
    }
    if (mismatches <= max_mismatches)
      hits.push({
        start,
        end: start + m,
        mismatches,
      });
  }
  return hits;
}
