import { feature_length } from './model.js';
import { interval_overlap } from './utils.js';

/**
 * Duplicate features. The same thing can be annotated several times: a GenBank `gene` over its
 * `CDS`, a file's `misc_feature` over a promoter that auto-annotation finds again, an ORF over a
 * gene the file already names. Drawing each copy is noise, so one rule collapses them all.
 *
 * Two features are duplicates when they lie on the same strand and either
 *  - cover essentially the same bases (whatever their type or name), or
 *  - share a name and one lies almost entirely inside the other.
 *
 * ORFs are never duplicates of each other: overlapping ORFs in different frames are all real.
 * @module core/dedupe
 */

/** Share of the longer feature the two must have in common to count as the same span. */
const SAME_SPAN = 0.9;
/** Share of the shorter feature inside the other for two same-named features to be one. */
const SAME_NAME_INSIDE = 0.8;

/** Which copy survives: what the file says beats what was detected, which beats raw ORFs. */
const SOURCE_RANK = {
  file: 0,
  auto: 1,
  orf: 2,
};
/** Among copies from one source, the more specific annotation survives. */
const TYPE_RANK = {
  gene: 1,
  m_rna: 1,
  regulatory: 2,
  misc_feature: 3,
};
const rank = (f) => [SOURCE_RANK[f.source] ?? 1, TYPE_RANK[f.type] ?? 0];
const length_of = feature_length;
const normalize = (name) =>
  String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Bases two features share. */
function shared_bases(a, b) {
  let shared = 0;
  for (const x of a.segments) {
    for (const y of b.segments) {
      shared += interval_overlap(x, y);
    }
  }
  return shared;
}

/**
 * Are these two features the same thing annotated twice?
 * @param {import('./model.js').Feature} a
 * @param {import('./model.js').Feature} b
 */
export function is_duplicate(a, b) {
  if (a.strand !== b.strand) return false;
  if (a.category === 'orf' && b.category === 'orf') return false;
  if (!a.wraps_origin && !b.wraps_origin && (a.end <= b.start || b.end <= a.start)) return false;
  const shared = shared_bases(a, b);
  if (!shared) return false;
  const [la, lb] = [length_of(a), length_of(b)];
  if (shared / Math.max(la, lb) >= SAME_SPAN) return true;
  const named = normalize(a.name) !== '' && normalize(a.name) === normalize(b.name);
  return named && shared / Math.min(la, lb) >= SAME_NAME_INSIDE;
}

/** Features longer than this many bins are checked against every candidate instead of binned. */
const BIN_SIZE = 2048;
const MAX_BINS = 64;

/**
 * The features kept so far, binned by position and strand, so a candidate is compared only with
 * the few that share its bases (a plain scan makes deduplication quadratic: seconds for the tens of
 * thousands of features of a bacterial genome).
 */
class KeptIndex {
  constructor() {
    /** @type {Map<number, Map<number, object[]>>} strand -> bin -> features */
    this.bins = new Map();
    /** @type {Map<number, object[]>} strand -> long features */
    this.long = new Map();
  }

  /** Bin range of each segment of a feature, or null if it spans too many bins to bin. */
  static spans(feature) {
    const spans = [];
    let total = 0;
    for (const seg of feature.segments ?? [feature]) {
      const first = Math.floor(seg.start / BIN_SIZE);
      const last = Math.floor(Math.max(seg.start, seg.end - 1) / BIN_SIZE);
      total += last - first + 1;
      spans.push([first, last]);
    }
    return total > MAX_BINS ? null : spans;
  }

  add(entry) {
    const feature = entry.feature;
    const spans = KeptIndex.spans(feature);
    const strand = feature.strand;
    if (!spans) {
      if (!this.long.has(strand)) this.long.set(strand, []);
      this.long.get(strand).push(entry);
      return;
    }
    if (!this.bins.has(strand)) this.bins.set(strand, new Map());
    const bins = this.bins.get(strand);
    for (const [first, last] of spans) {
      for (let b = first; b <= last; b++) {
        const list = bins.get(b);
        if (list) list.push(entry);
        else bins.set(b, [entry]);
      }
    }
  }

  find_duplicate(feature) {
    const strand = feature.strand;
    const long = this.long.get(strand);
    if (long) {
      for (const other of long) {
        if (is_duplicate(feature, other.feature)) return other;
      }
    }
    const bins = this.bins.get(strand);
    if (!bins) return null;
    const spans = KeptIndex.spans(feature);
    if (!spans) {
      // A long candidate: look at every kept feature on this strand.
      const seen = new Set();
      for (const list of bins.values()) {
        for (const other of list) {
          if (seen.has(other)) continue;
          seen.add(other);
          if (is_duplicate(feature, other.feature)) return other;
        }
      }
      return null;
    }
    const seen = new Set();
    for (const [first, last] of spans) {
      for (let b = first; b <= last; b++) {
        const list = bins.get(b);
        if (!list) continue;
        for (const other of list) {
          if (seen.has(other)) continue;
          seen.add(other);
          if (is_duplicate(feature, other.feature)) return other;
        }
      }
    }
    return null;
  }
}

/**
 * Remove duplicates, keeping the preferred copy of each (see `SOURCE_RANK`, `TYPE_RANK`) and the
 * original order of what remains.
 * @template {import('./model.js').Feature} F
 * @param {F[]} features
 * @returns {F[]}
 */
export function dedupe_features(features) {
  const preferred = features
    .map((feature, index) => ({
      feature,
      index,
      rank: rank(feature),
    }))
    .sort((x, y) => x.rank[0] - y.rank[0] || x.rank[1] - y.rank[1] || x.index - y.index);
  const kept = [];
  const kept_index = new KeptIndex();
  for (const candidate of preferred) {
    const match = kept_index.find_duplicate(candidate.feature);
    if (!match) {
      kept.push(candidate);
      kept_index.add(candidate);
    } else if (
      !match.feature.category &&
      candidate.feature.category &&
      candidate.feature.source !== 'orf'
    ) {
      // Keep the file's name and qualifiers, but don't throw away a category the detector recognized.
      match.feature = { ...match.feature, category: candidate.feature.category };
    }
  }
  return kept.sort((x, y) => x.index - y.index).map((entry) => entry.feature);
}

/**
 * Canonical content key for exact-duplicate checks (ignoring `id` and `source`).
 * @param {import('./model.js').Feature} feature
 * @returns {string}
 */
export function feature_content_key(feature) {
  const segments = (feature.segments ?? []).map((s) => `${s.start}:${s.end}`).join(',');
  const qualifiers = Object.entries(feature.qualifiers ?? {})
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => [k, String(v)]);
  return JSON.stringify([
    feature.type ?? '',
    feature.strand ?? 1,
    segments,
    feature.name ?? '',
    feature.category ?? '',
    feature.color ?? '',
    qualifiers,
  ]);
}

/**
 * The candidates that are not already covered by `known` (and not repeated among themselves).
 * @template {import('./model.js').Feature} F
 * @param {import('./model.js').Feature[]} known
 * @param {F[]} candidates
 * @returns {F[]}
 */
export function without_duplicates(known, candidates) {
  const fresh = new Set(candidates);
  return dedupe_features([...known, ...candidates]).filter((f) => fresh.has(f));
}
