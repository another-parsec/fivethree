/**
 * The headless core: parsers, analysis, detection and writers. No DOM, no side effects, so it
 * works in Node, workers and server rendering, and tree-shakes: `import { parse } from 'fivethree/core'`.
 * @module core
 */
export { parse } from './core/parsers/index.js';
export { detect_features } from './core/detect.js';
export {
  find_sites,
  ENZYMES,
  make_enzyme,
  as_custom_enzyme,
  extra_enzymes,
  merge_enzymes,
} from './core/restriction.js';
export { normalize_extra } from './core/extraLibrary.js';
export { find, find_motif, find_peptide, find_sequence } from './core/search.js';
export { translate } from './core/translate.js';
export { protein_stats } from './core/protein.js';
export { PROTEASES, find_protease_cuts, protease_cut } from './core/protease.js';
export { reverse_complement } from './core/dna.js';
export { write_fasta } from './core/writers/fasta.js';
export { write_genbank } from './core/writers/genbank.js';
export { compile_residue_colors } from './core/residueColors.js';
export {
  to_one_based,
  to_zero_based,
  to_one_based_segments,
  to_zero_based_segments,
} from './core/coords.js';
export { LIBRARY } from './data/features.js';
