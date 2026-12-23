/**
 * Searchable index of features, built once from the features on screen (file, auto-annotated,
 * ORFs) and kept in typed arrays sorted by start. A view asks for the window it is drawing
 * and gets only the features that touch it, instead of scanning the whole plasmid every frame.
 *
 * Segments are the indexed unit, so a feature that crosses the origin is found from either side.
 * @module core/featureIndex
 */

/**
 * @typedef {Object} FeatureIndex
 * @property {import('./model.js').Feature[]} features
 * @property {Uint32Array} starts
 * @property {Uint32Array} ends
 * @property {Uint32Array} feats   index into `features` for each segment
 * @property {Uint32Array} max_end  furthest end among segments 0..i, so a query can stop early
 * @property {number} count
 * @property {Uint32Array} seen    stamp per feature, reused across queries
 * @property {number} tick
 */

/**
 * @param {import('./model.js').Feature[]} features
 * @returns {FeatureIndex}
 */
export function index_features(features) {
  let n = 0;
  for (const feature of features) n += feature.segments.length;
  const raw_start = new Uint32Array(n);
  const raw_end = new Uint32Array(n);
  const raw_feat = new Uint32Array(n);
  let k = 0;
  for (let i = 0; i < features.length; i++) {
    for (const seg of features[i].segments) {
      raw_start[k] = seg.start;
      raw_end[k] = seg.end;
      raw_feat[k] = i;
      k++;
    }
  }
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  order.sort((a, b) => raw_start[a] - raw_start[b] || raw_end[a] - raw_end[b]);
  const starts = new Uint32Array(n);
  const ends = new Uint32Array(n);
  const feats = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const j = order[i];
    starts[i] = raw_start[j];
    ends[i] = raw_end[j];
    feats[i] = raw_feat[j];
  }
  const max_end = new Uint32Array(n);
  let max = 0;
  for (let i = 0; i < n; i++) {
    if (ends[i] > max) max = ends[i];
    max_end[i] = max;
  }
  return {
    features,
    starts,
    ends,
    feats,
    max_end,
    count: n,
    seen: new Uint32Array(features.length),
    tick: 0,
  };
}

/** First index whose start is >= `value`. */
function lower_bound_u32(values, value, count) {
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Walk segments that can overlap [from, to). Calls `visit(featureIndex)` once per feature.
 * @returns {number} how many were visited
 */
function visit_range(index, from, to, cap, visit) {
  if (!index || index.count === 0 || !(to > from)) return 0;
  const { starts, ends, feats, max_end, seen } = index;
  const hi = lower_bound_u32(starts, to, index.count);
  let tick = ++index.tick;
  if (tick === 0xffffffff) {
    seen.fill(0);
    tick = index.tick = 1;
  }
  let count = 0;
  for (let i = hi - 1; i >= 0; i--) {
    if (max_end[i] <= from) break;
    if (ends[i] <= from) continue;
    const id = feats[i];
    if (seen[id] === tick) continue;
    seen[id] = tick;
    visit(id);
    if (++count >= cap) break;
  }
  return count;
}

/**
 * Features overlapping [from, to), in the same order as the feature list (so drawing order
 * stays put).
 * @param {FeatureIndex|null|undefined} index
 * @param {number} from
 * @param {number} to
 * @returns {import('./model.js').Feature[]}
 */
export function features_in_range(index, from, to) {
  const ids = [];
  visit_range(index, from, to, Infinity, (id) => ids.push(id));
  ids.sort((a, b) => a - b);
  const features = index?.features ?? [];
  const out = [];
  for (const id of ids) out.push(features[id]);
  return out;
}

/**
 * How many features overlap [from, to). Stops once `cap` is reached.
 * @param {FeatureIndex|null|undefined} index
 * @param {number} from
 * @param {number} to
 * @param {number} [cap]
 */
export function count_in_range(index, from, to, cap = Infinity) {
  return visit_range(index, from, to, cap, () => {});
}

/**
 * First index of a start-sorted array whose key is >= `value`.
 * @template T
 * @param {T[]} items
 * @param {number} value
 * @param {(item: T) => number} key
 */
export function lower_bound(items, value, key) {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (key(items[mid]) < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** id -> feature maps, one per features array, built the first time that array is asked. */
const id_maps = new WeakMap();

/**
 * Find a feature by id in O(1). The map is built once per features array (the viewer replaces the
 * array whenever features change, so it never goes stale) instead of scanning on every hover,
 * click and panel refresh.
 * @param {import('./model.js').Feature[]|null|undefined} features
 * @param {string|null|undefined} id
 * @returns {import('./model.js').Feature|undefined}
 */
export function feature_by_id(features, id) {
  if (!features || id === null || id === undefined) return undefined;
  let map = id_maps.get(features);
  if (!map) {
    map = new Map();
    // First one wins, like Array.find.
    for (let i = features.length - 1; i >= 0; i--) map.set(features[i].id, features[i]);
    id_maps.set(features, map);
  }
  return map.get(id);
}
