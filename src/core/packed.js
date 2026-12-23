/**
 * DNA stored 2 bits per base in a Uint8Array: A=0, C=1, G=2, T=3, four bases per byte,
 * low bits first. A base that is not A/C/G/T/U is rare, so it stays out of the byte array
 * and is recorded in a side table. Reads are bit operations; a string is built only for a
 * window that is actually shown or copied.
 * @module core/packed
 */

const BASES = 'ACGT';
/** char code -> 0..3, or -1. U is stored as T. */
export const ascii_dna_lookup = new Int8Array(128).fill(-1);
const LOOKUP = ascii_dna_lookup;
for (const [ch, code] of [
  ['A', 0],
  ['C', 1],
  ['G', 2],
  ['T', 3],
  ['U', 3],
]) {
  LOOKUP[ch.charCodeAt(0)] = code;
  LOOKUP[ch.toLowerCase().charCodeAt(0)] = code;
}

/** IUPAC code -> its complement. */
export const COMPLEMENT = {
  A: 'T',
  T: 'A',
  G: 'C',
  C: 'G',
  U: 'A',
  R: 'Y',
  Y: 'R',
  S: 'S',
  W: 'W',
  K: 'M',
  M: 'K',
  B: 'V',
  V: 'B',
  D: 'H',
  H: 'D',
  N: 'N',
};

/**
 * @param {string|PackedDna} seq
 * @param {number} i
 * @returns {number} 0..3, or -1 when the base is not A/C/G/T
 */
export function code_at(seq, i) {
  if (typeof seq?.code === 'function') return seq.code(i);
  const ch = seq.charCodeAt(i);
  return ch < 128 ? LOOKUP[ch] : -1;
}

/**
 * @param {string|PackedDna|DnaReader} seq
 * @param {number} i
 * @returns {string}
 */
export function base_at(seq, i) {
  if (typeof seq?.base === 'function') return seq.base(i);
  return seq[i];
}

