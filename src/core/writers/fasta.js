/**
 * FASTA writer.
 * @module core/writers/fasta
 */

/**
 * @param {import('../model.js').DnaRecord} record
 * @param {{ start?: number, end?: number, line_length?: number }} [options]  optional sub-range
 * @returns {string}
 */
export function write_fasta(record, { start = 0, end = record.seq.length, line_length = 70 } = {}) {
  const seq = record.seq.slice(start, end);
  const range = start === 0 && end === record.seq.length ? '' : ` ${start + 1}..${end}`;
  const header = `>${record.name}${range}${record.topology === 'circular' && !range ? ' circular' : ''}`;
  const lines = [];
  for (let i = 0, len = seq.length; i < len; i += line_length)
    lines.push(seq.slice(i, i + line_length));
  return `${[header, ...lines].join('\n')}\n`;
}
