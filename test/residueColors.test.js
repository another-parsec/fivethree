import { describe, expect, it } from 'vitest';
import { parse } from '../src/core.js';
import {
  check_color_source,
  compile_residue_colors,
  merge_residue_colors,
  reading_positions,
} from '../src/core/residueColors.js';

const record_of = async (seq) => (await parse(`>t\n${seq}\n`, { file_name: 't.fasta' })).records[0];
const feature = (start, end, strand = 1) => ({
  id: 'abcdefghi',
  type: 'CDS',
  name: 'x',
  segments: [{ start, end }],
  start,
  end,
  strand,
  qualifiers: {},
});

describe('residue colors', () => {
  it('colors every base of a feature from a function of the index', async () => {
    const record = await record_of('ATGGCCAAATAG');
    const seen = [];
    const table = compile_residue_colors(record, feature(3, 9), {
      color: (i, info) => (seen.push([i, info.start, info.base]), i % 2 ? '#f00' : null),
    });
    expect(seen[0]).toEqual([0, 4, 'G']);
    expect([...table.bases]).toEqual([
      [4, '#f00'],
      [6, '#f00'],
      [8, '#f00'],
    ]);
  });

  it('counts along the reading direction of a reverse-strand feature', async () => {
    const record = await record_of('AAACCCGGG');
    const first_base = [];
    compile_residue_colors(record, feature(3, 6, -1), {
      color: (i, info) => (first_base.push(info.base), null),
    });
    // CCC read on the reverse strand is GGG; index 0 sits at position 5 (0-based).
    expect(first_base).toEqual(['G', 'G', 'G']);
    expect(reading_positions(feature(3, 6, -1), 9)).toEqual([5, 4, 3]);
  });

  it('colors codons, with the amino acid and the three bases', async () => {
    const record = await record_of('ATGGCCAAATAG');
    const aas = [];
    const table = compile_residue_colors(record, feature(0, 12), {
      codon_color: (i, info) => (aas.push(info.aa), ['#111', '#222', '#333', '#444'][i]),
    });
    expect(aas).toEqual(['M', 'A', 'K', '*']);
    expect(table.codons.get(1)).toBe('#111');
    expect(table.bases.get(3)).toBe('#222');
    expect(table.bases.get(5)).toBe('#222');
  });

  it('lets a base color win over the codon color', async () => {
    const record = await record_of('ATGGCC');
    const table = compile_residue_colors(record, feature(0, 6), {
      codon_color: () => '#111',
      color: (i) => (i === 0 ? '#999' : null),
    });
    expect(table.bases.get(0)).toBe('#999');
    expect(table.bases.get(1)).toBe('#111');
  });

  it('accepts arrays, generator functions and other iterables', async () => {
    const record = await record_of('ATGGCC');
    const f = feature(0, 6);
    expect(compile_residue_colors(record, f, { color: [null, 42] })).toBeNull();
    expect(compile_residue_colors(record, f, { color: ['red', 'blue'] }).bases.size).toBe(2);
    const gen = function* ({ count }) {
      for (let i = 0; i < count; i++) yield i < 3 ? 'green' : null;
    };
    expect(compile_residue_colors(record, f, { color: gen }).bases.size).toBe(3);
    expect(compile_residue_colors(record, f, { color: new Set(['red']) }).bases.size).toBe(1);
  });

  it('ignores anything that is not a plain color', async () => {
    const record = await record_of('ATGGCC');
    const table = compile_residue_colors(record, feature(0, 6), {
      color: () => 'red;background:url(x)',
    });
    expect(table).toBeNull();
  });

  it('walks segments, including across the origin', async () => {
    const wrapped = {
      ...feature(7, 2),
      segments: [
        { start: 7, end: 9 },
        { start: 0, end: 2 },
      ],
    };
    expect(reading_positions(wrapped, 9)).toEqual([7, 8, 0, 1]);
  });

  it('merges tables and validates sources', () => {
    const a = { bases: new Map([[1, 'a']]), codons: new Map() };
    const b = {
      bases: new Map([
        [1, 'b'],
        [2, 'c'],
      ]),
      codons: new Map(),
    };
    expect([...merge_residue_colors([a, null, b]).bases]).toEqual([
      [1, 'b'],
      [2, 'c'],
    ]);
    expect(merge_residue_colors([null])).toBeNull();
    expect(() => check_color_source('red', 'color')).toThrow(TypeError);
    expect(() => check_color_source(() => 'red', 'color')).not.toThrow();
    expect(() => check_color_source(null, 'color')).not.toThrow();
  });
});
