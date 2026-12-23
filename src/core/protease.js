/**
 * Where site-specific proteases cut the proteins encoded on a record: the peptide bond between
 * P1 and P1' inside each protease-site feature (TEV ENLYFQ^G, HRV 3C LEVLFQ^GP, ...), worked out
 * by translating the feature on its own strand.
 * @module core/protease
 */
import { is_protein_feature } from './featureFilter.js';
import { feature_sequence } from './model.js';
import { base_at } from './packed.js';
import { protein_stats } from './protein.js';
import { translate } from './translate.js';

/**
 * @typedef {Object} Protease
 * @property {string} name        display name
 * @property {string} recognition the motif with `^` at the cut, e.g. `ENLYFQ^(G/S)`
 * @property {RegExp} pattern     the motif in one-letter code
 * @property {number} cut         residues of the match before the cut
 * @property {RegExp} names       how a file names a site of this protease
 */

/** @type {Protease[]} */
export const PROTEASES = [
  {
    name: 'TEV protease',
    recognition: 'ENLYFQ^(G/S)',
    pattern: /ENLYFQ[GS]/,
    cut: 6,
    names: /\btev\b|tobacco etch/i,
  },
  {
    name: 'HRV 3C protease (PreScission)',
    recognition: 'LEVLFQ^GP',
    pattern: /LEVLFQGP/,
    cut: 6,
    names: /\b3c\b|prescission|rhinovirus/i,
  },
  {
    name: 'TVMV protease',
    recognition: 'ETVRFQ^S',
    pattern: /ETVRFQ[SG]/,
    cut: 6,
    names: /\btvmv\b/i,
  },
  {
    name: 'Thrombin',
    recognition: 'LVPR^GS',
    pattern: /LVPRGS/,
    cut: 4,
    names: /thrombin/i,
  },
  {
    name: 'Factor Xa',
    recognition: 'I(E/D)GR^',
    pattern: /I[ED]GR/,
    cut: 4,
    names: /factor ?xa|\bfxa\b/i,
  },
  {
    name: 'Enterokinase',
    recognition: 'DDDDK^',
    pattern: /DDDDK/,
    cut: 5,
    names: /enterokinase|enteropeptidase|\bek\b/i,
  },
  {
    name: 'Caspase-3',
    recognition: 'DEVD^G',
    pattern: /DEVDG/,
    cut: 4,
    names: /caspase/i,
  },
  {
    name: 'Furin',
    recognition: 'RRKR^',
    pattern: /R[RK]KR/,
    cut: 4,
    names: /furin/i,
  },
  {
    name: 'Sortase A',
    recognition: 'LPET^G',
    pattern: /LPETG/,
    cut: 4,
    names: /sortase/i,
  },
];

/** A protease site is a short peptide; anything longer (the TEV protease gene itself) is not one. */
const MAX_SITE_BASES = 90;
/** A file often marks only up to P1, so the scan reads this many bases past the feature. */
const READ_PAST = 6;

/**
 * @typedef {Object} ProteaseCut
 * @property {string} feature_id
 * @property {Protease} protease
 * @property {number} cut         0-based position between two bases (the cut precedes base `cut`)
 * @property {1|-1} strand        strand the protein is read on
 * @property {string} motif       the residues matched, e.g. `ENLYFQG`
 * @property {number} at          residues of `motif` before the cut
 * @property {number} offset      bases from the start of the feature (read on its strand) to the cut
 */

/**
 * The genomic positions of a feature's bases in reading order, then a few past its 3' end.
 * @returns {number[]}
 */
function reading_positions(feature, n, circular) {
  const forward = [];
  for (const seg of feature.segments) for (let p = seg.start; p < seg.end; p++) forward.push(p);
  const reverse = feature.strand === -1;
  const own = reverse ? forward.reverse() : forward;
  const past = [];
  let p = reverse ? feature.start - 1 : feature.end;
  for (let i = 0; i < READ_PAST; i++, p += reverse ? -1 : 1) {
    const at = circular ? (p + n) % n : p;
    if (at < 0 || at >= n) break;
    past.push(at);
  }
  return [...own, ...past];
}

const COMPLEMENT = { A: 'T', C: 'G', G: 'C', T: 'A' };

/**
 * Is this feature a protease site? Auto-annotated ones carry the `protease` category; one from a
 * file is recognized by name ("TEV site", "PreScission site", ...).
 * @param {import('./model.js').Feature} feature
 */
export function protease_candidates(feature) {
  const span = feature.segments.reduce((sum, s) => sum + (s.end - s.start), 0);
  if (span > MAX_SITE_BASES || span < 9) return [];
  const label = [feature.name, feature.qualifiers?.label, feature.qualifiers?.note]
    .filter(Boolean)
    .join(' ');
  const named = PROTEASES.filter((p) => p.names.test(label));
  if (named.length) return named;
  return feature.category === 'protease' || /cleavage|protease/i.test(label) ? PROTEASES : [];
}

/**
 * Where the protease named by a site feature cuts, or null when the feature reads no known motif.
 * @param {import('./model.js').DnaRecord} record
 * @param {import('./model.js').Feature} feature
 * @returns {ProteaseCut|null}
 */
