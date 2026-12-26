/**
 * Annotation layers: named, ordered sets of extra marks drawn over a record (labelled regions,
 * brackets, notes, and junctions between two bases). They are not features: they are not in the
 * file, the feature list or a download, so they suit anything a host app wants to say about a
 * sequence (domains of a protein, a cleavage point, a primer binding window, ...).
 *
 * Inside the library positions are 0-based. A region is `segments` of half-open `[start, end)`; a
 * junction is `at`, a boundary 0..length *between* bases (`at: 5` lies between base 5 and base 6,
 * 1-based; the same position model the caret uses). The public API takes 1-based positions.
 * @module core/layers
 *
 * @typedef {'region'|'bracket'|'label'|'junction'} AnnotationKind
 * @typedef {'line'|'caret'|'triangle'|'diamond'|'nick'|'dot'} JunctionGlyph
 *
 * @typedef {Object} Annotation
 * @property {string} id
 * @property {string} layer          id of its layer
 * @property {AnnotationKind} kind
 * @property {string} [text]         label
 * @property {string} [color]
 * @property {string} [detail]       longer text, shown as the tooltip
 * @property {import('./model.js').Segment[]} [segments]  region kinds, absolute
 * @property {number} [at]           junction: boundary between bases (0..length)
 * @property {'top'|'bottom'|'both'} [strand]  junction: the strand(s) it touches
 * @property {JunctionGlyph} [glyph]
 * @property {{ feature: string, from?: number, to?: number, edge?: 'start'|'end' }} [anchor]
 *           follow a feature: a sub-range of it (1-based offsets inside it, read along the
 *           feature's own strand) or one of its edges (a junction)
 *
 * @typedef {Object} Layer
 * @property {string} id
 * @property {string} name
 * @property {number} order          lower is drawn nearer the sequence
 * @property {boolean} visible
 * @property {'above'|'below'} placement  above the sequence, or under the features
 * @property {string} [color]        default color of its annotations
 * @property {Annotation[]} items
 */
import { new_feature_id } from './model.js';
import { pieces_from } from './positions.js';

export const KINDS = Object.freeze(['region', 'bracket', 'label', 'junction']);
export const GLYPHS = Object.freeze(['line', 'caret', 'triangle', 'diamond', 'nick', 'dot']);
const STRANDS = ['top', 'bottom', 'both'];
const LAYER_ID = /^[a-z0-9_-]{1,40}$/i;

/** A layer from its public description. */
export function create_layer(spec, who = 'add_layer') {
  const { id, name, order = 0, visible = true, placement = 'above', color } = spec ?? {};
  if (typeof id !== 'string' || !LAYER_ID.test(id)) {
    throw new TypeError(`${who}: id is 1-40 letters, digits, "-" or "_"`);
  }
  if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
    throw new TypeError(`${who}: name is a non-empty string`);
  }
  if (!Number.isFinite(order)) throw new TypeError(`${who}: order is a number`);
  if (!['above', 'below'].includes(placement)) {
    throw new RangeError(`${who}: placement is "above" or "below"`);
  }
  if (color !== undefined && typeof color !== 'string') {
    throw new TypeError(`${who}: color is a CSS color string`);
  }
  return {
    id,
    name: name ?? id,
    order,
    visible: visible !== false,
    placement,
    ...(color && { color }),
    items: [],
  };
}

/**
 * An annotation from its public description (1-based positions). Region kinds take
 * `{ start, end }` / `{ segments }` (an `end` before `start` wraps a circular origin) or
 * `{ feature, from?, to? }`. A junction takes `{ after }`, `{ between: [a, a + 1] }` or
 * `{ feature, edge }`.
 * @param {object} spec
 * @param {{ length: number, circular: boolean, feature: (id: string) => object|undefined }} record
 * @param {string} layer  id of the layer it joins
 * @param {Set<string>} taken  ids in use
 */
