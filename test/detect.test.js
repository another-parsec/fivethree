import { describe, expect, it } from 'vitest';
import {
  PROTEIN_SCORING,
  DNA_SCORING,
  find_approximate_matches,
  local_align,
  scan_mismatches,
} from '../src/core/align.js';
import { detect_features, detect_hits, finish_detection } from '../src/core/detect.js';
import { reverse_complement } from '../src/core/dna.js';
import { create_record } from '../src/core/model.js';
import { CODON_TABLE } from '../src/core/translate.js';
import { LIBRARY } from '../src/data/features.js';
import { load_record, random_dna } from './helpers/fixtures.js';
const names = (features) => features.map((f) => f.name);

// Back-translate a protein, choosing codons with a seeded generator (synonymous variation).
function back_translate(protein, seed = 7) {
  const codons = {};
  for (const [codon, aa] of Object.entries(CODON_TABLE)) (codons[aa] ??= []).push(codon);
  let state = seed;
  return [...protein]
    .map((aa) => {
      state = (state * 1103515245 + 12345) >>> 0;
      const options = codons[aa];
      return options[(state >>> 8) % options.length];
    })
    .join('');
}
function mutate(text, alphabet, rate, seed = 3) {
  let state = seed;
  return [...text]
    .map((ch) => {
      state = (state * 1664525 + 1013904223) >>> 0;
      if ((state >>> 8) % 1000 < rate * 1000) return alphabet[(state >>> 20) % alphabet.length];
      return ch;
    })
    .join('');
}
const protein = (name) => LIBRARY.proteins.find((p) => p.name === name).sequence;
const dna_ref = (name) => LIBRARY.dna.find((p) => p.name === name).sequence;
const circular_record = (seq) =>
  create_record({
    seq,
    topology: 'circular',
  });
