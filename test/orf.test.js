import { describe, expect, it } from 'vitest';
import { new_orfs, visible_features } from '../src/core/featureFilter.js';
import { create_feature } from '../src/core/model.js';
import { reverse_complement } from '../src/core/dna.js';
import { find_orfs } from '../src/core/orf.js';
import { feature_codons } from '../src/core/translate.js';
const ORF = `ATG${'GCT'.repeat(120)}TAA`; // 121 aa
const linear = (seq) => ({
  seq,
  topology: 'linear',
});
const circular = (seq) => ({
  seq,
  topology: 'circular',
});
describe('find_orfs', () => {
  it('finds a forward ORF from ATG to the stop codon', () => {
    const [orf, ...rest] = find_orfs(linear(`CCCC${ORF}GGGG`), {
      min_length: 100,
    });
    expect(rest).toHaveLength(0);
    expect(orf).toMatchObject({
      start: 4,
      end: 4 + ORF.length,
      strand: 1,
      category: 'orf',
    });
    expect(orf.qualifiers).toMatchObject({
      length: '121 aa',
      frame: '+2',
    });
  });
  it('finds an ORF on the reverse strand with forward-strand coordinates', () => {
    const [orf] = find_orfs(linear(`CCCC${reverse_complement(ORF)}GGGG`), {
      min_length: 100,
    });
    expect(orf).toMatchObject({
      start: 4,
      end: 4 + ORF.length,
      strand: -1,
    });
  });
  it('respects the minimum length', () => {
    expect(
      find_orfs(linear(ORF), {
        min_length: 122,
      }),
    ).toHaveLength(0);
    expect(
      find_orfs(linear(ORF), {
        min_length: 121,
      }),
    ).toHaveLength(1);
  });
  it('ignores a frame with no stop codon in a linear sequence', () => {
    expect(
      find_orfs(linear(`ATG${'GCT'.repeat(150)}`), {
        min_length: 10,
      }),
    ).toHaveLength(0);
  });
  it.each([1, -1])(
    'finds an ORF that crosses the origin of a circular sequence (strand %i)',
    (strand) => {
      const full = `${ORF}ACGTACGTAC`;
      const rotated = full.slice(200) + full.slice(0, 200);
      const seq = strand === 1 ? rotated : reverse_complement(rotated);
      const [orf, ...rest] = find_orfs(circular(seq), {
        min_length: 100,
      });
      expect(rest).toHaveLength(0);
      expect(orf).toMatchObject({
        wraps_origin: true,
        strand,
      });
      const covered = orf.segments.reduce((sum, s) => sum + s.end - s.start, 0);
      expect(covered).toBe(ORF.length);
      // In order of residue number it reads as the original protein. The one codon cut by the
      // origin has no single place to draw, so it is skipped (rotating by 200 cuts residue 67).
      const codons = feature_codons(seq, orf).sort((x, y) => x.n - y.n);
      expect(codons).toHaveLength(ORF.length / 3 - 1);
      expect(codons[0]).toMatchObject({
        aa: 'M',
        n: 1,
      });
      expect(codons.at(-1)).toMatchObject({
        aa: '*',
        n: ORF.length / 3,
      });
      expect(codons.some((c) => c.n === 67)).toBe(false);
    },
  );
});
describe('new_orfs', () => {
  it('drops an ORF that ends at the same stop codon as an annotated CDS', () => {
    const seq = `CCCC${ORF}GGGG`;
    const [orf] = find_orfs(linear(seq), {
      min_length: 100,
    });
    const cds = create_feature({
      type: 'CDS',
      segments: [
        {
          start: 4 + 30,
          end: 4 + ORF.length,
        },
      ], // starts later, same stop
    });
    expect(new_orfs([orf], [cds])).toHaveLength(0);
    expect(new_orfs([orf], [])).toHaveLength(1);
  });
  it('only appears in visible_features when ORFs are switched on', () => {
    const [orf] = find_orfs(linear(ORF), {
      min_length: 100,
    });
    const state = {
      file_features: [],
      auto_features: [],
      orf_features: [orf],
    };
    expect(visible_features(state)).toHaveLength(0);
    expect(
      visible_features({
        ...state,
        show_orfs: true,
      }),
    ).toHaveLength(1);
    expect(
      visible_features({
        ...state,
        show_orfs: true,
        hidden_kinds: new Set(['orf']),
      }),
    ).toHaveLength(0);
  });
});
describe('feature_codons', () => {
  it('numbers residues from 1 in the direction of translation', () => {
    const seq = 'ATGGCTTAA';
    const forward = feature_codons(
      seq,
      create_feature({
        type: 'CDS',
        segments: [
          {
            start: 0,
            end: 9,
          },
        ],
        name: 'g',
      }),
    );
    expect(forward.map((c) => [c.aa, c.n, c.strand])).toEqual([
      ['M', 1, 1],
      ['A', 2, 1],
      ['*', 3, 1],
    ]);
    const reverse = feature_codons(
      reverse_complement(seq),
      create_feature({
        type: 'CDS',
        strand: -1,
        segments: [
          {
            start: 0,
            end: 9,
          },
        ],
        name: 'g',
      }),
    );
    // Sorted by position, so the start codon (residue 1) is the last one on the forward strand.
    expect(reverse.map((c) => [c.aa, c.n])).toEqual([
      ['*', 3],
      ['A', 2],
      ['M', 1],
    ]);
    expect(reverse.every((c) => c.strand === -1 && c.of === 'g')).toBe(true);
  });
  it('splices joined segments and honors codon_start', () => {
    const seq = 'ATGGCTxxxxTAA'.replace(/x/g, 'C');
    const joined = create_feature({
      type: 'CDS',
      segments: [
        {
          start: 0,
          end: 6,
        },
        {
          start: 10,
          end: 13,
        },
      ],
    });
    expect(
      feature_codons(seq, joined)
        .map((c) => c.aa)
        .join(''),
    ).toBe('MA*');
    const shifted = create_feature({
      type: 'CDS',
      segments: [
        {
          start: 0,
          end: 7,
        },
      ],
      qualifiers: {
        codon_start: '2',
      },
    });
    expect(
      feature_codons('AATGGCT', shifted)
        .map((c) => c.aa)
        .join(''),
    ).toBe('MA');
  });
  it('gives no codons for a very long feature', () => {
    const feature = create_feature({
      type: 'CDS',
      segments: [
        {
          start: 0,
          end: 90,
        },
      ],
    });
    expect(
      feature_codons('A'.repeat(90), feature, {
        max_length: 60,
      }),
    ).toEqual([]);
  });
});
