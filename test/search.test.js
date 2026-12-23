import { describe, expect, it } from 'vitest';
import { reverse_complement } from '../src/core/dna.js';
import { create_feature } from '../src/core/model.js';
import {
  find,
  find_names,
  find_peptide,
  find_query,
  find_sequence,
  is_valid_peptide,
  query_kind,
} from '../src/core/search.js';
import { random_dna } from './helpers/fixtures.js';

// ATG GCT TCT GAA = M A S E
const MASE = 'ATGGCTTCTGAA';
describe('query_kind', () => {
  it('reads a query as the mode says', () => {
    expect(query_kind('GAATTC')).toBe('dna');
    expect(query_kind('gaa ttc', 'dna')).toBe('dna');
    expect(query_kind('MKVLAE', 'protein')).toBe('protein');
    expect(query_kind('MKVLAE', 'dna')).toBe(null); // L and E are not nucleotide codes
    expect(query_kind('12 ?', 'dna')).toBe(null);
  });
  it('reads text valid as both the way the mode asks', () => {
    expect(query_kind('ACG', 'dna')).toBe('dna');
    expect(query_kind('ACG', 'protein')).toBe('protein');
    expect(query_kind('ACG1', 'protein')).toBe(null);
  });
  it('knows which letters a peptide may use', () => {
    expect(is_valid_peptide('MASEX*')).toBe(true);
    expect(is_valid_peptide('MAS-E')).toBe(false);
    expect(is_valid_peptide('')).toBe(false);
  });
});
describe('find_peptide', () => {
  it('finds a peptide on the forward strand, as the bases that encode it', () => {
    expect(find_peptide(`G${MASE}CCC`, 'MASE')).toEqual([
      {
        start: 1,
        end: 13,
        strand: 1,
        protein: true,
      },
    ]);
    expect(find_peptide(`G${MASE}CCC`, 'm a s e')).toHaveLength(1); // case and spaces do not matter
  });
  it('finds it on the reverse strand, with forward-strand coordinates', () => {
    const seq = reverse_complement(`G${MASE}CCC`);
    expect(find_peptide(seq, 'MASE')).toEqual([
      {
        start: 3,
        end: 15,
        strand: -1,
        protein: true,
      },
    ]);
  });
  it('matches in every reading frame, overlapping repeats included', () => {
    const seq = 'ATGGCTGCTGCTTAA'; // M A A A *
    const forward = find_peptide(seq, 'AA').filter((h) => h.strand === 1);
    expect(forward.map((h) => h.start)).toEqual([3, 6]);
    expect(find_peptide(`CC${seq}`, 'MAAA')[0].start).toBe(2);
  });
  it('treats X as any residue, B, Z and J as either of two, and * as a stop', () => {
    expect(find_peptide(MASE, 'MAXE')).toHaveLength(1);
    expect(find_peptide(MASE, 'MAXD')).toHaveLength(0);
    expect(find_peptide(`${MASE}TAA`, 'SE*')).toHaveLength(1);
    expect(find_peptide('GATGAA', 'BE')).toHaveLength(1); // D E
    expect(find_peptide('CTTGAA', 'JE')).toHaveLength(1); // L E
  });
  it('finds nothing for a peptide longer than the sequence or text that is not a peptide', () => {
    expect(find_peptide(MASE, 'MASEE')).toEqual([]);
    expect(find_peptide(MASE, 'M-A')).toEqual([]);
    expect(find_peptide(MASE, '')).toEqual([]);
  });
  it('finds a peptide that crosses the origin of a circular sequence only when circular', () => {
    const rotated = `TCTGAA${'CCC'}ATGGCT`; // MASE read from base 9, round the end
    expect(find_peptide(rotated, 'MASE')).toEqual([]);
    expect(
      find_peptide(rotated, 'MASE', {
        circular: true,
      }),
    ).toEqual([
      {
        start: 9,
        end: 6,
        strand: 1,
        protein: true,
      },
    ]);
    // ...once, not again from the copy of the start
    expect(
      find_peptide(rotated, 'MASE', {
        circular: true,
      }),
    ).toHaveLength(1);
  });
  it('finds a reverse-strand peptide that crosses the origin', () => {
    const rotated = reverse_complement(`TCTGAA${'CCC'}ATGGCT`);
    const [hit] = find_peptide(rotated, 'MASE', {
      circular: true,
    });
    expect(hit).toMatchObject({
      strand: -1,
      protein: true,
    });
    expect(hit.end).toBeLessThan(hit.start); // wraps
  });
});
describe('find', () => {
  const mutate = (text, i, base) => text.slice(0, i) + base + text.slice(i + 1);
  it('is exact unless homology is asked for, and reports identity', () => {
    const seq = `${'A'.repeat(10)}GAATTCCC${'T'.repeat(8)}`;
    expect(find(seq, 'GAATTCCC')).toMatchObject([
      { start: 10, end: 18, strand: 1, identity: 1, coverage: 1 },
    ]);
    expect(find(seq, 'GAATACCC')).toEqual([]);
    const fuzzy = find(seq, 'GAATACCC', { min_identity: 0.8 });
    expect(fuzzy).toMatchObject([{ start: 10, end: 18, strand: 1 }]);
    expect(fuzzy[0].identity).toBeCloseTo(7 / 8, 5);
    expect(find(seq, 'GAATACCC', { min_identity: 0.95 })).toEqual([]);
  });
  it('finds a longer DNA copy with a few substitutions', () => {
    const probe = random_dna(120, 7);
    const seq = `${random_dna(40, 1)}${mutate(mutate(probe, 20, 'A'), 80, 'C')}${random_dna(40, 2)}`;
    const hits = find(seq, probe, { min_identity: 0.85 });
    expect(hits.some((h) => h.start === 40 && h.identity < 1 && h.identity >= 0.85)).toBe(true);
    expect(find(seq, probe, { min_identity: 0.99 })).toEqual([]);
  });
  it('finds a peptide with a substitution when protein homology is asked', () => {
    const codon = {
      A: 'GCT',
      C: 'TGT',
      D: 'GAT',
      E: 'GAA',
      F: 'TTT',
      G: 'GGT',
      H: 'CAT',
      I: 'ATT',
      K: 'AAA',
      L: 'TTA',
      M: 'ATG',
      N: 'AAT',
    };
    const pep = 'ACDEFGHIKLMN';
    const dna = [...pep].map((aa) => codon[aa]).join('');
    const mutated = dna.slice(0, 9) + 'TGT' + dna.slice(12); // D -> C at residue 4
    expect(find(`G${mutated}C`, pep, { protein: true })).toEqual([]);
    const hits = find(`G${mutated}C`, pep, { protein: true, min_identity: 0.8 });
    expect(hits[0]).toMatchObject({ start: 1, protein: true });
    expect(hits[0].identity).toBeLessThan(1);
  });
  it('does not annotate: it only returns hits', () => {
    expect(find('AAAAGATTACAAAA', 'GATTACAA', { min_identity: 0.8 })[0]).toMatchObject({
      start: 4,
      end: 12,
    });
  });
  it('rejects a bad threshold', () => {
    expect(() => find('ACGTACGT', 'ACGTACGT', { min_identity: 2 })).toThrow(/0 to 1/);
  });
});
describe('find_sequence', () => {
  it('searches nucleotides, or protein when asked', () => {
    expect(find_sequence(`G${MASE}`, 'GAATTC')).toEqual([]);
    expect(find_sequence(`G${MASE}`, 'TGGCT')[0]).toMatchObject({
      start: 2,
      end: 7,
    });
    expect(find_sequence(`G${MASE}`, 'MASE')).toEqual([]); // not DNA
    expect(
      find_sequence(`G${MASE}`, 'MASE', {
        protein: true,
      })[0],
    ).toMatchObject({
      start: 1,
      protein: true,
    });
    expect(
      find_sequence(`G${MASE}`, 'GCT', {
        protein: true,
      }),
    ).toEqual([]); // no G-C-T peptide
    expect(
      find_sequence(`G${MASE}`, 'AS', {
        protein: true,
      })[0],
    ).toMatchObject({
      start: 4,
    });
  });
});
describe('searching by name', () => {
  // 60 bp: GAATTC (EcoRI) at 10..16 and 40..46
  const seq = `${'A'.repeat(10)}GAATTC${'A'.repeat(24)}GAATTC${'A'.repeat(14)}`;
  const feature = (name, start, end, extra = {}) =>
    create_feature({
      type: 'CDS',
      name,
      segments: [
        {
          start,
          end,
        },
      ],
      ...extra,
    });
  const features = [feature('AmpR', 0, 9), feature('CAT', 20, 30), feature('lacZ alpha', 50, 60)];
  it('finds features by part of their name, in any case', () => {
    expect(
      find_names(seq, 'amp', {
        features,
      }).map((h) => h.label),
    ).toEqual(['AmpR']);
    expect(
      find_names(seq, 'LACZ', {
        features,
      })[0],
    ).toMatchObject({
      start: 50,
      end: 60,
      feature_id: features[2].id,
    });
    expect(
      find_names(seq, 'nothing', {
        features,
      }),
    ).toEqual([]);
  });
  it('also matches a gene or product name of the feature', () => {
    const f = feature('bla', 0, 9, {
      qualifiers: {
        product: 'beta-lactamase',
      },
    });
    expect(
      find_names(seq, 'lactamase', {
        features: [f],
      }),
    ).toHaveLength(1);
  });
  it('finds every site of an enzyme by name, or by the start of it', () => {
    const sites = find_names(seq, 'ecori');
    expect(sites).toHaveLength(2);
    expect(sites[0]).toMatchObject({
      start: 10,
      end: 16,
      label: 'EcoRI',
    });
    expect(find_names(seq, 'EcoR').map((h) => h.label)).toContain('EcoRI');
    expect(find_names(seq, 'Ec')).toEqual([]); // too short to be a prefix
  });
  it('only matches whole names when the text could also be a sequence', () => {
    expect(
      find_names(seq, 'cat', {
        features,
      }),
    ).toHaveLength(1);
    expect(
      find_names(seq, 'cat', {
        features,
        exact: true,
      }),
    ).toHaveLength(1); // CAT is a gene
    expect(
      find_names(seq, 'am', {
        features,
        exact: true,
      }),
    ).toEqual([]); // not whole
  });
  it('combines sequence and name hits, in position order', () => {
    // "GAATTC" is DNA: motif hits on both strands plus nothing by name
    const dna = find_query(seq, 'GAATTC', {
      features,
    });
    expect(dna).toHaveLength(2);
    // Not valid DNA ("AmpR"): found as a name
    expect(
      find_query(seq, 'ampr', {
        features,
      })[0].label,
    ).toBe('AmpR');
    // "CAT" is DNA and a gene name: both are found
    const both = find_query(seq, 'CAT', {
      features,
    });
    expect(both.some((h) => h.label === 'CAT')).toBe(true);
    expect(both.every((h, i) => i === 0 || both[i - 1].start <= h.start)).toBe(true);
    // The mode decides how a sequence is read; names work in both.
    expect(
      find_query(`G${MASE}`, 'MASE', {
        mode: 'dna',
      }),
    ).toEqual([]);
    expect(
      find_query(`G${MASE}`, 'MASE', {
        mode: 'protein',
      }),
    ).toHaveLength(1);
    expect(
      find_query(seq, 'ampr', {
        features,
        mode: 'protein',
      }),
    ).toHaveLength(1);
  });
});
