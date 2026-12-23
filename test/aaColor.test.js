import { describe, expect, it } from 'vitest';
import { aa_kind } from '../src/ui/format.js';
const kinds = (letters) => [...letters].map((aa) => aa_kind(aa, 5));
describe('aa_kind', () => {
  it('puts every residue in one class: hydrophobic, polar, acidic, cysteine or basic', () => {
    expect(new Set(kinds('AVLIMFWGP'))).toEqual(new Set(['hydro']));
    expect(new Set(kinds('STNQY'))).toEqual(new Set(['polar']));
    expect(new Set(kinds('DE'))).toEqual(new Set(['acidic']));
    expect(kinds('C')).toEqual(['cys']);
    expect(new Set(kinds('RKH'))).toEqual(new Set(['basic']));
    expect(kinds('ACDEFGHIKLMNPQRSTVWY').every(Boolean)).toBe(true);
  });
  it('keeps stops and the start methionine apart from their classes', () => {
    expect(aa_kind('*', 5)).toBe('stop');
    expect(aa_kind('M', 1)).toBe('start');
    expect(aa_kind('M', 2)).toBe('hydro');
  });
  it('leaves unknown residues uncolored', () => {
    expect(aa_kind('X', 3)).toBe('');
    expect(aa_kind('', 3)).toBe('');
  });
});
