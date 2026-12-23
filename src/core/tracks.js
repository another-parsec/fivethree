/**
 * Numeric data tracks drawn over or under the sequence (line, area, bar, heatmap). They are not
 * features: they are not in the file, the feature list or a download, so host apps can plot any
 * per-base or interval signal (coverage, GC%, conservation, scores, ...).
 *
 * Inside the library positions are 0-based half-open `[start, end)`. The public API takes 1-based
 * inclusive `{ start, end }` intervals (matching GenBank and `layers`) or a dense per-base array.
 * @module core/tracks
 *
 * @typedef {'line'|'area'|'bar'|'heatmap'} TrackType
 *
 * @typedef {Object} TrackInterval
 * @property {number} start   0-based inclusive
 * @property {number} end     0-based exclusive
 * @property {number} value   finite number
 *
 * @typedef {Object} Track
 * @property {string} id
 * @property {string} name
 * @property {TrackType} type
 * @property {'above'|'below'} placement
 * @property {number} order
 * @property {boolean} visible
 * @property {number} height
 * @property {string|((value: number, norm: number) => string)} [color]
 * @property {string|false|null} [background]
 * @property {number|null} min
 * @property {number|null} max
 * @property {number|null} baseline
 * @property {string} [unit]
 * @property {'dense'|'sparse'} kind
 * @property {number} length
 * @property {Float64Array|null} dense
 * @property {TrackInterval[]|null} intervals
 * @property {number} max_len
 * @property {number|null} data_min
 * @property {number|null} data_max
 */

export const TRACK_TYPES = Object.freeze(['line', 'area', 'bar', 'heatmap']);
export const DEFAULT_TRACK_HEIGHT = Object.freeze({
  line: 44,
  area: 44,
  bar: 44,
  heatmap: 16,
});
export const MIN_TRACK_HEIGHT = 10;
export const MAX_TRACK_HEIGHT = 200;
const TRACK_ID = /^[a-z0-9_-]{1,40}$/i;

const is_typed_array = (v) => ArrayBuffer.isView(v) && !(v instanceof DataView);

function parse_values(values, { length, circular }, who) {
  if (is_typed_array(values)) {
    if (values.length !== length) {
      throw new RangeError(
        `${who}: values length (${values.length}) must match sequence length (${length})`,
      );
    }
    const dense = new Float64Array(length);
    let data_min = Infinity;
    let data_max = -Infinity;
    for (let i = 0; i < length; i++) {
      const v = values[i];
      if (Number.isFinite(v)) {
        dense[i] = v;
        if (v < data_min) data_min = v;
        if (v > data_max) data_max = v;
      } else {
        dense[i] = NaN;
      }
    }
    return {
      kind: 'dense',
      dense,
      intervals: null,
      max_len: 1,
      data_min: data_min <= data_max ? data_min : null,
      data_max: data_min <= data_max ? data_max : null,
    };
  }
  if (!Array.isArray(values)) {
    throw new TypeError(`${who}: values must be an array or TypedArray`);
  }
  if (values.length === 0) {
    return {
      kind: 'sparse',
      dense: null,
      intervals: [],
      max_len: 0,
      data_min: null,
      data_max: null,
    };
  }
  const first = values.find((item) => item !== null && item !== undefined);
  const sparse = typeof first === 'object';
  if (!sparse) {
    if (values.length !== length) {
      throw new RangeError(
        `${who}: values length (${values.length}) must match sequence length (${length})`,
      );
    }
    const dense = new Float64Array(length);
    let data_min = Infinity;
    let data_max = -Infinity;
    for (let i = 0; i < length; i++) {
      const v = values[i];
      if (typeof v === 'number' && Number.isFinite(v)) {
        dense[i] = v;
        if (v < data_min) data_min = v;
        if (v > data_max) data_max = v;
      } else if (v === null || v === undefined || Number.isNaN(v)) {
        dense[i] = NaN;
      } else {
        throw new TypeError(`${who}: dense values must be numbers or null`);
      }
    }
    return {
      kind: 'dense',
      dense,
      intervals: null,
      max_len: 1,
      data_min: data_min <= data_max ? data_min : null,
      data_max: data_min <= data_max ? data_max : null,
    };
  }

  // Sparse intervals: [{ start, end, value }, ...] (1-based inclusive)
  const intervals = [];
  let data_min = Infinity;
  let data_max = -Infinity;
  let max_len = 0;
  for (const item of values) {
    if (!item || typeof item !== 'object') {
      throw new TypeError(`${who}: each interval must be { start, end, value }`);
    }
    const { start, end, value } = item;
    if (!Number.isInteger(start) || !Number.isInteger(end)) {
      throw new TypeError(`${who}: interval start and end must be 1-based integers`);
    }
    if (start < 1 || start > length || end < 1 || end > length) {
      throw new RangeError(`${who}: interval start and end must be within 1..${length}`);
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(`${who}: interval value must be a finite number`);
    }
    if (value < data_min) data_min = value;
    if (value > data_max) data_max = value;
    if (end >= start) {
      const len = end - (start - 1);
      if (len > max_len) max_len = len;
      intervals.push({ start: start - 1, end, value });
    } else {
      if (!circular) {
        throw new RangeError(
          `${who}: end (${end}) before start (${start}) requires a circular record`,
        );
      }
      const len1 = length - (start - 1);
      const len2 = end;
      if (len1 > max_len) max_len = len1;
      if (len2 > max_len) max_len = len2;
      intervals.push({ start: start - 1, end: length, value });
      intervals.push({ start: 0, end, value });
    }
  }
  intervals.sort((a, b) => a.start - b.start || a.end - b.end);
  return {
    kind: 'sparse',
    dense: null,
    intervals,
    max_len,
    data_min: data_min <= data_max ? data_min : null,
    data_max: data_min <= data_max ? data_max : null,
  };
}

