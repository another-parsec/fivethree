/**
 * Lazy accessors on a feature: `feature.length`, `feature.range` (1-based inclusive `start` / `end`) and
 * sequence access: `feature.sequence` (its DNA, read on its own strand) and
 * `feature.sequences`, a list of `{ type: 'dna' | 'protein', name, sequence, length }`. Nothing is
 * computed (or stored) until it is read, so a record with thousands of features pays nothing.
 * @module core/featureSequences
 */
import { gc_content, reverse_complement } from './dna.js';
import { is_protein_feature } from './featureFilter.js';
import { feature_length, feature_sequence } from './model.js';
import { is_primer, primer_tm, three_prime_end } from './primer.js';
import { protein_stats } from './protein.js';
import { translate } from './translate.js';

const KEYS = ['sequence', 'sequences', 'range', 'meta'];
/** Fields a feature handed out by the viewer can be edited through (`feature.name = 'x'`). */
export const EDITABLE = ['name', 'type', 'color', 'codon_color', 'strand', 'qualifiers'];
const COPIED = [...KEYS, ...EDITABLE, 'visible'];

/**
 * Facts worked out from a feature's sequence. Always: `kind` ('primer' | 'protein' | 'dna'),
 * `length` (bases) and `gc` (fraction 0..1). Primers add `tm` (degrees Celsius, nearest-neighbor;
 * `null` when the primer is too short or too long for it to mean anything), `gc_clamp` (G or C
 * among the last five bases at the 3' end) and `three_prime` (1-based base of the 3' end).
 * Coding features add `aa_length`, `weight` (Da), `p_i`, `extinction` and `gravy`.
 * @param {import('./model.js').DnaRecord} record
 * @param {import('./model.js').Feature} feature
 */
export function meta_of(record, feature) {
  const dna = feature_sequence(record, feature);
  const primer = is_primer(feature);
  const coding = !primer && is_protein_feature(feature);
  const meta = {
    kind: primer ? 'primer' : coding ? 'protein' : 'dna',
    length: dna.length,
    gc: gc_content(dna),
  };
  if (primer) {
    const { base } = three_prime_end(feature);
    meta.tm = primer_tm(record, feature);
    meta.gc_clamp = dna.slice(-5).replace(/[^GC]/gi, '').length;
    meta.three_prime = feature.strand === -1 ? base + 1 : base;
  }
  if (coding) {
    const protein = sequences_of(record, feature).protein;
    const stats = protein_stats(protein ?? '');
    Object.assign(meta, {
      aa_length: stats.length,
      weight: stats.weight,
      p_i: stats.p_i,
      extinction: stats.extinction,
      gravy: stats.gravy,
    });
  }
  return meta;
}

/**
 * Where a feature sits in the public coordinates: `start` and `end` are 1-based and inclusive
 * (like GenBank and `select()`). The feature's own `start` / `end` / `segments` stay 0-based
 * and half-open, which is what the views and `get_record()` store.
 * @param {import('./model.js').Feature} feature
 */
export function range_of(feature) {
  const span = (s) => ({ start: s.start + 1, end: s.end });
  return {
    start: feature.start + 1,
    end: feature.end,
    length: feature_length(feature),
    wraps_origin: feature.wraps_origin,
    segments: feature.segments.map(span),
  };
}

/**
 * Build the list of sequences for a feature.
 * @param {import('./model.js').DnaRecord} record
 * @param {import('./model.js').Feature} feature
 */
export function sequences_of(record, feature) {
  const dna = feature_sequence(record, feature);
  const entry = (type, name, sequence) => ({ type, name, sequence, length: sequence.length });
  const list = [
    entry('dna', 'dna', dna),
    entry('dna', 'reverse_complement', reverse_complement(dna)),
  ];
  if (is_protein_feature(feature)) {
    const given = feature.qualifiers?.translation?.replace(/\s+/g, '');
    list.push(entry('protein', 'protein', given || translate(dna).replace(/\*$/, '')));
  }
  // Named shortcuts: feature.sequences.protein, .dna, .reverse_complement (undefined when absent).
  for (const item of list) {
    Object.defineProperty(list, item.name, { value: item.sequence, enumerable: false });
  }
  return list;
}

/**
 * Add lazy, non-enumerable `range`, `meta`, `sequence` and `sequences` to features (once), and,
 * when `edit(id, patch)` is given, make `name`, `type`, `color`, `strand`,
 * `qualifiers` and `visible` assignable (plus `codon_color`): each assignment goes through `edit`,
 * which updates the viewer. Sequence fields stay out of `JSON.stringify`; `visible` is enumerable.
 * @param {import('./model.js').DnaRecord} record
 * @param {import('./model.js').Feature[]} features
 * @param {{ edit: (id: string, patch: object) => void, visible: (id: string) => boolean, show: (id: string, show: boolean) => void }|null} [hooks]
 */
export function attach_sequences(record, features, hooks = null) {
  const edit = hooks?.edit;
  if (!record) return features;
  for (const feature of features) {
    if (Object.hasOwn(feature, 'range')) continue;
    let cached;
    let where;
    let facts;
    const list = () => (cached ??= sequences_of(record, feature));
    if (edit) {
      for (const key of EDITABLE) {
        let value = feature[key];
        // A function or array assigned to `color` / `codon_color` (colors per residue) is kept by the
        // viewer, not on the feature: the drawing and the writers read `color` as plain CSS text.
        const residue = key === 'color' || key === 'codon_color';
        Object.defineProperty(feature, key, {
          get: () => value,
          set: (next) => {
            edit(feature.id, { [key]: next }); // throws on a bad value: nothing changes then
            value = residue && typeof next !== 'string' ? undefined : next;
            cached = where = facts = undefined;
          },
          enumerable: key !== 'codon_color',
          configurable: true,
        });
      }
      // `visible`: is it drawn? Assigning hides or shows just this feature.
      Object.defineProperty(feature, 'visible', {
        get: () => hooks.visible(feature.id),
        set: (show) => {
          hooks.show(feature.id, Boolean(show));
        },
        enumerable: true,
        configurable: true,
      });
    }
    Object.defineProperties(feature, {
      meta: {
        get: () => (facts ??= meta_of(record, feature)),
        enumerable: false,
        configurable: true,
      },
      range: { get: () => (where ??= range_of(feature)), enumerable: false, configurable: true },
      length: { get: () => feature_length(feature), enumerable: false, configurable: true },
      sequences: { get: list, enumerable: false, configurable: true },
      sequence: { get: () => list()[0].sequence, enumerable: false, configurable: true },
    });
  }
  return features;
}

/** Copy the lazy accessors of `from` onto the plain object `to` (used for event payloads). */
export function copy_sequences(from, to) {
  for (const key of COPIED) {
    const descriptor = Object.getOwnPropertyDescriptor(from, key);
    if (descriptor) Object.defineProperty(to, key, descriptor);
  }
  return to;
}
