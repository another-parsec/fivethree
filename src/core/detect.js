/**
 * Auto-annotation: finds well-known features (resistance genes, fluorescent proteins, origins,
 * promoters, tags, primers) with fuzzy matching, so variants and codon-optimized copies count.
 *
 *  - coding features: BLOSUM62 local alignment against six-frame translations
 *  - non-coding features: seeded local DNA alignment on both strands
 *  - primers: mismatch-tolerant scan with an exact 3' end
 *  - tags: exact peptide motifs in six-frame translation
 *  - patterns: His runs ("8xHis") and Gly/Ser or rigid repeat linkers, named by what they are
 *
 * `mode: 'exact'` skips alignment: only perfect copies are reported, which is much faster.
 * @module core/detect
 */
import {
  DNA_SCORING,
  PROTEIN_SCORING,
  cached_kmer_index,
  dna_seed_length,
  find_approximate_matches,
  kmer_words,
  scan_mismatches,
} from './align.js';
import { interval_overlap, oriented_to_forward, segments_over_end } from './utils.js';
import { reverse_complement } from './dna.js';
import { without_duplicates } from './dedupe.js';
import { create_feature } from './model.js';
import { DnaReader, as_packed } from './packed.js';
import { segment_span, translation_segments } from './translate.js';
import { LIBRARY } from '../data/features.js';
import { normalize_extra } from './extraLibrary.js';
const PROTEIN_K = 3;
const MIN_PARTIAL_RESIDUES = 40;
const MIN_PARTIAL_COVERAGE = 0.5;

/**
 * @typedef {Object} DetectOptions
 * @property {number} [min_identity]   override the per-feature identity threshold (0..1)
 * @property {number} [min_coverage]   override the per-feature coverage threshold (0..1)
 * @property {boolean} [allow_partial] also report truncated copies of coding features
 * @property {'homology'|'exact'} [mode]  'homology' (default) tolerates mismatches and codon
 *   changes; 'exact' reports only perfect copies (the protein or DNA must match letter for letter)
 * @property {Partial<typeof LIBRARY>} [extra]  extra library entries to search for
 */

