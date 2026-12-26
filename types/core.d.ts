/** Headless core of Fivethree: no DOM. Coordinates in records and features are 0-based, half-open. */

export type Format = 'genbank' | 'fasta' | 'snapgene' | 'embl' | 'gff3' | 'raw';
export type Strand = 1 | -1 | 0;

export interface Segment {
  start: number;
  end: number;
}

export interface Feature {
  id: string;
  /** GenBank-style key: CDS, promoter, rep_origin, primer_bind, ... */
  type: string;
  name: string;
  segments: Segment[];
  start: number;
  end: number;
  wraps_origin: boolean;
  strand: Strand;
  color?: string;
  qualifiers: Record<string, string>;
  source: 'file' | 'auto';
  category?: string;
  /** 0..1, auto-annotated features only. */
  identity?: number;
  partial?: boolean;
}

/** Packed DNA. Behaves like a string for `length`, `slice` and indexing helpers used by the library. */
export interface PackedSequence {
  readonly length: number;
  slice(start?: number, end?: number): PackedSequence | string;
  toString(): string;
}

export interface DnaRecord {
  name: string;
  definition: string;
  seq: PackedSequence;
  topology: 'linear' | 'circular';
  /** Annotations from the file (no auto-annotation, no `visible`). */
  features: Feature[];
}

export interface ParseResult {
  records: DnaRecord[];
  warnings: string[];
}

export interface ParseOptions {
  format?: 'auto' | Format;
  file_name?: string;
  /** Status message while reading or decompressing (for example `'Reading the sequence…'`). */
  on_progress?: (message: string) => void;
}

export function parse(
  input: string | ArrayBuffer | Uint8Array | Blob,
  options?: ParseOptions,
): Promise<ParseResult>;

/** Your own features for auto-annotation; every entry needs a `name`. */
export interface ExtraLibrary {
  /** DNA elements: `{ name, sequence, type?, category? }`. */
  dna?: { name: string; sequence: string; type?: string; category?: string }[];
  /** Primers (at least 8 bases). */
  primers?: { name: string; sequence: string; type?: string; category?: string }[];
  /** Coding features found by protein similarity, even with codon changes (at least 20 aa). */
  proteins?: { name: string; sequence: string; type?: string; category?: string }[];
  /** Short peptides such as tags. */
  motifs?: { name: string; peptide: string; type?: string; category?: string }[];
}
export interface DetectOptions {
  mode?: string;
  /** Override the per-feature identity threshold (0..1). */
  min_identity?: number;
  /** Override the per-feature coverage threshold (0..1). */
  min_coverage?: number;
  /** Also report truncated copies of coding features. */
  allow_partial?: boolean;
  /** Your own features to look for as well. */
  extra?: ExtraLibrary;
  [key: string]: unknown;
}
export function detect_features(record: DnaRecord, options?: DetectOptions): Feature[];

export interface Enzyme {
  name: string;
  site: string;
  top: number;
  bottom: number;
  [key: string]: unknown;
}
/**
 * Public extra enzyme for the viewer: `{ name, site }`. `^` in `site` marks the cut; Type IIS
 * enzymes that cut outside the site pass `cut: [top, bottom]`.
 */
export type CustomEnzyme = {
  name: string;
  site: string;
  cut?: [number, number];
  temp?: number;
  heat?: number | null;
  minutes?: number | null;
  methyl?: string[];
};
/** Compact built-in rows, or a {@link CustomEnzyme}. */
export type EnzymeDefinition =
  string | [name: string, site: string, top: number, bottom: number] | CustomEnzyme;
/** Build one enzyme from its definition; throws a TypeError that says what is wrong. */
export function make_enzyme(definition: EnzymeDefinition): Enzyme;
/** Check a `{ name, site }` extra; throws if it is a string or array. */
export function as_custom_enzyme(spec: CustomEnzyme, who?: string): CustomEnzyme;
/** Extra `{ name, site }` enzymes merged onto the built-in set. */
export function extra_enzymes(
  list?: CustomEnzyme[],
  who?: string,
): { specs: CustomEnzyme[]; enzymes: Enzyme[] };
/** The built-in enzymes plus yours (yours replace a built-in of the same name). */
export function merge_enzymes(custom?: EnzymeDefinition[]): Enzyme[];
/** Check and fill in your `annotate.extra` entries; throws a TypeError naming the bad one. */
export function normalize_extra(
  extra?: ExtraLibrary,
): Required<{ [K in keyof ExtraLibrary]: object[] }>;
export interface RestrictionSite {
  enzyme: string;
  start: number;
  length: number;
  [key: string]: unknown;
}
export const ENZYMES: Enzyme[];
export function find_sites(
  seq: PackedSequence | string,
  options?:
    | boolean
    | { circular?: boolean; enzymes?: Enzyme[]; range?: { start: number; end: number } | null },
): RestrictionSite[];

