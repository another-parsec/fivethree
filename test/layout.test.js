import { describe, expect, it } from 'vitest';
import { hoist_window, pack_lanes } from '../src/core/layout.js';
import { cluster_sites, spread_labels } from '../src/ui/circularView.js';
describe('pack_lanes', () => {
  it('puts non-overlapping items in one lane', () => {
    const { lanes, lane_count } = pack_lanes([
      {
        id: 'a',
        spans: [[0, 10]],
      },
      {
        id: 'b',
        spans: [[10, 20]],
      },
    ]);
    expect(lane_count).toBe(1);
    expect(lanes.get('a')).toBe(lanes.get('b'));
  });
  it('stacks overlapping items', () => {
    const { lanes, lane_count } = pack_lanes([
      {
        id: 'a',
        spans: [[0, 10]],
      },
      {
        id: 'b',
        spans: [[5, 15]],
      },
      {
        id: 'c',
        spans: [[12, 20]],
      },
    ]);
    expect(lane_count).toBe(2);
    expect(lanes.get('a')).not.toBe(lanes.get('b'));
    expect(lanes.get('c')).toBe(lanes.get('a'));
  });
  it('honors the minimum gap', () => {
    const items = [
      {
        id: 'a',
        spans: [[0, 10]],
      },
      {
        id: 'b',
        spans: [[12, 20]],
      },
    ];
    expect(pack_lanes(items, 0).lane_count).toBe(1);
    expect(pack_lanes(items, 5).lane_count).toBe(2);
  });
  it('gives a multi-span (origin-wrapping) item one lane free for all its spans', () => {
    const { lanes } = pack_lanes([
      {
        id: 'wrap',
        spans: [
          [90, 100],
          [0, 10],
        ],
      },
      {
        id: 'early',
        spans: [[2, 5]],
      },
      {
        id: 'late',
        spans: [[92, 95]],
      },
      {
        id: 'mid',
        spans: [[40, 50]],
      },
    ]);
    expect(lanes.get('early')).not.toBe(lanes.get('wrap'));
    expect(lanes.get('late')).not.toBe(lanes.get('wrap'));
    expect(lanes.get('mid')).toBe(lanes.get('wrap'));
  });
  it('handles an empty list', () => {
    expect(pack_lanes([])).toEqual({
      lanes: new Map(),
      lane_count: 0,
    });
  });
  it('places higher-priority items in earlier lanes even when a lower-priority item starts first', () => {
    const { lanes } = pack_lanes([
      { id: 'orf', spans: [[0, 30]], priority: 1 },
      { id: 'gene', spans: [[10, 20]], priority: 0 },
    ]);
    expect(lanes.get('gene')).toBe(0);
    expect(lanes.get('orf')).toBe(1);
    const hoisted = hoist_window([
      { id: 'orf', spans: [[0, 30]], height: 20, priority: 1 },
      { id: 'gene', spans: [[10, 20]], height: 20, priority: 0 },
    ]);
    expect(hoisted.tops.get('gene')).toBe(0);
    expect(hoisted.tops.get('orf')).toBe(20);
  });
});
describe('cluster_sites', () => {
  const angle_of = (cut) => (cut / 1000) * Math.PI * 2;
  const site = (enzyme, cut) => ({
    enzyme,
    cut,
    start: cut,
    length: 6,
  });
  it('keeps well-separated sites as their own labels', () => {
    const clusters = cluster_sites([site('A', 100), site('B', 500)], angle_of, 0.2);
    expect(clusters.map((c) => c.sites.map((s) => s.enzyme))).toEqual([['A'], ['B']]);
  });
  it('folds a polylinker into one cluster, including across the origin', () => {
    const clusters = cluster_sites(
      [site('EcoRI', 10), site('BamHI', 18), site('HindIII', 990)],
      angle_of,
      0.2,
    );
    expect(clusters).toHaveLength(1);
    expect(clusters[0].sites.map((s) => s.enzyme)).toEqual(['HindIII', 'EcoRI', 'BamHI']);
  });
});
describe('spread_labels', () => {
  const gaps = (labels) => labels.slice(1).map((l, i) => l.y - labels[i].y);
  it('separates labels that start on top of each other and keeps their order', () => {
    const labels = Array.from(
      {
        length: 6,
      },
      () => ({
        y: 100,
      }),
    );
    spread_labels(labels, 0, 500);
    expect(Math.min(...gaps(labels))).toBeGreaterThanOrEqual(14);
    expect(labels.map((l) => l.y)).toEqual([...labels.map((l) => l.y)].sort((a, b) => a - b));
  });
  it('leaves already-spaced labels alone', () => {
    const labels = [
      {
        y: 10,
      },
      {
        y: 60,
      },
      {
        y: 120,
      },
    ];
    spread_labels(labels, 0, 500);
    expect(labels.map((l) => l.y)).toEqual([10, 60, 120]);
  });
  it('pushes labels back up when they would fall below the bottom edge', () => {
    const labels = Array.from(
      {
        length: 5,
      },
      () => ({
        y: 190,
      }),
    );
    spread_labels(labels, 0, 200);
    expect(labels[labels.length - 1].y).toBeLessThanOrEqual(200);
    expect(Math.min(...gaps(labels))).toBeGreaterThanOrEqual(14);
  });
});
