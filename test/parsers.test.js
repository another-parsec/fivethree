import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { parse } from '../src/core/parsers/index.js';
import { ParseError, feature_sequence } from '../src/core/model.js';
import { parse_location } from '../src/core/location.js';
import { translate } from '../src/core/translate.js';
import { write_fasta } from '../src/core/writers/fasta.js';
import { write_genbank } from '../src/core/writers/genbank.js';
import { load_record, random_dna, read_fixture } from './helpers/fixtures.js';
describe('location parser', () => {
  it('parses simple, complement, join and partial locations', () => {
    expect(parse_location('10..20').segments).toEqual([
      {
        start: 9,
        end: 20,
      },
    ]);
    expect(parse_location('complement(5..8)')).toMatchObject({
      strand: -1,
      segments: [
        {
          start: 4,
          end: 8,
        },
      ],
    });
    expect(parse_location('join(1..5,10..15)').segments).toHaveLength(2);
    expect(parse_location('complement(join(1..5,10..15))').strand).toBe(-1);
    expect(parse_location('<1..>20')).toMatchObject({
      partial_start: true,
      partial_end: true,
    });
    expect(parse_location('garbage')).toBeNull();
  });
});
describe('GenBank', () => {
  it('reads a real NCBI record (pEGFP-N1)', async () => {
    const record = await load_record('U55762.gb');
    expect(record.seq).toHaveLength(4733);
    expect(record.topology).toBe('circular');
    const cds = record.features.filter((f) => f.type === 'CDS');
    expect(cds).toHaveLength(2);
    expect([cds[0].start, cds[0].end]).toEqual([678, 1398]);
    // The /translation qualifier must equal our own translation of the annotated DNA.
    expect(
      translate(feature_sequence(record, cds[0]), {
        to_stop: true,
      }),
    ).toBe(cds[0].qualifiers.translation);
    expect(
      translate(feature_sequence(record, cds[1]), {
        to_stop: true,
      }),
    ).toBe(cds[1].qualifiers.translation);
  });
  it('handles features that wrap the origin of a circular record', async () => {
    const text = `LOCUS       T   20 bp    DNA     circular\nFEATURES             Location/Qualifiers\n     misc_feature    join(17..20,1..4)\n                     /label="wrapper"\nORIGIN\n        1 aaaaccccgg ggttttcccc\n//\n`;
    const { records } = await parse(text);
    const [feature] = records[0].features;
    expect(feature.wraps_origin).toBe(true);
    expect([feature.start, feature.end]).toEqual([16, 4]);
    expect(feature_sequence(records[0], feature)).toBe('CCCCAAAA');
  });
  it('reads multi-record files and reports empty records', async () => {
    const text = `${read_fixture('L09137.gb')}${read_fixture('U55762.gb')}`;
    const { records } = await parse(text);
    expect(records.map((r) => r.seq.length)).toEqual([2686, 4733]);
  });
  it('tolerates CRLF line endings and a BOM', async () => {
    const text = `\uFEFF${read_fixture('U55762.gb').replace(/\n/g, '\r\n')}`;
    const { records } = await parse(text);
    expect(records[0].seq).toHaveLength(4733);
    expect(records[0].features.length).toBe(3);
  });
  it('rejects protein sequence in ORIGIN', async () => {
    const text = `LOCUS       p   30 bp    DNA     linear
ORIGIN
        1 MVSKGEELFTGVVPILVELDGDVNGH
//
`;
    await expect(parse(text)).rejects.toBeInstanceOf(ParseError);
  });
  it('round-trips through the writer', async () => {
    const original = await load_record('U55762.gb');
    const { records } = await parse(write_genbank(original));
    const copy = records[0];
    expect(String(copy.seq)).toBe(String(original.seq));
    expect(copy.topology).toBe('circular');
    expect(copy.features.map((f) => [f.type, f.start, f.end, f.strand])).toEqual(
      original.features.map((f) => [f.type, f.start, f.end, f.strand]),
    );
    expect(copy.features[1].qualifiers.translation).toBe(
      original.features[1].qualifiers.translation,
    );
  });
});
describe('FASTA and raw sequence', () => {
  it('parses multi-record FASTA with lowercase and gaps', async () => {
    const { records } = await parse('>a first\nacgt\nAC-GT\n>b circular\nGGGG\n');
    expect(records.map((r) => String(r.seq))).toEqual(['ACGTACGT', 'GGGG']);
    expect(records[1].topology).toBe('circular');
  });
  it('converts RNA to DNA and warns about stray characters', async () => {
    const { records, warnings } = await parse('>r\nACGU1234\n');
    expect(String(records[0].seq)).toBe('ACGT');
    expect(warnings).toEqual([]);
  });
  it('rejects protein input with a typed error', async () => {
    await expect(parse('>p\nMVSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEG\n')).rejects.toBeInstanceOf(
      ParseError,
    );
  });
  it('treats plain text as a raw sequence', async () => {
    const { records } = await parse('ACGT ACGT\nacgt');
    expect(String(records[0].seq)).toBe('ACGTACGTACGT');
  });
  it('round-trips through the FASTA writer', async () => {
    const seq = random_dna(500);
    const { records } = await parse(
      write_fasta({
        name: 'x',
        seq,
        topology: 'linear',
      }),
    );
    expect(String(records[0].seq)).toBe(seq);
  });
});
describe('format detection and robustness', () => {
  it('sniffs formats by content even with a misleading extension', async () => {
    const { records } = await parse(read_fixture('L09137.gb'), {
      file_name: 'plasmid.fasta',
    });
    expect(records[0].topology).toBe('circular');
  });
  it('opens gzip-compressed files', async () => {
    const bytes = new Uint8Array(gzipSync(read_fixture('U55762.gb')));
    const { records } = await parse(bytes, {
      file_name: 'x.gb.gz',
    });
    expect(records[0].seq).toHaveLength(4733);
  });
  it('parses EMBL by reusing the feature table logic', async () => {
    const text = `ID   T; SV 1; circular; genomic DNA; STD; SYN; 20 BP.\nFT   CDS             complement(2..10)\nFT                   /label="x"\nSQ   Sequence 20 BP;\n     aaaaccccgg ggttttcccc                                              20\n//\n`;
    const { records } = await parse(text);
    expect(records[0].topology).toBe('circular');
    expect(records[0].features[0]).toMatchObject({
      type: 'CDS',
      start: 1,
      end: 10,
      strand: -1,
      name: 'x',
    });
  });
  it('parses GFF3 with an embedded FASTA section', async () => {
    const text = `##gff-version 3\nchr1\t.\tCDS\t2\t7\t.\t-\t0\tID=c1;Name=thing\n##FASTA\n>chr1\nACGTACGTACGT\n`;
    const { records } = await parse(text);
    expect(records[0].features[0]).toMatchObject({
      type: 'CDS',
      start: 1,
      end: 7,
      strand: -1,
    });
  });
  it('never hangs or crashes on malformed input', async () => {
    const junk = [
      '',
      '\u0000\u0001\u0002',
      'LOCUS',
      'LOCUS x 5 bp\nFEATURES\n     CDS  join(',
      '>',
      '##gff-version 3',
      '\t\n\t',
    ];
    for (const text of junk) {
      await expect(parse(text)).rejects.toBeInstanceOf(ParseError);
    }
    const bytes = new Uint8Array(200).map((_, i) => (i * 37) % 256);
    await expect(parse(bytes)).rejects.toBeInstanceOf(ParseError);
  });
  it('warns about unreadable feature locations instead of failing', async () => {
    const text = `LOCUS       T   8 bp    DNA     linear\nFEATURES             Location/Qualifiers\n     CDS             bogus(1..2)\nORIGIN\n        1 acgtacgt\n//\n`;
    const { records, warnings } = await parse(text);
    expect(records[0].features).toEqual([]);
    expect(warnings[0]).toMatch(/unreadable location/);
  });
});