/**
 * Create a track from its public description.
 * @param {object} spec
 * @param {{ length: number, circular: boolean }} record
 * @param {string} [who]
 * @returns {Track}
 */
export function create_track(spec, record, who = 'add_track') {
  const {
    id,
    name,
    type = 'line',
    placement = 'above',
    order = 0,
    visible = true,
    height,
    color,
    background = null,
    min = null,
    max = null,
    baseline = null,
    unit,
    values,
  } = spec ?? {};

  if (typeof id !== 'string' || !TRACK_ID.test(id)) {
    throw new TypeError(`${who}: id is 1-40 letters, digits, "-" or "_"`);
  }
  if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
    throw new TypeError(`${who}: name is a non-empty string`);
  }
  if (!TRACK_TYPES.includes(type)) {
    throw new RangeError(`${who}: type is one of ${TRACK_TYPES.join(', ')}`);
  }
  if (!['above', 'below'].includes(placement)) {
    throw new RangeError(`${who}: placement is "above" or "below"`);
  }
  if (!Number.isFinite(order)) {
    throw new TypeError(`${who}: order is a number`);
  }
  const resolved_height = height ?? DEFAULT_TRACK_HEIGHT[type];
  if (
    typeof resolved_height !== 'number' ||
    !Number.isFinite(resolved_height) ||
    resolved_height < MIN_TRACK_HEIGHT ||
    resolved_height > MAX_TRACK_HEIGHT
  ) {
    throw new RangeError(
      `${who}: height is a number within ${MIN_TRACK_HEIGHT}..${MAX_TRACK_HEIGHT}`,
    );
  }
  if (
    color !== undefined &&
    color !== null &&
    typeof color !== 'string' &&
    typeof color !== 'function'
  ) {
    throw new TypeError(`${who}: color is a CSS color string or function`);
  }
  if (
    background !== undefined &&
    background !== null &&
    background !== false &&
    typeof background !== 'string'
  ) {
    throw new TypeError(`${who}: background is a CSS color string, false, or null`);
  }
  for (const [key, val] of Object.entries({ min, max, baseline })) {
    if (val !== null && val !== undefined && (typeof val !== 'number' || !Number.isFinite(val))) {
      throw new TypeError(`${who}: ${key} is a finite number or null`);
    }
  }
  if (min !== null && max !== null && min >= max) {
    throw new RangeError(`${who}: min (${min}) must be less than max (${max})`);
  }
  if (unit !== undefined && unit !== null && typeof unit !== 'string') {
    throw new TypeError(`${who}: unit is a string`);
  }

  const parsed = parse_values(values, record, who);
  return {
    id,
    name: name ?? id,
    type,
    placement,
    order,
    visible: visible !== false,
    height: Math.round(resolved_height),
    ...(color !== undefined && color !== null && { color }),
    background: background === undefined ? null : background,
    min: min ?? null,
    max: max ?? null,
    baseline: baseline ?? null,
    ...(unit && { unit }),
    length: record.length,
    ...parsed,
  };
}

