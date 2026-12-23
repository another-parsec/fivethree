/**
 * EMBL flat-file parser. EMBL's feature table (FT) uses the GenBank column layout once the
 * two-letter line code is blanked out, so it shares the GenBank feature-table parser.
 * @module core/parsers/embl
 */
import { finish_record, parse_flat_records } from './genbank.js';
import { uppercase_letters } from '../utils.js';

/**
 * @param {string} text
 * @returns {import('../model.js').ParseResult}
 */
export function parse_embl(text) {
  return parse_flat_records(text, 'EMBL', parse_embl_record);
}

function parse_embl_record(lines, warnings) {
  let name = 'Untitled';
  let topology = 'linear';
  let definition = '';
  let sequence = '';
  let in_sequence = false;
  const feature_lines = [];
  for (const line of lines) {
    const code = line.slice(0, 2);
    if (code === 'ID') {
      const fields = line
        .slice(5)
        .split(';')
        .map((f) => f.trim());
      name = fields[0] || name;
      if (fields.some((f) => /^circular$/i.test(f))) topology = 'circular';
    } else if (code === 'DE') {
      definition += `${definition ? ' ' : ''}${line.slice(5).trim()}`;
    } else if (code === 'FT') {
      feature_lines.push(`  ${line.slice(2)}`);
    } else if (code === 'SQ') {
      in_sequence = true;
    } else if (in_sequence) {
      sequence += uppercase_letters(line);
    }
  }
  return finish_record({ name, definition, sequence, topology, feature_lines }, warnings);
}
