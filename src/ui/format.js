/**
 * Number and range formatting shared by the UI.
 * @module ui/format
 */
import { is_primer, primer_tm } from '../core/primer.js';
import { capitalize } from '../core/utils.js';
export { capitalize };

/** 1234567 -> "1,234,567" */
const number_format = new Intl.NumberFormat('en-US');
export const format_number = (n) => number_format.format(Math.round(n));

/** 1234 -> "1,234 bp" */
export const format_bp = (n) => `${format_number(n)} bp`;

/**
 * 1-based inclusive range text for a 0-based half-open range ("101..250").
 * @param {number} start
 * @param {number} end
 */
export const format_range = (start, end) => `${format_number(start + 1)}..${format_number(end)}`;

/** 52.34 -> "52 °C" */
export const format_tm = (tm) => `${Math.round(tm)} \u00b0C`;

/**
 * A feature's name for labels: primers also give their melting temperature ("M13 fwd · 52 °C").
 * @param {import('../core/model.js').DnaRecord} record
 * @param {import('../core/model.js').Feature} feature
 */
export function feature_label(record, feature) {
  const tm = is_primer(feature) ? primer_tm(record, feature) : null;
  return tm === null ? feature.name : `${feature.name} \u00b7 ${format_tm(tm)}`;
}

/** Residue classes, for color: hydrophobic, polar (uncharged), acidic, cysteine, basic. */
const AA_CLASS = {};
for (const [kind, letters] of [
  ['hydro', 'AVLIMFWGP'],
  ['polar', 'STNQY'],
  ['acidic', 'DE'],
  ['cys', 'C'],
  ['basic', 'RKH'],
]) {
  for (const letter of letters) AA_CLASS[letter] = kind;
}

/**
 * How an amino acid is styled: stops and the start Met (residue 1 of its protein) stand out;
 * every other residue takes the color of its class.
 * @param {string} aa  one-letter code, '*' for stop
 * @param {number} [n]  1-based residue number, when known
 * @returns {'stop'|'start'|'hydro'|'polar'|'acidic'|'cys'|'basic'|''}
 */
export const aa_kind = (aa, n) =>
  aa === '*' ? 'stop' : aa === 'M' && n === 1 ? 'start' : (AA_CLASS[aa] ?? '');

/**
 * Cold-to-hot color for a melting temperature: blue at 30 °C or below, through purple and pink,
 * to red at 80 °C or above. Lightness comes from `--fivethree-tm-l` so it suits light and dark themes.
 * @param {number} tm  degrees Celsius
 */
export function tm_color(tm) {
  const t = Math.min(1, Math.max(0, (tm - 30) / 50));
  return `hsl(${Math.round(205 + 155 * t)} 62% var(--fivethree-tm-l, 44%))`;
}

/** Daltons -> "26.9 kDa" */
export const format_weight = (daltons) =>
  daltons >= 1000 ? `${(daltons / 1000).toFixed(1)} kDa` : `${daltons.toFixed(0)} Da`;

/**
 * A "nice" tick spacing (1, 2, 5 x 10^n) giving roughly `target` ticks across `span`.
 * @param {number} span
 * @param {number} target
 */
export function nice_step(span, target) {
  const raw = span / Math.max(1, target);
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return nice * power;
}
