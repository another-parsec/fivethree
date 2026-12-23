import { describe, expect, it } from 'vitest';
import { gc_content, reverse_complement } from '../src/core/dna.js';
import { DnaWindow, gc_counts, pack_dna } from '../src/core/packed.js';
import { create_record } from '../src/core/model.js';
import { selection_info } from '../src/core/selectionInfo.js';
import { format_number } from '../src/ui/format.js';
import { random_dna } from './helpers/fixtures.js';

const text = random_dna(50_000, 11).slice(0, 49_990) + 'NNRYACGTAC';
const packed = pack_dna(text);
const naive_gc = (s) => {
  let gc = 0;
  let total = 0;
  for (const ch of s) {
    if ('ACGT'.includes(ch)) {
      total++;
      if (ch === 'C' || ch === 'G') gc++;
    }
  }
  return total ? gc / total : 0;
};

describe('packed GC and windows', () => {
  it('counts G+C a byte at a time, like a plain scan (odd edges, ambiguous bases)', () => {
    for (const [a, b] of [
      [0, 50_000],
      [1, 49_999],
      [3, 4],
      [5, 5],
      [7, 1234],
      [49_980, 50_000],
    ]) {
      const { gc, total } = gc_counts(packed, a, b);
      expect(total ? gc / total : 0).toBeCloseTo(naive_gc(text.slice(a, b)), 12);
    }
    expect(gc_content(packed)).toBeCloseTo(naive_gc(text), 12);
  });

  it('reads a window like the string slice, wrapping and reversed', () => {
    const w = new DnaWindow(packed, 100, 30_000);
    expect(w.length).toBe(29_900);
    expect(w.toString()).toBe(text.slice(100, 30_000));
    expect(w.gc()).toBeCloseTo(naive_gc(text.slice(100, 30_000)), 12);
    const wrap = new DnaWindow(packed, 49_000, 500);
    expect(wrap.toString()).toBe(text.slice(49_000) + text.slice(0, 500));
    expect(wrap.reverse_complement().toString()).toBe(reverse_complement(wrap.toString()));
  });

  it('gives selection_info the same numbers for a long range as for the text', () => {
    const record = create_record({ name: 'x', seq: text, topology: 'circular', features: [] });
    const big = selection_info(record, { start: 10, end: 40_000 });
    expect(typeof big.dna).not.toBe('string');
    expect(big.length).toBe(39_990);
    expect(big.gc).toBeCloseTo(naive_gc(text.slice(10, 40_000)), 12);
    expect(big.protein.length).toBe(Math.floor(39_990 / 3));
    expect(String(big.dna)).toBe(text.slice(10, 40_000));
  });

  it('formats numbers with thousands separators', () => {
    expect(format_number(1234567.4)).toBe('1,234,567');
  });
});
