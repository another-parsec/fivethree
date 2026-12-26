/**
 * The amino acids under a record's protein-coding features, worked out only for the part of the
 * sequence being drawn. A genome has far too many codons to hold at once, so each feature's codons
 * are made when a view asks for the window they fall in (and kept for a while).
 * @module core/codonIndex
 */
import { is_protein_feature } from './featureFilter.js';
import { codon_at, feature_codons } from './translate.js';
import { lower_bound } from './featureIndex.js';

/** @typedef {{ start: number, end: number, aa: string, strand: number, n: number, of: string }} Codon */

/** Longest feature (in bases) that gets amino acids drawn; the same limit as `feature_codons`. */
const MAX_FEATURE_LENGTH = 30000;
/** How many features' codons are kept once made. */
const KEEP_FEATURES = 400;

/** A feature whose amino acids are drawn above its own bar. */
export function draws_translation(feature) {
  if (!feature || !is_protein_feature(feature)) return false;
  let length = 0;
  for (const seg of feature.segments) length += seg.end - seg.start;
  return length >= 3 && length <= MAX_FEATURE_LENGTH;
}

const extent = (feature) => {
  let start = Infinity;
  let end = -Infinity;
  let length = 0;
  for (const seg of feature.segments) {
    if (seg.start < start) start = seg.start;
    if (seg.end > end) end = seg.end;
    length += seg.end - seg.start;
  }
  return { start, end, length };
};

const codon_phase = (feature) =>
  Math.max(0, Math.min(2, Number(feature.qualifiers?.codon_start ?? 1) - 1));

/**
 * Does `outer` contain every segment of `inner` as a contiguous slice of `outer`'s reading
 * sequence, on the same strand and in the exact same reading frame?
 */
function contains_in_frame(outer, inner) {
  if (outer.strand !== inner.strand) return false;
  if (outer.start > inner.start || outer.end < inner.end) return false;
  const o_segs = outer.feature.segments;
  const i_segs = inner.feature.segments;
  if (o_segs.length === 1 && i_segs.length === 1) {
    const offset =
      outer.strand === -1 ? o_segs[0].end - i_segs[0].end : i_segs[0].start - o_segs[0].start;
    return (offset + inner.phase - outer.phase) % 3 === 0;
  }
  // Multi-segment (spliced or origin-wrapping): `inner`'s segments must match a contiguous run
  // inside `outer`'s segments so no bases are skipped or inserted between them.
  const first = o_segs.findIndex((s) => s.start <= i_segs[0].start && i_segs[0].end <= s.end);
  if (first < 0 || first + i_segs.length > o_segs.length) return false;
  for (let k = 0; k < i_segs.length; k++) {
    const os = o_segs[first + k];
    const is = i_segs[k];
    if (os.start > is.start || os.end < is.end) return false;
    if (k > 0 && is.start !== os.start) return false;
    if (k < i_segs.length - 1 && is.end !== os.end) return false;
  }
  let offset = 0;
  if (outer.strand === -1) {
    const last = first + i_segs.length - 1;
    for (let k = o_segs.length - 1; k > last; k--) offset += o_segs[k].end - o_segs[k].start;
    offset += o_segs[last].end - i_segs[i_segs.length - 1].end;
  } else {
    for (let k = 0; k < first; k++) offset += o_segs[k].end - o_segs[k].start;
    offset += i_segs[0].start - o_segs[first].start;
  }
  return (offset + inner.phase - outer.phase) % 3 === 0;
}

/**
 * Which feature owns the drawn translation for each translatable feature. A feature contained
 * within a longer (or higher-ranked) feature on the same strand and in the same reading frame
 * shares that enclosing feature's translation instead of drawing an identical second copy.
 * @param {import('./model.js').Feature[]} features
 * @returns {Map<string, string>}  feature id -> owning feature id
 */
