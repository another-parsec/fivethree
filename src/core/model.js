/**
 * Normalized data model shared by every parser, writer and view.
 * @module core/model
 *
 * Coordinates are 0-based, half-open ([start, end)) everywhere inside the library.
 * Parsers convert from (and writers back to) 1-based inclusive file coordinates.
 *
 * @typedef {{ start: number, end: number }} Segment
 *
 * @typedef {Object} Feature
 * @property {string} id            unique within a record
 * @property {string} type          GenBank-style key: CDS, promoter, rep_origin, primer_bind, ...
 * @property {string} name          display label
 * @property {Segment[]} segments   forward-strand pieces (a wrapping feature has several)
 * @property {number} start         smallest segment start
 * @property {number} end           largest segment end
 * @property {boolean} wraps_origin        true when the feature crosses the origin of a circular record
 * @property {1|-1|0} strand
 * @property {string} [color]       explicit color (e.g. from SnapGene)
 * @property {Object<string,string>} qualifiers
 * @property {'file'|'auto'} source
 * @property {string} [category]    resistance | fluorescent | origin | promoter | ...
 * @property {number} [identity]    0..1, for auto-annotated features
 * @property {boolean} [partial]    auto-annotated hit covering only part of the reference
 *
 * @typedef {Object} DnaRecord
 * @property {string} name
 * @property {string} definition
 * @property {import('./packed.js').PackedDna} seq  uppercase IUPAC DNA, 2 bits per base
 * @property {'linear'|'circular'} topology
 * @property {Feature[]} features  annotations from the file (no auto-annotation, no `visible`)
 *
 * @typedef {{ records: DnaRecord[], warnings: string[] }} ParseResult
 */

import { infer_category } from './category.js';
import { reverse_complement, slice_circular } from './dna.js';
import { pack_dna } from './packed.js';

/** Raised when an input cannot be turned into any usable record. */
export class ParseError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'ParseError';
  }
}
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** A feature id: nine characters from a-z and 0-9, e.g. `k3x9a0qzt`. */
export const FEATURE_ID = /^[a-z0-9]{9}$/;

/**
 * A new random feature id (9 characters of a-z0-9: 36^9 is about 10^14, so two never meet in practice).
 * Unlike a counter it stays unique across files, workers and records, and an id never gets reused.
 */
export function new_feature_id() {
  const bytes = new Uint8Array(9);
  const random = globalThis.crypto?.getRandomValues?.bind(globalThis.crypto);
  let id = '';
  for (let i = 0; i < 9; i++) {
    let byte;
    // 252 = 7 * 36: rejecting the rest keeps every character equally likely.
    do {
      if (random) random(bytes.subarray(i, i + 1));
      else bytes[i] = Math.floor(Math.random() * 256);
      byte = bytes[i];
    } while (byte >= 252);
    id += ID_CHARS[byte % 36];
  }
  return id;
}
const HTML_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/**
 * Plain text for annotation text that arrives as HTML (SnapGene stores notes as
 * `<html><body>...</body></html>`): tags are removed, entities decoded and spacing tidied.
 * Text without markup is returned as it is.
 * @param {unknown} text
 */
export function strip_markup(text) {
  if (typeof text !== 'string' || !/<\/?[a-z!]/i.test(text)) return text;
  return text
    .replace(/<(head|style|script)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(?:br|\/p|\/div|\/li|\/h\d)\b[^>]*>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body) => {
      if (body[0] !== '#') return HTML_ENTITIES[body.toLowerCase()] ?? match;
      const code =
        body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : Number(body.slice(1));
      return String.fromCodePoint(code);
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every value of a qualifier map as plain text. */
const clean_qualifiers = (qualifiers) =>
  Object.fromEntries(Object.entries(qualifiers).map(([key, value]) => [key, strip_markup(value)]));

/**
 * Build a Feature, deriving start/end/wraps_origin from its segments.
 * @param {Object} init
 * @param {string} init.type
 * @param {Segment[]} init.segments
 * @param {string} [init.name]
 * @param {1|-1|0} [init.strand]
 * @param {Object<string,string>} [init.qualifiers]
 * @param {string} [init.color]
 * @param {'file'|'auto'} [init.source]
 * @param {boolean} [init.circular]  used to decide whether a split location wraps the origin
 * @returns {Feature}
 */
export function create_feature({
  type,
  segments,
  name,
  strand = 1,
  qualifiers: raw_qualifiers = {},
  color,
  source = 'file',
  circular = false,
  ...extra
}) {
  const qualifiers = clean_qualifiers(raw_qualifiers);
  const starts = segments.map((s) => s.start);
  const ends = segments.map((s) => s.end);
  const wraps_origin =
    circular && segments.some((s, i) => i > 0 && s.start < segments[i - 1].start);
  const label = strip_markup(name) || feature_name(type, qualifiers);
  // A feature from a file has no category yet: infer it, so e.g. every resistance gene matches.
  const category =
    extra.category ??
    infer_category({
      type,
      name: label,
      qualifiers,
    });
  return {
    id: new_feature_id(),
    type,
    name: label,
    segments,
    start: wraps_origin ? segments[0].start : Math.min(...starts),
    end: wraps_origin ? segments[segments.length - 1].end : Math.max(...ends),
    wraps_origin,
    strand,
    color,
    qualifiers,
    source,
    ...extra,
    ...(category && {
      category,
    }),
  };
}

/** Pick the most descriptive qualifier as a feature's display name. */
function feature_name(type, qualifiers) {
  const keys = ['label', 'gene', 'product', 'standard_name', 'name', 'locus_tag', 'note'];
  for (const key of keys) {
    const value = qualifiers[key];
    if (value) return value.length > 40 ? `${value.slice(0, 37)}...` : value;
  }
  return type;
}

/**
 * Build a DnaRecord with defaults filled in.
 * @param {Partial<DnaRecord>} init
 * @returns {DnaRecord}
 */
export function create_record({
  name = 'Untitled',
  definition = '',
  seq,
  topology,
  features = [],
}) {
  return {
    name: strip_markup(name),
    definition: strip_markup(definition),
    seq: typeof seq === 'string' || seq?.bytes instanceof Uint8Array ? pack_dna(seq) : seq,
    topology: topology === 'circular' ? 'circular' : 'linear',
    features,
  };
}

/** Total length covered by a feature's segments. */
export function feature_length(feature) {
  return feature.segments.reduce((sum, s) => sum + (s.end - s.start), 0);
}

/**
 * The DNA sequence of a feature as read on its own strand (segments joined in order).
 * @param {DnaRecord} record
 * @param {Feature} feature
 * @returns {string}
 */
export function feature_sequence(record, feature) {
  const forward = feature.segments.map((s) => slice_circular(record.seq, s.start, s.end)).join('');
  return feature.strand === -1 ? reverse_complement(forward) : forward;
}

/**
 * Normalize a raw span so that start/end are within [0, length] and ordered.
 * Returns null when the span is unusable.
 */
export function clamp_span(start, end, length) {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const s = Math.max(0, Math.min(start, length));
  const e = Math.max(0, Math.min(end, length));
  return e > s
    ? {
        start: s,
        end: e,
      }
    : null;
}