function merge_library(extra = {}) {
  extra = normalize_extra(extra);
  return {
    proteins: [...LIBRARY.proteins, ...(extra.proteins ?? [])],
    dna: [...LIBRARY.dna, ...(extra.dna ?? [])],
    motifs: [...LIBRARY.motifs, ...(extra.motifs ?? [])],
    primers: [...LIBRARY.primers, ...(extra.primers ?? [])],
  };
}
function hit(entry, span, strand, extras = {}) {
  return {
    entry,
    start: span.start,
    end: span.end,
    strand,
    ...extras,
  };
}
function detect_proteins(text, entries, options, n, segments) {
  const hits = [];
  for (const entry of entries) {
    const min_identity = options.min_identity ?? entry.min_identity ?? 0.8;
    const min_coverage = options.min_coverage ?? entry.min_coverage ?? 0.85;
    const partial_allowed =
      options.allow_partial && entry.sequence.length > MIN_PARTIAL_RESIDUES * 2;
    const effective_coverage = partial_allowed
      ? Math.min(
          min_coverage,
          Math.max(MIN_PARTIAL_COVERAGE, MIN_PARTIAL_RESIDUES / entry.sequence.length),
        )
      : min_coverage;
    const min_seg_len = Math.floor(entry.sequence.length * effective_coverage * 0.9);
    const index = cached_kmer_index(entry.sequence, PROTEIN_K);
    for (const seg of segments) {
      if (seg.aa.length < min_seg_len) continue;
      const matches = find_approximate_matches(seg.aa, entry.sequence, {
        scoring: PROTEIN_SCORING,
        k: PROTEIN_K,
        index,
        min_identity,
        min_coverage: effective_coverage,
      });
      for (const m of matches) {
        const found = protein_hit(text, entry, seg, m);
        if (found.start < n) hits.push(found); // starts past n = duplicate from the circular extension
      }
    }
  }
  return hits;
}
function protein_hit(seq, entry, seg, m) {
  const reaches_end = m.query_end === seg.aa.length;
  let { start, end } = segment_span(seg, m.query_start, m.query_end);
  if (reaches_end && m.ref_end === entry.sequence.length) {
    if (seg.strand === 1) {
      if (end + 3 <= seq.length) end += 3; // stop codon
    } else if (start - 3 >= 0) start -= 3;
  }
  return hit(
    entry,
    {
      start,
      end,
    },
    seg.strand,
    {
      identity: m.identity,
      coverage: m.coverage,
      score: m.score,
      partial: m.coverage < 0.95,
    },
  );
}
function detect_dna(seq, entries, circular, options) {
  const longest = Math.max(0, ...entries.map((e) => e.sequence.length));
  const packed = as_packed(seq) ?? seq;
  const extended = circular ? packed.length + longest : packed.length;
  const forward_text =
    circular && packed.bytes ? new DnaReader(packed, { length: extended }) : packed;
  const reverse_text = packed.bytes
    ? new DnaReader(packed, { length: extended, reverse: true })
    : packed;
  const total = forward_text.length;
  const hits = [];
  // Every entry seeds against the same two texts, so read each once per seed size.
  const words = new Map();
  const words_of = (strand, text, k) => {
    const key = `${strand}:${k}`;
    if (!words.has(key)) words.set(key, kmer_words(text, k));
    return words.get(key);
  };
  for (const entry of entries) {
    const params = {
      scoring: DNA_SCORING,
      k: dna_seed_length(entry.sequence.length),
      min_identity: options.min_identity ?? entry.min_identity ?? 0.85,
      min_coverage: options.min_coverage ?? entry.min_coverage ?? 0.8,
    };
    for (const strand of [1, -1]) {
      const text = strand === 1 ? forward_text : reverse_text;
      const query_words = words_of(strand, text, params.k);
      for (const m of find_approximate_matches(text, entry.sequence, {
        ...params,
        dna: true,
        query_words,
      })) {
        const { start, end } = oriented_to_forward(m.query_start, m.query_end, strand, total);
        if (start >= seq.length) continue; // duplicate of a hit found at the start of the circle
        hits.push(
          hit(
            entry,
            {
              start,
              end,
            },
            strand,
            {
              identity: m.identity,
              coverage: m.coverage,
              score: m.score,
              partial: m.coverage < 0.95,
            },
          ),
        );
      }
    }
  }
  return hits;
}
function detect_primers(seq, entries) {
  const packed = as_packed(seq);
  // Plain strings scan faster than reading packed bases one at a time.
  const forward = packed ? packed.slice() : seq;
  const reverse = packed
    ? new DnaReader(packed, { reverse: true }).slice()
    : reverse_complement(seq);
  const hits = [];
  for (const entry of entries) {
    const length = entry.sequence.length;
    const params = {
      max_mismatches: length >= 24 ? 3 : 2,
      exact3: 5,
    };
    for (const strand of [1, -1]) {
      const text = strand === 1 ? forward : reverse;
      for (const m of scan_mismatches(text, entry.sequence, params)) {
        const { start, end } = oriented_to_forward(m.start, m.end, strand, seq.length);
        hits.push(
          hit(
            entry,
            {
              start,
              end,
            },
            strand,
            {
              identity: 1 - m.mismatches / length,
              score: length - m.mismatches * 3,
            },
          ),
        );
      }
    }
  }
  return hits;
}
function detect_motifs(segments, entries) {
  const hits = [];
  for (const entry of entries) {
    for (const seg of segments) {
      for (
        let at = seg.aa.indexOf(entry.peptide);
        at !== -1;
        at = seg.aa.indexOf(entry.peptide, at + 1)
      ) {
        hits.push(
          hit(entry, segment_span(seg, at, at + entry.peptide.length), seg.strand, {
            identity: 1,
            score: entry.peptide.length * 4,
          }),
        );
      }
    }
  }
  return hits;
}

