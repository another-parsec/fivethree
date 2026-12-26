/**
 * Which features are visible. Pure functions, so the rules can be tested without a DOM.
 *
 * Features can be hidden three ways, from coarse to fine: by source (file / auto-annotated),
 * by kind (every promoter, every primer, ...) and one by one.
 * @module core/featureFilter
 */
import { dedupe_features } from './dedupe.js';
import { count_in_range, index_features } from './featureIndex.js';
import { capitalize } from './utils.js';

/** The kind a feature is grouped under: its detected category, else its GenBank type. */
export const feature_kind = (feature) => feature.category ?? feature.type;
const PROTEIN_TYPES = new Set([
  'CDS',
  'mat_peptide',
  'sig_peptide',
  'propeptide',
  'transit_peptide',
]);
const PROTEIN_CATEGORIES = new Set([
  'resistance',
  'fluorescent',
  'tag',
  'fusion',
  'reporter',
  'orf',
  'protease',
  'linker',
]);

/**
 * Does this feature encode a protein? Only these get translations; promoters, primers, origins,
 * terminators, genes and the like are DNA elements.
 * @param {import('./model.js').Feature} feature
 */
export const is_protein_feature = (feature) =>
  PROTEIN_TYPES.has(feature.type) ||
  PROTEIN_CATEGORIES.has(feature.category) ||
  Boolean(feature.qualifiers?.translation);

/** @param {import('./model.js').Feature} feature @returns {'protein'|'dna'} */
export const feature_class = (feature) => (is_protein_feature(feature) ? 'protein' : 'dna');

/** Display order and names for the common kinds; anything else is listed after, A-Z. */
const KINDS = [
  ['resistance', 'Antibiotic resistance'],
  ['fluorescent', 'Fluorescent proteins'],
  ['reporter', 'Reporters'],
  ['CDS', 'Coding sequences'],
  ['orf', 'Open reading frames'],
  ['gene', 'Genes'],
  ['promoter', 'Promoters'],
  ['regulatory', 'Regulatory'],
  ['terminator', 'Terminators'],
  ['polyA_signal', 'Poly(A) signals'],
  ['origin', 'Origins'],
  ['rep_origin', 'Origins of replication'],
  ['primer', 'Primers'],
  ['primer_bind', 'Primer binding sites'],
  ['tag', 'Tags'],
  ['fusion', 'Fusion tags'],
  ['protease', 'Protease sites'],
  ['linker', 'Linkers'],
  ['mcs', 'Multiple cloning sites'],
  ['recombination', 'Recombination sites'],
  ['misc_feature', 'Misc. features'],
];
const KIND_ORDER = new Map(KINDS.map(([kind], index) => [kind, index]));
const KIND_NAMES = new Map(KINDS);

/** @param {string} kind */
export function kind_label(kind) {
  return KIND_NAMES.get(kind) ?? capitalize(kind.replace(/_/g, ' '));
}

/**
 * @typedef {Object} FeatureVisibility
 * @property {import('./model.js').Feature[]} file_features
 * @property {import('./model.js').Feature[]} auto_features
 * @property {import('./model.js').Feature[]} [orf_features]  every ORF found, shown only with `show_orfs`
 * @property {boolean} [show_file]
 * @property {boolean} [show_auto]
 * @property {boolean} [show_orfs]
 * @property {Set<string>} [hidden_kinds]
 * @property {Set<string>} [hidden_ids]
 */

/**
 * Every feature on offer from the enabled sources, with duplicates removed (see `core/dedupe`).
 * The one place the sources are combined, so no view or list can show the same thing twice.
 * @param {FeatureVisibility} state
 * @returns {import('./model.js').Feature[]}
 */
export function feature_pool({
  file_features,
  auto_features,
  orf_features = [],
  orf_skip_contained = false,
  show_file = true,
  show_auto = true,
  show_orfs = false,
}) {
  // The panels ask on every state change; the answer only changes when one of these does.
  const key = [
    file_features,
    auto_features,
    orf_features,
    orf_skip_contained,
    show_file,
    show_auto,
    show_orfs,
  ];
  if (pool_memo && pool_memo.key.every((value, i) => value === key[i])) return pool_memo.pool;
  const pool = compute_pool({
    file_features,
    auto_features,
    orf_features,
    orf_skip_contained,
    show_file,
    show_auto,
    show_orfs,
  });
  pool_memo = { key, pool };
  return pool;
}
let pool_memo = null;

/**
 * Features on the sequence (file and auto-annotation), whether drawn or not. Open reading frames
 * are not included; those are `state_orfs`.
 * @param {{ file_features?: import('./model.js').Feature[], auto_features?: import('./model.js').Feature[] }} [state]
 */
export function sequence_features({ file_features = [], auto_features = [] } = {}) {
  return [...file_features, ...auto_features];
}

function compute_pool({
  file_features,
  auto_features,
  orf_features,
  orf_skip_contained,
  show_file,
  show_auto,
  show_orfs,
}) {
  return dedupe_features([
    ...(show_file ? file_features : []),
    ...(show_auto ? auto_features : []),
    ...(show_orfs
      ? new_orfs(orf_features, sequence_features({ file_features, auto_features }), {
          skip_contained: orf_skip_contained,
        })
      : []),
  ]);
}

/**
 * The features to draw, sorted by position.
 * @param {FeatureVisibility} state
 * @returns {import('./model.js').Feature[]}
 */
export function visible_features({ hidden_kinds = new Set(), hidden_ids = new Set(), ...sources }) {
  return feature_pool(sources)
    .filter((f) => !hidden_kinds.has(feature_kind(f)) && !hidden_ids.has(f.id))
    .sort((a, b) => a.start - b.start);
}