export function protease_cut(record, feature) {
  const proteases = protease_candidates(feature);
  if (!proteases.length) return null;
  const n = record.seq.length;
  const positions = reading_positions(feature, n, record.topology === 'circular');
  const reverse = feature.strand === -1;
  let dna = '';
  for (const p of positions) {
    const base = base_at(record.seq, p);
    dna += reverse ? (COMPLEMENT[base] ?? 'N') : base;
  }
  const own = positions.length - Math.min(READ_PAST, positions.length);
  for (const protease of proteases) {
    for (const frame of [0, 1, 2]) {
      const protein = translate(dna.slice(frame));
      const match = protease.pattern.exec(protein);
      if (!match) continue;
      const offset = frame + (match.index + protease.cut) * 3;
      // The cut has to fall within the feature (at most at its 3' end).
      if (frame + match.index * 3 >= own || offset > own || offset <= 0) continue;
      const cut = reverse
        ? positions[offset - 1]
        : (positions[offset] ?? positions[offset - 1] + 1);
      return {
        feature_id: feature.id,
        protease,
        cut,
        strand: reverse ? -1 : 1,
        motif: match[0],
        at: protease.cut,
        offset,
      };
    }
  }
  return null;
}

/** Bases of `feature`, read on its strand, before the cut; null unless the cut is inside it. */
function bases_before(feature, cut) {
  let before = 0;
  let total = 0;
  let found = false;
  for (const seg of feature.segments) {
    if (!found && seg.start < cut && cut < seg.end) {
      before += cut - seg.start;
      found = true;
    } else if (!found) before += seg.end - seg.start;
    total += seg.end - seg.start;
  }
  if (!found) return null;
  return feature.strand === -1 ? total - before : before;
}

/**
 * @typedef {{ from: number, to: number, length: number, weight: number }} CleavageProduct
 *   `from`/`to` are 1-based residue numbers in the protein that is cut
 */

/**
 * What the cut leaves of the protein it falls in: the longest coding feature on the same strand
 * that contains it, in frame. Null when the site is not inside one (or is out of its frame).
 * @param {import('./model.js').DnaRecord} record
 * @param {import('./model.js').Feature[]} features
 * @param {ProteaseCut} cut
 * @returns {{ host: import('./model.js').Feature, n_term: CleavageProduct, c_term: CleavageProduct }|null}
 */
export function cleavage_products(record, features, cut) {
  let best = null;
  for (const feature of features) {
    if (feature.id === cut.feature_id || feature.category === 'protease') continue;
    if (feature.strand !== cut.strand || !is_protein_feature(feature)) continue;
    const offset = bases_before(feature, cut.cut);
    if (offset === null) continue;
    const phase = Math.max(0, Math.min(2, Number(feature.qualifiers?.codon_start ?? 1) - 1));
    if ((offset - phase) % 3 !== 0) continue;
    const span = feature.segments.reduce((sum, s) => sum + (s.end - s.start), 0);
    const rank = (feature.type === 'CDS' ? 1e12 : 0) + span;
    if (!best || rank > best.rank) best = { feature, at: (offset - phase) / 3, phase, rank };
  }
  if (!best) return null;
  const protein = translate(feature_sequence(record, best.feature).slice(best.phase)).replace(
    /\*.*$/,
    '',
  );
  if (best.at <= 0 || best.at >= protein.length) return null;
  const product = (from, to) => ({
    from: from + 1,
    to,
    length: to - from,
    weight: protein_stats(protein.slice(from, to)).weight,
  });
  return {
    host: best.feature,
    n_term: product(0, best.at),
    c_term: product(best.at, protein.length),
  };
}

/** The matched residues with an arrow at the cut, e.g. `ENLYFQ↓G`. */
export const cut_motif = ({ motif, at }) => `${motif.slice(0, at)}\u2193${motif.slice(at)}`;

/** One line naming the protease and where it cuts, for tooltips. */
export const protease_title = (cut) => `${cut.protease.name} cuts ${cut_motif(cut)}`;

/**
 * The base boundaries a translation should break at: `${strand}:${cut}`, where `cut` is the base
 * the cut precedes. The residues on either side of one are drawn with a straight edge.
 * @param {Map<string, ProteaseCut>|undefined} cuts
 * @returns {Set<string>}
 */
export function protease_cut_edges(cuts) {
  const edges = new Set();
  for (const cut of cuts?.values() ?? []) edges.add(`${cut.strand}:${cut.cut}`);
  return edges;
}

/**
 * The protease cuts of every site feature on a record, keyed by feature id.
 * @param {import('./model.js').DnaRecord} record
 * @param {import('./model.js').Feature[]} features
 * @returns {Map<string, ProteaseCut>}
 */
export function find_protease_cuts(record, features) {
  const cuts = new Map();
  if (!record) return cuts;
  for (const feature of features) {
    const found = protease_cut(record, feature);
    if (found) cuts.set(feature.id, found);
  }
  return cuts;
}
