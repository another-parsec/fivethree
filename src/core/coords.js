/**
 * Canonical coordinate conversions between Fivethree's two coordinate systems:
 * - **0-based half-open `[start, end)`**: used internally and by `fivethree/core` (`DnaRecord`,
 *   `Feature.start/end/segments`, `find_sites`, `find`, `detect_features`).
 * - **1-based inclusive `[start, end]`**: used by `<fivethree-view>` public methods, events,
 *   `feature.range`, layers, and sparse data tracks (`end < start` wraps a circular origin).
 * @module core/coords
 */

function assert_length(length, who) {
  if (!Number.isInteger(length) || length < 1) {
    throw new RangeError(`${who}: length must be a positive integer`);
  }
}

/**
 * Convert a 0-based half-open `{ start, end }` span to 1-based inclusive `{ start, end, length, wraps_origin }`.
 * When `end <= start` (circular origin wrap), `length` must be provided.
 * @param {{ start: number, end: number }} span
 * @param {number|{ length?: number, circular?: boolean }} [options]
 * @returns {{ start: number, end: number, length: number, wraps_origin: boolean }}
 */
export function to_one_based(span, options = {}) {
  if (!span || !Number.isInteger(span.start) || !Number.isInteger(span.end)) {
    throw new TypeError('to_one_based: span must have integer start and end (0-based half-open)');
  }
  const length = typeof options === 'number' ? options : options?.length;
  const circular = typeof options === 'number' ? true : options?.circular;
  const { start, end } = span;

  if (length !== undefined) {
    assert_length(length, 'to_one_based');
    if (start < 0 || start >= length || end < 1 || end > length) {
      throw new RangeError(
        `to_one_based: 0-based span [${start}, ${end}) is outside sequence length ${length}`,
      );
    }
  } else if (start < 0 || end < 1) {
    throw new RangeError(`to_one_based: invalid 0-based half-open span [${start}, ${end})`);
  }

  const wraps_origin = end <= start;
  if (wraps_origin) {
    if (length === undefined) {
      throw new RangeError('to_one_based: length is required for an origin-wrapping span');
    }
    if (circular === false) {
      throw new RangeError('to_one_based: an origin-wrapping span requires a circular sequence');
    }
  }

  return {
    start: start + 1,
    end,
    length: wraps_origin ? length - start + end : end - start,
    wraps_origin,
  };
}

/**
 * Convert a 1-based inclusive `{ start, end }` range to 0-based half-open `{ start, end, length, wraps_origin }`.
 * When `circular` is true and `end < start`, the range wraps the circular origin.
 * @param {{ start: number, end: number }} range
 * @param {number} length  sequence length in bp
 * @param {boolean} [circular=false]
 * @returns {{ start: number, end: number, length: number, wraps_origin: boolean }}
 */
export function to_zero_based(range, length, circular = false) {
  assert_length(length, 'to_zero_based');
  if (!range || !Number.isInteger(range.start) || !Number.isInteger(range.end)) {
    throw new TypeError('to_zero_based: range must have integer start and end (1-based inclusive)');
  }
  const { start, end } = range;
  if (start < 1 || start > length || end < 1 || end > length) {
    throw new RangeError(`to_zero_based: start and end must be within 1..${length}`);
  }
  const wraps_origin = end < start;
  if (wraps_origin && !circular) {
    throw new RangeError('to_zero_based: end < start only wraps a circular sequence');
  }
  const from = start - 1;
  return {
    start: from,
    end,
    length: wraps_origin ? length - from + end : end - from,
    wraps_origin,
  };
}

/**
 * Convert a 1-based inclusive range or `{ segments }` spec into 0-based half-open `Segment[]`.
 * Origin-wrapping ranges (`end < start` on a circular sequence) split into two segments:
 * `[{ start: start - 1, end: length }, { start: 0, end }]`.
 * @param {{ start?: number, end?: number, segments?: Array<{ start: number, end: number }> }} spec
 * @param {number} length
 * @param {boolean} [circular=false]
 * @param {string} [who='to_zero_based_segments']
 * @returns {Array<{ start: number, end: number }>}
 */
export function to_zero_based_segments(
  spec,
  length,
  circular = false,
  who = 'to_zero_based_segments',
) {
  if (spec?.first !== undefined || spec?.last !== undefined) {
    throw new TypeError(`${who}: use start and end (1-based inclusive), not first and last`);
  }
  const one = ({ start, end, first, last }) => {
    if (first !== undefined || last !== undefined) {
      throw new TypeError(`${who}: use start and end (1-based inclusive), not first and last`);
    }
    if (start === undefined || end === undefined) {
      throw new TypeError(`${who}: give start and end (1-based inclusive)`);
    }
    const ok = (n) => Number.isInteger(n) && n >= 1 && n <= length;
    if (!ok(start) || !ok(end)) {
      throw new RangeError(`${who}: start and end are 1-based integers within 1..${length}`);
    }
    const from = start - 1;
    if (end < start) {
      if (!circular) {
        throw new RangeError(
          `${who}: a range that ends before it starts only wraps a circular record`,
        );
      }
      return [
        { start: from, end: length },
        { start: 0, end },
      ];
    }
    return [{ start: from, end }];
  };
  const { segments } = spec ?? {};
  if (Array.isArray(segments) && segments.length) return segments.flatMap(one);
  return one(spec ?? {});
}

/**
 * Convert an array of 0-based half-open `Segment[]` (e.g. `feature.segments`) into a 1-based
 * inclusive `{ start, end, length, wraps_origin, segments }` range object.
 * Handles split/spliced features and circular origin wrapping.
 * @param {Array<{ start: number, end: number }>} segments
 * @param {boolean} [circular=false]
 * @returns {{ start: number, end: number, length: number, wraps_origin: boolean, segments: Array<{ start: number, end: number }> }}
 */
export function to_one_based_segments(segments, circular = false) {
  if (!Array.isArray(segments) || !segments.length) {
    throw new TypeError('to_one_based_segments: segments must be a non-empty array');
  }
  const wraps_origin = Boolean(
    circular && segments.some((s, i) => i > 0 && s.start < segments[i - 1].start),
  );
  const starts = segments.map((s) => s.start);
  const ends = segments.map((s) => s.end);
  const start = (wraps_origin ? segments[0].start : Math.min(...starts)) + 1;
  const end = wraps_origin ? segments[segments.length - 1].end : Math.max(...ends);
  const length = segments.reduce((sum, s) => sum + (s.end - s.start), 0);
  return {
    start,
    end,
    length,
    wraps_origin,
    segments: segments.map((s) => ({ start: s.start + 1, end: s.end })),
  };
}