export function create_annotation(spec, { length, circular, feature }, layer, taken, who) {
  const { kind = 'region', text, color, detail, strand, glyph, id: wanted } = spec ?? {};
  if (!KINDS.includes(kind)) throw new RangeError(`${who}: kind is one of ${KINDS.join(', ')}`);
  for (const [key, value] of Object.entries({ text, color, detail })) {
    if (value !== undefined && typeof value !== 'string') {
      throw new TypeError(`${who}: ${key} is a string`);
    }
  }
  if (strand !== undefined && !STRANDS.includes(strand)) {
    throw new RangeError(`${who}: strand is "top", "bottom" or "both"`);
  }
  if (glyph !== undefined && !GLYPHS.includes(glyph)) {
    throw new RangeError(`${who}: glyph is one of ${GLYPHS.join(', ')}`);
  }
  let id = wanted;
  if (id !== undefined) {
    if (typeof id !== 'string' || !LAYER_ID.test(id)) {
      throw new TypeError(`${who}: id is 1-40 letters, digits, "-" or "_" (or leave it out)`);
    }
    if (taken.has(id)) throw new Error(`${who}: id "${id}" is already used`);
  } else {
    do id = new_feature_id();
    while (taken.has(id));
  }
  const out = {
    id,
    layer,
    kind,
    ...(text && { text }),
    ...(color && { color }),
    ...(detail && { detail }),
  };
  if (kind === 'junction') {
    if (strand) out.strand = strand;
    if (glyph) out.glyph = glyph;
    if (spec.feature !== undefined) {
      const f = feature(spec.feature);
      if (!f) throw new RangeError(`${who}: no feature "${spec.feature}"`);
      if (!['start', 'end'].includes(spec.edge)) {
        throw new RangeError(`${who}: edge is "start" or "end"`);
      }
      out.anchor = { feature: spec.feature, edge: spec.edge };
      out.at = spec.edge === 'start' ? f.start : f.end;
    } else out.at = boundary_from(spec, length, circular, who);
    return out;
  }
  if (spec.feature !== undefined) {
    const f = feature(spec.feature);
    if (!f) throw new RangeError(`${who}: no feature "${spec.feature}"`);
    const size = f.segments.reduce((sum, s) => sum + (s.end - s.start), 0);
    const from = spec.from ?? 1;
    const to = spec.to ?? size;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > size) {
      throw new RangeError(
        `${who}: from and to are 1-based offsets inside the feature (1..${size})`,
      );
    }
    out.anchor = { feature: spec.feature, from, to };
    out.segments = anchored_segments(f, from, to);
    return out;
  }
  out.segments = pieces_from(spec, length, circular, who);
  return out;
}

/**
 * Canonical content key for exact-duplicate checks within a layer (ignoring `id`).
 * @param {Annotation} item
 * @returns {string}
 */
export function annotation_content_key(item) {
  const segments = (item.segments ?? []).map((s) => `${s.start}:${s.end}`).join(',');
  const anchor = item.anchor
    ? [item.anchor.feature, item.anchor.edge ?? '', item.anchor.from ?? '', item.anchor.to ?? '']
    : null;
  return JSON.stringify([
    item.kind ?? '',
    item.at ?? '',
    segments,
    anchor,
    item.strand ?? '',
    item.glyph ?? '',
    item.text ?? '',
    item.color ?? '',
    item.detail ?? '',
  ]);
}

/** The boundary (0..length) a junction spec names. */
function boundary_from(spec, length, circular, who) {
  const { after, between } = spec;
  if ((after === undefined) === (between === undefined)) {
    throw new TypeError(
      `${who}: a junction needs exactly one of after, between, or feature + edge`,
    );
  }
  if (after !== undefined) {
    if (!Number.isInteger(after) || after < 0 || after > length) {
      throw new RangeError(`${who}: after is a 1-based base within 0..${length}`);
    }
    return after;
  }
  if (!Array.isArray(between) || between.length !== 2) {
    throw new TypeError(`${who}: between is [base, next base]`);
  }
  const [a, b] = between;
  const wraps = circular && a === length && b === 1;
  if (!Number.isInteger(a) || !Number.isInteger(b) || (b !== a + 1 && !wraps)) {
    throw new RangeError(`${who}: between names two neighbouring bases, like [120, 121]`);
  }
  if (a < 1 || a > length || b < 1 || b > length) {
    throw new RangeError(`${who}: between is within 1..${length}`);
  }
  return a === length ? length : a;
}

