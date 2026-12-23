import { describe, expect, it } from 'vitest';
import { dedupe_features } from '../src/core/dedupe.js';
import { feature_by_id, index_features } from '../src/core/featureIndex.js';
import { pack_lanes } from '../src/core/layout.js';
import { create_feature } from '../src/core/model.js';
import { build_name_index, match_names } from '../src/core/nameIndex.js';
import { find_names } from '../src/core/search.js';

const feature = (name, start, end, extra = {}) =>
  create_feature({ type: 'CDS', name, segments: [{ start, end }], ...extra });

describe('name index', () => {
  const features = [
    feature('lacZ', 0, 100),
    feature('LacI', 200, 300, { qualifiers: { gene: 'lacI', product: 'Lac repressor' } }),
    feature('ampR', 400, 500),
  ];
  const index = build_name_index(features);
  it('finds part of a name, case-insensitively, in feature order', () => {
    expect(match_names(index, 'lac')).toEqual([0, 1]);
    expect(match_names(index, 'repress')).toEqual([1]);
  });
  it('finds whole names only when asked', () => {
    expect(match_names(index, 'laci', { exact: true })).toEqual([1]);
    expect(match_names(index, 'lac', { exact: true })).toEqual([]);
  });
  it('never matches across two names', () => {
    expect(match_names(index, 'lacz\nlaci')).toEqual([]);
    expect(match_names(index, 'zlac')).toEqual([]);
  });
  it('gives find_names the same hits as a scan', () => {
    const hits = find_names('A'.repeat(600), 'lac', { features });
    expect(hits.map((h) => h.feature_id)).toEqual([features[0].id, features[1].id]);
  });
});

describe('feature_by_id', () => {
  it('looks features up by id, first one winning', () => {
    const a = feature('a', 0, 10);
    const b = feature('b', 20, 30);
    expect(feature_by_id([a, b], b.id)).toBe(b);
    expect(feature_by_id([a, b], 'nope')).toBeUndefined();
    expect(feature_by_id(null, a.id)).toBeUndefined();
  });
  it('is exposed with the range index', () => {
    expect(index_features([]).count).toBe(0);
  });
});

describe('scalable dedupe and lanes', () => {
  it('still drops same-span duplicates, including long and wrapping features', () => {
    const gene = feature('x', 5000, 6000, { type: 'gene' });
    const cds = feature('x', 5000, 6000);
    const far = feature('y', 900000, 901000);
    const long_a = feature('long', 0, 500000);
    const long_b = feature('long', 0, 500000, { type: 'misc_feature' });
    const kept = dedupe_features([gene, cds, far, long_a, long_b]);
    expect(kept).toEqual(
      [cds, far, long_a].sort(
        (p, q) =>
          [gene, cds, far, long_a, long_b].indexOf(p) - [gene, cds, far, long_a, long_b].indexOf(q),
      ),
    );
  });
  it('packs with the same result as before when a wrapping item has spans at both ends', () => {
    const { lanes, lane_count } = pack_lanes([
      {
        id: 'wrap',
        spans: [
          [0, 10],
          [90, 100],
        ],
      },
      { id: 'mid', spans: [[40, 60]] },
      { id: 'clash', spans: [[5, 20]] },
    ]);
    expect(lanes.get('wrap')).toBe(0);
    expect(lanes.get('mid')).toBe(0);
    expect(lanes.get('clash')).toBe(1);
    expect(lane_count).toBe(2);
  });
});