describe('local alignment', () => {
  const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  it('scores identical protein with BLOSUM62 and reports identity', () => {
    const aln = local_align(enc('MKTAYIAKQR'), enc('MKTAYIAKQR'), PROTEIN_SCORING);
    expect(aln).toMatchObject({
      query_start: 0,
      query_end: 10,
      identity: 1,
      matches: 10,
    });
    expect(aln.score).toBe(5 + 5 + 5 + 4 + 7 + 4 + 4 + 5 + 5 + 5);
  });
  it('aligns across a gap', () => {
    const aln = local_align(
      enc('ACGTACGTAAAACCCCGGGGTTTT'),
      enc('ACGTACGTACCCCGGGGTTTT'),
      DNA_SCORING,
    );
    expect(aln.identity).toBeGreaterThan(0.85);
    expect(aln.ref_end - aln.ref_start).toBeGreaterThan(18);
  });
  it('returns null when nothing aligns', () => {
    expect(local_align(enc('AAAA'), enc('CCCC'), DNA_SCORING)).toBeNull();
  });
  it('scans for primers with a strict 3 prime end', () => {
    const text = 'TTTTGTAAAACGACGGCCAGTTTTT';
    expect(
      scan_mismatches(text, 'GTAAAACGACGGCCAGT', {
        max_mismatches: 2,
        exact3: 4,
      }),
    ).toHaveLength(1);
    const bad_end = 'TTTTGTAAAACGACGGCCATTTTTT';
    expect(
      scan_mismatches(bad_end, 'GTAAAACGACGGCCAGT', {
        max_mismatches: 2,
        exact3: 4,
      }),
    ).toHaveLength(0);
    expect(
      scan_mismatches('TTTTGTAAAACGACGGCCAGTTTTT'.replace('AAAAC', 'AATAC'), 'GTAAAACGACGGCCAGT', {
        max_mismatches: 2,
        exact3: 4,
      }),
    ).toHaveLength(1);
  });
  it('finds multiple copies of a reference', () => {
    const ref = dna_ref('T7 terminator');
    const text = `${random_dna(300, 5)}${ref}${random_dna(300, 6)}${ref}${random_dna(300, 8)}`;
    const hits = find_approximate_matches(text, ref, {
      scoring: DNA_SCORING,
      k: 8,
      min_identity: 0.9,
      min_coverage: 0.9,
    });
    expect(hits).toHaveLength(2);
  });
});
describe('auto-annotation on real plasmids', () => {
  it('annotates the unannotated pUC19 (AmpR, ori, lac promoter, M13 primers)', async () => {
    const record = await load_record('L09137.gb');
    expect(record.features).toHaveLength(0);
    const found = detect_features(record);
    expect(names(found)).toEqual(
      expect.arrayContaining([
        'AmpR',
        'ori',
        'AmpR promoter',
        'lac promoter',
        'M13 fwd',
        'M13 rev',
        'pUC MCS',
      ]),
    );
    const amp_r = found.find((f) => f.name === 'AmpR');
    expect(amp_r).toMatchObject({
      type: 'CDS',
      strand: -1,
      source: 'auto',
      category: 'resistance',
    });
    expect(amp_r.identity).toBeGreaterThan(0.98);
    expect(amp_r.end - amp_r.start).toBe(861); // 286 aa + stop codon
    expect(found.find((f) => f.name === 'ori')).toMatchObject({
      strand: -1,
      type: 'rep_origin',
    });
  });
  it('finds the elements of pEGFP-N1 without duplicating features already in the file', async () => {
    const record = await load_record('U55762.gb');
    const found = detect_features(record);
    expect(names(found)).toEqual(
      expect.arrayContaining([
        'CMV promoter',
        'SV40 promoter',
        'SV40 poly(A) signal',
        'HSV TK poly(A) signal',
        'f1 ori',
        'ori',
        'pEGFP-N1 MCS',
      ]),
    );
    expect(names(found)).not.toContain('EGFP'); // already annotated as CDS in the file
    expect(names(found)).not.toContain('NeoR/KanR');
  });
  it('detects a gene that spans the origin of a circular plasmid (pACYC184 CmR)', async () => {
    const record = await load_record('X06403.gb');
    const found = detect_features(record);
    const cmr = found.find((f) => f.name === 'CmR');
    expect(cmr).toMatchObject({
      wraps_origin: true,
      strand: -1,
    });
    expect(cmr.segments.reduce((n, s) => n + s.end - s.start, 0)).toBe(660);
    const bare = create_record({
      seq: record.seq,
      topology: 'circular',
    });
    expect(names(detect_features(bare))).toEqual(expect.arrayContaining(['p15A ori', 'TetA']));
  });
  it('detects mCherry in its original cDNA record', async () => {
    const record = await load_record('AY678264.gb');
    expect(names(detect_features(record))).not.toContain('mCherry'); // the file already annotates it
    const bare = create_record({
      seq: record.seq,
      topology: 'linear',
    });
    expect(names(detect_features(bare))).toContain('mCherry');
  });
});
describe('fuzzy matching', () => {
  const background = (n, seed) => random_dna(n, seed);
  it('detects codon-optimized (synonymous) copies of a protein', () => {
    const gene = back_translate(protein('EGFP'), 11);
    const found = detect_features(
      create_record({
        seq: `${background(400, 1)}ATG${gene}TAA${background(400, 2)}`,
        topology: 'linear',
      }),
    );
    expect(names(found)).toContain('EGFP');
  });
  it('tolerates amino-acid substitutions (about 5 percent)', () => {
    const variant = mutate(protein('EGFP'), 'ACDEFGHIKLMNPQRSTVWY', 0.05, 9);
    expect(variant).not.toBe(protein('EGFP'));
    const record = create_record({
      seq: `${background(300, 3)}${back_translate(variant, 5)}TAA${background(300, 4)}`,
      topology: 'linear',
    });
    const hit = detect_features(record).find((f) => f.name === 'EGFP');
    expect(hit).toBeDefined();
    expect(hit.identity).toBeLessThan(1);
    expect(hit.identity).toBeGreaterThan(0.85);
    expect(hit.qualifiers.note).toMatch(/identity to EGFP/);
  });
  it('tolerates point mutations in non-coding elements on either strand', () => {
    const mutated = mutate(dna_ref('ori'), 'ACGT', 0.05, 4);
    expect(mutated).not.toBe(dna_ref('ori'));
    for (const insert of [mutated, reverse_complement(mutated)]) {
      const found = detect_features(
        circular_record(`${background(700, 5)}${insert}${background(700, 6)}`),
      );
      const ori = found.find((f) => f.name === 'ori');
      expect(ori, 'ori').toBeDefined();
      expect(ori.identity).toBeGreaterThan(0.9);
    }
  });
  it('tolerates a small insertion and a deletion', () => {
    const ref = dna_ref('CMV promoter');
    const edited = `${ref.slice(0, 200)}TTT${ref.slice(200, 400)}${ref.slice(404)}`;
    const found = detect_features(
      create_record({
        seq: `${background(500, 7)}${edited}${background(500, 8)}`,
        topology: 'linear',
      }),
    );
    expect(names(found)).toContain('CMV promoter');
  });
  it('finds partial copies only when allowed, and rejects tiny fragments even then', () => {
    const half = back_translate(protein('AmpR').slice(0, 150), 2);
    const record = create_record({
      seq: `${background(300, 9)}ATG${half}TAA${background(300, 10)}`,
      topology: 'linear',
    });
    expect(names(detect_features(record))).not.toContain('AmpR');
    const partial = detect_features(record, {
      allow_partial: true,
    }).find((f) => f.name === 'AmpR');
    expect(partial).toMatchObject({
      partial: true,
    });

    // A 20% fragment of KanR or 10% fragment of SpCas9 must not be labeled even with allow_partial.
    for (const [name, frac, seed] of [
      ['NeoR/KanR', 0.2, 401],
      ["KanR (aph(3')-Ia)", 0.2, 402],
      ['SpCas9', 0.1, 403],
    ]) {
      const ref = protein(name);
      const frag = back_translate(ref.slice(0, Math.round(ref.length * frac)), seed);
      const frag_record = create_record({
        seq: `${background(300, seed + 10)}ATG${frag}TAA${background(300, seed + 20)}`,
        topology: 'linear',
      });
      expect(names(detect_features(frag_record, { allow_partial: true })), name).not.toContain(
        name,
      );
    }
  });
  it('detects self-labeling proteins and Spy peptide tags', () => {
    const tags = ['SNAP-tag', 'CLIP-tag', 'HaloTag7', 'SpyCatcher'];
    for (const [i, name] of tags.entries()) {
      const gene = back_translate(protein(name), 20 + i);
      const found = detect_features(
        create_record({
          seq: `${background(350, 30 + i)}ATG${gene}TAA${background(350, 40 + i)}`,
          topology: 'linear',
        }),
      );
      expect(names(found), name).toContain(name);
    }
    const spy = back_translate('MGAHIVMVDAYKPTKG', 44);
    const spy002 = back_translate('MGVPTIVMVDAYKRYKG', 45);
    const record = create_record({
      seq: `${background(120, 46)}${spy}${background(80, 47)}${spy002}${background(120, 48)}`,
      topology: 'linear',
    });
    expect(names(detect_features(record))).toEqual(expect.arrayContaining(['SpyTag', 'SpyTag002']));
  });
  it('detects common cloning staples (resistance, reporters, recombination sites)', () => {
    for (const [i, name] of [
      'TetR',
      'Ble (Zeocin)',
      'BSD',
      'SpecR (aadA)',
      'Fluc',
      'lacZα',
    ].entries()) {
      const gene = back_translate(protein(name), 60 + i);
      const found = detect_features(
        create_record({
          seq: `${background(400, 80 + i)}ATG${gene}TAA${background(400, 90 + i)}`,
          topology: 'linear',
        }),
      );
      expect(names(found), name).toContain(name);
    }
    for (const [i, name] of ['mNeonGreen', 'TagBFP'].entries()) {
      const gene = back_translate(protein(name), 70 + i);
      const found = detect_features(
        create_record({
          seq: `${background(350, 100 + i)}ATG${gene}TAA${background(350, 110 + i)}`,
          topology: 'linear',
        }),
      );
      expect(names(found), name).toContain(name);
    }
    const lox = 'ATAACTTCGTATAGCATACATTATACGAAGTTAT';
    const frt = 'GAAGTTCCTATTCTCTAGAAAGTATAGGAACTTC';
    const record = create_record({
      seq: `${background(200, 120)}${lox}${background(100, 121)}${frt}${background(200, 122)}`,
      topology: 'linear',
    });
    expect(names(detect_features(record))).toEqual(expect.arrayContaining(['loxP', 'FRT']));
    const pegfp_mcs =
      'AAAAAAAAAAGCTAGCGCTACCGGACTCAGATCTCGAGCTCAAGCTTCGAATTCTGCAGTCGACGGTACCGCGGGCCCGGGATCCACCGGTCGCCACCAAAAAAAAAA';
    const mcs_record = create_record({
      seq: `${background(300, 130)}${pegfp_mcs}${background(300, 131)}`,
      topology: 'linear',
    });
    expect(names(detect_features(mcs_record))).toContain('pEGFP-N1 MCS');
  });
  it('detects fusion tags, protease sites, and GS linkers', () => {
    for (const [i, name] of ['GST', 'MBP', 'SUMO', 'TrxA'].entries()) {
      const gene = back_translate(protein(name), 50 + i);
      const found = detect_features(
        create_record({
          seq: `${background(400, 60 + i)}ATG${gene}TAA${background(400, 70 + i)}`,
          topology: 'linear',
        }),
      );
      expect(names(found), name).toContain(name);
    }
    const motifs = back_translate(
      'MENLYFQGGSGSGSGSGSGSGSGGGGSGGGGSGGGGSLEVLFQGPLVPRGSIEGRAAADDDDK',
      55,
    );
    const record = create_record({
      seq: `${background(100, 56)}${motifs}${background(100, 57)}`,
      topology: 'linear',
    });
    expect(names(detect_features(record))).toEqual(
      expect.arrayContaining([
        'TEV site',
        'HRV 3C site',
        'Thrombin site',
        'Factor Xa site',
        'Enterokinase site',
        '(GS)7 linker', // the peptide above has seven GS pairs; the library only lists (GS)6
        '(G4S)3 linker',
      ]),
    );
  });
  it('finds tags and primers, including a primer with a mismatch', () => {
    const tag = back_translate('MHHHHHHGSDYKDDDDK', 3);
    const primer = 'GTAAAACGACGGCCAGT'.replace('AAAAC', 'AATAC');
    const record = create_record({
      seq: `${background(200, 11)}${tag}${background(200, 12)}${primer}${background(200, 13)}`,
      topology: 'linear',
    });
    expect(names(detect_features(record))).toEqual(
      expect.arrayContaining(['6xHis', 'FLAG', 'M13 fwd']),
    );
  });
  it('does not annotate random DNA (no false positives)', () => {
    for (const seed of [21, 22, 23]) {
      const found = detect_features(circular_record(random_dna(8000, seed)));
      expect(names(found), `seed ${seed}`).toEqual([]);
    }
  });
  it('honors custom library entries and stricter thresholds', () => {
    const custom = {
      dna: [
        {
          name: 'MyElement',
          type: 'misc_feature',
          category: 'custom',
          sequence: random_dna(120, 99),
        },
      ],
    };
    const element = custom.dna[0].sequence;
    const record = create_record({
      seq: `${background(300, 14)}${element}${background(300, 15)}`,
      topology: 'linear',
    });
    expect(
      names(
        detect_features(record, {
          extra: custom,
        }),
      ),
    ).toContain('MyElement');
    expect(names(detect_features(record))).not.toContain('MyElement');
    const noisy = create_record({
      seq: `${background(300, 14)}${mutate(element, 'ACGT', 0.12, 2)}${background(300, 15)}`,
      topology: 'linear',
    });
    expect(
      names(
        detect_features(noisy, {
          extra: custom,
          min_identity: 0.98,
        }),
      ),
    ).not.toContain('MyElement');
  });
  it('finds lentiviral elements on real GenBank vectors (MZ648044, MH325104)', async () => {
    for (const [file, expected] of [
      [
        'MZ648044.gb',
        ['HIV-1 Ψ packaging signal', 'RRE', 'cPPT/CTS', 'PuroR', 'WPRE', 'ΔU3 LTR (SIN)'],
      ],
      [
        'MH325104.gb',
        ['HIV-1 LTR', 'RRE', 'cPPT/CTS', 'TRE3G promoter', 'EGFP', 'PGK promoter', 'WPRE'],
      ],
    ]) {
      const source = await load_record(file);
      const bare = create_record({ seq: source.seq, topology: source.topology });
      expect(names(detect_features(bare)), file).toEqual(expect.arrayContaining(expected));
    }
  });
  it('detects the added proteins, DNA elements and motifs in both orientations', () => {
    const proteins = ['Cre', 'Flp', 'SpCas9', 'LacI', 'URA3', 'HygR (hph)', 'NanoLuc', 'mScarlet'];
    for (const [i, name] of [...proteins, 'EYFP', 'ECFP', 'Venus', 'mTurquoise2'].entries()) {
      const gene = `ATG${back_translate(protein(name), 200 + i)}TAA`;
      const seq = `${background(400, 210 + i)}${gene}${background(400, 220 + i)}`;
      for (const s of [seq, reverse_complement(seq)])
        expect(
          names(detect_features(create_record({ seq: s, topology: 'linear' }))),
          name,
        ).toContain(name);
    }
    for (const [i, name] of [
      'WPRE',
      'CAG promoter',
      'AAV2 ITR',
      'araBAD promoter',
      'GAL1 promoter',
      'lox2272',
      'gRNA scaffold',
    ].entries()) {
      const seq = `${background(400, 230 + i)}${dna_ref(name)}${background(400, 240 + i)}`;
      for (const s of [seq, reverse_complement(seq)])
        expect(
          names(detect_features(create_record({ seq: s, topology: 'linear' }))),
          name,
        ).toContain(name);
    }
    for (const [i, name] of ['Avi-tag', 'SV40 NLS', 'P2A', 'T2A'].entries()) {
      const peptide = LIBRARY.motifs.find((m) => m.name === name).peptide;
      const seq = `${background(400, 250 + i)}ATG${back_translate(peptide, 260 + i)}TAA${background(400, 270 + i)}`;
      expect(names(detect_features(create_record({ seq, topology: 'linear' }))), name).toContain(
        name,
      );
    }
  }, 30_000);
  describe('smart pattern detection', () => {
    const detect_peptide = (peptide, seed = 300) =>
      detect_features(
        create_record({
          seq: `${background(300, seed)}ATG${back_translate(peptide, seed)}TAA${background(300, seed + 1)}`,
          topology: 'linear',
        }),
      );
    it('names a run of six or more His by its length', () => {
      expect(names(detect_peptide('MKT' + 'H'.repeat(8) + 'GSA'))).toContain('8xHis');
      expect(names(detect_peptide('MKT' + 'H'.repeat(12) + 'GSA'))).toContain('12xHis');
      const found = names(detect_peptide('MKT' + 'H'.repeat(7) + 'GSA'));
      expect(found).toContain('7xHis');
      expect(found).not.toContain('6xHis'); // the longer run replaces the library motif
    });
    it('does not call five His a tag', () => {
      expect(names(detect_peptide('MKTHHHHHGSA')).filter((n) => /His/.test(n))).toEqual([]);
    });
    it('recognizes repeated Gly/Ser units as a linker named by its unit', () => {
      expect(names(detect_peptide('MKTSSGSSGSSGSSGAAA'))).toContain('(SSG)4 linker');
      expect(names(detect_peptide('MKT' + 'GGGGS'.repeat(5) + 'AAA'))).toContain('(G4S)5 linker');
    });
    it('recognizes an irregular Gly/Ser stretch and poly-Gly as linkers', () => {
      expect(names(detect_peptide('MKTGSSGGSGSGGSSGAAA'))).toContain('Gly/Ser linker (13 aa)');
      expect(names(detect_peptide('MKT' + 'G'.repeat(10) + 'AAA'))).toContain(
        'poly-Gly linker (10 aa)',
      );
    });
    it('recognizes rigid EAAAK and Ala-Pro linkers', () => {
      expect(names(detect_peptide('MKTEAAAKEAAAKEAAAKAAA'))).toContain('(EAAAK)3 rigid linker');
      expect(names(detect_peptide('MKT' + 'AP'.repeat(6) + 'GGG'))).toContain('(AP)6 rigid linker');
    });
    it('ignores short or mixed Gly/Ser runs', () => {
      expect(names(detect_peptide('MKTGSGSGSAAA')).filter((n) => /linker/.test(n))).toEqual([]);
    });
  });
  describe('exact search mode', () => {
    const exact = { mode: 'exact' };
    it('finds perfect copies of proteins, DNA elements and primers on both strands', () => {
      const gene = `ATG${back_translate(protein('mCherry'), 310)}TAA`;
      const parts = `${background(300, 311)}${gene}${background(200, 312)}${dna_ref('WPRE')}${background(200, 313)}GTAAAACGACGGCCAGT${background(100, 314)}`;
      for (const seq of [parts, reverse_complement(parts)]) {
        const found = detect_features(create_record({ seq, topology: 'linear' }), exact);
        expect(names(found)).toEqual(expect.arrayContaining(['mCherry', 'WPRE', 'M13 fwd']));
      }
    });
    it('reports the same coordinates as homology mode for a perfect copy', () => {
      const seq = `${background(300, 320)}${dna_ref('CMV promoter')}${background(300, 321)}`;
      for (const s of [seq, reverse_complement(seq)]) {
        const record = create_record({ seq: s, topology: 'linear' });
        const pick = (f) => f.find((x) => x.name === 'CMV promoter');
        const a = pick(detect_features(record, exact));
        const b = pick(detect_features(record));
        expect([a.start, a.end, a.strand]).toEqual([b.start, b.end, b.strand]);
      }
    });
    it('skips copies with a mismatch, which homology mode still finds', () => {
      const mutated = mutate(dna_ref('CMV promoter'), 'ACGT', 0.03, 9);
      const record = create_record({
        seq: `${background(300, 330)}${mutated}${background(300, 331)}`,
        topology: 'linear',
      });
      expect(names(detect_features(record, exact))).not.toContain('CMV promoter');
      expect(names(detect_features(record))).toContain('CMV promoter');
    });
    it('finds an element that wraps the origin of a circular plasmid, on both strands', () => {
      const element = dna_ref('f1 ori');
      const seq = `${element.slice(100)}${background(500, 340)}${element.slice(0, 100)}`;
      for (const s of [seq, reverse_complement(seq)]) {
        const found = detect_features(create_record({ seq: s, topology: 'circular' }), exact);
        const hit = found.find((f) => f.name === 'f1 ori');
        expect(hit, 'f1 ori').toBeTruthy();
        expect(hit.segments).toHaveLength(2);
      }
    });
  });
  it('gives the same features when the library is split into slices', async () => {
    const source = await load_record('U55762.gb');
    const record = create_record({ seq: source.seq, topology: source.topology });
    const whole = detect_features(record);
    expect(whole.length).toBeGreaterThan(5);
    for (const shards of [2, 3, 5]) {
      const hits = [];
      // Slices can come back in any order.
      for (let shard = shards - 1; shard >= 0; shard--)
        hits.push(...detect_hits(record, {}, { shard, shards }));
      const joined = finish_detection(record, {}, hits);
      const key = (f) => `${f.name}@${f.start}-${f.end}:${f.strand}`;
      expect(joined.map(key), `${shards} slices`).toEqual(whole.map(key));
    }
  });
  it('finds the EMCV IRES on a real vector (GU299212)', async () => {
    const source = await load_record('GU299212.gb');
    const bare = create_record({ seq: source.seq, topology: source.topology });
    expect(names(detect_features(bare))).toContain('EMCV IRES');
  });
  it('tells BirA, BirA* and TurboID apart', () => {
    for (const [i, name] of ['BirA', 'BirA* (R118G)', 'TurboID'].entries()) {
      const seq = `${background(300, 400 + i)}ATG${back_translate(protein(name), 410 + i)}TAA${background(300, 420 + i)}`;
      const found = names(detect_features(create_record({ seq, topology: 'linear' })));
      expect(found, name).toContain(name);
      expect(
        found.filter((n) => /^(BirA|TurboID)/.test(n)),
        name,
      ).toEqual([name]);
    }
  });
  it('finds TEV sites with either residue after the cut, and the newer tags and protease sites', () => {
    const peptides = {
      'TEV site': ['MKTENLYFQSGAA', 'MKTENLYFQGGAA'],
      'TVMV site': ['MKTETVRFQSGAA'],
      'Sortase A site': ['MKTLPETGGAA'],
      'Spot-tag': ['MKTPDRVRAVSHWSSAA'],
      'ALFA-tag': ['MKTSRLEEELRRRLTEAA'],
      'E-tag': ['MKTGAPVPYPDPLEPRAA'],
    };
    let i = 0;
    for (const [name, list] of Object.entries(peptides))
      for (const peptide of list) {
        const seq = `${background(300, 430 + i)}ATG${back_translate(peptide, 440 + i)}TAA${background(300, 450 + i++)}`;
        expect(
          names(detect_features(create_record({ seq, topology: 'linear' }))),
          peptide,
        ).toContain(name);
      }
  });
  it('detects expanded plasmid staples (KanR, TetA, ccdB, CRISPR, promoters, origins, Gateway, motifs)', () => {
    for (const [i, name] of [
      "KanR (aph(3')-Ia)",
      'TetA',
      'NatR (nat1)',
      'ccdB',
      'ROP',
      'HSV-TK',
      'mRuby3',
      'SaCas9',
      'LbCas12a',
    ].entries()) {
      const gene = `ATG${back_translate(protein(name), 500 + i)}TAA`;
      const seq = `${background(350, 510 + i)}${gene}${background(350, 520 + i)}`;
      for (const s of [seq, reverse_complement(seq)])
        expect(
          names(detect_features(create_record({ seq: s, topology: 'linear' }))),
          name,
        ).toContain(name);
    }
    for (const [i, name] of [
      'SV40 ori',
      'pSC101 ori',
      'R6Kγ ori',
      'U6 promoter',
      'H1 promoter',
      'EFS promoter',
      'RSV promoter',
      'HSV TK promoter',
      'tac promoter',
      'TEF1 promoter',
      'hGH poly(A) signal',
      'ADH1 terminator',
      'attL1',
      'attL2',
      'attR1',
      'attR2',
      'lac operator',
    ].entries()) {
      const seq = `${background(350, 530 + i)}${dna_ref(name)}${background(350, 540 + i)}`;
      for (const s of [seq, reverse_complement(seq)])
        expect(
          names(detect_features(create_record({ seq: s, topology: 'linear' }))),
          name,
        ).toContain(name);
    }
    for (const [i, name] of [
      'Nucleoplasmin NLS',
      'SpyTag003',
      'Igκ signal peptide',
      'pelB leader',
      'OmpA leader',
    ].entries()) {
      const peptide = LIBRARY.motifs.find((m) => m.name === name).peptide;
      const seq = `${background(300, 560 + i)}ATG${back_translate(peptide, 570 + i)}TAA${background(300, 580 + i)}`;
      expect(names(detect_features(create_record({ seq, topology: 'linear' }))), name).toContain(
        name,
      );
    }
  }, 30_000);
});
