import { describe, expect, it } from 'vitest';
import { detect_features } from '../src/core/detect.js';
import { create_feature, create_record } from '../src/core/model.js';
import { reverse_complement } from '../src/core/dna.js';
import { cleavage_products, cut_motif, find_protease_cuts } from '../src/core/protease.js';

// MGSSHHHHHH ENLYFQG MASK*: a His tag, a TEV site and a little protein after it.
const HIS = 'ATGGGCAGCAGCCATCATCATCATCATCAC';
const TEV = 'GAAAACCTGTATTTTCAGGGC';
const TAIL = 'ATGGCGAGCAAATAA';
const CODING = HIS + TEV + TAIL;
const FLANK = 'CCCCCCCCCC';

const tev_feature = (start, end, strand = 1, extra = {}) =>
  create_feature({
    type: 'misc_feature',
    name: 'TEV site',
    segments: [{ start, end }],
    strand,
    ...extra,
  });

describe('protease cuts', () => {
  it('finds the TEV cut between Q and G on the forward strand', () => {
    const record = create_record({ seq: FLANK + CODING + FLANK });
    const start = FLANK.length + HIS.length;
    const site = tev_feature(start, start + TEV.length);
    const cut = find_protease_cuts(record, [site]).get(site.id);
    expect(cut.protease.name).toBe('TEV protease');
    expect(cut_motif(cut)).toBe('ENLYFQ\u2193G');
    expect(cut.cut).toBe(start + 18);
    expect(cut.strand).toBe(1);
  });

  it('finds the cut of a site on the reverse strand', () => {
    const seq = FLANK + reverse_complement(CODING) + FLANK;
    const record = create_record({ seq });
    const start = FLANK.length + TAIL.length;
    const site = tev_feature(start, start + TEV.length, -1);
    const cut = find_protease_cuts(record, [site]).get(site.id);
    expect(cut_motif(cut)).toBe('ENLYFQ\u2193G');
    // Read right to left, the cut sits 18 bases in from the site's right end.
    expect(cut.cut).toBe(start + TEV.length - 18);
    expect(cut.strand).toBe(-1);
  });

  it('reads past a file feature that stops at P1', () => {
    const record = create_record({ seq: FLANK + CODING + FLANK });
    const start = FLANK.length + HIS.length;
    const site = tev_feature(start, start + 18); // ENLYFQ only
    const cut = find_protease_cuts(record, [site]).get(site.id);
    expect(cut.cut).toBe(start + 18);
  });

  it('finds HRV 3C sites and leaves unrelated features alone', () => {
    const three_c = 'CTGGAAGTGCTGTTTCAGGGCCCG'; // LEVLFQGP
    const record = create_record({ seq: FLANK + three_c + FLANK });
    const site = create_feature({
      type: 'misc_feature',
      name: 'PreScission site',
      segments: [{ start: FLANK.length, end: FLANK.length + three_c.length }],
    });
    const other = create_feature({
      type: 'misc_feature',
      name: 'spacer',
      segments: [{ start: FLANK.length, end: FLANK.length + three_c.length }],
    });
    const cuts = find_protease_cuts(record, [site, other]);
    expect(cuts.size).toBe(1);
    const cut = cuts.get(site.id);
    expect(cut.protease.name).toMatch(/3C/);
    expect(cut_motif(cut)).toBe('LEVLFQ\u2193GP');
    expect(cut.cut).toBe(FLANK.length + 18);
  });

  it('splits the protein the site lies in', () => {
    const record = create_record({ seq: FLANK + CODING + FLANK });
    const start = FLANK.length + HIS.length;
    const site = tev_feature(start, start + TEV.length);
    const cds = create_feature({
      type: 'CDS',
      name: 'His-TEV-tail',
      segments: [{ start: FLANK.length, end: FLANK.length + CODING.length }],
    });
    const cut = find_protease_cuts(record, [site, cds]).get(site.id);
    const products = cleavage_products(record, [site, cds], cut);
    expect(products.host).toBe(cds);
    expect(products.n_term).toMatchObject({ from: 1, to: 16, length: 16 });
    expect(products.c_term).toMatchObject({ from: 17, to: 21, length: 5 });
  });

  it('cuts the sites auto-annotation finds', () => {
    const record = create_record({ seq: FLANK + CODING + FLANK });
    const features = detect_features(record).filter((f) => f.category === 'protease');
    expect(features.length).toBeGreaterThan(0);
    const cuts = find_protease_cuts(record, features);
    expect([...cuts.values()].map((c) => c.cut)).toContain(FLANK.length + HIS.length + 18);
  });
});