/** Where an ORF's reading ends: its last base on the top strand, its first on the bottom strand. */
const stop_key = (f) => `${f.strand}:${f.strand === -1 ? f.start : f.end}`;

/**
 * Find a feature by id on the sequence (file or auto), or a computed ORF, whether drawn or not.
 * @param {Parameters<typeof feature_pool>[0]} state
 * @param {string} id
 */
export function find_feature(state, id) {
  return (
    sequence_features(state).find((f) => f.id === id) ?? state_orfs(state).find((f) => f.id === id)
  );
}

/**
 * The ORFs that are not already annotated: one that ends at the same stop codon as a known
 * protein-coding feature is that feature, so it is not listed again. With `skip_contained`,
 * an ORF whose first or last base lies inside another protein-coding feature is dropped too.
 * @param {import('./model.js').Feature[]} orfs
 * @param {import('./model.js').Feature[]} annotated  file and auto-annotated features
 */
export function new_orfs(orfs, annotated, { skip_contained = false } = {}) {
  const proteins = annotated.filter(is_protein_feature);
  const known = new Set(proteins.map(stop_key));
  const protein_index = skip_contained ? index_features(proteins) : null;
  const inside = (base) => count_in_range(protein_index, base, base + 1, 1) > 0;
  return orfs.filter(
    (orf) =>
      !known.has(stop_key(orf)) &&
      !(skip_contained && (inside(orf.start) || inside(Math.max(0, orf.end - 1)))),
  );
}

/** The ORFs to list for a viewer state: new ones, minus those the skip setting drops. */
export function state_orfs(state) {
  return new_orfs(state.orf_features ?? [], sequence_features(state), {
    skip_contained: Boolean(state.orf_skip_contained),
  });
}

/**
 * Group features by kind for a checklist.
 * @param {import('./model.js').Feature[]} features
 * @returns {{ kind: string, label: string, features: import('./model.js').Feature[] }[]}
 */
export function group_by_kind(features) {
  const groups = new Map();
  for (const feature of features) {
    const kind = feature_kind(feature);
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind).push(feature);
  }
  const rank = (kind) => KIND_ORDER.get(kind) ?? KINDS.length;
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([kind, list]) => ({
      kind,
      label: kind_label(kind),
      features: list.sort((a, b) => a.start - b.start),
    }));
}

/**
 * Split kind groups into the protein-coding ones and the DNA-only ones (empty sections omitted).
 * @param {ReturnType<typeof group_by_kind>} groups
 * @returns {{ cls: 'protein'|'dna', label: string, groups: ReturnType<typeof group_by_kind> }[]}
 */
export function group_by_class(groups) {
  const protein = groups.filter((g) => g.features.some(is_protein_feature));
  const dna = groups.filter((g) => !protein.includes(g));
  return [
    {
      cls: 'protein',
      label: 'Protein-coding',
      groups: protein,
    },
    {
      cls: 'dna',
      label: 'DNA elements',
      groups: dna,
    },
  ].filter((section) => section.groups.length);
}

/**
 * Is this feature drawn (ignoring which sources are enabled)?
 * @param {import('./model.js').Feature} feature
 * @param {{ hidden_kinds: Set<string>, hidden_ids: Set<string> }} hidden
 */
export const is_feature_shown = (feature, { hidden_kinds, hidden_ids }) =>
  !hidden_kinds.has(feature_kind(feature)) && !hidden_ids.has(feature.id);

/**
 * State of a kind's checkbox: all of its features shown, none, or a mix.
 * @param {import('./model.js').Feature[]} members  every feature of the kind
 * @param {{ hidden_kinds: Set<string>, hidden_ids: Set<string> }} hidden
 * @returns {'all'|'none'|'some'}
 */
export function kind_state(members, hidden) {
  const shown = members.filter((f) => is_feature_shown(f, hidden)).length;
  return shown === 0 ? 'none' : shown === members.length ? 'all' : 'some';
}

/**
 * Show or hide a whole kind.
 * @param {{ hidden_kinds: Set<string>, hidden_ids: Set<string> }} hidden
 * @param {string} kind
 * @param {import('./model.js').Feature[]} members
 * @param {boolean} visible
 * @returns {{ hidden_kinds: Set<string>, hidden_ids: Set<string> }}
 */
export function set_kind_visible({ hidden_kinds, hidden_ids }, kind, members, visible) {
  const kinds = new Set(hidden_kinds);
  const ids = new Set(hidden_ids);
  if (visible) {
    kinds.delete(kind);
    for (const f of members) ids.delete(f.id);
  } else {
    kinds.add(kind);
  }
  return {
    hidden_kinds: kinds,
    hidden_ids: ids,
  };
}

/**
 * Show or hide one feature. Showing a feature of a hidden kind un-hides the kind and hides its
 * other members instead, so only the chosen one appears.
 * @param {{ hidden_kinds: Set<string>, hidden_ids: Set<string> }} hidden
 * @param {import('./model.js').Feature} feature
 * @param {import('./model.js').Feature[]} members  every feature of the same kind
 * @param {boolean} visible
 * @returns {{ hidden_kinds: Set<string>, hidden_ids: Set<string> }}
 */
export function set_feature_visible({ hidden_kinds, hidden_ids }, feature, members, visible) {
  const kind = feature_kind(feature);
  const kinds = new Set(hidden_kinds);
  const ids = new Set(hidden_ids);
  if (!visible) {
    ids.add(feature.id);
  } else if (kinds.has(kind)) {
    kinds.delete(kind);
    for (const f of members) if (f.id !== feature.id) ids.add(f.id);
    ids.delete(feature.id);
  } else {
    ids.delete(feature.id);
  }
  return {
    hidden_kinds: kinds,
    hidden_ids: ids,
  };
}
