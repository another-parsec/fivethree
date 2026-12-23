/**
 * Restriction enzyme site finder.
 * @module core/restriction
 */
import { enzyme_conditions } from './enzymeMeta.js';
import { reverse_complement } from './dna.js';
import { circular_option, pattern_masks } from './utils.js';
import { ascii_dna_lookup, code_at } from './packed.js';

/**
 * Compact enzyme definitions. `^` marks the top-strand cut in simple palindromic enzymes;
 * Type IIS enzymes give explicit `[name, site, top_offset, bottom_offset]` cut offsets
 * measured from the first base of the recognition site.
 */
const SIMPLE_ENZYMES = [
  'AatII GACGT^C',
  'AccI GT^MKAC',
  'AflII C^TTAAG',
  'AgeI A^CCGGT',
  'AluI AG^CT',
  'ApaI GGGCC^C',
  'AscI GG^CGCGCC',
  'AseI AT^TAAT',
  'AvaI C^YCGRG',
  'AvrII C^CTAGG',
  'BamHI G^GATCC',
  'BanII GRGCY^C',
  'BclI T^GATCA',
  'BglII A^GATCT',
  'BsaHI GR^CGYC',
  'BspEI T^CCGGA',
  'BspHI T^CATGA',
  'BsiWI C^GTACG',
  'BsrGI T^GTACA',
  'BstBI TT^CGAA',
  'BstEII G^GTNACC',
  'ClaI AT^CGAT',
  'DraI TTT^AAA',
  'EagI C^GGCCG',
  'EcoRI G^AATTC',
  'EcoRV GAT^ATC',
  'FseI GGCCGG^CC',
  'HaeIII GG^CC',
  'HhaI GCG^C',
  'HincII GTY^RAC',
  'HindIII A^AGCTT',
  'HpaI GTT^AAC',
  'KasI G^GCGCC',
  'KpnI GGTAC^C',
  'MfeI C^AATTG',
  'MluI A^CGCGT',
  'MspI C^CGG',
  'NaeI GCC^GGC',
  'NarI GG^CGCC',
  'NcoI C^CATGG',
  'NdeI CA^TATG',
  'NheI G^CTAGC',
  'NotI GC^GGCCGC',
  'NruI TCG^CGA',
  'NsiI ATGCA^T',
  'PacI TTAAT^TAA',
  'PciI A^CATGT',
  'PmeI GTTT^AAAC',
  'PspOMI G^GGCCC',
  'PstI CTGCA^G',
  'PvuI CGAT^CG',
  'PvuII CAG^CTG',
  'SacI GAGCT^C',
  'SacII CCGC^GG',
  'SalI G^TCGAC',
  'SbfI CCTGCA^GG',
  'ScaI AGT^ACT',
  'SfiI GGCCNNNN^NGGCC',
  'SgrAI CR^CCGGYG',
  'SmaI CCC^GGG',
  'SnaBI TAC^GTA',
  'SphI GCATG^C',
  'SpeI A^CTAGT',
  'StuI AGG^CCT',
  'StyI C^CWWGG',
  'SwaI ATTT^AAAT',
  'TaqI T^CGA',
  'XbaI T^CTAGA',
  'XhoI C^TCGAG',
  'XmaI C^CCGGG',
];
/**
 * Cloning enzymes people reach for first (an MCS, a digest, a diagnostic cut).
 * Shown as their own group, whatever the cut count.
 */
export const COMMON_ENZYMES = [
  'ApaI',
  'BamHI',
  'BglII',
  'ClaI',
  'EcoRI',
  'EcoRV',
  'HindIII',
  'KpnI',
  'NcoI',
  'NdeI',
  'NheI',
  'NotI',
  'PstI',
  'SacI',
  'SalI',
  'SmaI',
  'SpeI',
  'SphI',
  'XbaI',
  'XhoI',
];

const TYPE_IIS_ENZYMES = [
  ['BbsI', 'GAAGAC', 8, 12],
  ['BsaI', 'GGTCTC', 7, 11],
  ['BsmBI', 'CGTCTC', 7, 11],
  ['SapI', 'GCTCTTC', 8, 11],
];

/**
 * @typedef {{ name: string, site: string, top: number, bottom: number, palindromic: boolean, heat: number|null, minutes: number|null, temp: number, methyl: string[] }} Enzyme
 */