export function translation_owners(features = []) {
  const candidates = [];
  for (let index = 0; index < features.length; index++) {
    const feature = features[index];
    if (!draws_translation(feature)) continue;
    const { start, end, length } = extent(feature);
    candidates.push({
      feature,
      start,
      end,
      length,
      strand: feature.strand === -1 ? -1 : 1,
      phase: codon_phase(feature),
      cds: feature.type === 'CDS' ? 1 : 0,
      orf: feature.category === 'orf' ? 1 : 0,
      index,
    });
  }
  candidates.sort(
    (a, b) =>
      a.start - b.start ||
      b.end - a.end ||
      b.length - a.length ||
      b.cds - a.cds ||
      a.orf - b.orf ||
      a.index - b.index,
  );
  const owners = new Map();
  const active = [];
  for (const item of candidates) {
    for (let i = active.length - 1; i >= 0; i--) {
      if (active[i].end <= item.start) active.splice(i, 1);
    }
    let owner = null;
    for (const candidate of active) {
      if (contains_in_frame(candidate, item)) {
        owner = candidate;
        break;
      }
    }
    if (owner) {
      owners.set(item.feature.id, owner.feature.id);
    } else {
      owners.set(item.feature.id, item.feature.id);
      active.push(item);
    }
  }
  return owners;
}

export class CodonIndex {
  /**
   * @param {import('./model.js').DnaRecord|null} record
   * @param {import('./model.js').Feature[]} features
   */
  constructor(record, features = []) {
    this.record = record;
    /** Protein features that draw their own translation, by start. */
    this.items = [];
    this.max_span = 0;
    this.kept = new Map();
    this.by_id = new Map();
    this.owners = new Map();
    if (!record) return;
    this.owners = translation_owners(features);
    for (const feature of features) {
      if (this.owners.get(feature.id) !== feature.id) continue;
      const { start, end } = extent(feature);
      this.items.push({ feature, start, end });
      this.by_id.set(feature.id, this.items.at(-1));
      this.max_span = Math.max(this.max_span, end - start);
    }
    this.items.sort((a, b) => a.start - b.start);
  }

  /** How many features carry amino acids; 0 means there is nothing to draw. */
  get length() {
    return this.items.length;
  }

  /** Whether `id` draws its own translation band (as opposed to sharing an enclosing feature's). */
  has(id) {
    return this.by_id.has(id);
  }

  /** The feature id that draws the translation covering `id`, or null if `id` is not translated. */
  owner_of(id) {
    return this.owners.get(id) ?? null;
  }

  /** The codons of one feature, by its id. Empty when that feature is not translated. */
  codons_for(id) {
    const item = this.by_id.get(id);
    return item ? this.codons_of(item) : [];
  }

  /** The codons of one feature, kept for the next time a view asks. */
  codons_of(item) {
    let codons = this.kept.get(item);
    if (codons) {
      this.kept.delete(item); // most recently used goes last
    } else {
      codons = feature_codons(this.record.seq, item.feature, { max_length: MAX_FEATURE_LENGTH });
      if (this.kept.size >= KEEP_FEATURES) this.kept.delete(this.kept.keys().next().value);
    }
    this.kept.set(item, codons);
    return codons;
  }

  /**
   * Codons overlapping [from, to), by start. Where two features overlap, the one that starts first
   * wins, as it does in a whole-record translation.
   * @returns {Codon[]}
   */
  in_range(from, to) {
    if (!this.items.length || to <= from) return [];
    const found = [];
    const lo = lower_bound(this.items, from - this.max_span, (item) => item.start);
    for (let i = lo; i < this.items.length && this.items[i].start < to; i++) {
      const item = this.items[i];
      if (item.end <= from) continue;
      for (const codon of this.codons_of(item)) {
        if (codon.end > from && codon.start < to) found.push(codon);
      }
    }
    found.sort((a, b) => a.start - b.start);
    const merged = [];
    let last_end = -1;
    for (const codon of found) {
      if (codon.start < last_end) continue;
      merged.push(codon);
      last_end = codon.end;
    }
    return merged;
  }

  /** The codon covering a base, or null. */
  at(base) {
    return codon_at(this.in_range(base, base + 1), base);
  }

  /**
   * Which rows of `per_line` bases hold amino acids, without translating anything.
   * @param {number} per_line
   * @returns {Set<number>}
   */
  rows(per_line) {
    const rows = new Set();
    for (const { feature } of this.items) {
      for (const seg of feature.segments) {
        if (seg.end - seg.start < 3) continue;
        const last = Math.floor((seg.end - 1) / per_line);
        for (let r = Math.floor(seg.start / per_line); r <= last; r++) rows.add(r);
      }
    }
    return rows;
  }
}
