/**
 * GFF3 parser. The sequence must be embedded after a `##FASTA` directive.
 * @module core/parsers/gff3
 */
import { ParseError, clamp_span, create_feature } from '../model.js';
import { parse_fasta } from './fasta.js';
import { split_lines } from '../utils.js';
const MERGEABLE_TYPES = new Set(['CDS', 'exon']);
function parse_attributes(text) {
  const attrs = {};
  for (const pair of (text ?? '').split(';')) {
    const eq = pair.indexOf('=');
    if (eq > 0) attrs[pair.slice(0, eq).trim()] = safe_decode(pair.slice(eq + 1).trim());
  }
  return attrs;
}
function safe_decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * @param {string} text
 * @returns {import('../model.js').ParseResult}
 */
export function parse_gff3(text) {
  const lines = split_lines(text);
  const fasta_at = lines.findIndex((l) => l.startsWith('##FASTA'));
  if (fasta_at === -1) {
    throw new ParseError(
      'GFF3 file has no embedded ##FASTA section, so there is no sequence to show.',
    );
  }
  const { records, warnings } = parse_fasta(lines.slice(fasta_at + 1).join('\n'));
  const by_name = new Map(records.map((r) => [r.name, r]));
  const merged = new Map();
  for (const line of lines.slice(0, fasta_at)) {
    if (!line || line.startsWith('#')) continue;
    const [seqid, , type, start, end, , strand, , attributes] = line.split('\t');
    const record = by_name.get(seqid);
    if (!record) continue;
    const span = clamp_span(Number(start) - 1, Number(end), record.seq.length);
    if (!span) continue;
    const attrs = parse_attributes(attributes);
    const key = MERGEABLE_TYPES.has(type) && attrs.ID ? `${seqid}|${type}|${attrs.ID}` : null;
    if (key && merged.has(key)) {
      merged.get(key).segments.push(span);
      continue;
    }
    const entry = {
      record,
      type,
      segments: [span],
      strand: strand === '-' ? -1 : 1,
      attrs,
    };
    if (key) merged.set(key, entry);
    record.features.push(entry);
  }
  for (const record of records) {
    record.features = record.features.map((entry) =>
      create_feature({
        type: entry.type,
        segments: entry.segments.sort((a, b) => a.start - b.start),
        strand: entry.strand,
        qualifiers: entry.attrs,
        circular: record.topology === 'circular',
      }),
    );
  }
  return {
    records,
    warnings,
  };
}
