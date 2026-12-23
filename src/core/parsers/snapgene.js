/**
 * SnapGene `.dna` parser. The file is a sequence of packets: 1 byte type, 4 bytes big-endian
 * length, then the payload. Unknown packet types are skipped.
 *
 *   0x09  header ("SnapGene" cookie)
 *   0x00  DNA: 1 flag byte (bit 0 = circular) followed by ASCII sequence
 *   0x0A  features (XML)
 *   0x05  primers (XML)
 * @module core/parsers/snapgene
 */
import { ParseError, clamp_span, create_feature, create_record } from '../model.js';
import { find_all, parse_xml } from '../xml.js';
const PACKET = {
  HEADER: 0x09,
  DNA: 0x00,
  PRIMERS: 0x05,
  FEATURES: 0x0a,
};

/**
 * True when the bytes start with a SnapGene header packet.
 * @param {Uint8Array} bytes
 * @returns {boolean}
 */
export function is_snap_gene(bytes) {
  if (bytes.length < 13 || bytes[0] !== PACKET.HEADER) return false;
  // Packet layout: 1 byte type, 4 bytes length, then the payload, which starts with the cookie.
  return String.fromCharCode(...bytes.slice(5, 13)) === 'SnapGene';
}
function* read_packets(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length;
  let offset = 0;
  while (offset + 5 <= end) {
    const type = bytes[offset];
    const length = view.getUint32(offset + 1, false);
    const start = offset + 5;
    if (start + length > end) return; // truncated packet: stop quietly
    yield {
      type,
      data: bytes.subarray(start, start + length),
    };
    offset = start + length;
  }
}
const decode_text = (data) => new TextDecoder('utf-8').decode(data);
function parse_range(range) {
  const m = /^(\d+)-(\d+)$/.exec(range ?? '');
  return m
    ? {
        start: Number(m[1]) - 1,
        end: Number(m[2]),
      }
    : null;
}
const STRAND_BY_DIRECTIONALITY = {
  1: 1,
  2: -1,
};
function snap_gene_features(xml, length, circular) {
  const features = [];
  for (const node of find_all(parse_xml(xml), 'Feature')) {
    const segment_nodes = node.children.filter(
      (c) => c.name === 'Segment' && c.attrs.type !== 'gap',
    );
    const segments = segment_nodes
      .map((s) => parse_range(s.attrs.range))
      .filter(Boolean)
      .map((s) => clamp_span(s.start, s.end, length))
      .filter(Boolean);
    if (!segments.length) continue;
    const qualifiers = {};
    for (const q of node.children.filter((c) => c.name === 'Q')) {
      const value = q.children.find((c) => c.name === 'V')?.attrs;
      if (value) qualifiers[q.attrs.name] = value.text ?? value.int ?? '';
    }
    features.push(
      create_feature({
        type: node.attrs.type || 'misc_feature',
        name: node.attrs.name,
        segments,
        strand: STRAND_BY_DIRECTIONALITY[node.attrs.directionality] ?? 0,
        color: segment_nodes[0]?.attrs.color,
        qualifiers,
        circular,
      }),
    );
  }
  return features;
}
function snap_gene_primers(xml, length) {
  const features = [];
  for (const primer of find_all(parse_xml(xml), 'Primer')) {
    for (const site of find_all(primer, 'BindingSite')) {
      const range = parse_range(site.attrs.location);
      const span = range && clamp_span(range.start, range.end, length);
      if (!span) continue;
      features.push(
        create_feature({
          type: 'primer_bind',
          name: primer.attrs.name,
          segments: [span],
          strand: site.attrs.boundStrand === '1' ? -1 : 1,
          qualifiers: {
            note: primer.attrs.description ?? '',
            sequence: primer.attrs.sequence ?? '',
          },
        }),
      );
    }
  }
  return features;
}

/**
 * @param {Uint8Array} bytes
 * @returns {import('../model.js').ParseResult}
 */
export function parse_snap_gene(bytes) {
  if (!is_snap_gene(bytes)) throw new ParseError('Not a SnapGene (.dna) file.');
  const warnings = [];
  let seq = '';
  let circular = false;
  let feature_xml = '';
  let primer_xml = '';
  for (const { type, data } of read_packets(bytes)) {
    if (type === PACKET.DNA && data.length > 1) {
      circular = (data[0] & 0x01) === 1;
      seq = decode_text(data.subarray(1)).toUpperCase();
    } else if (type === PACKET.FEATURES) {
      feature_xml = decode_text(data);
    } else if (type === PACKET.PRIMERS) {
      primer_xml = decode_text(data);
    }
  }
  if (!seq) throw new ParseError('SnapGene file contains no sequence.');
  const features = [
    ...(feature_xml ? snap_gene_features(feature_xml, seq.length, circular) : []),
    ...(primer_xml ? snap_gene_primers(primer_xml, seq.length) : []),
  ];
  const record = create_record({
    name: 'SnapGene sequence',
    seq,
    topology: circular ? 'circular' : 'linear',
    features,
  });
  return {
    records: [record],
    warnings,
  };
}
