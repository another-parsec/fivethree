/**
 * Search on both strands: nucleotides (IUPAC codes allowed) or a peptide, which is looked for in
 * all six reading frames, plus feature and restriction enzyme names.
 * @module core/search
 */
import {
  DNA_SCORING,
  PROTEIN_SCORING,
  dna_seed_length,
  find_approximate_matches,
  kmer_words,
  scan_mismatches,
} from './align.js';
import { IUPAC, reverse_complement } from './dna.js';
import { circular_option, oriented_to_forward, uppercase_compact } from './utils.js';
import { DnaReader, as_packed } from './packed.js';
import { ENZYMES, find_motif_starts, find_sites } from './restriction.js';
import { aa_at, segment_span, translation_segments } from './translate.js';
import { match_names, name_index_for } from './nameIndex.js';

/**
 * @typedef {{ start: number, end: number, strand: 1|-1, protein?: boolean, label?: string, feature_id?: string }} Hit
 *   0-based half-open; `end <= start` when the hit wraps the origin of a circular sequence.
 *   A peptide hit covers the bases of its codons and is read on `strand`. A hit found by name has
 *   a `label` (the feature or enzyme) and, for a feature, its `feature_id`.
 */

/** Letters a peptide query may use: residues, X (any), B/Z/J (either of two) and * (stop). */
const PEPTIDE_LETTERS = 'ACDEFGHIKLMNPQRSTVWYXBZJUO*';

/** True if every character of the query is a valid peptide letter. */
export function is_valid_peptide(query) {
  return query.length > 0 && [...query.toUpperCase()].every((ch) => PEPTIDE_LETTERS.includes(ch));
}

/**
 * Is the query a sequence in the given mode: nucleotides (IUPAC codes) or a peptide? Text that
 * is valid as both (like "ACG") is read as the mode says.
 * @param {string} query
 * @param {'dna'|'protein'} [mode]
 * @returns {'dna'|'protein'|null}  the mode when the query fits it, else null
 */
export function query_kind(query, mode = 'dna') {
  const text = uppercase_compact(query);
  if (mode === 'protein') return is_valid_peptide(text) ? 'protein' : null;
  return is_valid_query(text) ? 'dna' : null;
}

/** True if every character of the query is a valid IUPAC nucleotide code. */
function is_valid_query(query) {
  return query.length > 0 && [...query.toUpperCase()].every((ch) => ch in IUPAC);
}
function hits_from_starts(starts, strand, n, length, circular) {
  return starts.map((start) => ({
    start,
    end: circular ? (start + length) % n || n : start + length,
    strand,
  }));
}
const circular_of = circular_option;
function residue_matches(wanted, aa) {
  if (wanted === 'X') return true;
  if (wanted === 'B') return aa === 'D' || aa === 'N';
  if (wanted === 'Z') return aa === 'E' || aa === 'Q';
  if (wanted === 'J') return aa === 'I' || aa === 'L';
  return wanted === aa;
}

/**
 * @param {string} seq
 * @param {string} query  nucleotides, IUPAC allowed; whitespace is ignored
 * @param {{ circular?: boolean }} [options]
 * @returns {Hit[]}
 */
export function find_motif(seq, query, options = {}) {
  const circular = circular_of(options);
  const pattern = uppercase_compact(query).replace(/U/g, 'T');
  if (!is_valid_query(pattern) || pattern.length > seq.length) return [];
  const n = seq.length;
  const len = pattern.length;
  const hits = hits_from_starts(find_motif_starts(seq, pattern, circular), 1, n, len, circular);
  const reverse = reverse_complement(pattern);
  if (reverse !== pattern)
    hits.push(...hits_from_starts(find_motif_starts(seq, reverse, circular), -1, n, len, circular));
  return hits.sort((a, b) => a.start - b.start);
}

/**
 * Find a peptide in the six-frame translation. Every start position is tried in its own frame,
 * so a match may begin anywhere, cross the origin of a circular sequence and sit on either strand.
 * @param {string} seq
 * @param {string} query  amino acids; X matches any residue, * a stop; whitespace is ignored
 * @param {{ circular?: boolean }} [options]
 * @returns {Hit[]}
 */
