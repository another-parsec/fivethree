/**
 * Turning a public position into the segments the library stores.
 * Delegates to the canonical `to_zero_based_segments` helper in `core/coords.js`.
 * @module core/positions
 */
import { to_zero_based_segments } from './coords.js';

/**
 * Segments (0-based, half-open) from a public position. `start` and `end` are 1-based and
 * inclusive, the same numbers `select()`, ranges and events use. `end` before `start` wraps the
 * origin of a circular record. `segments` is a list of such ranges.
 */
export function pieces_from(spec, length, circular, who) {
  return to_zero_based_segments(spec, length, circular, who);
}
