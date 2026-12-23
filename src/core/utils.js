/**
 * Small helpers shared across core and UI.
 * @module core/utils
 */
import { IUPAC } from './dna.js';

// ---- circular ranges -------------------------------------------------------------------------

/**
 * Half-open intervals covering `[start, end)` on a sequence of length `n`.
 * When `end <= start`, the range wraps over the origin (circular only).
 */
export function split_wrapped_span(start, end, n) {
  if (end > start) return [[start, end]];
  return [
    [start, n],
    [0, end],
  ];
}

/** Number of bases in a span; wraps when `end <= start`. */
export function wrapped_span_length(start, end, n) {
  return end > start ? end - start : n - start + end;
}

/** How many bases two half-open spans share. */
export function interval_overlap(a, b) {
  return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
}

/**
 * Forward-strand segments for a span measured on a sequence extended past `n`
 * (`end` may be greater than `n`).
 */
export function segments_over_end(start, end, n) {
  if (end <= n) return [{ start, end }];
  return [
    { start, end: n },
    { start: 0, end: end - n },
  ];
}

/** True when any part of a (possibly wrapped) span meets `[from, to)`. */
export function span_overlaps_window(start, end, n, from, to) {
  for (const [a, b] of split_wrapped_span(start, end, n)) {
    if (b > from && a < to) return true;
  }
  return false;
}

// ---- strand coordinates ----------------------------------------------------------------------

/** Map offsets on an oriented strand back to forward-strand `[start, end)`. */
export function oriented_to_forward(from, to, strand, length) {
  if (strand === 1) return { start: from, end: to };
  return { start: length - to, end: length - from };
}

// ---- IUPAC motif scanning --------------------------------------------------------------------

const PATTERN_MASKS = new Map();

/** Bit i set when packed code i (A=0..3) is allowed at that position. Cached per pattern. */
export function pattern_masks(pattern) {
  let masks = PATTERN_MASKS.get(pattern);
  if (masks) return masks;
  masks = new Uint8Array(pattern.length);
  for (let i = 0; i < pattern.length; i++) {
    let mask = 0;
    for (const base of IUPAC[pattern[i]] ?? '') {
      const code = base === 'A' ? 0 : base === 'C' ? 1 : base === 'G' ? 2 : 3;
      mask |= 1 << code;
    }
    masks[i] = mask;
  }
  PATTERN_MASKS.set(pattern, masks);
  return masks;
}

export const circular_option = (options) =>
  typeof options === 'boolean' ? options : Boolean(options?.circular);

// ---- text / features -------------------------------------------------------------------------

/** Keep letters and uppercase them. Digits, spaces, stops, and other characters are dropped. */
export function uppercase_letters(text) {
  return text.replace(/[^A-Za-z]/g, '').toUpperCase();
}

/** Drop whitespace and uppercase the rest. Stops and other symbols stay. */
export function uppercase_compact(text) {
  return text.replace(/\s+/g, '').toUpperCase();
}

/** "circular" -> "Circular" */
export const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

export function split_lines(text) {
  return text.split(/\r\n|\r|\n/);
}

/**
 * Arrow head on a feature segment: 1 at the 3' end on the forward strand, -1 on the reverse, else 0.
 * @param {import('./model.js').Feature} feature
 * @param {number} segment_index
 * @returns {1|-1|0}
 */
export function feature_segment_head(feature, segment_index) {
  const last = feature.segments.length - 1;
  if (feature.strand === 1 && segment_index === last) return 1;
  if (feature.strand === -1 && segment_index === 0) return -1;
  return 0;
}
