/**
 * Protein property calculations: length, molecular weight, pI, extinction coefficient, GRAVY.
 * @module core/protein
 */
import { uppercase_letters } from './utils.js';

const RESIDUE_MASS = {
  G: 57.0519,
  A: 71.0788,
  S: 87.0782,
  P: 97.1167,
  V: 99.1326,
  T: 101.1051,
  C: 103.1388,
  L: 113.1594,
  I: 113.1594,
  N: 114.1038,
  D: 115.0886,
  Q: 128.1307,
  K: 128.1741,
  E: 129.1155,
  M: 131.1926,
  H: 137.1411,
  F: 147.1766,
  R: 156.1875,
  Y: 163.176,
  W: 186.2132,
};
const WATER = 18.01524;
const HYDROPATHY = {
  A: 1.8,
  R: -4.5,
  N: -3.5,
  D: -3.5,
  C: 2.5,
  Q: -3.5,
  E: -3.5,
  G: -0.4,
  H: -3.2,
  I: 4.5,
  L: 3.8,
  K: -3.9,
  M: 1.9,
  F: 2.8,
  P: -1.6,
  S: -0.8,
  T: -0.7,
  W: -0.9,
  Y: -1.3,
  V: 4.2,
};

// Bjellqvist pKa values, as used by ExPASy ProtParam, so results are comparable.
// Positive groups carry charge when ph < pKa; negative groups when ph > pKa.
const PKA = {
  n_term: 7.5,
  c_term: 3.55,
  K: 10.0,
  R: 12.0,
  H: 5.98,
  D: 4.05,
  E: 4.45,
  C: 9.0,
  Y: 10.0,
};

/**
 * Average molecular weight in Daltons. Unknown residues are ignored.
 * @param {string} protein
 * @returns {number}
 */
export function molecular_weight(protein) {
  if (!protein) return 0;
  let mass = WATER;
  for (const aa of protein) mass += RESIDUE_MASS[aa] ?? 0;
  return mass;
}
function net_charge(counts, ph) {
  const positive = (pKa) => 1 / (1 + 10 ** (ph - pKa));
  const negative = (pKa) => -1 / (1 + 10 ** (pKa - ph));
  let charge = positive(PKA.n_term) + negative(PKA.c_term);
  for (const aa of ['K', 'R', 'H']) charge += (counts[aa] ?? 0) * positive(PKA[aa]);
  for (const aa of ['D', 'E', 'C', 'Y']) charge += (counts[aa] ?? 0) * negative(PKA[aa]);
  return charge;
}

/**
 * Isoelectric point, found by bisection on the net-charge curve.
 * @param {string} protein
 * @returns {number}
 */
export function isoelectric_point(protein) {
  if (!protein) return 0;
  const counts = {};
  for (const aa of protein) counts[aa] = (counts[aa] ?? 0) + 1;
  let low = 0;
  let high = 14;
  for (let i = 0; i < 50; i++) {
    const mid = (low + high) / 2;
    if (net_charge(counts, mid) > 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/**
 * Molar extinction coefficient at 280 nm (M^-1 cm^-1), assuming reduced and oxidized cysteines.
 * @param {string} protein
 * @returns {{ reduced: number, oxidized: number }}
 */
export function extinction_coefficient(protein) {
  const count = (aa) => [...protein].filter((c) => c === aa).length;
  const base = count('W') * 5500 + count('Y') * 1490;
  return {
    reduced: base,
    oxidized: base + Math.floor(count('C') / 2) * 125,
  };
}

/**
 * Grand average of hydropathy (Kyte-Doolittle).
 * @param {string} protein
 * @returns {number}
 */
function gravy(protein) {
  let sum = 0;
  let n = 0;
  for (const aa of protein) {
    if (aa in HYDROPATHY) {
      sum += HYDROPATHY[aa];
      n++;
    }
  }
  return n ? sum / n : 0;
}

/**
 * All the summary statistics the UI shows for a protein.
 * @param {string} protein
 * @returns {{ length: number, weight: number, p_i: number, extinction: { reduced: number, oxidized: number }, gravy: number }}
 */
export function protein_stats(protein) {
  const clean = uppercase_letters(protein);
  return {
    length: clean.length,
    weight: molecular_weight(clean),
    p_i: isoelectric_point(clean),
    extinction: extinction_coefficient(clean),
    gravy: gravy(clean),
  };
}
