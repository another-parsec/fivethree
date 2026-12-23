/**
 * Everything the info panel shows about a selection: length, GC, Tm, translation and protein
 * statistics. Pure functions so they can be tested without a DOM.
 * @module core/selectionInfo
 */
import { gc_content, melting_temp, reverse_complement, slice_circular } from './dna.js';
import { wrapped_span_length } from './utils.js';
import { feature_sequence } from './model.js';
import { DnaWindow, PackedDna } from './packed.js';
import { protein_stats } from './protein.js';
import { translate } from './translate.js';

/** The six reading frames are previewed from at most this many bases of the selection. */
export const FRAME_PREVIEW_BASES = 600;

/**
 * Longest stop-free stretch in a translated protein string.
 * @param {string} protein
 * @returns {{ start: number, end: number, length: number, stops: number, met: number }}
 *   `start`/`end` are 0-based residue indices `[start, end)`; `met` is the first `'M'` inside the
 *   stretch (indexed into `protein`), or `-1` when there is none.
 */
export function longest_open(protein) {
  let start = 0;
  let end = 0;
  let run_start = 0;
  let stops = 0;
  for (let i = 0; i <= protein.length; i++) {
    if (i === protein.length || protein[i] === '*') {
      if (i < protein.length) stops++;
      if (i - run_start > end - start) {
        start = run_start;
        end = i;
      }
      run_start = i + 1;
    }
  }
  const met = end > start ? protein.indexOf('M', start) : -1;
  return {
    start,
    end,
    length: end - start,
    stops,
    met: met >= start && met < end ? met : -1,
  };
}

/**
 * All six reading frames of a selection (+1 +2 +3, then -1 -2 -3), for comparing them at a glance.
 * Only the first `FRAME_PREVIEW_BASES` bases are read, so it is cheap enough to redo on every step
 * of a drag.
 * @param {string|import('./packed.js').DnaReader} dna  the selected top-strand DNA
 * @returns {{ strand: 1|-1, frame: 0|1|2, protein: string, open: number, open_start: number, open_end: number, stops: number, stop_positions: number[], met: number, longest: boolean, truncated: boolean }[]}
 *   `open` is the longest run of residues without a stop; `longest` marks the frame(s) with the most.
 */
export function six_frames(dna) {
  const truncated = dna.length > FRAME_PREVIEW_BASES;
  const cut = (from, to) => {
    if (typeof dna === 'string') return dna.slice(from, to);
    let text = '';
    for (let i = from, n = Math.min(to, dna.length); i < n; i++) text += dna.base(i);
    return text;
  };
  const rows = [];
  for (const strand of [1, -1]) {
    // The forward frames count from the start of the selection and the reverse ones from its end,
    // so a long selection is previewed from the end each strand is read from.
    const text =
      strand === 1
        ? cut(0, FRAME_PREVIEW_BASES)
        : cut(Math.max(0, dna.length - FRAME_PREVIEW_BASES), dna.length);
    const oriented = strand === -1 ? reverse_complement(text) : text;
    for (const frame of [0, 1, 2]) {
      const protein = translate(oriented.slice(frame));
      const span = longest_open(protein);
      const stop_positions = [];
      for (let i = 0; i < protein.length; i++) if (protein[i] === '*') stop_positions.push(i);
      rows.push({
        strand,
        frame,
        protein,
        open: span.length,
        open_start: span.start,
        open_end: span.end,
        stops: span.stops,
        stop_positions,
        met: span.met,
        longest: false,
        truncated,
      });
    }
  }
  const most = Math.max(...rows.map((row) => row.open));
  for (const row of rows) row.longest = most >= 3 && row.open === most;
  return rows;
}

/** Melting temperature is only reported up to this many bases. */
export const MAX_TM_LENGTH = 80;
/** ...and only from this many bases: a melting temperature for anything shorter means nothing. */
export const MIN_TM_LENGTH = 8;

/**
 * @typedef {Object} SelectionInfo
 * @property {string} dna          selected top-strand sequence
 * @property {number} length
 * @property {number} gc           0..1
 * @property {number|null} tm      degrees Celsius; null below MIN_TM_LENGTH or above MAX_TM_LENGTH (not meaningful there)
 * @property {1|-1} strand         strand the translation was read on
 * @property {0|1|2} frame         bases skipped at the 5' end (+1, +2, +3)
 * @property {string} protein      translation (stop codons shown as '*')
 * @property {ReturnType<typeof protein_stats>|null} stats  null when fewer than one codon
 */

/** Translation (and its statistics) is only worked out up to this many bases. */
const MAX_TRANSLATE = 300_000;
/** Selections longer than this are kept packed and read lazily instead of decoded to a string. */
const LAZY_FROM = 20_000;

/** Melting temperature, or null when the sequence is too short or too long for it to mean anything. */
export const tm_for = (dna) =>
  dna.length >= MIN_TM_LENGTH && dna.length <= MAX_TM_LENGTH ? melting_temp(dna) : null;

/**
 * @param {import('./model.js').DnaRecord} record
 * @param {{ start: number, end: number }} range   wraps over the origin when end <= start
 * @param {{ feature?: import('./model.js').Feature, strand?: 1|-1, frame?: 0|1|2|null, translate?: boolean }} [options]
 *   `translate: false` skips the protein (for DNA-only features such as promoters).
 *   `frame` (0, 1 or 2) reads the selected DNA in that frame; omit it and a coding feature
 *   keeps its own translation (joined exons, its strand, its codon_start).
 * @returns {SelectionInfo}
 */
export function selection_info(
  record,
  range,
  {
    feature,
    strand = 1,
    frame = null,
    max_translate = MAX_TRANSLATE,
    translate: want_protein = true,
  } = {},
) {
  const span = wrapped_span_length(range.start, range.end, record.seq.length);
  const dna =
    record.seq instanceof PackedDna && span > LAZY_FROM
      ? new DnaWindow(record.seq, range.start, range.end)
      : slice_circular(record.seq, range.start, range.end);
  const explicit = frame === 0 || frame === 1 || frame === 2;
  // A feature is read on its own strand, joining its segments, until a frame is chosen.
  const own = Boolean(feature && feature.strand !== 0 && !explicit);
  const phase = Math.max(0, Math.min(2, Number(feature?.qualifiers?.codon_start ?? 1) - 1));
  let read_strand = strand === -1 ? -1 : 1;
  let read_frame = explicit ? frame : 0;
  if (own) {
    read_strand = feature.strand === -1 ? -1 : 1;
    read_frame = phase;
  }
  if (!want_protein || dna.length > max_translate) {
    return {
      dna,
      length: dna.length,
      gc: gc_content(dna),
      tm: tm_for(dna),
      strand: read_strand,
      frame: read_frame,
      protein: '',
      stats: null,
    };
  }
  let read;
  if (own) read = feature_sequence(record, feature).slice(phase);
  else {
    const text = typeof dna === 'string' ? dna : dna.toString();
    const oriented = read_strand === -1 ? reverse_complement(text) : text;
    read = oriented.slice(read_frame);
  }
  const protein = translate(read);
  const residues =
    own && feature?.type === 'CDS' ? protein.replace(/\*.*$/, '') : protein.replace(/\*/g, '');
  return {
    dna,
    length: dna.length,
    gc: gc_content(dna),
    tm: tm_for(dna),
    strand: read_strand,
    frame: read_frame,
    protein,
    stats: residues.length ? protein_stats(residues) : null,
  };
}
