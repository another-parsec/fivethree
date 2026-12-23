/**
 * Per-residue colors for a feature: `feature.color = (i) => ...` colors every base, and
 * `feature.codon_color = (i) => ...` every codon. The value is a function, a generator function
 * or an array; it is turned into lookup tables the views read while drawing.
 * @module core/residueColors
 */
import { feature_sequence } from './model.js';
import { translate } from './translate.js';
import { wrapped_span_length } from './utils.js';

/** Only plain CSS color text gets into a `style` attribute. */
const SAFE_COLOR = /^[#a-z0-9(),.%\s/+-]{1,80}$/i;

/** Is `value` something that supplies colors by position (rather than one color)? */
export const is_color_source = (value) =>
  typeof value === 'function' ||
  Array.isArray(value) ||
  (value !== null && value !== undefined && typeof value === 'object' && Symbol.iterator in value);

const is_generator_function = (fn) =>
  typeof fn === 'function' && Object.prototype.toString.call(fn) === '[object GeneratorFunction]';

/** `color` or `codon_color` must be a color source or null; throws a TypeError otherwise. */
export function check_color_source(value, label) {
  if (value === null || value === undefined || is_color_source(value)) return;
  throw new TypeError(`${label} is a function, a generator function, an array or null`);
}

function clean(color) {
  return typeof color === 'string' && SAFE_COLOR.test(color) ? color.trim() : undefined;
}

/** One color per residue, in reading order: `count` entries (undefined = default color). */
function produce(source, count, info_at, feature) {
  const out = new Array(count);
  if (Array.isArray(source)) {
    for (let i = 0; i < count; i++) out[i] = clean(source[i]);
  } else if (typeof source === 'function' && !is_generator_function(source)) {
    for (let i = 0; i < count; i++) out[i] = clean(source(i, info_at(i)));
  } else {
    // A generator function is called for its iterator; any other iterable is read directly.
    const iterable = is_generator_function(source) ? source({ feature, count }) : source;
    const iterator = iterable[Symbol.iterator]();
    for (let i = 0; i < count; i++) {
      const step = iterator.next();
      if (step.done) break;
      out[i] = clean(step.value);
    }
  }
  return out;
}

/** Positions (0-based) of a feature's bases in reading order, on its own strand. */
export function reading_positions(feature, length) {
  const positions = [];
  for (const { start, end } of feature.segments) {
    const span = wrapped_span_length(start, end, length);
    for (let k = 0; k < span; k++) positions.push((start + k) % length);
  }
  return feature.strand === -1 ? positions.reverse() : positions;
}

/**
 * Work out the colors of one feature.
 * @param {import('./model.js').DnaRecord} record
 * @param {import('./model.js').Feature} feature
 * @param {{ color?: unknown, codon_color?: unknown }} sources
 * @returns {{ bases: Map<number, string>, codons: Map<number, string> } | null}
 *   `bases`: 0-based position -> color (a codon's color is on its three bases); `codons`:
 *   position of a codon's middle base -> its color. `null` when nothing is colored.
 */
export function compile_residue_colors(record, feature, { color, codon_color } = {}) {
  const has_base = is_color_source(color);
  const has_codon = is_color_source(codon_color);
  if (!has_base && !has_codon) return null;
  const length = record.seq.length;
  const positions = reading_positions(feature, length);
  const dna = feature_sequence(record, feature);
  const bases = new Map();
  const codons = new Map();
  if (has_codon) {
    const count = Math.floor(positions.length / 3);
    const info = (i) => {
      const triplet = dna.slice(i * 3, i * 3 + 3);
      const where = positions.slice(i * 3, i * 3 + 3).map((p) => p + 1);
      return {
        codon: triplet,
        aa: translate(triplet),
        start: Math.min(...where),
        end: Math.max(...where),
        strand: feature.strand,
        feature,
      };
    };
    const colors = produce(codon_color, count, info, feature);
    for (let i = 0; i < count; i++) {
      if (!colors[i]) continue;
      codons.set(positions[i * 3 + 1], colors[i]);
      for (let k = 0; k < 3; k++) bases.set(positions[i * 3 + k], colors[i]);
    }
  }
  if (has_base) {
    const info = (i) => ({
      start: positions[i] + 1,
      base: dna[i],
      strand: feature.strand,
      feature,
    });
    const colors = produce(color, positions.length, info, feature);
    // A base color wins over the codon color it sits in.
    for (let i = 0; i < positions.length; i++) if (colors[i]) bases.set(positions[i], colors[i]);
  }
  return bases.size || codons.size ? { bases, codons } : null;
}

/** Put the tables of several features into one (later features win where they overlap). A viewer adds `by_feature` (id -> that feature's own table). */
export function merge_residue_colors(tables) {
  let merged = null;
  for (const table of tables) {
    if (!table) continue;
    merged ??= { bases: new Map(), codons: new Map() };
    for (const [p, c] of table.bases) merged.bases.set(p, c);
    for (const [p, c] of table.codons) merged.codons.set(p, c);
  }
  return merged;
}
