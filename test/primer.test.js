import { beforeAll, describe, expect, it } from 'vitest';
import { melting_temp, reverse_complement } from '../src/core/dna.js';
import { three_prime_end, is_primer, is_top_primer, primer_tm } from '../src/core/primer.js';
import { parse } from '../src/core/parsers/index.js';
import { feature_label, format_tm } from '../src/ui/format.js';
const GENBANK = `LOCUS       TINY        60 bp    DNA     linear   SYN 01-JAN-2020
FEATURES             Location/Qualifiers
     primer_bind     1..20
                     /label=Fwd1
     primer_bind     complement(41..60)
                     /label=Rev1
     CDS             21..40
                     /label=C1
ORIGIN
        1 gcgcgcgcgc gcgcgcgcgc atggcttctg aagagctcaa agacgattaa tttttttttt
//
`;
describe('primers', () => {
  let record;
  let fwd;
  let rev;
  let cds;
  beforeAll(async () => {
    record = (await parse(GENBANK)).records[0];
    [fwd, rev, cds] = record.features;
  });
  it('recognizes primers by type or category, and nothing else', () => {
    expect(is_primer(fwd)).toBe(true);
    expect(is_primer(rev)).toBe(true);
    expect(is_primer(cds)).toBe(false);
  });
  it('puts primers that read along the top strand above the sequence and the rest below', () => {
    expect(is_top_primer(fwd)).toBe(true);
    expect(is_top_primer(rev)).toBe(false);
    expect(is_top_primer(cds)).toBe(false);
  });
  it('works out the Tm from the primer read on its own strand', () => {
    expect(primer_tm(record, fwd)).toBeCloseTo(melting_temp('GCGCGCGCGCGCGCGCGCGC'), 6);
    const reverse = reverse_complement(record.seq.slice(40, 60));
    expect(primer_tm(record, rev)).toBeCloseTo(melting_temp(reverse), 6);
  });
  it('gives no Tm for a long "primer"', async () => {
    const { records } =
      await parse(`LOCUS       LONG       200 bp    DNA     linear   SYN 01-JAN-2020
FEATURES             Location/Qualifiers
     primer_bind     1..200
                     /label=Big
ORIGIN
${`        1 ${'acgt'.repeat(50)}`}
//
`);
    const long = records[0];
    expect(primer_tm(long, long.features[0])).toBeNull();
    expect(feature_label(long, long.features[0])).toBe('Big');
  });
  it('puts the 3 prime end at the right of a forward primer and the left of a reverse one', () => {
    expect(three_prime_end(fwd)).toEqual({
      base: 20,
      segment: 0,
    });
    expect(three_prime_end(rev)).toEqual({
      base: 40,
      segment: 0,
    });
  });
  it('labels a primer with its Tm and other features with just the name', () => {
    expect(feature_label(record, fwd)).toBe(`Fwd1 \u00b7 ${format_tm(primer_tm(record, fwd))}`);
    expect(feature_label(record, fwd)).toMatch(/^Fwd1 · \d+ °C$/);
    expect(feature_label(record, cds)).toBe('C1');
  });
});
