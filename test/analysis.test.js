import { describe, expect, it } from 'vitest';
import { enzyme_conditions } from '../src/core/enzymeMeta.js';
import { pack_dna } from '../src/core/packed.js';
import {
  COMMON_ENZYMES,
  ENZYMES,
  cut_counts,
  filter_sites,
  find_sites,
  non_cutters,
  select_sites,
} from '../src/core/restriction.js';
import { find_motif } from '../src/core/search.js';
import { load_record, random_dna } from './helpers/fixtures.js';
describe('restriction sites', () => {
  it('records NEB heat inactivation, incubation temperature, and methylation', () => {
    const missing = ENZYMES.filter((enzyme) => !enzyme_conditions(enzyme.name)).map(
      (enzyme) => enzyme.name,
    );
    expect(missing).toEqual([]);
    const eco = ENZYMES.find((enzyme) => enzyme.name === 'EcoRI');
    const bam = ENZYMES.find((enzyme) => enzyme.name === 'BamHI');
    expect(eco).toMatchObject({ heat: 65, minutes: 20, temp: 37, methyl: ['cpg-some'] });
    expect(bam.heat).toBe(null);
    expect(ENZYMES.find((enzyme) => enzyme.name === 'BclI').methyl).toContain('dam');
    expect(ENZYMES.find((enzyme) => enzyme.name === 'SwaI').temp).toBe(25);
    expect(ENZYMES.find((enzyme) => enzyme.name === 'TaqI').temp).toBe(65);
    expect(ENZYMES.find((enzyme) => enzyme.name === 'SfiI').temp).toBe(50);
  });
  it('reports cut positions for palindromic and Type IIS enzymes', () => {
    const [eco] = find_sites('AAAGAATTCAAA', {
      enzymes: ENZYMES.filter((e) => e.name === 'EcoRI'),
    });
    expect(eco).toMatchObject({
      start: 3,
      strand: 1,
      cut: 4,
    });
    const seq = 'AAGGTCTCAAAAAAAAAA';
    const [bsaI] = find_sites(seq, {
      enzymes: ENZYMES.filter((e) => e.name === 'BsaI'),
    });
    expect(bsaI).toMatchObject({
      start: 2,
      strand: 1,
      cut: 9,
    });

    // The bottom strand is cut elsewhere for a sticky end: 5' overhang (+), 3' overhang (-), blunt (0).
    expect(eco.overhang).toBe(4);
    expect(bsaI.overhang).toBe(4);
    const [kpn] = find_sites('AAGGTACCAA', {
      enzymes: ENZYMES.filter((e) => e.name === 'KpnI'),
    });
    expect(kpn.overhang).toBe(-4);
    const [sma] = find_sites('AACCCGGGAA', {
      enzymes: ENZYMES.filter((e) => e.name === 'SmaI'),
    });
    expect(sma.overhang).toBe(0);
    const reverse = find_sites('TTTTTTTTTTGAGACCTT', {
      enzymes: ENZYMES.filter((e) => e.name === 'BsaI'),
    });
    expect(reverse[0]).toMatchObject({
      strand: -1,
    });
  });
  it('finds sites that span the origin of circular sequences only when circular', () => {
    const eco = ENZYMES.filter((e) => e.name === 'EcoRI');
    expect(
      find_sites('AATTCAAAAG', {
        enzymes: eco,
      }),
    ).toHaveLength(0);
    expect(
      find_sites('AATTCAAAAG', {
        enzymes: eco,
        circular: true,
      }),
    ).toHaveLength(1);
  });
  it('matches the known unique cutters of pUC19', async () => {
    const record = await load_record('L09137.gb');
    const sites = find_sites(record.seq, {
      circular: true,
    });
    const counts = cut_counts(sites);
    for (const name of [
      'EcoRI',
      'HindIII',
      'BamHI',
      'SacI',
      'KpnI',
      'SmaI',
      'XbaI',
      'SalI',
      'PstI',
      'SphI',
      'NdeI',
      'AatII',
    ]) {
      expect(counts.get(name), name).toBe(1);
    }
    expect(filter_sites(sites, 'unique').every((s) => counts.get(s.enzyme) === 1)).toBe(true);
    const known = new Set(ENZYMES.map((e) => e.name));
    expect(COMMON_ENZYMES.length).toBe(20);
    for (const name of COMMON_ENZYMES) expect(known.has(name), name).toBe(true);
    const common = filter_sites(sites, 'common');
    expect(common.length).toBeGreaterThan(0);
    expect(common.every((s) => COMMON_ENZYMES.includes(s.enzyme))).toBe(true);
    expect(new Set(common.map((s) => s.enzyme))).toEqual(
      new Set([...counts.keys()].filter((name) => COMMON_ENZYMES.includes(name))),
    );
    expect(non_cutters(sites)).toContain('NotI');
    expect(counts.has('NotI')).toBe(false);
  });

  it('matches full-sequence find_sites when limited to a range (linear, circular, wrapped, Type IIS)', () => {
    const raw = random_dna(4000, 42);
    // Insert a Type IIS site (BbsI) right near a range boundary, plus an ambiguous N run.
    const seq = `${raw.slice(0, 1000)}GAAGACAAAAAA${raw.slice(1012, 2000)}NNNNNGGATCCNNNNN${raw.slice(2016)}`;
    const packed = pack_dna(seq);
    const full_linear = find_sites(packed, { circular: false });
    const full_circular = find_sites(packed, { circular: true });

    const normalize = (list) =>
      [...list].sort(
        (a, b) => a.start - b.start || a.enzyme.localeCompare(b.enzyme) || a.strand - b.strand,
      );

    for (const range of [
      { start: 0, end: 500 },
      { start: 1006, end: 1500 }, // BbsI starts at 1000, cuts at 1008 (inside range!)
      { start: 1990, end: 2030 }, // straddles NNNNN + BamHI + NNNNN
      { start: 3500, end: seq.length },
    ]) {
      expect(normalize(find_sites(packed, { circular: false, range }))).toEqual(
        normalize(select_sites(full_linear, { filter: 'all', within: range })),
      );
    }

    for (const range of [
      { start: 0, end: 200 },
      { start: 1006, end: 1200 },
      { start: seq.length - 80, end: 80 }, // wraps over the origin
    ]) {
      expect(normalize(find_sites(packed, { circular: true, range }))).toEqual(
        normalize(select_sites(full_circular, { filter: 'all', within: range })),
      );
    }
  });
});
describe('motif search', () => {
  it('finds IUPAC motifs on both strands', () => {
    const hits = find_motif('AAGAATTCAAGAATTC', 'GAATTC');
    expect(hits.map((h) => h.start)).toEqual([2, 10]);
    const reverse = find_motif('AAGGATCCAA', 'GGTTCC'.replace('GGTTCC', 'GGATCC'));
    expect(reverse).toHaveLength(1);
    expect(find_motif('AAACCCGGG', 'TCTCT')).toHaveLength(0);
    expect(find_motif('AAAAC', 'AAAAAAAAAA')).toEqual([]);
    expect(find_motif('ACGT', 'XYZ')).toEqual([]);
  });
  it('wraps around the origin on circular sequences', () => {
    const hits = find_motif('TCAAAAGA', 'GATC', {
      circular: true,
    });
    expect(hits).toEqual([
      {
        start: 6,
        end: 2,
        strand: 1,
      },
    ]);
  });
});