const SITE_LETTERS = /^[ACGTRYSWKMBDHVN]+$/i;
const DEFAULT_CONDITIONS = { heat: null, minutes: null, temp: 37, methyl: [] };

/**
 * One enzyme from a compact built-in row or a `{ name, site }` object:
 *  - `{ name: 'MyI', site: 'GA^TTCC' }`: `^` marks the top-strand cut (the other strand is cut
 *    symmetrically). Type IIS enzymes that cut outside the site add `cut: [top, bottom]`.
 *    `temp`, `heat`, `minutes` and `methyl` are optional.
 *  - `'EcoRI G^AATTC'` / `['BsaI', 'GGTCTC', 7, 11]`: compact forms used by the built-in table.
 * Site letters are IUPAC (`N` any base, `R` A or G, ...). Throws a `TypeError` that says what is wrong.
 * @param {string|[string, string, number, number]|{ name: string, site: string, cut?: [number, number], temp?: number, heat?: number|null, minutes?: number|null, methyl?: string[] }} definition
 * @returns {Enzyme}
 */
export function make_enzyme(definition) {
  let name;
  let marked;
  let cut = null;
  let extra = {};
  if (typeof definition === 'string') {
    [name, marked] = definition.trim().split(/\s+/);
  } else if (Array.isArray(definition)) {
    [name, marked] = definition;
    cut = [definition[2], definition[3]];
  } else if (definition && typeof definition === 'object') {
    ({ name, site: marked, cut = null } = definition);
    const { temp, heat, minutes, methyl } = definition;
    extra = { temp, heat, minutes, methyl };
  }
  const label = typeof name === 'string' && name ? `enzyme "${name}"` : 'enzyme';
  if (typeof name !== 'string' || !/^[\w-]+$/.test(name)) {
    throw new TypeError(
      `${label}: a name is letters, digits, _ or - (got ${JSON.stringify(name)})`,
    );
  }
  if (typeof marked !== 'string')
    throw new TypeError(`${label}: it needs a site such as "G^AATTC"`);
  const site = marked.replace('^', '');
  if (!SITE_LETTERS.test(site)) {
    throw new TypeError(
      `${label}: the site uses IUPAC letters (ACGT, N, R, Y, ...), got "${marked}"`,
    );
  }
  let top;
  let bottom;
  if (marked.includes('^')) {
    top = marked.indexOf('^');
    bottom = site.length - top;
  } else if (cut && Number.isInteger(cut[0]) && Number.isInteger(cut[1])) {
    [top, bottom] = cut;
  } else {
    throw new TypeError(
      `${label}: mark the cut with ^ ("GA^TTC") or give cut offsets [top, bottom]`,
    );
  }
  const defined = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined));
  const upper = site.toUpperCase();
  return {
    name,
    site: upper,
    top,
    bottom,
    palindromic: reverse_complement(upper) === upper,
    ...(enzyme_conditions(name) ?? DEFAULT_CONDITIONS),
    ...defined,
  };
}

/** @returns {Enzyme[]} */
function build_enzymes() {
  return [...SIMPLE_ENZYMES, ...TYPE_IIS_ENZYMES]
    .map(make_enzyme)
    .sort((a, b) => a.name.localeCompare(b.name));
}
export const ENZYMES = build_enzymes();

const CUSTOM_FIELDS = ['cut', 'temp', 'heat', 'minutes', 'methyl'];

/**
 * A public extra enzyme: `{ name, site }` (`^` in `site` marks the cut, or pass `cut: [top, bottom]`).
 * Throws if the value is a string, an array, or otherwise not that object.
 * @param {object} spec
 * @param {string} [who]
 * @returns {{ name: string, site: string, cut?: [number, number], temp?: number, heat?: number|null, minutes?: number|null, methyl?: string[] }}
 */
export function as_custom_enzyme(spec, who = 'enzyme') {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new TypeError(
      `${who}: { name, site } (mark the cut with ^ in site, or cut: [top, bottom])`,
    );
  }
  make_enzyme(spec);
  const out = { name: spec.name, site: spec.site };
  for (const key of CUSTOM_FIELDS) if (spec[key] !== undefined) out[key] = spec[key];
  return out;
}

