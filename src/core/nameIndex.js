/**
 * Name index for finding features by what they are called. Every searchable name (name, label,
 * gene, product, note, description) is lower-cased once and stored in one string, one name per line, with the owner
 * of each line in a typed array. A substring search is then a native `indexOf` over that string
 * (no per-feature work or allocation per keystroke), and a whole-name search is a Map lookup.
 * @module core/nameIndex
 */

/**
 * @typedef {Object} NameIndex
 * @property {string} text      all names, lower-case, each followed by "\n"
 * @property {Uint32Array} offsets  start of each line in `text`
 * @property {Uint32Array} owners   feature index of each line
 * @property {Map<string, number[]>} exact  whole name -> feature indexes
 */

const clean = (name) =>
  String(name)
    .toLowerCase()
    .replace(/[\r\n]+/g, ' ');

/** @param {import('./model.js').Feature} f */
function names_of(f) {
  const q = f.qualifiers;
  return [f.name, q?.label, q?.gene, q?.product, q?.note, q?.description];
}

/**
 * @param {import('./model.js').Feature[]} features
 * @returns {NameIndex}
 */
export function build_name_index(features) {
  const lines = [];
  const owner_list = [];
  const exact = new Map();
  for (let i = 0; i < features.length; i++) {
    const seen = new Set();
    for (const name of names_of(features[i])) {
      if (!name) continue;
      const text = clean(name);
      if (seen.has(text)) continue; // the same text twice (name == label) is one line
      seen.add(text);
      lines.push(text);
      owner_list.push(i);
      const list = exact.get(text);
      if (list) list.push(i);
      else exact.set(text, [i]);
    }
  }
  const offsets = new Uint32Array(lines.length);
  let at = 0;
  for (let i = 0; i < lines.length; i++) {
    offsets[i] = at;
    at += lines[i].length + 1;
  }
  return {
    text: lines.join('\n') + (lines.length ? '\n' : ''),
    offsets,
    owners: Uint32Array.from(owner_list),
    exact,
  };
}

const indexes = new WeakMap();

/**
 * The index for a features array, built on first use and reused until the array is replaced.
 * @param {import('./model.js').Feature[]} features
 * @returns {NameIndex}
 */
export function name_index_for(features) {
  let index = indexes.get(features);
  if (!index) {
    index = build_name_index(features);
    indexes.set(features, index);
  }
  return index;
}

/** Line that contains text position `pos`. */
function line_at(offsets, pos) {
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (offsets[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Indexes (into the indexed features array) of the features with a matching name, ascending.
 * @param {NameIndex} index
 * @param {string} needle  lower-case, trimmed
 * @param {{ exact?: boolean, limit?: number }} [options]  `exact`: whole names only
 * @returns {number[]}
 */
export function match_names(index, needle, { exact = false, limit = Infinity } = {}) {
  if (!needle || needle.includes('\n')) return [];
  if (exact) return [...new Set(index.exact.get(needle) ?? [])].sort((a, b) => a - b);
  const found = new Set();
  const { text, offsets, owners } = index;
  let from = 0;
  while (found.size < limit) {
    const at = text.indexOf(needle, from);
    if (at === -1) break;
    const line = line_at(offsets, at);
    found.add(owners[line]);
    // Resume on the next line: one hit per name is enough.
    from = line + 1 < offsets.length ? offsets[line + 1] : text.length;
  }
  return [...found].sort((a, b) => a - b);
}