export function find_peptide(seq, query, options = {}) {
  const circular = circular_of(options);
  const peptide = uppercase_compact(query);
  const n = seq.length;
  const span = peptide.length * 3;
  if (!is_valid_peptide(peptide) || span > n) return [];
  const total = circular ? n + span - 1 : n;
  const packed = as_packed(seq);
  const forward =
    packed && total !== packed.length ? new DnaReader(packed, { length: total }) : (packed ?? seq);
  const reverse = packed
    ? new DnaReader(packed, { length: total, reverse: true })
    : reverse_complement(seq);
  const hits = [];
  for (const strand of [1, -1]) {
    const oriented = strand === 1 ? forward : reverse;
    for (let frame = 0; frame < 3; frame++) {
      const count = Math.floor((total - frame) / 3);
      for (let a = 0; a + peptide.length <= count; a++) {
        let ok = true;
        for (let p = 0; p < peptide.length; p++) {
          if (!residue_matches(peptide[p], aa_at(oriented, frame + (a + p) * 3))) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        const from = frame + a * 3;
        const start = strand === 1 ? from : total - from - span;
        const end = start + span;
        if (start >= n) continue; // the copy of a hit found at the start of the circle
        hits.push({
          start,
          end: end > n ? end - n : end,
          strand,
          protein: true,
        });
      }
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}

/**
 * Search for a sequence in the given mode: nucleotides, or a peptide when `protein` is set.
 * Exact (and IUPAC) only; for mismatches see {@link find}.
 * @param {string} seq
 * @param {string} query
 * @param {{ circular?: boolean, protein?: boolean }} [options]
 * @returns {Hit[]}
 */
export function find_sequence(seq, query, { circular = false, protein = false } = {}) {
  const kind = query_kind(query, protein ? 'protein' : 'dna');
  if (kind === 'protein')
    return find_peptide(seq, query, {
      circular,
    });
  return kind === 'dna'
    ? find_motif(seq, query, {
        circular,
      })
    : [];
}

const DNA_ALIGN_MIN = 80;
const HOMOLOGY_MIN = 8;

/**
 * Fold a span that ran off the end of a circular sequence into `end <= start` wrapping.
 * @returns {{ start: number, end: number }|null}
 */
function wrap_span(start, end, n) {
  if (!Number.isFinite(start) || start >= n) return null;
  let to = end > n ? end - n : end;
  if (to === 0) to = n;
  if (to === start) return null;
  return { start, end: to };
}

function ratio(value, fallback, name) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1) {
    throw new RangeError(`find: ${name} is a number from 0 to 1`);
  }
  return n;
}

function merge_hits(hits) {
  const best = new Map();
  for (const h of hits) {
    const key = `${h.strand}:${h.start}:${h.end}`;
    const prev = best.get(key);
    if (!prev || h.identity > prev.identity) best.set(key, h);
  }
  return [...best.values()].sort((a, b) => a.start - b.start || b.identity - a.identity);
}

function find_dna_homology(seq, query, options) {
  const pattern = uppercase_compact(query).replace(/U/g, 'T');
  if (!is_valid_query(pattern)) {
    throw new TypeError('find: query is nucleotide letters (IUPAC allowed)');
  }
  if (pattern.length < HOMOLOGY_MIN) {
    throw new TypeError(`find: homology needs at least ${HOMOLOGY_MIN} bases`);
  }
  const n = seq.length;
  if (pattern.length > n) return [];
  const circular = circular_of(options);
  const min_identity = ratio(options.min_identity, 0.85, 'min_identity');
  const min_coverage = ratio(options.min_coverage, 0.8, 'min_coverage');
  const packed = as_packed(seq);
  if (!packed) return [];
  const extended = circular ? n + pattern.length : n;
  const forward = new DnaReader(packed, { length: extended });
  const reverse = new DnaReader(packed, { length: extended, reverse: true });
  const hits = [];
  const push = (start, end, strand, extra) => {
    const span = wrap_span(start, end, n);
    if (span) hits.push({ ...span, strand, ...extra });
  };

  if (pattern.length < DNA_ALIGN_MIN) {
    const max_mismatches = Math.max(0, Math.floor(pattern.length * (1 - min_identity) + 1e-9));
    for (const strand of [1, -1]) {
      const text = strand === 1 ? forward : reverse;
      for (const m of scan_mismatches(text, pattern, { max_mismatches })) {
        const { start, end } = oriented_to_forward(m.start, m.end, strand, extended);
        push(start, end, strand, {
          identity: 1 - m.mismatches / pattern.length,
          coverage: 1,
        });
      }
    }
  }

  const params = {
    scoring: DNA_SCORING,
    k: dna_seed_length(pattern.length),
    min_identity,
    min_coverage,
    dna: true,
  };
  for (const strand of [1, -1]) {
    const text = strand === 1 ? forward : reverse;
    for (const m of find_approximate_matches(text, pattern, {
      ...params,
      query_words: kmer_words(text, params.k),
    })) {
      const { start, end } = oriented_to_forward(m.query_start, m.query_end, strand, extended);
      push(start, end, strand, {
        identity: m.identity,
        coverage: m.coverage,
      });
    }
  }
  return merge_hits(hits);
}

function find_protein_homology(seq, query, options) {
  const peptide = uppercase_compact(query);
  if (!is_valid_peptide(peptide)) {
    throw new TypeError('find: query is amino-acid letters');
  }
  if (peptide.length < HOMOLOGY_MIN) {
    throw new TypeError(`find: homology needs at least ${HOMOLOGY_MIN} amino acids`);
  }
  const n = seq.length;
  if (peptide.length * 3 > n) return [];
  const circular = circular_of(options);
  const min_identity = ratio(options.min_identity, 0.8, 'min_identity');
  const min_coverage = ratio(options.min_coverage, 0.85, 'min_coverage');
  const packed = as_packed(seq) ?? seq;
  const extended = circular ? n + peptide.length * 3 : (packed.length ?? n);
  const text =
    circular && packed?.bytes ? new DnaReader(packed, { length: extended }) : (packed ?? seq);
  const segments = translation_segments(text, { min_length: Math.min(4, peptide.length) });
  const hits = [];
  for (const seg of segments) {
    if (seg.aa.length < peptide.length * min_coverage) continue;
    const matches = find_approximate_matches(seg.aa, peptide, {
      scoring: PROTEIN_SCORING,
      k: 3,
      min_identity,
      min_coverage,
    });
    for (const m of matches) {
      const { start, end } = segment_span(seg, m.query_start, m.query_end);
      const span = wrap_span(start, end, n);
      if (!span) continue;
      hits.push({
        ...span,
        strand: seg.strand,
        protein: true,
        identity: m.identity,
        coverage: m.coverage,
      });
    }
  }
  return merge_hits(hits);
}

/**
 * Find copies of a sequence. Exact (IUPAC DNA, or a peptide in six frames) unless homology is
 * asked for with `min_identity`, `min_coverage` or `mode: 'homology'`. Never annotates: callers
 * add a feature from a hit if they want it on the sequence.
 *
 * @param {string|import('./packed.js').PackedDna} seq
 * @param {string} query
 * @param {{ circular?: boolean, protein?: boolean, min_identity?: number, min_coverage?: number, mode?: 'exact'|'homology' }} [options]
 * @returns {(Hit & { identity: number, coverage: number })[]}
 */
export function find(seq, query, options = {}) {
  if (typeof query !== 'string') throw new TypeError('find: query is a sequence string');
  const circular = circular_of(options);
  const protein = Boolean(options.protein);
  const homology =
    options.mode === 'homology' ||
    options.min_identity !== undefined ||
    options.min_coverage !== undefined;
  if (options.mode === 'exact' || !homology) {
    return find_sequence(seq, query, { circular, protein }).map((h) => ({
      ...h,
      identity: 1,
      coverage: 1,
    }));
  }
  if (options.mode !== undefined && options.mode !== 'homology' && options.mode !== 'exact') {
    throw new TypeError("find: mode is 'exact' or 'homology'");
  }
  return protein
    ? find_protein_homology(seq, query, { ...options, circular })
    : find_dna_homology(seq, query, { ...options, circular });
}

/**
 * Find features and restriction enzymes by name. Features match on part of their name (or gene,
 * label or product); enzymes on their full name or, from three letters, the start of it ("EcoR"
 * finds EcoRI and EcoRV). A enzyme hit is each of its recognition sites.
 * @param {string} seq
 * @param {string} query
 * @param {{ features?: import('./model.js').Feature[], circular?: boolean, exact?: boolean }} [options]
 *   `exact` asks for whole names only, for text that might also be a sequence ("CAT")
 * @returns {Hit[]}
 */
export function find_names(
  seq,
  query,
  { features = [], circular = false, exact = false, enzymes: known = ENZYMES } = {},
) {
  const needle = query.trim().toLowerCase();
  const n = seq.length;
  if (!needle || !n) return [];
  const whole = exact || needle.length < 2;
  const hits = [];
  // One lookup in the name index (built once per feature list) instead of a scan per keystroke.
  if (features.length) {
    for (const i of match_names(name_index_for(features), needle, { exact: whole })) {
      const f = features[i];
      hits.push({
        start: f.start,
        end: f.end,
        strand: f.strand || 1,
        label: f.name,
        feature_id: f.id,
      });
    }
  }
  const enzymes = known.filter((e) => {
    const name = e.name.toLowerCase();
    return (
      (name === needle || (!exact && needle.length >= 3 && name.startsWith(needle))) &&
      expected_hits(e.site, 'dna', n) <= MAX_EXPECTED_HITS
    );
  });
  if (enzymes.length) {
    for (const site of find_sites(seq, {
      circular,
      enzymes,
    })) {
      hits.push({
        start: site.start,
        end: (site.start + site.length) % n || n,
        strand: site.strand,
        label: site.enzyme,
      });
    }
  }
  return hits;
}

/**
 * Where a name matches a by-name search, for highlighting: the first part of `text` that the
 * search matched, as `[start, end)`, or null. Mirrors `find_names`: whole names only when `exact`
 * (or for one letter), otherwise part of the name; `prefix` for enzymes, which match from the start.
 * @param {string} text
 * @param {string} needle  the search text, lower-case and trimmed
 * @param {{ exact?: boolean, prefix?: boolean }} [options]
 * @returns {[number, number]|null}
 */
export function match_range(text, needle, { exact = false, prefix = false } = {}) {
  if (!needle) return null;
  const lower = text.toLowerCase();
  if (exact || needle.length < 2) return lower === needle ? [0, text.length] : null;
  const at = lower.indexOf(needle);
  if (at === -1 || (prefix && (at !== 0 || needle.length < 3)))
    return lower === needle ? [0, text.length] : null;
  return [at, at + needle.length];
}

/**
 * Past this many expected hits a sequence search is not run: a short or very degenerate query
 * ("dna" is also a valid IUPAC motif, found about every 5 bases) would draw millions of hits.
 */
const MAX_EXPECTED_HITS = 20000;

/** About how many hits a sequence query finds in `n` bases, from how specific each position is. */
function expected_hits(query, kind, n) {
  const text = uppercase_compact(query);
  let chance = 1;
  for (const ch of text) {
    if (kind === 'dna') chance *= (IUPAC[ch.replace('U', 'T')]?.length ?? 4) / 4;
    else if (ch !== 'X') chance /= 20;
  }
  return chance * n * 2; // both strands (or six frames: two strands of three frames each, per 3 bases)
}

/**
 * How a search box reads its text: `query_kind`, except that text too unspecific to be a useful
 * sequence search in a sequence of `length` bases is read as a name (null).
 * @param {string} query
 * @param {'dna'|'protein'} mode
 * @param {number} length
 */
export function search_kind(query, mode, length) {
  const kind = query_kind(query, mode);
  return kind && expected_hits(query, kind, length) > MAX_EXPECTED_HITS ? null : kind;
}

/**
 * Everything a search box finds: the sequence (in the given mode) and names. Text that is a valid
 * sequence in the mode only matches names exactly, so "CAT" finds the gene of that name without
 * every feature that has "cat" in it; any other text is looked up in names.
 * @param {string} seq
 * @param {string} query
 * @param {{ features?: import('./model.js').Feature[], circular?: boolean, mode?: 'dna'|'protein' }} [options]
 * @returns {Hit[]}  sorted by position
 */
export function find_query(
  seq,
  query,
  { features = [], circular = false, mode = 'dna', enzymes } = {},
) {
  const kind = search_kind(query, mode, seq.length);
  const by_sequence =
    kind === 'protein'
      ? find_peptide(seq, query, {
          circular,
        })
      : kind === 'dna'
        ? find_motif(seq, query, {
            circular,
          })
        : [];
  const by_name = find_names(seq, query, {
    features,
    circular,
    exact: kind !== null,
    enzymes,
  });
  return [...by_sequence, ...by_name].sort((a, b) => a.start - b.start);
}
