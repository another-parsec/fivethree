/**
 * The hover tooltip for an amino acid: the codon (as the ribosome reads it), the residue name,
 * and its 1-based position inside the ORF or coding feature it belongs to.
 * @module ui/codonTip
 */
import { AA_NAMES, codon_sequence } from '../core/translate.js';
import { escape_html } from './dom.js';
import { format_number } from './format.js';

/**
 * @param {string} seq
 * @param {{ start: number, end: number, aa: string, strand?: 1|-1, n?: number, of?: string }} codon
 */
export function codon_tip_html(seq, codon) {
  const strand = codon.strand ?? 1;
  const bases = [...codon_sequence(seq, codon, strand)]
    .map((b) => `<i class="f3-n-${b}">${b}</i>`)
    .join('');
  const residue = codon.n
    ? ` <span>\u00b7 ${format_number(codon.n)}${codon.of ? ` in ${escape_html(codon.of)}` : ''}</span>`
    : '';
  const arrow = strand === -1 ? ' <span>\u2190</span>' : '';
  return `${bases} <span>${AA_NAMES[codon.aa] ?? codon.aa} (${codon.aa})</span>${residue}${arrow}`;
}
