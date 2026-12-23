/**
 * Codon table and translation helpers.
 * @module core/translate
 */
import { oriented_to_forward } from './utils.js';
import { reverse_complement } from './dna.js';
import { code_at } from './packed.js';
const BASES = 'TCAG';
const PACKED_BASES = 'ACGT';
const AMINO = 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG';

/** Standard genetic code: codon -> one-letter amino acid ('*' for stop). */
export const CODON_TABLE = (() => {
  const table = {};
  let i = 0;
  for (const a of BASES)
    for (const b of BASES) for (const c of BASES) table[a + b + c] = AMINO[i++];
  return table;
})();

/** Codon as three packed codes (A=0,C=1,G=2,T=3) -> amino acid. Ambiguous codons are 'X'. */
const AA_BY_CODE = (() => {
  const table = new Array(64);
  for (let a = 0; a < 4; a++)
    for (let b = 0; b < 4; b++)
      for (let c = 0; c < 4; c++)
        table[(a << 4) | (b << 2) | c] =
          CODON_TABLE[PACKED_BASES[a] + PACKED_BASES[b] + PACKED_BASES[c]];
  return table;
})();

/**
 * Amino acid encoded by the three bases at `start`, read on `strand`.
 * The sequence may be a string or packed DNA. An ambiguous base yields 'X'.
 * @param {string|import('./packed.js').PackedDna|import('./packed.js').DnaReader} seq
 * @param {number} start
 * @param {1|-1} [strand]
 */
export function aa_at(seq, start, strand = 1) {
  const a = code_at(seq, start);
  const b = code_at(seq, start + 1);
  const c = code_at(seq, start + 2);
  if (a < 0 || b < 0 || c < 0) return 'X';
  const key = strand === -1 ? ((c ^ 3) << 4) | ((b ^ 3) << 2) | (a ^ 3) : (a << 4) | (b << 2) | c;
  return AA_BY_CODE[key];
}

/**
 * Translate a DNA string codon by codon. Incomplete trailing codons are dropped;
 * codons that contain ambiguity codes translate to 'X'.
 * @param {string} dna
 * @param {{ to_stop?: boolean }} [options]  to_stop: stop at the first stop codon (excluded)
 * @returns {string}
 */
export function translate(dna, { to_stop = false } = {}) {
  let protein = '';
  for (let i = 0, len = dna.length; i + 3 <= len; i += 3) {
    const aa = typeof dna === 'string' ? (CODON_TABLE[dna.slice(i, i + 3)] ?? 'X') : aa_at(dna, i);
    if (aa === '*' && to_stop) break;
    protein += aa;
  }
  return protein;
}

/**
 * Translate a range of the forward strand, reading it on the given strand.
 * @param {string} seq
 * @param {number} start  0-based inclusive
 * @param {number} end  0-based exclusive
 * @param {1|-1} strand
 * @returns {string}
 */
export function translate_range(seq, start, end, strand = 1) {
  const piece = seq.slice(start, end);
  return translate(strand === -1 ? reverse_complement(piece) : piece);
}

/**
 * Split the six-frame translation of a sequence into stop-free peptide segments.
 * Positions are reported on the forward strand as 0-based half-open DNA ranges.
 * @param {string} seq
 * @param {{ min_length?: number }} [options]
 * @returns {{ aa: string, start: number, end: number, strand: 1|-1, frame: number }[]}
 */
export function translation_segments(seq, { min_length = 8 } = {}) {
  const segments = [];
  const n = seq.length;
  for (const strand of [1, -1]) {
    const oriented = strand === 1 ? seq : reverse_complement(seq);
    for (let frame = 0; frame < 3; frame++) {
      let aa = '';
      let seg_start = frame;
      for (let i = frame; i + 3 <= n; i += 3) {
        const residue = aa_at(oriented, i);
        if (residue === '*') {
          push_segment(segments, aa, seg_start, i, strand, frame, n, min_length);
          aa = '';
          seg_start = i + 3;
        } else {
          aa += residue;
        }
      }
      push_segment(
        segments,
        aa,
        seg_start,
        seg_start + aa.length * 3,
        strand,
        frame,
        n,
        min_length,
      );
    }
  }
  return segments;
}

/** Forward-strand DNA covering residues `[at, to)` of a translation segment. */
export function segment_span(seg, at, to) {
  return seg.strand === 1
    ? { start: seg.start + at * 3, end: seg.start + to * 3 }
    : { start: seg.end - to * 3, end: seg.end - at * 3 };
}

function push_segment(out, aa, from, to, strand, frame, n, min_length) {
  if (aa.length < min_length) return;
  const { start, end } = oriented_to_forward(from, to, strand, n);
  out.push({
    aa,
    start,
    end,
    strand,
    frame,
  });
}

