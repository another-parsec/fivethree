/**
 * Pure DNA helpers: IUPAC handling, reverse complement, GC content, melting temperature.
 * Sequences stored on a record are packed ({@link PackedDna}); these helpers read that form
 * directly. Short strings (a query, an enzyme site, a decoded window) still work.
 * @module core/dna
 */
import {
  COMPLEMENT,
  DnaReader,
  DnaWindow,
  PackedDna,
  as_packed,
  code_at,
  gc_counts,
} from './packed.js';

/** IUPAC code -> the concrete bases it stands for. */
export const IUPAC = {
  A: 'A',
  C: 'C',
  G: 'G',
  T: 'T',
  U: 'T',
  R: 'AG',
  Y: 'CT',
  S: 'CG',
  W: 'AT',
  K: 'GT',
  M: 'AC',
  B: 'CGT',
  D: 'AGT',
  H: 'ACT',
  V: 'ACG',
  N: 'ACGT',
};

/**
 * Reverse complement, IUPAC-aware. Unknown characters pass through unchanged.
 * @param {string} seq
 * @returns {string}
 */
export function reverse_complement(seq) {
  if (seq instanceof DnaReader) return seq.reverse_complement();
  const packed = as_packed(seq);
  if (packed && typeof seq !== 'string') return new DnaReader(packed, { reverse: true });
  const text = typeof seq === 'string' ? seq : String(seq);
  let out = '';
  for (let i = text.length - 1; i >= 0; i--) {
    const base = text[i].toUpperCase();
    out += COMPLEMENT[base] ?? base;
  }
  return out;
}

/**
 * The complementary strand read in the same direction (3' to 5' under the original 5' to 3').
 * Unknown characters pass through unchanged.
 * @param {string} seq
 * @returns {string}
 */
export function complement(seq) {
  let out = '';
  for (const char of seq) {
    const base = char.toUpperCase();
    out += COMPLEMENT[base] ?? base;
  }
  return out;
}

/**
 * Fraction (0..1) of G and C in a sequence, ignoring non-ACGT characters.
 * @param {string} seq
 * @returns {number}
 */
export function gc_content(seq) {
  if (seq instanceof DnaWindow) return seq.gc();
  if (seq instanceof PackedDna) {
    const { gc, total } = gc_counts(seq, 0, seq.length);
    return total ? gc / total : 0;
  }
  let gc = 0;
  let total = 0;
  const n = seq.length;
  // C = 1, G = 2 in the packed encoding. Anything else (including IUPAC) is ignored.
  for (let i = 0; i < n; i++) {
    const c = code_at(seq, i);
    if (c < 0) continue;
    if (c === 1 || c === 2) gc++;
    total++;
  }
  return total ? gc / total : 0;
}

// SantaLucia & Hicks (2004) unified nearest-neighbor parameters (1 M NaCl):
// [d_h kcal/mol, d_s cal/(K mol)] per 5'->3' dinucleotide.
const NN = {
  AA: [-7.6, -21.3],
  TT: [-7.6, -21.3],
  AT: [-7.2, -20.4],
  TA: [-7.2, -21.3],
  CA: [-8.5, -22.7],
  TG: [-8.5, -22.7],
  GT: [-8.4, -22.4],
  AC: [-8.4, -22.4],
  CT: [-7.8, -21.0],
  AG: [-7.8, -21.0],
  GA: [-8.2, -22.2],
  TC: [-8.2, -22.2],
  CG: [-10.6, -27.2],
  GC: [-9.8, -24.4],
  GG: [-8.0, -19.9],
  CC: [-8.0, -19.9],
};
const GAS_CONSTANT = 1.987; // cal/(K mol)

/**
 * Melting temperature in degrees Celsius using the SantaLucia/Hicks (2004) nearest-neighbor model
 * with Owczarzy (2004/2008) monovalent and divalent ion corrections.
 * Returns 0 for sequences under 2 nt or containing non-ACGT characters.
 * @param {string} seq
 * @param {{na?: number, mg?: number, dntp?: number, oligo?: number}} [opts]
 *   concentrations: na (monovalent, M, default 0.05), mg (M, default 0), dntp (M, default 0),
 *   oligo (total strand, M, default 250e-9)
 * @returns {number}
 */
export function melting_temp(seq, opts = {}) {
  const { na = 0.05, mg = 0, dntp = 0, oligo = 250e-9 } = opts;
  const s = seq.toUpperCase();
  const n = s.length;
  if (n < 2 || /[^ACGT]/.test(s)) return 0;

  let d_h = 0;
  let d_s = 0;
  let gc = 0;
  for (let i = 0; i < n; i++) if (s[i] === 'G' || s[i] === 'C') gc++;
  for (let i = 0; i < n - 1; i++) {
    const [h, e] = NN[s[i] + s[i + 1]];
    d_h += h;
    d_s += e;
  }
  for (const end of [s[0], s[n - 1]]) {
    if (end === 'G' || end === 'C') {
      d_h += 0.1;
      d_s += -2.8;
    } else {
      d_h += 2.3;
      d_s += 4.1;
    }
  }
  const self_comp = s === reverse_complement(s);
  if (self_comp) d_s += -1.4;

  const x = self_comp ? 1 : 4;
  const tm1m = (d_h * 1000) / (d_s + GAS_CONSTANT * Math.log(oligo / x));
  const fgc = gc / n;

  const na_corr = (mon) => {
    const l = Math.log(mon);
    return 1 / tm1m + (4.29 * fgc - 3.95) * 1e-5 * l + 9.4e-6 * l * l;
  };
  let inv;
  const free_mg = Math.max(mg - dntp, 0);
  if (free_mg <= 0) {
    inv = na_corr(na);
  } else {
    const ratio = na > 0 ? Math.sqrt(free_mg) / na : Infinity;
    if (ratio < 0.22) {
      inv = na_corr(na + 120 * Math.sqrt(free_mg));
    } else {
      let a = 3.92e-5,
        d = 1.42e-5,
        g = 8.31e-5;
      if (ratio < 6 && na > 0) {
        const ln = Math.log(na);
        a *= 0.843 - 0.352 * Math.sqrt(na) * ln;
        d *= 1.279 - 4.03e-3 * ln - 8.03e-3 * ln * ln;
        g *= 0.486 - 0.258 * ln + 5.25e-3 * ln ** 3;
      }
      const lm = Math.log(free_mg);
      inv =
        1 / tm1m +
        a -
        9.11e-6 * lm +
        fgc * (6.26e-5 + d * lm) +
        (1 / (2 * (n - 1))) * (-4.82e-4 + 5.25e-4 * lm + g * lm * lm);
    }
  }
  return 1 / inv - 273.15;
}

/**
 * Regular-expression source that matches a (possibly IUPAC) DNA pattern.
 * @param {string} pattern
 * @returns {string}
 */
export function iupac_to_regex(pattern) {
  let out = '';
  for (const ch of pattern.toUpperCase()) {
    const bases = IUPAC[ch];
    if (!bases) throw new Error(`Invalid IUPAC character: ${ch}`);
    out += bases.length === 1 ? bases : `[${bases}]`;
  }
  return out;
}

/**
 * Take a possibly wrapping range [start, end) from a (circular) sequence.
 * @param {string} seq
 * @param {number} start
 * @param {number} end  exclusive; if end <= start the range wraps over the origin
 * @returns {string}
 */
export function slice_circular(seq, start, end) {
  if (typeof seq.slice !== 'function') return '';
  return end > start ? seq.slice(start, end) : seq.slice(start) + seq.slice(0, end);
}
