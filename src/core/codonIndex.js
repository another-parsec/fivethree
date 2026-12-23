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

/** A feature whose amino acids are drawn above its own bar. ORFs stay off the map. */
export function draws_translation(feature) {
  if (!feature || feature.category === 'orf' || !is_protein_feature(feature)) return false;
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

export class CodonIndex {
  /**
   * @param {import('./model.js').DnaRecord|null} record
   * @param {import('./model.js').Feature[]} features
   */
  constructor(record, features = []) {
    this.record = record;
    /** Protein features that can be translated, by start. */
    this.items = [];
    this.max_span = 0;
    this.kept = new Map();
    this.by_id = new Map();
    if (!record) return;
    for (const feature of features) {
      if (!draws_translation(feature)) continue;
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
