import { describe, expect, it } from 'vitest';
import { CodonIndex } from '../src/core/codonIndex.js';

const cds = (start, end, id) => ({
  id,
  name: `g${id}`,
  type: 'CDS',
  strand: 1,
  start,
  end,
  segments: [{ start, end }],
  qualifiers: {},
});

describe('CodonIndex', () => {
  it('translates a feature far into a big record, past any whole-record limit', () => {
    const n = 2_000_000;
    const seq = 'ATG'.repeat(n / 3);
    const features = [];
    for (let i = 0; i < 600; i++) features.push(cds(i * 3000, i * 3000 + 2400, i));
    const last = cds(1_899_999, 1_900_299, 9999);
    features.push(last);
    const index = new CodonIndex({ seq, features, topology: 'linear' }, features);
    expect(index.at(1_900_001)).toMatchObject({ aa: 'M', of: 'g9999' });
    expect(index.in_range(1_899_999, 1_900_029)).toHaveLength(10);
    expect(index.rows(100).has(Math.floor(1_900_100 / 100))).toBe(true);
    expect(index.at(1_950_000)).toBeNull();
  });

  it('lets the feature that starts first win where two overlap', () => {
    const seq = 'ATG'.repeat(100);
    const a = cds(0, 60, 1);
    const b = cds(30, 90, 2);
    const index = new CodonIndex({ seq }, [b, a]);
    const codons = index.in_range(0, 90);
    expect(codons.filter((c) => c.of === 'g1')).toHaveLength(20);
    expect(codons.every((c, i) => i === 0 || c.start >= codons[i - 1].end)).toBe(true);
  });
});
