/**
 * Turning a public position into the segments the library stores.
 * @module core/positions
 */

/**
 * Segments (0-based, half-open) from a public position. `start` and `end` are 1-based and
 * inclusive, the same numbers `select()`, ranges and events use. `end` before `start` wraps the
 * origin of a circular record. `segments` is a list of such ranges.
 */
export function pieces_from(spec, length, circular, who) {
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
  const { segments } = spec;
  if (Array.isArray(segments) && segments.length) return segments.flatMap(one);
  return one(spec);
}