/**
 * Check a list of extra `{ name, site }` enzymes and merge them onto the built-in set (same name
 * replaces the built-in). Used by the viewer; `merge_enzymes` still accepts compact forms.
 * @param {object[]} [list]
 * @param {string} [who]
 * @returns {{ specs: ReturnType<typeof as_custom_enzyme>[], enzymes: Enzyme[] }}
 */
export function extra_enzymes(list = [], who = 'custom') {
  if (!Array.isArray(list)) throw new TypeError(`${who}: a list of { name, site }`);
  const specs = list.map((spec, i) => as_custom_enzyme(spec, `${who}[${i}]`));
  return { specs, enzymes: merge_enzymes(specs) };
}

/**
 * The built-in enzymes plus your own (see {@link make_enzyme} for the ways to write one). An
 * enzyme of yours replaces a built-in of the same name. Throws on a bad or duplicated definition.
 * @param {Parameters<typeof make_enzyme>[0][]} [custom]
 * @returns {Enzyme[]}
 */
export function merge_enzymes(custom = []) {
  if (!Array.isArray(custom)) throw new TypeError('custom enzymes are a list');
  if (!custom.length) return ENZYMES;
  const added = custom.map(make_enzyme);
  const names = new Set();
  for (const { name } of added) {
    if (names.has(name)) throw new TypeError(`enzyme "${name}" is defined twice`);
    names.add(name);
  }
  return [...ENZYMES.filter((e) => !names.has(e.name)), ...added].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}

/**
 * @typedef {Object} Site
 * @property {string} enzyme
 * @property {number} start   0-based position of the first base of the recognition site
 * @property {number} length  recognition site length (the site may wrap over the origin)
 * @property {1|-1} strand
 * @property {number} cut     position on the forward strand just after the cut
 * @property {number} overhang  where the other strand is cut, relative to `cut` (in bases, along the
 *   forward strand): 0 is a blunt end, positive a 5' overhang, negative a 3' overhang
 */

/** Codes for a pattern whose every position is one base, or null when it contains IUPAC. */
function exact_codes(masks) {
  const codes = new Uint8Array(masks.length);
  for (let i = 0; i < masks.length; i++) {
    const mask = masks[i];
    if (mask !== 1 && mask !== 2 && mask !== 4 && mask !== 8) return null;
    codes[i] = mask === 1 ? 0 : mask === 2 ? 1 : mask === 4 ? 2 : 3;
  }
  return codes;
}

/**
 * One byte per base (255 = not A/C/G/T) so every enzyme can scan sequentially. Built once per
 * search; the sequence itself stays packed.
 * @returns {Uint8Array}
 */
function expand_codes(seq) {
  if (seq && typeof seq === 'object') {
    // A genome is expanded once, not on every search or site scan (sequences are immutable).
    let codes = expanded.get(seq);
    if (!codes) expanded.set(seq, (codes = expand_codes_uncached(seq)));
    return codes;
  }
  return expand_codes_uncached(seq);
}
const expanded = new WeakMap();
function expand_codes_uncached(seq) {
  const n = seq.length;
  const out = new Uint8Array(n);
  if (seq.bytes && seq.ambig_at?.length === 0) {
    const bytes = seq.bytes;
    for (let i = 0; i < n; i++) out[i] = (bytes[i >> 2] >> ((i & 3) << 1)) & 3;
    return out;
  }
  if (typeof seq === 'string') {
    for (let i = 0; i < n; i++) {
      const ch = seq.charCodeAt(i);
      const code = ch < 128 ? ascii_dna_lookup[ch] : -1;
      out[i] = code < 0 ? 255 : code;
    }
    return out;
  }
  for (let i = 0; i < n; i++) {
    const code = code_at(seq, i);
    out[i] = code < 0 ? 255 : code;
  }
  return out;
}

/**
 * Above this length (bp), the viewer scans restriction sites only for a scoped region (the
 * current selection or visible window) rather than materializing every site across the genome.
 */
export const SCOPED_SITE_SEQUENCE = 250_000;
/** Largest region (bp) scanned at once in scoped restriction mode. */
export const MAX_SITE_SCOPE = 100_000;

/**
 * Starts of an unambiguous site. A rolling 2-bit word compares the whole site at once; an
 * ambiguous base (`code > 3`) resets the rolling window instead of aborting the fast path.
 * `codes` is one byte per base, 255 for anything that is not A/C/G/T.
 * @param {Uint8Array} codes
 * @param {Uint8Array} pattern
 * @param {number} limit  number of valid start positions (linear: n−m+1, circular: n).
 * @returns {number[]|null}
 */
