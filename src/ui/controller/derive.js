/**
 * Values derived from the record, features and selection (panel info, codons to draw) so every
 * view shares them.
 * @module ui/controller/derive
 */
import { find_feature, is_protein_feature } from '../../core/featureFilter.js';
import { selection_info } from '../../core/selectionInfo.js';
import { CodonIndex } from '../../core/codonIndex.js';
import { feature_by_id } from '../../core/featureIndex.js';
/** @typedef {import('../../core/codonIndex.js').Codon} Codon */

/** The codon index of the last record and features (invalidated when they or the toggle change). */
let feature_cache = {
  record: null,
  features: null,
  show_translations: false,
  index: new CodonIndex(null),
};

/**
 * @param {Record<string, any>} state
 * @returns {{ info: ReturnType<typeof selectionInfo>|null, codons: CodonIndex }}
 */
export function derive_selection(state) {
  const { record, selection, features, read_strand, read_frame } = state;
  if (!record || !selection)
    return {
      info: null,
      codons: derive_codons(state),
    };
  const feature = selection.feature_id
    ? (feature_by_id(features, selection.feature_id) ?? find_feature(state, selection.feature_id))
    : undefined;
  const strand = read_strand ?? (selection.strand === -1 ? -1 : 1);
  const frame = read_frame === 0 || read_frame === 1 || read_frame === 2 ? read_frame : null;
  // Only protein-coding features are translated; a promoter or primer is just DNA.
  const translate = !feature || is_protein_feature(feature);
  const info = selection_info(record, selection, {
    feature,
    strand,
    frame,
    translate,
  });
  return {
    info,
    codons: derive_codons(state),
  };
}

/** The codons under protein features, made on demand for the window a view draws. */
function cached_codon_index(record, features, show_translations) {
  if (
    feature_cache.record === record &&
    feature_cache.features === features &&
    feature_cache.show_translations === show_translations
  )
    return feature_cache.index;
  const index = new CodonIndex(
    show_translations ? record : null,
    show_translations ? features : [],
  );
  feature_cache = { record, features, show_translations, index };
  return index;
}

/**
 * Amino acids to draw under protein-coding features, as an index a view asks for a window. A
 * selection is translated in the side panel, not on the map. Where two features overlap, the one
 * that starts first wins.
 * @param {Record<string, any>} state
 * @returns {CodonIndex}
 */
export function derive_codons(state) {
  const { record, features, show_translations = true } = state;
  if (!record) return cached_codon_index(null, [], false);
  return cached_codon_index(record, features, show_translations);
}
