/**
 * GenBank writer. Output re-imports cleanly with `parse_gen_bank`.
 * @module core/writers/genbank
 */
import { format_location } from '../location.js';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
function format_date(date) {
  return `${String(date.getDate()).padStart(2, '0')}-${MONTHS[date.getMonth()]}-${date.getFullYear()}`;
}
function wrap(text, width, indent) {
  const lines = [];
  for (let i = 0, len = text.length; i < len; i += width)
    lines.push(indent + text.slice(i, i + width));
  return lines.length ? lines : [indent];
}
function qualifier_lines(key, value) {
  const indent = ' '.repeat(21);
  const quote = key === 'translation' || /\D/.test(value) || value === '';
  const body = quote ? `"${value.replace(/"/g, '""')}"` : value;
  const [first, ...rest] = wrap(`/${key}=${body}`, 58, indent);
  return [first, ...rest];
}

/**
 * @param {import('../model.js').DnaRecord} record
 * @param {{ date?: Date }} [options]
 * @returns {string}
 */
export function write_genbank(record, { date = new Date() } = {}) {
  const { seq } = record;
  const locus = `LOCUS       ${record.name.padEnd(16)} ${String(seq.length).padStart(11)} bp    DNA     ${record.topology.padEnd(8)} UNK ${format_date(date)}`;
  const out = [locus];
  if (record.definition) out.push(`DEFINITION  ${record.definition}`);
  out.push('FEATURES             Location/Qualifiers');
  out.push(`     source          1..${seq.length}`);
  for (const feature of record.features) {
    out.push(`     ${feature.type.padEnd(16)}${format_location(feature.segments, feature.strand)}`);
    const qualifiers = {
      ...feature.qualifiers,
    };
    if (feature.name && !qualifiers.label) qualifiers.label = feature.name;
    for (const [key, value] of Object.entries(qualifiers))
      out.push(...qualifier_lines(key, String(value)));
  }
  out.push('ORIGIN');
  const lower = seq.toLowerCase();
  for (let i = 0, len = lower.length; i < len; i += 60) {
    const chunks = [];
    const row_end = Math.min(i + 60, len);
    for (let j = i; j < row_end; j += 10) chunks.push(lower.slice(j, j + 10));
    out.push(`${String(i + 1).padStart(9)} ${chunks.join(' ')}`);
  }
  out.push('//');
  return `${out.join('\n')}\n`;
}
