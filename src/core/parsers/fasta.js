/**
 * FASTA parser (single and multi-record) and the raw-sequence fallback.
 * @module core/parsers/fasta
 */
import { IUPAC } from '../dna.js';
import { ParseError, create_record } from '../model.js';
import { split_lines, uppercase_letters } from '../utils.js';

/**
 * Validate and normalize nucleotide text. RNA (U) becomes DNA (T); a stream that looks like
 * protein is rejected; stray characters are dropped with a warning.
 * @param {string} raw_seq
 * @param {string} name
 * @param {string[]} warnings
 * @returns {string}
 */
export function normalize_nucleotides(raw_seq, name, warnings) {
  const letters = uppercase_letters(raw_seq).replace(/U/g, 'T');
  if (!letters) return '';
  let recognized = 0;
  for (const ch of letters) if (ch in IUPAC) recognized++;
  if (recognized / letters.length < 0.9) {
    throw new ParseError(
      `"${name}" does not look like a DNA sequence (protein input is not supported).`,
    );
  }
  if (recognized < letters.length) {
    warnings.push(`Removed ${letters.length - recognized} unrecognized characters from "${name}".`);
    return [...letters].filter((ch) => ch in IUPAC).join('');
  }
  return letters;
}

/**
 * @param {string} text
 * @returns {import('../model.js').ParseResult}
 */
export function parse_fasta(text) {
  const warnings = [];
  const records = [];
  let header = null;
  let body = [];
  const flush = () => {
    if (header === null) return;
    const seq = normalize_nucleotides(body.join(''), header || 'Untitled', warnings);
    if (seq) {
      const [id = 'Untitled', ...rest] = header.split(/\s+/);
      const definition = rest.join(' ');
      const topology = /\bcircular\b/i.test(header) ? 'circular' : 'linear';
      records.push(
        create_record({
          name: id,
          definition,
          seq,
          topology,
        }),
      );
    } else {
      warnings.push(`Skipped empty FASTA record "${header}".`);
    }
  };
  for (const line of split_lines(text)) {
    if (line.startsWith('>')) {
      flush();
      header = line.slice(1).trim();
      body = [];
    } else if (header !== null) {
      body.push(line);
    }
  }
  flush();
  if (!records.length) throw new ParseError('No sequence data found in FASTA file.');
  return {
    records,
    warnings,
  };
}

/**
 * Plain, unannotated sequence text (pasted or dropped).
 * @param {string} text
 * @returns {import('../model.js').ParseResult}
 */
export function parse_raw(text) {
  const warnings = [];
  const seq = normalize_nucleotides(text, 'Pasted sequence', warnings);
  if (!seq) throw new ParseError('No sequence data found.');
  return {
    records: [
      create_record({
        name: 'Sequence',
        seq,
      }),
    ],
    warnings,
  };
}
