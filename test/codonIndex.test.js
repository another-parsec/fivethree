import { describe, expect, it } from 'vitest';
import { CodonIndex, translation_owners } from '../src/core/codonIndex.js';

const cds = (start, end, id, { strand = 1, type = 'CDS', category, codon_start } = {}) => ({
  id,
  name: `g${id}`,
  type,
  category,
  strand,
  start,
  end,
  segments: [{ start, end }],
  qualifiers: codon_start ? { codon_start: String(codon_start) } : {},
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

  it('deduplicates translations for in-frame sub-features contained in a longer CDS', () => {
    const seq = 'ATG'.repeat(100);
    const fusion = cds(0, 180, 'fusion');
    const tev = cds(30, 51, 'tev', { type: 'misc_feature', category: 'protease' });
    const egfp = cds(51, 150, 'egfp');
    const out_of_frame = cds(52, 148, 'oof');
    const opposite = cds(30, 150, 'rev', { strand: -1 });
    const index = new CodonIndex({ seq }, [fusion, tev, egfp, out_of_frame, opposite]);

    expect(index.has('fusion')).toBe(true);
    expect(index.has('tev')).toBe(false);
    expect(index.has('egfp')).toBe(false);
    expect(index.owner_of('tev')).toBe('fusion');
    expect(index.owner_of('egfp')).toBe('fusion');
    expect(index.codons_for('tev')).toEqual([]);
    expect(index.codons_for('egfp')).toEqual([]);

    // Different reading frame or opposite strand keeps its own translation.
    expect(index.has('oof')).toBe(true);
    expect(index.owner_of('oof')).toBe('oof');
    expect(index.has('rev')).toBe(true);
    expect(index.owner_of('rev')).toBe('rev');
  });

  it('handles reverse-strand containment and identical spans cleanly', () => {
    const outer_rev = cds(0, 120, 'outer_rev', { strand: -1 });
    const inner_rev = cds(30, 90, 'inner_rev', { strand: -1 });
    const oof_rev = cds(30, 91, 'oof_rev', { strand: -1 });
    const same_a = cds(0, 120, 'same_a', { type: 'misc_feature', category: 'tag', strand: -1 });
    const owners = translation_owners([same_a, inner_rev, oof_rev, outer_rev]);

    expect(owners.get('outer_rev')).toBe('outer_rev');
    expect(owners.get('inner_rev')).toBe('outer_rev');
    expect(owners.get('same_a')).toBe('outer_rev');
    expect(owners.get('oof_rev')).toBe('oof_rev');
  });

  it('draws translations for ORFs while letting annotated features win identical spans', () => {
    const seq = 'ATGGCTTAA'.repeat(20);
    const orf = cds(0, 90, 'orf1', { type: 'ORF', category: 'orf' });
    const same_tag = cds(0, 90, 'tag1', { type: 'misc_feature', category: 'tag' });
    const standalone_orf = cds(90, 180, 'orf2', { type: 'ORF', category: 'orf' });
    const index = new CodonIndex({ seq }, [orf, same_tag, standalone_orf]);

    expect(index.has('orf2')).toBe(true);
    expect(index.codons_for('orf2').length).toBe(30);
    expect(index.owner_of('orf1')).toBe('tag1');
    expect(index.has('tag1')).toBe(true);
  });
});