/**
 * Update an existing track with a partial patch, preserving unchanged settings and values.
 * @param {Track} old
 * @param {object} patch
 * @param {{ length: number, circular: boolean }} record
 * @param {string} [who]
 * @returns {Track}
 */
export function update_track_data(old, patch, record, who = 'update_track') {
  const p = patch ?? {};
  const next_type = p.type ?? old.type;
  const next_height =
    p.height !== undefined
      ? p.height
      : p.type !== undefined && p.type !== old.type && old.height === DEFAULT_TRACK_HEIGHT[old.type]
        ? DEFAULT_TRACK_HEIGHT[next_type]
        : old.height;
  const merged = {
    id: old.id,
    name: p.name ?? old.name,
    type: next_type,
    placement: p.placement ?? old.placement,
    order: p.order ?? old.order,
    visible: p.visible !== undefined ? p.visible : old.visible,
    height: next_height,
    color: p.color !== undefined ? p.color : old.color,
    background: p.background !== undefined ? p.background : old.background,
    min: p.min !== undefined ? p.min : old.min,
    max: p.max !== undefined ? p.max : old.max,
    baseline: p.baseline !== undefined ? p.baseline : old.baseline,
    unit: p.unit !== undefined ? p.unit : old.unit,
  };
  if (p.values !== undefined) {
    return create_track({ ...merged, values: p.values }, record, who);
  }
  // Validate non-values fields using an empty array then restore existing parsed data.
  const validated = create_track({ ...merged, values: [] }, record, who);
  return {
    ...validated,
    kind: old.kind,
    dense: old.dense,
    intervals: old.intervals,
    max_len: old.max_len,
    data_min: old.data_min,
    data_max: old.data_max,
  };
}

/**
 * Effective y-axis `{ min, max }` for a track (never zero-span).
 * @param {Track} track
 * @returns {{ min: number, max: number }}
 */
export function resolved_range(track) {
  let lo = track.min ?? track.data_min ?? 0;
  let hi = track.max ?? track.data_max ?? 1;
  if (lo > hi) [lo, hi] = [hi, lo];
  if (lo === hi) {
    if (track.min !== null && track.max === null) hi = lo === 0 ? 1 : lo + Math.abs(lo) * 0.2 || 1;
    else if (track.max !== null && track.min === null)
      lo = hi === 0 ? -1 : hi - Math.abs(hi) * 0.2 || 0;
    else if (lo === 0) hi = 1;
    else {
      lo -= 1;
      hi += 1;
    }
  }
  return { min: lo, max: hi };
}

/**
 * Value at a 0-based base index, or `null` when missing / `NaN`.
 * @param {Track} track
 * @param {number} base  0-based base index
 * @returns {{ value: number, start: number, end: number } | null}
 */
export function track_value_at(track, base) {
  if (base < 0 || base >= track.length) return null;
  if (track.kind === 'dense') {
    const v = track.dense[base];
    return Number.isFinite(v) ? { value: v, start: base, end: base + 1 } : null;
  }
  const list = track.intervals;
  if (!list || !list.length) return null;
  // Binary search for the last interval with start <= base.
  let lo = 0;
  let hi = list.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].start <= base) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  for (let i = idx; i >= 0; i--) {
    const iv = list[i];
    if (base - iv.start >= track.max_len) break;
    if (base < iv.end) return iv;
  }
  return null;
}

/**
 * Downsample or slice a track across 0-based `[from, to)` into at most `max_bins` bins.
 * Each returned bin has `{ start, end, value, min, max }`. Gaps (NaN / uncovered regions) are omitted.
 * @param {Track} track
 * @param {number} from_base
 * @param {number} to_base
 * @param {number} max_bins
 * @returns {{ start: number, end: number, value: number, min: number, max: number }[]}
 */