function exact_starts(codes, pattern, limit) {
  const m = pattern.length;
  if (limit < 1 || m < 1 || m > 14) return null;
  const mask = (1 << (2 * m)) - 1;
  let target = 0;
  for (let i = 0; i < m; i++) target = (target << 2) | pattern[i];
  const hits = [];
  const end = limit + m - 1;
  let window = 0;
  let valid = 0;
  for (let i = 0; i < end; i++) {
    const code = codes[i];
    if (code > 3) {
      window = 0;
      valid = 0;
      continue;
    }
    window = ((window << 2) | code) & mask;
    if (++valid >= m && window === target) hits.push(i - m + 1);
  }
  return hits;
}

/**
 * Expand only `[from, to)` into one byte per base (255 = not A/C/G/T), wrapping around the
 * origin when `circular` is true. Avoids allocating a full-genome buffer for scoped scans.
 * @param {import('./packed.js').PackedDna|string} seq
 * @param {number} from
 * @param {number} to
 * @param {boolean} circular
 * @returns {Uint8Array}
 */
function expand_codes_range(seq, from, to, circular) {
  const n = seq.length;
  const len = Math.max(0, to - from);
  const out = new Uint8Array(len);
  if (!len || !n) return out;
  const wrap = (i) => ((i % n) + n) % n;
  if (seq.bytes && seq.ambig_at?.length === 0) {
    const bytes = seq.bytes;
    if (!circular || (from >= 0 && to <= n)) {
      for (let i = 0; i < len; i++) {
        const p = from + i;
        out[i] = (bytes[p >> 2] >> ((p & 3) << 1)) & 3;
      }
    } else {
      for (let i = 0; i < len; i++) {
        const p = wrap(from + i);
        out[i] = (bytes[p >> 2] >> ((p & 3) << 1)) & 3;
      }
    }
    return out;
  }
  if (typeof seq === 'string') {
    for (let i = 0; i < len; i++) {
      const p = circular ? wrap(from + i) : from + i;
      const ch = seq.charCodeAt(p);
      const code = ch < 128 ? ascii_dna_lookup[ch] : -1;
      out[i] = code < 0 ? 255 : code;
    }
    return out;
  }
  for (let i = 0; i < len; i++) {
    const p = circular ? wrap(from + i) : from + i;
    const code = code_at(seq, p);
    out[i] = code < 0 ? 255 : code;
  }
  return out;
}

function extend_codes(codes, extra) {
  if (!extra) return codes;
  const n = codes.length;
  const out = new Uint8Array(n + extra);
  out.set(codes);
  for (let i = 0; i < extra; i++) out[n + i] = codes[i];
  return out;
}

function slow_iupac_starts(seq, masks, n, circular) {
  const m = masks.length;
  const found = [];
  const limit = circular ? n : n - m + 1;
  for (let start = 0; start < limit; start++) {
    if (matches_at(seq, start, masks, n, circular)) found.push(start);
  }
  return found;
}

/**
 * Start positions of an IUPAC pattern on `seq` (both strands: call twice with reverse pattern).
 * @param {import('./packed.js').PackedDna|string} seq
 * @param {string} pattern
 * @param {boolean} circular
 * @returns {number[]}
 */
export function find_motif_starts(seq, pattern, circular) {
  const n = seq.length;
  const masks = pattern_masks(pattern);
  const m = masks.length;
  const codes = extend_codes(expand_codes(seq), circular && m > 1 ? m - 1 : 0);
  const limit = circular ? n : n - m + 1;
  const exact = exact_codes(masks);
  const fast = exact ? exact_starts(codes, exact, limit) : null;
  if (fast) return fast;
  if (codes) return mask_starts(codes, masks, limit);
  return slow_iupac_starts(seq, masks, n, circular);
}

/** Linear scan of an IUPAC pattern against the expanded code array. */
function mask_starts(codes, masks, limit) {
  const m = masks.length;
  const found = [];
  const first = masks[0];
  for (let start = 0; start < limit; start++) {
    const lead = codes[start];
    if (lead > 3 || (first & (1 << lead)) === 0) continue;
    let ok = true;
    for (let k = 1; k < m; k++) {
      const code = codes[start + k];
      if (code > 3 || (masks[k] & (1 << code)) === 0) {
        ok = false;
        break;
      }
    }
    if (ok) found.push(start);
  }
  return found;
}

