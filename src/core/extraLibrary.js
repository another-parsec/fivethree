/**
 * Checking the features you add to auto-annotation (`annotate.extra`).
 * @module core/extraLibrary
 */
import { uppercase_compact } from './utils.js';

const GROUPS = {
  proteins: {
    type: 'CDS',
    field: 'sequence',
    letters: /^[ACDEFGHIKLMNPQRSTVWYXBZ*]+$/,
    min: 20,
    what: 'amino acids',
  },
  dna: {
    type: 'misc_feature',
    field: 'sequence',
    letters: /^[ACGTRYSWKMBDHVN]+$/,
    min: 8,
    what: 'bases',
  },
  primers: {
    type: 'primer_bind',
    field: 'sequence',
    letters: /^[ACGTRYSWKMBDHVN]+$/,
    min: 8,
    what: 'bases',
  },
  motifs: {
    type: 'misc_feature',
    field: 'peptide',
    letters: /^[ACDEFGHIKLMNPQRSTVWYXBZ]+$/,
    min: 3,
    what: 'amino acids',
  },
};

/**
 * Check your own library entries and fill in what they leave out (`type`, an uppercase
 * sequence). Groups: `dna` and `primers` (nucleotide `sequence`), `proteins` (amino-acid
 * `sequence`, found even with codon changes) and `motifs` (a short `peptide`). Every entry needs a
 * `name`; `type` (a GenBank key) and `category` are optional. Throws a `TypeError` naming the entry.
 * @param {{ proteins?: object[], dna?: object[], motifs?: object[], primers?: object[] }} [extra]
 * @returns {{ proteins: object[], dna: object[], motifs: object[], primers: object[] }}
 */
export function normalize_extra(extra = {}) {
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) {
    throw new TypeError('annotate.extra is an object like { dna: [...], proteins: [...] }');
  }
  const unknown = Object.keys(extra).filter((key) => !(key in GROUPS));
  if (unknown.length) {
    throw new TypeError(
      `annotate.extra: unknown group "${unknown[0]}" (use ${Object.keys(GROUPS).join(', ')})`,
    );
  }
  const out = {};
  for (const [group, rule] of Object.entries(GROUPS)) {
    const entries = extra[group] ?? [];
    if (!Array.isArray(entries))
      throw new TypeError(`annotate.extra.${group} is a list of entries`);
    out[group] = entries.map((entry, i) => {
      const where = `annotate.extra.${group}[${i}]${entry?.name ? ` ("${entry.name}")` : ''}`;
      if (!entry || typeof entry !== 'object')
        throw new TypeError(`${where}: an entry is an object`);
      if (typeof entry.name !== 'string' || !entry.name.trim()) {
        throw new TypeError(`${where}: it needs a name`);
      }
      const raw = entry[rule.field];
      const text = typeof raw === 'string' ? uppercase_compact(raw) : '';
      if (!text || !rule.letters.test(text)) {
        throw new TypeError(`${where}: ${rule.field} must be letters for ${rule.what}`);
      }
      if (text.length < rule.min) {
        throw new TypeError(`${where}: ${rule.field} needs at least ${rule.min} ${rule.what}`);
      }
      return { type: rule.type, ...entry, [rule.field]: text };
    });
  }
  return out;
}