export interface Match {
  start: number;
  end: number;
  strand?: Strand;
  [key: string]: unknown;
}
export function find_motif(
  seq: PackedSequence | string,
  query: string,
  options?: { circular?: boolean },
): Match[];
export function find_peptide(
  seq: PackedSequence | string,
  query: string,
  options?: { circular?: boolean },
): Match[];
export function find_sequence(
  seq: PackedSequence | string,
  query: string,
  options?: { circular?: boolean; protein?: boolean },
): Match[];
/** A hit from `find`: 0-based half-open, plus identity / coverage (1 for an exact copy). */
export interface FindHit extends Match {
  strand: Strand;
  identity: number;
  coverage: number;
  protein?: boolean;
}
export interface FindOptions {
  circular?: boolean;
  protein?: boolean;
  /** 0..1. Set this, `min_coverage`, or `mode: 'homology'` for approximate matching. */
  min_identity?: number;
  min_coverage?: number;
  mode?: 'exact' | 'homology';
}
/**
 * Copies of a sequence. Exact (IUPAC DNA, or a peptide in six frames) unless homology is asked
 * for. Does not annotate.
 */
export function find(seq: PackedSequence | string, query: string, options?: FindOptions): FindHit[];

export function translate(dna: PackedSequence | string, options?: { to_stop?: boolean }): string;
/**
 * The colors a feature's per-residue color sources give: `bases` (0-based position -> color) and
 * `codons` (position of the middle base -> color). `null` when nothing is colored.
 */
export function compile_residue_colors(
  record: DnaRecord,
  feature: Feature,
  sources: { color?: unknown; codon_color?: unknown },
): { bases: Map<number, string>; codons: Map<number, string> } | null;
export function protein_stats(protein: string): {
  length: number;
  weight: number;
  p_i: number;
  extinction: { reduced: number; oxidized: number };
  gravy: number;
};
/** A site-specific protease: `recognition` marks the cut with `^` (e.g. `ENLYFQ^(G/S)`). */
export interface Protease {
  name: string;
  recognition: string;
  pattern: RegExp;
  /** Residues of a match before the cut. */
  cut: number;
  names: RegExp;
}
/** Where a protease cuts inside a protease-site feature (TEV, HRV 3C, thrombin, ...). */
export interface ProteaseCut {
  feature_id: string;
  protease: Protease;
  /** 0-based position between two bases: the cut precedes base `cut`. */
  cut: number;
  strand: 1 | -1;
  /** The residues matched, e.g. `ENLYFQG`. */
  motif: string;
  /** Residues of `motif` before the cut. */
  at: number;
  /** Bases from the start of the feature, read on its strand, to the cut. */
  offset: number;
}
export const PROTEASES: Protease[];
export function protease_cut(record: DnaRecord, feature: Feature): ProteaseCut | null;
export function find_protease_cuts(
  record: DnaRecord,
  features: Feature[],
): Map<string, ProteaseCut>;
export function reverse_complement<T extends PackedSequence | string>(seq: T): T;
export function write_fasta(
  record: DnaRecord,
  options?: { start?: number; end?: number; line_length?: number },
): string;
export function write_genbank(record: DnaRecord, options?: { date?: Date }): string;

/** Result of converting between 0-based half-open and 1-based inclusive spans. */
export interface ConvertedSpan {
  start: number;
  end: number;
  length: number;
  wraps_origin: boolean;
}
/** 1-based inclusive range with per-segment 1-based coordinates. */
export interface OneBasedSegmentsRange extends ConvertedSpan {
  segments: Segment[];
}
/** Convert a 0-based half-open `{ start, end }` span to 1-based inclusive coordinates. */
export function to_one_based(
  span: Segment,
  options?: number | { length?: number; circular?: boolean },
): ConvertedSpan;
/** Convert a 1-based inclusive `{ start, end }` range to 0-based half-open coordinates. */
export function to_zero_based(range: Segment, length: number, circular?: boolean): ConvertedSpan;
/** Convert a 1-based inclusive range or `{ segments }` spec into 0-based half-open `Segment[]`. */
export function to_zero_based_segments(
  spec: { start?: number; end?: number; segments?: Segment[] },
  length: number,
  circular?: boolean,
  who?: string,
): Segment[];
/** Convert 0-based half-open `Segment[]` (e.g. `feature.segments`) into a 1-based inclusive range. */
export function to_one_based_segments(
  segments: Segment[],
  circular?: boolean,
): OneBasedSegmentsRange;

/** Built-in auto-annotation library shipped with the package. */
export type Library = {
  proteins: NonNullable<ExtraLibrary['proteins']>;
  dna: NonNullable<ExtraLibrary['dna']>;
  primers: NonNullable<ExtraLibrary['primers']>;
  motifs: NonNullable<ExtraLibrary['motifs']>;
};
export const LIBRARY: Library;
