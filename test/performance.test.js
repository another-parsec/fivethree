/**
 * Coarse performance guards. Thresholds are ~5x what a laptop needs, so they only fail on a real
 * regression (e.g. an accidental O(n^2)), not on a slow CI machine.
 */
import { describe, expect, it } from 'vitest';
import { detect_features } from '../src/core/detect.js';
import { pack_lanes } from '../src/core/layout.js';
import { create_feature, create_record } from '../src/core/model.js';
import { visible_features } from '../src/core/featureFilter.js';
import { feature_by_id } from '../src/core/featureIndex.js';
import { parse } from '../src/core/parsers/index.js';
import { pack_dna } from '../src/core/packed.js';
import { find_sites } from '../src/core/restriction.js';
import { find_names, find_motif } from '../src/core/search.js';
import { translate } from '../src/core/translate.js';
import { random_dna } from './helpers/fixtures.js';
async function timed(fn) {
  const start = performance.now();
  const result = await fn();
  return {
    ms: performance.now() - start,
    result,
  };
}
const megabase = random_dna(1_000_000, 7);
const record = (length, circular) =>
  create_record({
    name: 'random',
    seq: random_dna(length, 3),
    topology: circular ? 'circular' : 'linear',
    features: [],
  });
describe('performance', () => {
  it('parses a 1 Mb FASTA file', async () => {
    const text = `>x\n${megabase.match(/.{1,70}/g).join('\n')}\n`;
    const { ms, result } = await timed(() => parse(text));
    expect(result.records[0].seq.length).toBe(1_000_000);
    expect(ms).toBeLessThan(500);
  });
  it('finds restriction sites across 1 Mb', async () => {
    const { ms, result } = await timed(() => find_sites(megabase, false));
    expect(result.length).toBeGreaterThan(1000);
    expect(ms).toBeLessThan(2500);
  });
  it('scans a 50 kb restriction-site window inside a 4 Mb packed sequence in milliseconds', async () => {
    const four_mb = pack_dna(random_dna(4_000_000, 11));
    const { ms, result } = await timed(() =>
      find_sites(four_mb, { circular: true, range: { start: 1_500_000, end: 1_550_000 } }),
    );
    expect(result.length).toBeGreaterThan(100);
    expect(ms).toBeLessThan(250);
  });
  it('translates 1 Mb', async () => {
    const { ms, result } = await timed(() => translate(megabase));
    expect(result.length).toBe(333_333);
    expect(ms).toBeLessThan(500);
  });
  it('searches 1 Mb for an ambiguous motif on both strands', async () => {
    const { ms } = await timed(() => find_motif(megabase, 'GAATTCNNNNGGATCC', true));
    expect(ms).toBeLessThan(500);
  });
  it('packs 5000 features into lanes', () => {
    const items = Array.from(
      {
        length: 5000,
      },
      (_, i) => ({
        id: String(i),
        spans: [[i * 40, i * 40 + 300]],
      }),
    );
    const start = performance.now();
    const { lane_count } = pack_lanes(items);
    expect(lane_count).toBeLessThanOrEqual(8);
    expect(performance.now() - start).toBeLessThan(500);
  });
  it('auto-annotates features in a 10 kb circular plasmid', async () => {
    const { ms } = await timed(() => detect_features(record(10_000, true)));
    expect(ms).toBeLessThan(2000);
  });
  it('auto-annotates features in a 100 kb sequence', async () => {
    const { ms } = await timed(() => detect_features(record(100_000, false)));
    expect(ms).toBeLessThan(10_000);
  }, 30_000);

  it('keeps a 4 Mb genome with 20,000 features responsive', async () => {
    const count = 20_000;
    const features = Array.from({ length: count }, (_, i) =>
      create_feature({
        type: 'CDS',
        name: `gene${i}`,
        segments: [{ start: i * 200, end: i * 200 + 900 }],
        strand: i % 2 ? 1 : -1,
      }),
    );
    const visible = await timed(() =>
      visible_features({ file_features: features, auto_features: [] }),
    );
    expect(visible.ms).toBeLessThan(1000);
    const lanes = await timed(() =>
      pack_lanes(
        features.map((f) => ({ id: f.id, spans: [[f.start, f.end]] })),
        0,
      ),
    );
    expect(lanes.ms).toBeLessThan(500);
    const found = await timed(() => find_names('ACGT', 'gene1999', { features }));
    expect(found.result.length).toBe(11);
    const again = await timed(() => find_names('ACGT', 'gene12', { features }));
    expect(again.ms).toBeLessThan(50);
    const last = features[count - 1];
    const lookups = await timed(() => {
      for (let i = 0; i < 20_000; i++) feature_by_id(features, last.id);
    });
    expect(lookups.ms).toBeLessThan(100);
  }, 30_000);
});
