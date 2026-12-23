/**
 * Primers: what counts as one, its melting temperature and where its 3' end is. A primer is drawn
 * differently from other features (a thin line with a tick at its 3' end), so every view asks here.
 * @module core/primer
 */
import { feature_sequence } from './model.js';
import { tm_for } from './selectionInfo.js';

/** @param {import('./model.js').Feature} feature */
export const is_primer = (feature) =>
  feature.category === 'primer' || feature.type === 'primer_bind' || feature.type === 'primer';

/**
 * Primers that read along the top strand are drawn above the sequence, all the others below it.
 * @param {import('./model.js').Feature} feature
 */
export const is_top_primer = (feature) => is_primer(feature) && feature.strand !== -1;

/**
 * Which track a feature is drawn on: primers get their own, above the sequence for those that read
 * along the top strand and below it for the others; every other feature shares the feature lanes.
 * @param {import('./model.js').Feature} feature
 * @returns {'above'|'below'|'features'}
 */
export const track_of = (feature) =>
  is_top_primer(feature) ? 'above' : is_primer(feature) ? 'below' : 'features';
const tms = new WeakMap();

/**
 * Melting temperature (degrees Celsius) of the primer's own sequence, or null when it is too
 * short or too long for the estimate to mean anything. Cached per feature.
 * @param {import('./model.js').DnaRecord} record
 * @param {import('./model.js').Feature} feature
 * @returns {number|null}
 */
export function primer_tm(record, feature) {
  if (!tms.has(feature)) {
    tms.set(feature, tm_for(feature_sequence(record, feature)));
  }
  return tms.get(feature);
}

/**
 * The boundary where the primer ends (its 3' end, the end that gets extended): the right end of a
 * forward primer and the left end of a reverse one. The vertical tick of a primer is drawn here.
 * @param {import('./model.js').Feature} feature
 * @returns {{ base: number, segment: number }}  0-based boundary and the index of its segment
 */
export function three_prime_end(feature) {
  const last = feature.segments.length - 1;
  return feature.strand === -1
    ? {
        base: feature.segments[0].start,
        segment: 0,
      }
    : {
        base: feature.segments[last].end,
        segment: last,
      };
}