/**
 * Full codons inside a range, for drawing a translation under the sequence.
 * Codons are read from the start of the range on the forward strand, or from the end on the
 * reverse strand. Positions are forward-strand, 0-based half-open.
 * @param {string} seq
 * @param {number} start
 * @param {number} end
 * @param {1|-1} [strand]
 * @returns {{ start: number, end: number, aa: string }[]}
 */
export function codons_in_range(seq, start, end, strand = 1) {
  const codons = [];
  const count = Math.floor((end - start) / 3);
  for (let i = 0; i < count; i++) {
    const from = strand === 1 ? start + i * 3 : end - (i + 1) * 3;
    codons.push({
      start: from,
      end: from + 3,
      aa: aa_at(seq, from, strand),
    });
  }
  return codons.sort((a, b) => a.start - b.start);
}

/** One-letter amino acid code -> three-letter name (plus stop). */
export const AA_NAMES = {
  A: 'Ala',
  R: 'Arg',
  N: 'Asn',
  D: 'Asp',
  C: 'Cys',
  Q: 'Gln',
  E: 'Glu',
  G: 'Gly',
  H: 'His',
  I: 'Ile',
  L: 'Leu',
  K: 'Lys',
  M: 'Met',
  F: 'Phe',
  P: 'Pro',
  S: 'Ser',
  T: 'Thr',
  W: 'Trp',
  Y: 'Tyr',
  V: 'Val',
  '*': 'Stop',
  X: 'Unknown',
};

/**
 * The codon covering a base, from a list sorted by position (as `codons_in_range` returns).
 * @param {{ start: number, end: number, aa: string }[]} codons
 * @param {number} base  0-based
 * @returns {{ start: number, end: number, aa: string } | null}
 */
export function codon_at(codons, base) {
  let low = 0;
  let high = codons.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (codons[mid].end <= base) low = mid + 1;
    else if (codons[mid].start > base) high = mid - 1;
    else return codons[mid];
  }
  return null;
}

/**
 * The three bases of a codon as the ribosome reads them: reverse-complemented when the protein is
 * encoded on the bottom strand.
 * @param {string} seq
 * @param {{ start: number, end: number }} codon
 * @param {1|-1} [strand]
 */
export function codon_sequence(seq, codon, strand = 1) {
  const triplet = seq.slice(codon.start, codon.end);
  return strand === -1 ? reverse_complement(triplet) : triplet;
}

/**
 * Codons of a feature, read in the direction of transcription: joined segments are spliced,
 * a feature on the bottom strand is read from its high end, and `codon_start` sets the phase.
 * A codon cut by a segment boundary has no single place to draw, so it is skipped.
 * Positions are forward-strand, 0-based half-open; the result is sorted by position. Each codon
 * also carries its strand, its 1-based residue number `n` and the feature's name `of`.
 * @param {string} seq
 * @param {import('./model.js').Feature} feature
 * @param {{ max_length?: number }} [options]  features longer than this give no codons
 * @returns {{ start: number, end: number, aa: string, strand: 1|-1, n: number, of: string }[]}
 */
export function feature_codons(seq, feature, { max_length = 30000 } = {}) {
  const strand = feature.strand === -1 ? -1 : 1;
  const pieces = feature.wraps_origin
    ? feature.segments
    : [...feature.segments].sort((a, b) => a.start - b.start);
  const ordered = strand === -1 ? [...pieces].reverse() : pieces;
  const length = ordered.reduce((sum, s) => sum + (s.end - s.start), 0);
  if (length < 3 || length > max_length) return [];

  const phase = Math.max(0, Number(feature.qualifiers?.codon_start ?? 1) - 1);
  const step = strand;
  const codons = [];
  let seg_idx = 0;
  let pos = strand === 1 ? ordered[0].start : ordered[0].end - 1;

  const read_base = () => {
    const at = pos;
    const seg = ordered[seg_idx];
    pos += step;
    if (strand === 1) {
      if (pos >= seg.end) {
        seg_idx++;
        if (seg_idx < ordered.length) pos = ordered[seg_idx].start;
      }
    } else if (pos < seg.start) {
      seg_idx++;
      if (seg_idx < ordered.length) pos = ordered[seg_idx].end - 1;
    }
    return at;
  };

  for (let s = 0; s < phase; s++) read_base();
  for (let i = phase; i + 3 <= length; i += 3) {
    const a = read_base();
    const b = read_base();
    const c = read_base();
    if (b !== a + step || c !== b + step) continue;
    const start = Math.min(a, c);
    codons.push({
      start,
      end: start + 3,
      aa: aa_at(seq, start, strand),
      strand,
      n: (i - phase) / 3 + 1,
      of: feature.name,
    });
  }
  return codons.sort((x, y) => x.start - y.start);
}