const HIS_RUN = /H{6,}/g;
const GLY_SER_RUN = /[GS]{10,}/g;
const RIGID_RUN = /(?:EAAAK){2,}|(?:AP){5,}|(?:PA){5,}/g;
const MAX_UNIT = 6;
const MIN_LINKER = 10;

/** The shortest repeating unit of a run, e.g. SSGSSGSSG -> SSG; 0 if it repeats nowhere. */
function repeat_unit(run) {
  for (let p = 1; p <= Math.min(MAX_UNIT, Math.floor(run.length / 2)); p++) {
    let periodic = true;
    for (let i = p; i < run.length && periodic; i++) periodic = run[i] === run[i - p];
    if (periodic) return p;
  }
  return 0;
}
/** The longest tandem repeat (a unit of up to MAX_UNIT residues, two or more copies) in a run. */
function longest_tandem(run) {
  let best = null;
  for (let p = 1; p <= MAX_UNIT; p++) {
    for (let i = 0; i + 2 * p <= run.length; i++) {
      let end = i + p;
      while (end < run.length && run[end] === run[end - p]) end++;
      const length = Math.floor((end - i) / p) * p; // whole copies only
      if (length < 2 * p || (best && length <= best.length)) continue;
      // Spare residues leave the copies free to slide: line them up so the unit ends in Ser,
      // as linker units are written ((GGGGS)n, (GS)n), else keep them at the left.
      const slack = end - i - length;
      let shift = 0;
      while (shift < slack && run[i + shift + p - 1] !== 'S') shift++;
      if (run[i + shift + p - 1] !== 'S') shift = 0;
      best = { start: i + shift, length, unit: run.slice(i + shift, i + shift + p) };
    }
  }
  return best;
}
/**
 * Split a Gly/Ser run into the repeats it is made of, so "(GS)6" followed by "(GGGGS)3" stays two
 * linkers. A run with no repeat of at least MIN_LINKER residues is one irregular linker.
 * @returns {{ start: number, length: number, unit: string }[]}  `unit` is '' when irregular
 */
function linker_pieces(run, offset = 0) {
  const best = longest_tandem(run);
  if (!best || best.length < MIN_LINKER)
    return run.length >= MIN_LINKER ? [{ start: offset, length: run.length, unit: '' }] : [];
  return [
    ...linker_pieces(run.slice(0, best.start), offset),
    { ...best, start: offset + best.start },
    ...linker_pieces(run.slice(best.start + best.length), offset + best.start + best.length),
  ];
}
/** A unit as linkers are written: GGGGS -> G4S (runs of three or more), GGS and SSG unchanged. */
const compact_unit = (unit) => unit.replace(/(.)\1{2,}/g, (run, c) => c + run.length);
const pattern_entry = (name, category) => ({
  name,
  type: 'misc_feature',
  category,
});

/**
 * Smart detection of sequence patterns no library lists: a run of six or more His is an "NxHis"
 * tag, a run of Gly/Ser is a flexible linker (named by its repeat unit, "(SSG)4 linker"), and
 * EAAAK or Ala-Pro repeats are rigid linkers. Read from the six-frame translation, so codon
 * choice does not matter.
 */
function detect_patterns(segments) {
  const hits = [];
  const add = (seg, at, to, entry, bonus = 1) =>
    hits.push(
      hit(entry, segment_span(seg, at, to), seg.strand, {
        identity: 1,
        score: (to - at) * 4 + bonus, // a hair above a library motif over the same residues
      }),
    );
  for (const seg of segments) {
    for (const m of seg.aa.matchAll(HIS_RUN))
      add(seg, m.index, m.index + m[0].length, pattern_entry(`${m[0].length}xHis`, 'tag'));
    for (const m of seg.aa.matchAll(GLY_SER_RUN)) {
      for (const piece of linker_pieces(m[0], m.index)) {
        const { unit, length } = piece;
        let name = `Gly/Ser linker (${length} aa)`;
        if (unit.length === 1) name = `poly-${unit === 'G' ? 'Gly' : 'Ser'} linker (${length} aa)`;
        else if (unit) name = `(${compact_unit(unit)})${length / unit.length} linker`;
        add(seg, piece.start, piece.start + length, pattern_entry(name, 'linker'));
      }
    }
    for (const m of seg.aa.matchAll(RIGID_RUN)) {
      const p = repeat_unit(m[0]);
      const name = `(${m[0].slice(0, p)})${m[0].length / p} rigid linker`;
      add(seg, m.index, m.index + m[0].length, pattern_entry(name, 'linker'));
    }
  }
  return hits;
}

