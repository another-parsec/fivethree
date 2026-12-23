import { describe, expect, it } from 'vitest';
import { AA_NAMES, codon_at, codon_sequence, codons_in_range } from '../src/core/translate.js';
describe('codon lookup', () => {
  const seq = 'ATGGCTTAA'; // Met Ala Stop
  const codons = codons_in_range(seq, 0, 9);
  it('finds the codon covering any of its three bases', () => {
    expect(codon_at(codons, 0).aa).toBe('M');
    expect(codon_at(codons, 2).aa).toBe('M');
    expect(codon_at(codons, 3).aa).toBe('A');
    expect(codon_at(codons, 5).aa).toBe('A');
    expect(codon_at(codons, 8).aa).toBe('*');
  });
  it('returns null outside the translated range', () => {
    expect(codon_at(codons, 9)).toBeNull();
    expect(codon_at(codons_in_range(seq, 3, 9), 1)).toBeNull();
    expect(codon_at([], 0)).toBeNull();
  });
  it('reads the codon on the strand that encodes it', () => {
    expect(codon_sequence(seq, codons[1], 1)).toBe('GCT');
    // The same bases read on the bottom strand are the reverse complement.
    expect(codon_sequence(seq, codons[1], -1)).toBe('AGC');
  });
  it('gives reverse-strand codons their own amino acid and bases', () => {
    const reverse = codons_in_range('TTAGCCCAT', 0, 9, -1); // revcomp = ATGGGCTAA: M G *
    expect(reverse.map((c) => c.aa).join('')).toBe('*GM');
    const first = reverse.find((c) => c.aa === 'M');
    expect(codon_sequence('TTAGCCCAT', first, -1)).toBe('ATG');
  });
  it('names every amino acid it can produce', () => {
    for (const { aa } of codons_in_range('GCTTGGTAAAAAAAT', 0, 15))
      expect(AA_NAMES[aa]).toBeTruthy();
    expect(AA_NAMES['*']).toBe('Stop');
  });
});