/** Sorted-array lower bound: first index whose value is >= `value`. */
function lower_bound(at, value) {
  let lo = 0;
  let hi = at.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (at[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Anything with `length` and `base(i)` can decode a range to a string. */
class Decodable {
  /**
   * Decode [start, end) to a string. This is the display boundary: the bytes stay packed.
   * @param {number} [start]
   * @param {number} [end]
   * @returns {string}
   */
  slice(start = 0, end = this.length) {
    const from = Math.max(0, start);
    const to = Math.min(this.length, end);
    if (to <= from) return '';
    const chars = new Array(to - from);
    for (let i = from; i < to; i++) chars[i - from] = this.base(i);
    return chars.join('');
  }

  toString() {
    return this.slice();
  }
}

export class PackedDna extends Decodable {
  /**
   * @param {Uint8Array} bytes
   * @param {number} length
   * @param {Uint32Array} ambig_at  sorted positions of non-ACGT bases
   * @param {Uint8Array} ambig_code  char codes at those positions
   */
  constructor(bytes, length, ambig_at, ambig_code) {
    super();
    this.bytes = bytes;
    this.length = length;
    this.ambig_at = ambig_at;
    this.ambig_code = ambig_code;
  }

  /** 0..3, or -1 for a base that is not A/C/G/T. */
  code(i) {
    if (this.ambig_at.length && this.#ambiguous(i) >= 0) return -1;
    return (this.bytes[i >> 2] >> ((i & 3) << 1)) & 3;
  }

  /** The base letter at `i`. */
  base(i) {
    const at = this.ambig_at.length ? this.#ambiguous(i) : -1;
    if (at >= 0) return String.fromCharCode(this.ambig_code[at]);
    return BASES[(this.bytes[i >> 2] >> ((i & 3) << 1)) & 3];
  }

  toLowerCase() {
    return this.toString().toLowerCase();
  }

  *[Symbol.iterator]() {
    for (let i = 0; i < this.length; i++) yield this.base(i);
  }

  /** Index in the side table, or -1. */
  #ambiguous(i) {
    const at = this.ambig_at;
    const lo = lower_bound(at, i);
    return lo < at.length && at[lo] === i ? lo : -1;
  }
}

/**
 * A window over packed bases: the forward sequence, a circular extension (the start copied
 * after the end), or the reverse complement of either. Nothing is copied until `slice`.
 */
export class DnaReader extends Decodable {
  /**
   * @param {PackedDna} packed
   * @param {{ length?: number, reverse?: boolean, start?: number }} [options]
   *   `length` greater than the sequence reads the prefix again (a circular extension).
   *   `reverse` reads the reverse complement. `start` is the first base read (default 0).
   */
  constructor(packed, { length, reverse = false, start = 0 } = {}) {
    super();
    this.packed = packed;
    this.n = packed.length;
    this.start = start;
    this.length = length ?? packed.length;
    this.reverse = reverse;
  }

  #src(i) {
    const p = this.start + (this.reverse ? this.length - 1 - i : i);
    return p >= this.n ? p - this.n : p;
  }

  /** The same bases read on the other strand. */
  reverse_complement() {
    return new DnaReader(this.packed, {
      length: this.length,
      start: this.start,
      reverse: !this.reverse,
    });
  }

  code(i) {
    const p = this.#src(i);
    const c = this.packed.code(p);
    if (!this.reverse) return c;
    if (c >= 0) return c ^ 3;
    const comp = COMPLEMENT[this.packed.base(p)];
    return comp ? (LOOKUP[comp.charCodeAt(0)] ?? -1) : -1;
  }

  base(i) {
    const c = this.code(i);
    if (c >= 0) return BASES[c];
    const raw = this.packed.base(this.#src(i));
    return this.reverse ? (COMPLEMENT[raw] ?? raw) : raw;
  }
}

/**
 * Pack an uppercase or mixed-case DNA string. A value that is already packed is returned as it is.
 * A structured clone (from a worker) is rebuilt into a PackedDna.
 * @param {string|PackedDna|Object} seq
 * @returns {PackedDna}
 */
export function pack_dna(seq) {
  if (seq instanceof PackedDna) return seq;
  if (seq && seq.bytes instanceof Uint8Array && Number.isFinite(seq.length)) {
    return new PackedDna(
      seq.bytes,
      seq.length,
      seq.ambig_at instanceof Uint32Array ? seq.ambig_at : new Uint32Array(seq.ambig_at ?? []),
      seq.ambig_code instanceof Uint8Array ? seq.ambig_code : new Uint8Array(seq.ambig_code ?? []),
    );
  }
  const text = String(seq ?? '');
  const n = text.length;
  const bytes = new Uint8Array((n + 3) >> 2);
  const pos = [];
  const codes = [];
  for (let i = 0; i < n; i++) {
    const ch = text.charCodeAt(i);
    const code = ch < 128 ? LOOKUP[ch] : -1;
    if (code < 0) {
      pos.push(i);
      codes.push(ch & 255);
    } else {
      bytes[i >> 2] |= code << ((i & 3) << 1);
    }
  }
  return new PackedDna(bytes, n, Uint32Array.from(pos), Uint8Array.from(codes));
}

/**
 * Packed form of `seq` when it is DNA we stored or received from a worker. Strings are packed.
 * A reader (a window over packed DNA) is left as it is and reported as null, so callers that
 * need the underlying bytes can tell the difference.
 * @param {unknown} seq
 * @returns {PackedDna|null}
 */
export function as_packed(seq) {
  if (seq instanceof DnaReader) return null;
  if (typeof seq === 'string' || seq instanceof PackedDna) return pack_dna(seq);
  if (seq && seq.bytes instanceof Uint8Array && Number.isFinite(seq.length)) return pack_dna(seq);
  return null;
}

/** C or G bases among the four packed in each byte value (C = 1, G = 2). */
const GC_IN_BYTE = new Uint8Array(256);
for (let b = 0; b < 256; b++) {
  for (let k = 0; k < 4; k++) {
    const code = (b >> (k * 2)) & 3;
    if (code === 1 || code === 2) GC_IN_BYTE[b]++;
  }
}

/** Number of ambiguous bases (kept in the side table) in [start, end). */
function ambiguous_in(packed, start, end) {
  const at = packed.ambig_at;
  return at.length ? lower_bound(at, end) - lower_bound(at, start) : 0;
}

/**
 * G+C and countable bases in [start, end) of packed DNA, read a byte (four bases) at a time.
 * Ambiguous bases are not counted, as in `gc_content`.
 * @param {PackedDna} packed
 * @param {number} start
 * @param {number} end
 * @returns {{ gc: number, total: number }}
 */
export function gc_counts(packed, start, end) {
  const bytes = packed.bytes;
  const gc_at = (i) => {
    const c = (bytes[i >> 2] >> ((i & 3) << 1)) & 3;
    return c === 1 || c === 2 ? 1 : 0;
  };
  let gc = 0;
  let i = start;
  // Edge bases one at a time, whole bytes in between.
  for (; i < end && (i & 3) !== 0; i++) gc += gc_at(i);
  const whole_end = end - ((end - i) & 3);
  for (let b = i >> 2; b < whole_end >> 2; b++) gc += GC_IN_BYTE[bytes[b]];
  for (i = Math.max(i, whole_end); i < end; i++) gc += gc_at(i);
  return { gc, total: end - start - ambiguous_in(packed, start, end) };
}

/**
 * A range of packed DNA (wrapping over the origin when `end <= start`), optionally read as its
 * reverse complement. Nothing is decoded until `slice`, so selecting millions of bases costs
 * nothing until a few of them are shown.
 */
export class DnaWindow extends DnaReader {
  /**
   * @param {PackedDna} packed
   * @param {number} start
   * @param {number} end
   * @param {boolean} [reverse]
   */
  constructor(packed, start, end, reverse = false) {
    super(packed, {
      start,
      reverse,
      length: end > start ? end - start : packed.length - start + end,
    });
    this.end = end;
  }

  reverse_complement() {
    return new DnaWindow(this.packed, this.start, this.end, !this.reverse);
  }

  /** G+C fraction, from the bytes (strand does not matter). */
  gc() {
    const n = this.packed.length;
    const parts =
      this.end > this.start
        ? [[this.start, this.end]]
        : [
            [this.start, n],
            [0, this.end],
          ];
    let gc = 0;
    let total = 0;
    for (const [from, to] of parts) {
      const part = gc_counts(this.packed, from, to);
      gc += part.gc;
      total += part.total;
    }
    return total ? gc / total : 0;
  }
}