/** Exact search: protein entries by their translation, no alignment. */
function detect_proteins_exact(text, entries, n, segments) {
  const hits = [];
  for (const entry of entries) {
    const length = entry.sequence.length;
    for (const seg of segments) {
      for (
        let at = seg.aa.indexOf(entry.sequence);
        at !== -1;
        at = seg.aa.indexOf(entry.sequence, at + 1)
      ) {
        const found = protein_hit(text, entry, seg, {
          query_start: at,
          query_end: at + length,
          ref_end: length,
          identity: 1,
          coverage: 1,
          score: length * 5,
        });
        if (found.start < n) hits.push(found);
      }
    }
  }
  return hits;
}

/** Exact search: DNA entries and primers, on both strands, no alignment. */
function detect_dna_exact(seq, entries, circular) {
  const longest = Math.max(0, ...entries.map((e) => e.sequence.length));
  const packed = as_packed(seq);
  const extended = circular ? seq.length + longest : seq.length;
  const forward = packed
    ? new DnaReader(packed, { length: extended }).slice(0, extended)
    : circular
      ? seq + seq.slice(0, longest)
      : seq;
  const reverse = reverse_complement(forward.slice(0, seq.length));
  const reverse_text = circular ? reverse + reverse.slice(0, longest) : reverse;
  const n = seq.length;
  const hits = [];
  for (const entry of entries) {
    const target = entry.sequence.toUpperCase();
    const length = target.length;
    for (const strand of [1, -1]) {
      const text = strand === 1 ? forward : reverse_text;
      for (let at = text.indexOf(target); at !== -1 && at < n; at = text.indexOf(target, at + 1)) {
        // On the reverse strand a copy that wraps the origin of a circle starts before base 0.
        const start = strand === 1 ? at : (((n - at - length) % n) + n) % n;
        hits.push(
          hit(
            entry,
            {
              start,
              end: start + length,
            },
            strand,
            {
              identity: 1,
              coverage: 1,
              score: length,
            },
          ),
        );
      }
    }
  }
  return hits;
}
/** Keep the best-scoring hit among hits that cover mostly the same bases. */
function resolve_overlaps(hits) {
  const sorted = [...hits].sort((a, b) => b.score - a.score);
  const kept = [];
  for (const candidate of sorted) {
    const redundant = kept.some((other) => {
      const shared = interval_overlap(candidate, other);
      const smaller = Math.min(candidate.end - candidate.start, other.end - other.start);
      const same_kind = other.entry.category === candidate.entry.category;
      return shared / smaller > 0.6 && (same_kind || other.entry.name === candidate.entry.name);
    });
    if (!redundant) kept.push(candidate);
  }
  return kept;
}
function covered_by_file_feature(candidate, features) {
  const length = candidate.end - candidate.start;
  return features.some(
    (f) =>
      f.source === 'file' &&
      f.type === candidate.entry.type &&
      f.segments.some((s) => interval_overlap(candidate, s) / length > 0.8),
  );
}
function to_feature(h, seq_length, circular) {
  const { entry } = h;
  const segments = segments_over_end(h.start, h.end, seq_length);
  const note =
    h.identity < 1 ? `${Math.round(h.identity * 100)}% identity to ${entry.name}` : undefined;
  return create_feature({
    type: entry.type,
    name: entry.name,
    segments,
    strand: h.strand,
    source: 'auto',
    category: entry.category,
    identity: h.identity,
    partial: h.partial || undefined,
    qualifiers: note
      ? {
          note,
        }
      : {},
    circular,
  });
}

const GROUPS = ['proteins', 'dna', 'primers', 'motifs'];