/** True when the sequence matches `masks` at `start`. */
function matches_at(seq, start, masks, n, circular) {
  const m = masks.length;
  for (let k = 0; k < m; k++) {
    const pos = start + k;
    if (!circular && pos >= n) return false;
    const code = code_at(seq, circular ? pos % n : pos);
    // An ambiguous base in the sequence is not a concrete A/C/G/T, so it misses.
    if (code < 0 || (masks[k] & (1 << code)) === 0) return false;
  }
  return true;
}

function scan(seq, enzyme, strand, circular, codes) {
  const n = seq.length;
  const length = enzyme.site.length;
  const pattern = strand === 1 ? enzyme.site : reverse_complement(enzyme.site);
  const masks = pattern_masks(pattern);
  const limit = circular ? n : n - length + 1;
  const exact = codes ? exact_codes(masks) : null;
  const fast = exact ? exact_starts(codes, exact, limit) : null;
  const starts =
    fast ?? (codes ? mask_starts(codes, masks, limit) : slow_iupac_starts(seq, masks, n, circular));
  const sites = [];
  for (const start of starts) {
    const offset = strand === 1 ? enzyme.top : length - enzyme.bottom;
    const cut = start + offset;
    if (!circular && (cut <= 0 || cut >= n)) continue;
    const overhang = enzyme.bottom - enzyme.top;
    sites.push({
      enzyme: enzyme.name,
      start,
      length,
      strand,
      cut: ((cut % n) + n) % n,
      overhang,
    });
  }
  return sites;
}

/**
 * Scan only the bases needed to find every site whose `cut` falls inside `range`, without
 * expanding the whole sequence. Returns the exact same sites as `select_sites(find_sites(...), { filter: 'all', within: range })`.
 */
