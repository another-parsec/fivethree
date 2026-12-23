/**
 * Open reading frame detection on both strands, including frames that run across the origin of
 * a circular sequence.
 * @module core/orf
 */
import { create_feature } from './model.js';
import { code_at } from './packed.js';
import { segments_over_end } from './utils.js';
const START = 0b001110; // ATG = A,T,G = 0,3,2 -> (0 << 4) | (3 << 2) | 2
const STOPS = new Set([0b110000, 0b110010, 0b111000]); // TAA, TAG, TGA
const MAX_ORFS = 5000;

/**
 * Longest-ORF scan: in every frame, an ORF opens at the first ATG after the previous stop codon
 * and ends at the next stop codon.
 * @param {import('./model.js').DnaRecord} record
 * @param {{ min_length?: number, require_start?: boolean, strands?: number[] }} [options]
 *   `min_length`: shortest ORF to report, in amino acids. `require_start`: open only at ATG
 *   (otherwise a frame is read from stop codon to stop codon). `strands`: 1 forward, -1 reverse.
 * @returns {import('./model.js').Feature[]}  features of category `orf`, sorted by position
 */
export function find_orfs(
  record,
  { min_length = 100, require_start = true, strands = [1, -1] } = {},
) {
  const { seq } = record;
  const n = seq.length;
  const circular = record.topology === 'circular';
  if (n < 3) return [];

  // A=0 C=1 G=2 T=3, -1 for anything else (such a codon is neither start nor stop).
  // Read straight from the packed bases: no second copy of the sequence.
  const found = [];
  for (const strand of strands) {
    // Base i of the strand being read; the reverse strand is the complement read backwards.
    const base = (i) => {
      const at = strand === 1 ? i % n : n - 1 - (i % n);
      const c = code_at(seq, at);
      return strand === 1 || c < 0 ? c : c ^ 3;
    };
    const limit = circular ? 2 * n : n;
    for (let frame = 0; frame < 3; frame++) {
      let start = require_start ? -1 : frame;
      for (let i = frame; i + 3 <= limit; i += 3) {
        if (start < 0 && i >= n) break; // starts in the first copy only
        const [a, b, c] = [base(i), base(i + 1), base(i + 2)];
        const codon = a < 0 || b < 0 || c < 0 ? -1 : (a << 4) | (b << 2) | c;
        if (start < 0) {
          if (codon === START) start = i;
        } else if (STOPS.has(codon)) {
          const aa = (i - start) / 3;
          if (aa >= min_length && i + 3 - start <= n)
            found.push({
              strand,
              start,
              end: i + 3,
              aa,
            });
          start = require_start || i + 3 >= n ? -1 : i + 3;
        }
      }
    }
  }
  return found
    .sort((x, y) => y.aa - x.aa)
    .slice(0, MAX_ORFS)
    .map((orf) => to_feature(orf, n, circular))
    .sort((x, y) => x.start - y.start || y.end - x.end);
}

/** Convert strand-relative offsets into a forward-strand feature (split when it wraps). */
function to_feature({ strand, start, end, aa }, n, circular) {
  const wraps_origin = end > n;
  let segments;
  if (strand === 1) {
    segments = segments_over_end(start, end, n);
  } else {
    // Oriented offset x lies at forward position n - x; a wrapping frame lists its high piece first.
    segments = wraps_origin
      ? [
          {
            start: 2 * n - end,
            end: n,
          },
          {
            start: 0,
            end: n - start,
          },
        ]
      : [
          {
            start: n - end,
            end: n - start,
          },
        ];
  }
  const frame = `${strand === 1 ? '+' : '-'}${(start % 3) + 1}`;
  return create_feature({
    type: 'ORF',
    name: `ORF ${aa} aa`,
    segments,
    strand,
    circular,
    source: 'orf',
    category: 'orf',
    qualifiers: {
      length: `${aa} aa`,
      frame,
    },
  });
}