/**
 * @typedef {Object} DetectShard
 * @property {number} [shard]   which slice of the library to search (0-based)
 * @property {number} [shards]  how many slices the library is split into between workers
 */

/**
 * Search a record for library matches: the expensive half of `detect_features`. With `shards`,
 * only every `shards`-th library entry is searched, so several workers can each take a slice and
 * their results be joined by `finish_detection`. Hits refer to library entries by position, so they
 * pass through `postMessage` without copying the sequences.
 * @param {import('./model.js').DnaRecord} record
 * @param {DetectOptions} [options]
 * @param {DetectShard} [slice]
 * @returns {Object[]}  hits for `finish_detection`
 */
export function detect_hits(record, options = {}, { shard = 0, shards = 1 } = {}) {
  const circular = record.topology === 'circular';
  const library = merge_library(options.extra);
  const seq = as_packed(record.seq) ?? record.seq;

  // Entries take turns across the slices, searched or skipped by their place in the library.
  let place = 0;
  const mine = (entries) => entries.filter(() => place++ % shards === shard);
  const proteins = mine(library.proteins);
  const dna = mine(library.dna);
  const primers = mine(library.primers);
  const first = shard === 0; // the cheap passes (tags, patterns) run in one slice only

  // On circular records genes may span the origin, so the search reads past the end into the start.
  const longest_gene = Math.max(0, ...library.proteins.map((e) => e.sequence.length)) * 3;
  const protein_text =
    circular && seq.bytes ? new DnaReader(seq, { length: seq.length + longest_gene }) : seq;
  const segments = translation_segments(protein_text, {
    min_length: 4,
  });
  const exact = options.mode === 'exact';
  const hits = [
    ...(exact
      ? detect_proteins_exact(protein_text, proteins, seq.length, segments)
      : detect_proteins(protein_text, proteins, options, seq.length, segments)),
    ...(exact
      ? detect_dna_exact(seq, [...dna, ...primers], circular)
      : [...detect_dna(seq, dna, circular, options), ...detect_primers(seq, primers)]),
    ...(first ? detect_motifs(segments, library.motifs) : []),
    ...(first ? detect_patterns(segments) : []),
  ];
  const place_of = new Map();
  for (const [rank, group] of GROUPS.entries())
    for (const [index, entry] of library[group].entries()) place_of.set(entry, [rank, index]);
  return hits.map(({ entry, ...rest }) => {
    const ref = place_of.get(entry);
    return ref ? { ...rest, ref } : { ...rest, entry }; // patterns are not in the library
  });
}

/**
 * Turn the hits from `detect_hits` (from one call, or from every slice) into features: resolve
 * overlaps, drop what the file already annotates, and place them on the record.
 * @param {import('./model.js').DnaRecord} record
 * @param {DetectOptions} options
 * @param {Object[]} hits
 * @returns {import('./model.js').Feature[]}
 */
export function finish_detection(record, options, hits) {
  const circular = record.topology === 'circular';
  const library = merge_library(options.extra);
  const length = record.seq.length;
  // Library order first, so ties between equal scores resolve the same however the work was split.
  const ordered = hits
    .map((h) => ({ ...h, entry: h.entry ?? library[GROUPS[h.ref[0]]][h.ref[1]] }))
    .sort((a, b) => (a.ref?.[0] ?? 9) - (b.ref?.[0] ?? 9) || (a.ref?.[1] ?? 0) - (b.ref?.[1] ?? 0));
  const found = resolve_overlaps(ordered)
    .filter((h) => !covered_by_file_feature(h, record.features))
    .map((h) => to_feature(h, length, circular));
  return without_duplicates(record.features, found).sort((a, b) => a.start - b.start);
}

/**
 * Detect common features in a record.
 * Auto features never replace features that came from the file, nor repeat one (see `core/dedupe`).
 * @param {import('./model.js').DnaRecord} record
 * @param {DetectOptions} [options]
 * @returns {import('./model.js').Feature[]}
 */
export function detect_features(record, options = {}) {
  return finish_detection(record, options, detect_hits(record, options));
}
