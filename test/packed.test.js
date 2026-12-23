import { describe, expect, it } from 'vitest';
import { gc_content, reverse_complement } from '../src/core/dna.js';
import { count_in_range, features_in_range, index_features } from '../src/core/featureIndex.js';
import { create_feature } from '../src/core/model.js';
import { pack_dna } from '../src/core/packed.js';

describe('packed DNA', () => {
  it('stores four bases in a byte and keeps ambiguous bases beside it', () => {
    const dna = pack_dna('ACGTNacgt');
    expect(dna.bytes.length).toBe(3);
    expect(dna.bytes[0]).toBe(0b11100100); // T G C A in the low-bits-first byte
    expect(String(dna)).toBe('ACGTNACGT');
    expect(dna.code(0)).toBe(0);
    expect(dna.code(3)).toBe(3);
    expect(dna.code(4)).toBe(-1);
    expect(dna.base(4)).toBe('N');
  });
  it('reads GC and the reverse complement from the bytes', () => {
    const dna = pack_dna('ATGC');
    expect(gc_content(dna)).toBe(0.5);
    expect(String(reverse_complement(dna))).toBe('GCAT');
  });
});

describe('feature index', () => {
  const features = [0, 100, 200].map((start, i) =>
    create_feature({
      type: 'misc_feature',
      name: `F${i}`,
      segments: [{ start, end: start + 30 }],
    }),
  );
  features.push(
    create_feature({
      type: 'misc_feature',
      name: 'Long',
      segments: [{ start: 0, end: 250 }],
    }),
  );
  const index = index_features(features);

  it('returns only the features that touch a window, in list order', () => {
    expect(features_in_range(index, 100, 120).map((f) => f.name)).toEqual(['F1', 'Long']);
    expect(features_in_range(index, 230, 240).map((f) => f.name)).toEqual(['Long']);
    expect(features_in_range(index, 300, 400)).toEqual([]);
  });
  it('counts without walking features that end before the window', () => {
    expect(count_in_range(index, 0, 1000)).toBe(4);
    expect(count_in_range(index, 210, 220, 1)).toBe(1);
  });
});