function find_sites_in_range(seq, range, circular, enzymes) {
  const n = seq.length;
  if (!n || !enzymes.length) return [];
  const { start, end } = range;
  if (!circular && end < start) return [];
  const inside =
    end > start ? (cut) => cut >= start && cut <= end : (cut) => cut >= start || cut <= end;
  const u_start = circular ? ((start % n) + n) % n : Math.max(0, start);
  const u_end = circular
    ? end > start
      ? Math.min(n, end)
      : (((end % n) + n) % n) + n
    : Math.min(n, end);
  let pad_before = 0;
  let pad_after = 0;
  for (const e of enzymes) {
    const len = e.site.length;
    const min_off = Math.min(0, e.top, len - e.bottom);
    const max_off = Math.max(len, e.top, len - e.bottom);
    pad_before = Math.max(pad_before, max_off);
    pad_after = Math.max(pad_after, len - min_off);
  }
  const scan_lo = circular ? u_start - pad_before : Math.max(0, u_start - pad_before);
  const scan_hi = circular ? u_end + pad_after : Math.min(n, u_end + pad_after);
  if (circular && scan_hi - scan_lo >= n) {
    return find_sites(seq, { circular, enzymes }).filter((site) => inside(site.cut));
  }
  const codes = expand_codes_range(seq, scan_lo, scan_hi, circular);
  const win_len = codes.length;
  const seen = new Set();
  const sites = [];
  const scan_strand = (enzyme, strand) => {
    const length = enzyme.site.length;
    const limit = win_len - length + 1;
    if (limit < 1) return;
    const pattern = strand === 1 ? enzyme.site : reverse_complement(enzyme.site);
    const masks = pattern_masks(pattern);
    const exact = exact_codes(masks);
    const starts = exact
      ? (exact_starts(codes, exact, limit) ?? mask_starts(codes, masks, limit))
      : mask_starts(codes, masks, limit);
    const offset = strand === 1 ? enzyme.top : length - enzyme.bottom;
    const overhang = enzyme.bottom - enzyme.top;
    for (const local of starts) {
      const raw_start = scan_lo + local;
      const raw_cut = raw_start + offset;
      if (!circular && (raw_cut <= 0 || raw_cut >= n)) continue;
      const norm_cut = ((raw_cut % n) + n) % n;
      if (!inside(norm_cut)) continue;
      const norm_start = ((raw_start % n) + n) % n;
      const key = `${enzyme.name}:${norm_start}:${strand}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sites.push({
        enzyme: enzyme.name,
        start: norm_start,
        length,
        strand,
        cut: norm_cut,
        overhang,
      });
    }
  };
  for (const enzyme of enzymes) {
    scan_strand(enzyme, 1);
    if (!enzyme.palindromic) scan_strand(enzyme, -1);
  }
  return sites.sort((a, b) => a.start - b.start);
}

/**
 * Find all recognition sites of the given enzymes, optionally limited to sites that cut inside
 * `range` (`{ start, end }`; when `circular` and `end <= start`, the range wraps the origin).
 * @param {import('./packed.js').PackedDna|string} seq
 * @param {boolean|{ circular?: boolean, enzymes?: Enzyme[], range?: { start: number, end: number }|null }} [options]
 * @returns {Site[]}
 */
export function find_sites(seq, options = {}) {
  // A bare boolean is the circular flag (the performance check calls it that way).
  const circular = circular_option(options);
  const enzymes = typeof options === 'boolean' ? ENZYMES : (options.enzymes ?? ENZYMES);
  const range = typeof options === 'boolean' ? null : (options.range ?? null);
  if (range) return find_sites_in_range(seq, range, circular, enzymes);
  const max_len = enzymes.reduce((m, e) => Math.max(m, e.site.length), 1);
  const codes = extend_codes(expand_codes(seq), circular ? max_len - 1 : 0);
  const sites = [];
  for (const enzyme of enzymes) {
    sites.push(...scan(seq, enzyme, 1, circular, codes));
    if (!enzyme.palindromic) sites.push(...scan(seq, enzyme, -1, circular, codes));
  }
  return sites.sort((a, b) => a.start - b.start);
}

/**
 * Keep only sites of enzymes that cut a given number of times.
 * @param {Site[]} sites
 * @param {'all'|'unique'|'double'|'common'|string[]} filter  an array lists enzyme names to keep;
 *   `'common'` keeps {@link COMMON_ENZYMES}
 * @returns {Site[]}
 */
export function filter_sites(sites, filter = 'unique') {
  if (filter === 'all') return sites;
  if (filter === 'common') {
    const wanted = new Set(COMMON_ENZYMES);
    return sites.filter((s) => wanted.has(s.enzyme));
  }
  if (Array.isArray(filter)) {
    const wanted = new Set(filter);
    return sites.filter((s) => wanted.has(s.enzyme));
  }
  const counts = cut_counts(sites);
  const target = filter === 'double' ? 2 : 1;
  return sites.filter((s) => counts.get(s.enzyme) === target);
}

/**
 * @typedef {Object} SiteSelection
 * @property {'all'|'unique'|'double'|'common'|'custom'} [filter]  how many cuts an enzyme may have;
 *   `'common'` is the usual cloning enzymes, whatever the cut count
 * @property {Iterable<string>} [enzymes]   enzyme names to show when `filter` is 'custom'
 * @property {{ start: number, end: number }|null} [within]  keep sites that cut inside this range
 *   (an end at or before the start wraps the origin)
 */

/**
 * The sites to display: an enzyme filter (by cut count or an explicit list), optionally limited
 * to cuts inside a range.
 * @param {Site[]} sites  every site of every enzyme
 * @param {SiteSelection} [selection]
 * @returns {Site[]}
 */
export function select_sites(sites, { filter = 'unique', enzymes = [], within = null } = {}) {
  let chosen = filter_sites(sites, filter === 'custom' ? [...enzymes] : filter);
  if (within) {
    const { start, end } = within;
    const inside =
      end > start ? (cut) => cut >= start && cut <= end : (cut) => cut >= start || cut <= end;
    chosen = chosen.filter((site) => inside(site.cut));
  }
  return chosen;
}

/**
 * @param {Site[]} sites
 * @returns {Map<string, number>} enzyme name -> number of sites
 */
export function cut_counts(sites) {
  const counts = new Map();
  for (const site of sites) counts.set(site.enzyme, (counts.get(site.enzyme) ?? 0) + 1);
  return counts;
}

/**
 * Enzymes that do not cut the sequence at all.
 * @param {Site[]} sites
 * @param {Enzyme[]} [enzymes]
 * @returns {string[]}
 */
export function non_cutters(sites, enzymes = ENZYMES) {
  const counts = cut_counts(sites);
  return enzymes.filter((e) => !counts.has(e.name)).map((e) => e.name);
}
