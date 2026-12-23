import { describe, expect, it } from 'vitest';
import { parse } from '../src/core/parsers/index.js';
import { is_snap_gene } from '../src/core/parsers/snapgene.js';
import { ParseError } from '../src/core/model.js';
const encoder = new TextEncoder();
function packet(type, payload) {
  const data = typeof payload === 'string' ? encoder.encode(payload) : payload;
  const out = new Uint8Array(5 + data.length);
  out[0] = type;
  new DataView(out.buffer).setUint32(1, data.length, false);
  out.set(data, 5);
  return out;
}
function snap_gene_file({ seq, circular, features_xml = '', primers_xml = '' }) {
  const header = new Uint8Array([...encoder.encode('SnapGene'), 0, 1, 0, 15, 0, 15]);
  const dna = new Uint8Array([circular ? 3 : 2, ...encoder.encode(seq)]);
  const parts = [packet(0x09, header), packet(0x00, dna)];
  if (features_xml) parts.push(packet(0x0a, features_xml));
  if (primers_xml) parts.push(packet(0x05, primers_xml));
  parts.push(packet(0x7f, 'unknown packet types must be skipped'));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const file = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    file.set(p, offset);
    offset += p.length;
  }
  return file;
}

// NOTE: no real SnapGene export was available offline, so these files are built from the
// documented packet layout. Re-test against real .dna files from SnapGene when possible.
describe('SnapGene .dna', () => {
  const features_xml = `<Features nextValidID="3">
    <Feature recentID="0" name="AmpR" directionality="2" type="CDS">
      <Segment range="3-10" color="#ff9900" type="standard"/>
      <Q name="note"><V text="beta &amp; lactamase"/></Q>
    </Feature>
    <Feature recentID="1" name="split" directionality="1" type="misc_feature">
      <Segment range="18-20" type="standard"/><Segment range="1-2" type="standard"/>
    </Feature>
  </Features>`;
  const primers_xml = `<Primers><Primer name="fwd" sequence="ACGT"><BindingSite location="5-8" boundStrand="1" simplified="1"/></Primer></Primers>`;
  const file = snap_gene_file({
    seq: 'acgtacgtacgtacgtacgt',
    circular: true,
    features_xml,
    primers_xml,
  });
  it('is recognized by its header', () => {
    expect(is_snap_gene(file)).toBe(true);
    expect(is_snap_gene(new Uint8Array([1, 2, 3]))).toBe(false);
  });
  it('reads sequence, topology, features and primers', async () => {
    const { records } = await parse(file, {
      file_name: 'plasmid.dna',
    });
    const [record] = records;
    expect(String(record.seq)).toBe('ACGTACGTACGTACGTACGT');
    expect(record.topology).toBe('circular');
    expect(record.name).toBe('plasmid');
    const [amp_r, split, primer] = record.features;
    expect(amp_r).toMatchObject({
      name: 'AmpR',
      strand: -1,
      start: 2,
      end: 10,
      color: '#ff9900',
    });
    expect(amp_r.qualifiers.note).toBe('beta & lactamase');
    expect(split).toMatchObject({
      wraps_origin: true,
      strand: 1,
    });
    expect(primer).toMatchObject({
      type: 'primer_bind',
      name: 'fwd',
      strand: -1,
      start: 4,
      end: 8,
    });
  });
  it('shows notes stored as HTML as plain text', async () => {
    const html =
      '&lt;html&gt;&lt;body&gt;mintbody against phosphoserine 2 of CTD of RNAPII &lt;/body&gt;&lt;/html&gt;';
    const features_xml = `<Features><Feature name="mintbody" directionality="1" type="misc_feature">
      <Segment range="1-8" type="standard"/><Q name="note"><V text="${html}"/></Q></Feature></Features>`;
    const { records } = await parse(
      snap_gene_file({
        seq: 'ACGTACGTACGT',
        features_xml,
      }),
    );
    expect(records[0].features[0].qualifiers.note).toBe(
      'mintbody against phosphoserine 2 of CTD of RNAPII',
    );
  });
  it('reports linear files and tolerates truncation', async () => {
    const linear = snap_gene_file({
      seq: 'ACGT',
      circular: false,
    });
    expect((await parse(linear)).records[0].topology).toBe('linear');
    await expect(parse(file.slice(0, 20))).rejects.toBeInstanceOf(ParseError);
  });
});
