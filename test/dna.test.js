import { describe, expect, it } from 'vitest';
import {
  gc_content,
  iupac_to_regex,
  melting_temp,
  reverse_complement,
  slice_circular,
} from '../src/core/dna.js';
import { uppercase_compact, uppercase_letters } from '../src/core/utils.js';
import { translate, translate_range, translation_segments } from '../src/core/translate.js';
import {
  extinction_coefficient,
  isoelectric_point,
  molecular_weight,
  protein_stats,
} from '../src/core/protein.js';
import { BLOSUM62 } from '../src/core/align.js';
describe('dna helpers', () => {
  it('reverse-complements including IUPAC codes', () => {
    expect(reverse_complement('ATGC')).toBe('GCAT');
    expect(reverse_complement('GAATTC')).toBe('GAATTC');
    expect(reverse_complement('RYN')).toBe('NRY');
  });
  it('keeps letters and uppercases them', () => {
    expect(uppercase_letters('  1 atgc\n 11 ggTa  ')).toBe('ATGCGGTA');
    expect(uppercase_letters('Met*')).toBe('MET');
  });
  it('drops whitespace and uppercases the rest', () => {
    expect(uppercase_compact(' mk v\n* ')).toBe('MKV*');
  });
  it('computes GC content and melting temperature', () => {
    expect(gc_content('GGCC')).toBe(1);
    expect(gc_content('ATGC')).toBe(0.5);
    expect(melting_temp('ATGCATGCATGC')).toBeGreaterThan(20);
    expect(melting_temp('ATGCATGCATGC')).toBeLessThan(50);
  });
  it('expands IUPAC patterns to regex', () => {
    expect(new RegExp(iupac_to_regex('GTYRAC')).test('GTTAAC')).toBe(true);
    expect(() => iupac_to_regex('GTX')).toThrow();
  });
  it('slices across the origin of a circular sequence', () => {
    expect(slice_circular('ABCDEFG', 5, 2)).toBe('FGAB');
    expect(slice_circular('ABCDEFG', 1, 3)).toBe('BC');
  });
});
describe('translation', () => {
  it('translates with the standard code', () => {
    expect(translate('ATGGCCTAA')).toBe('MA*');
    expect(
      translate('ATGGCCTAAGGG', {
        to_stop: true,
      }),
    ).toBe('MA');
    expect(translate('ATGNNN')).toBe('MX');
  });
  it('translates reverse-strand ranges', () => {
    // Reverse complement of CATTTA is TAAATG; reading TAA ATG gives stop then Met.
    expect(translate_range('GGCATTTAGG', 2, 8, -1)).toBe('*M');
  });
  it('splits six-frame translation at stop codons with forward coordinates', () => {
    const seq = `AA${'ATG'.repeat(3)}${'GCC'.repeat(7)}TAA`;
    const [forward] = translation_segments(seq, {
      min_length: 5,
    }).filter((s) => s.strand === 1 && s.frame === 2);
    expect(forward.aa.startsWith('MMM')).toBe(true);
    expect(seq.slice(forward.start, forward.start + 3)).toBe('ATG');
  });
});
describe('protein properties', () => {
  const ubiquitin = 'MQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG';
  it('matches known ubiquitin values', () => {
    expect(molecular_weight(ubiquitin)).toBeCloseTo(8564.8, 0);
    expect(isoelectric_point(ubiquitin)).toBeGreaterThan(6.3);
    expect(isoelectric_point(ubiquitin)).toBeLessThan(6.9);
  });
  it('computes extinction coefficient from W, Y and C', () => {
    expect(extinction_coefficient('WYCC')).toEqual({
      reduced: 6990,
      oxidized: 7115,
    });
  });
  it('summarizes a protein', () => {
    const stats = protein_stats(`${ubiquitin}*`);
    expect(stats.length).toBe(76);
    expect(stats.gravy).toBeLessThan(0);
  });
});
describe('BLOSUM62 table', () => {
  it('is symmetric with the expected anchors', () => {
    for (const a of Object.keys(BLOSUM62)) {
      for (const b of Object.keys(BLOSUM62)) expect(BLOSUM62[a][b]).toBe(BLOSUM62[b][a]);
    }
    expect(BLOSUM62.W.W).toBe(11);
    expect(BLOSUM62.A.A).toBe(4);
    expect(BLOSUM62.W.C).toBe(-2);
  });
});