export function sample_track_window(track, from_base, to_base, max_bins = 600) {
  const from = Math.max(0, Math.floor(from_base));
  const to = Math.min(track.length, Math.ceil(to_base));
  const span = to - from;
  if (span <= 0) return [];
  const cap = Math.max(1, Math.floor(max_bins));

  if (track.kind === 'dense') {
    const dense = track.dense;
    const out = [];
    if (span <= cap) {
      for (let b = from; b < to; b++) {
        const v = dense[b];
        if (Number.isFinite(v)) out.push({ start: b, end: b + 1, value: v, min: v, max: v });
      }
      return out;
    }
    const step = span / cap;
    for (let i = 0; i < cap; i++) {
      const a = from + Math.floor(i * step);
      const b = Math.min(to, from + Math.floor((i + 1) * step));
      if (b <= a) continue;
      let sum = 0;
      let count = 0;
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = a; k < b; k++) {
        const v = dense[k];
        if (!Number.isFinite(v)) continue;
        sum += v;
        count++;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (count > 0) out.push({ start: a, end: b, value: sum / count, min: lo, max: hi });
    }
    return out;
  }

  // Sparse intervals
  const list = track.intervals;
  if (!list || !list.length) return [];
  // Find first interval that could overlap `from`: start >= from - max_len
  const search_from = Math.max(0, from - track.max_len);
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].start < search_from) lo = mid + 1;
    else hi = mid;
  }
  const hits = [];
  for (let i = lo; i < list.length; i++) {
    const iv = list[i];
    if (iv.start >= to) break;
    if (iv.end <= from) continue;
    const a = Math.max(from, iv.start);
    const b = Math.min(to, iv.end);
    if (b > a) hits.push({ start: a, end: b, value: iv.value, min: iv.value, max: iv.value });
  }
  if (hits.length <= cap) return hits;

  // Bin sparse intervals into `cap` buckets weighted by overlap length.
  const step = span / cap;
  const sums = new Float64Array(cap);
  const weights = new Float64Array(cap);
  const mins = new Float64Array(cap).fill(Infinity);
  const maxs = new Float64Array(cap).fill(-Infinity);
  for (const iv of hits) {
    const i0 = Math.max(0, Math.floor((iv.start - from) / step));
    const i1 = Math.min(cap - 1, Math.floor((iv.end - 1 - from) / step));
    for (let i = i0; i <= i1; i++) {
      const ba = from + i * step;
      const bb = from + (i + 1) * step;
      const w = Math.min(iv.end, bb) - Math.max(iv.start, ba);
      if (w <= 0) continue;
      sums[i] += iv.value * w;
      weights[i] += w;
      if (iv.value < mins[i]) mins[i] = iv.value;
      if (iv.value > maxs[i]) maxs[i] = iv.value;
    }
  }
  const out = [];
  for (let i = 0; i < cap; i++) {
    if (weights[i] <= 0) continue;
    const a = from + Math.floor(i * step);
    const b = Math.min(to, from + Math.floor((i + 1) * step));
    if (b > a) {
      out.push({ start: a, end: b, value: sums[i] / weights[i], min: mins[i], max: maxs[i] });
    }
  }
  return out;
}

/** Compact human-readable formatting for a track value (axis labels and hover readout). */
export function format_track_value(value, unit = '') {
  if (!Number.isFinite(value)) return '';
  let text;
  const abs = Math.abs(value);
  if (abs === 0) text = '0';
  else if (Number.isInteger(value) && abs < 1e6) text = value.toLocaleString('en-US');
  else if (abs >= 1e5 || abs < 1e-3) text = value.toExponential(2).replace(/\.?0+e/, 'e');
  else text = Number(value.toPrecision(4)).toString();
  return unit ? `${text}${unit}` : text;
}

/** Public representation of a track (metadata and effective range). */
export function track_detail(track) {
  return {
    id: track.id,
    name: track.name,
    type: track.type,
    placement: track.placement,
    order: track.order,
    visible: track.visible,
    height: track.height,
    ...(typeof track.color === 'string' && { color: track.color }),
    background: track.background,
    min: track.min,
    max: track.max,
    baseline: track.baseline,
    ...(track.unit && { unit: track.unit }),
    kind: track.kind,
    range: resolved_range(track),
  };
}