/** Absolute segments for 1-based offsets `from..to` inside a feature (along its own strand). */
export function anchored_segments(feature, from, to) {
  const size = feature.segments.reduce((sum, s) => sum + (s.end - s.start), 0);
  // Offsets are along the feature's own strand: a reverse feature is read from its right end.
  let lo = from - 1;
  let hi = to;
  if (feature.strand === -1) [lo, hi] = [size - to, size - from + 1];
  const out = [];
  let at = 0;
  for (const seg of feature.segments) {
    const len = seg.end - seg.start;
    const a = Math.max(lo, at);
    const b = Math.min(hi, at + len);
    if (b > a) out.push({ start: seg.start + (a - at), end: seg.start + (b - at) });
    at += len;
  }
  return out;
}

/**
 * The annotations of a layer with their positions made current: ones that follow a feature are
 * re-read from it (a feature that was removed leaves its annotations out).
 * @param {Layer} layer
 * @param {(id: string) => object|undefined} feature
 * @returns {Annotation[]}
 */
export function resolve_layer(layer, feature) {
  const out = [];
  for (const item of layer.items) {
    const anchor = item.anchor;
    if (!anchor) {
      out.push(item);
      continue;
    }
    const f = feature(anchor.feature);
    if (!f) continue;
    if (item.kind === 'junction') {
      out.push({ ...item, at: anchor.edge === 'start' ? f.start : f.end });
      continue;
    }
    const size = f.segments.reduce((sum, s) => sum + (s.end - s.start), 0);
    const to = Math.min(anchor.to, size);
    if (anchor.from > to) continue;
    out.push({ ...item, segments: anchored_segments(f, anchor.from, to) });
  }
  return out;
}

/** A layer or annotation in public (1-based) terms. */
export function annotation_detail(item, length) {
  const base = {
    id: item.id,
    layer: item.layer,
    kind: item.kind,
    ...(item.text && { text: item.text }),
    ...(item.color && { color: item.color }),
    ...(item.detail && { detail: item.detail }),
    ...(item.anchor && { anchor: { ...item.anchor } }),
  };
  if (item.kind === 'junction') {
    return {
      ...base,
      after: item.at,
      between: [
        item.at === 0 ? length : item.at,
        item.at === 0 || item.at === length ? 1 : item.at + 1,
      ],
      ...(item.strand && { strand: item.strand }),
      ...(item.glyph && { glyph: item.glyph }),
    };
  }
  const [first] = item.segments;
  const last = item.segments[item.segments.length - 1];
  return {
    ...base,
    start: first.start + 1,
    end: last.end,
    segments: item.segments.map((s) => ({ start: s.start + 1, end: s.end })),
  };
}

export function layer_detail(layer, length) {
  return {
    id: layer.id,
    name: layer.name,
    order: layer.order,
    visible: layer.visible,
    placement: layer.placement,
    ...(layer.color && { color: layer.color }),
    items: layer.items.map((item) => annotation_detail(item, length)),
  };
}

/**
 * Visible layer annotations associated with a feature or range: ones anchored to `feature_id`,
 * plus any whose span (or junction boundary) overlaps `segments` (0-based half-open).
 * Anchored marks come first, then ordered by start position.
 * @param {Layer[]} layers
 * @param {import('./model.js').Segment[]} segments
 * @param {(id: string) => object|undefined} feature_lookup
 * @param {string|null} [feature_id]
 * @returns {{ item: Annotation, layer: Layer, anchored: boolean }[]}
 */
export function annotations_for_segments(layers, segments, feature_lookup, feature_id = null) {
  if (!layers?.length || !segments?.length) return [];
  const visible = [...layers].filter((l) => l.visible).sort((a, b) => a.order - b.order);
  const out = [];
  for (const layer of visible) {
    for (const item of resolve_layer(layer, feature_lookup)) {
      const anchored = Boolean(feature_id && item.anchor?.feature === feature_id);
      let hit = anchored;
      if (!hit) {
        if (item.kind === 'junction') {
          hit = segments.some((s) => item.at >= s.start && item.at <= s.end);
        } else if (item.segments?.length) {
          hit = item.segments.some((a) => segments.some((b) => a.start < b.end && a.end > b.start));
        }
      }
      if (hit) out.push({ item, layer, anchored });
    }
  }
  const pos = (item) => (item.kind === 'junction' ? item.at : (item.segments?.[0]?.start ?? 0));
  out.sort((a, b) => Number(b.anchored) - Number(a.anchored) || pos(a.item) - pos(b.item));
  return out;
}
