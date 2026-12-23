/**
 * Finding features on the sequence: `get_features({ type: 'CDS', visible: true })`.
 * Every key is optional and they all have to match. `visible` is whether it is drawn.
 * @module core/featureQuery
 */
import { pieces_from } from './positions.js';

export const QUERY_KEYS = [
  'id',
  'type',
  'name',
  'category',
  'strand',
  'source',
  'text',
  'overlaps',
  'within',
  'visible',
];

const lower = (value) => String(value ?? '').toLowerCase();

/** A string matches case-insensitively and whole; a RegExp is tested; an array is "any of". */
function matcher(value, label) {
  if (value instanceof RegExp) return (actual) => value.test(String(actual ?? ''));
  if (Array.isArray(value)) {
    const each = value.map((v) => matcher(v, label));
    return (actual) => each.some((test) => test(actual));
  }
  if (typeof value === 'string') {
    const wanted = value.toLowerCase();
    return (actual) => lower(actual) === wanted;
  }
  throw new TypeError(`get_features: ${label} is a string, a RegExp or a list of them`);
}

/**
 * @param {import('./model.js').Feature[]} features
 * @param {object} [query]
 * @param {{ length: number, circular: boolean, visible_ids?: Set<string> }} context
 * @returns {import('./model.js').Feature[]}  in position order
 */
export function match_features(features, query = {}, { length, circular, visible_ids }) {
  const unknown = Object.keys(query ?? {}).filter((key) => !QUERY_KEYS.includes(key));
  if (unknown.length) {
    throw new TypeError(
      `get_features: unknown filter ${unknown.map((k) => `"${k}"`).join(', ')} (known: ${QUERY_KEYS.join(', ')})`,
    );
  }
  const tests = [];
  const { id, type, name, category, strand, source, text, overlaps, within, visible } = query ?? {};
  if (id !== undefined) {
    const ids = new Set([id].flat());
    tests.push((f) => ids.has(f.id));
  }
  if (type !== undefined) {
    const is = matcher(type, 'type');
    tests.push((f) => is(f.type));
  }
  if (name !== undefined) {
    const is = matcher(name, 'name');
    tests.push((f) => is(f.name));
  }
  if (category !== undefined) {
    const is = matcher(category, 'category');
    tests.push((f) => is(f.category));
  }
  if (strand !== undefined) {
    const strands = [strand].flat();
    if (!strands.every((s) => [1, -1, 0].includes(s)))
      throw new TypeError('get_features: strand is 1, -1 or 0');
    tests.push((f) => strands.includes(f.strand));
  }
  if (source !== undefined) {
    const sources = [source].flat();
    tests.push((f) => sources.includes(f.source));
  }
  if (text !== undefined) {
    const has =
      text instanceof RegExp
        ? (haystack) => text.test(haystack)
        : (haystack) => haystack.toLowerCase().includes(lower(text));
    tests.push((f) => has([f.name, f.type, ...Object.values(f.qualifiers ?? {})].join('\n')));
  }
  const spans = (spec, label) => pieces_from(spec, length, circular, `get_features ${label}`);
  if (overlaps !== undefined) {
    const pieces = spans(overlaps, 'overlaps');
    tests.push((f) =>
      f.segments.some((s) => pieces.some((p) => s.start < p.end && p.start < s.end)),
    );
  }
  if (within !== undefined) {
    const pieces = spans(within, 'within');
    tests.push((f) =>
      f.segments.every((s) => pieces.some((p) => s.start >= p.start && s.end <= p.end)),
    );
  }
  if (visible !== undefined)
    tests.push((f) => Boolean(visible_ids?.has(f.id)) === Boolean(visible));
  return features.filter((f) => tests.every((test) => test(f))).sort((a, b) => a.start - b.start);
}
