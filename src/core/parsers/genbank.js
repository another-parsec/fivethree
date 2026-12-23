/**
 * GenBank (and ApE) flat-file parser. Also exports the feature-table parser reused by EMBL.
 * @module core/parsers/genbank
 */
import { ParseError, clamp_span, create_feature, create_record } from '../model.js';
import { parse_location } from '../location.js';
import { split_lines, uppercase_letters } from '../utils.js';
import { normalize_nucleotides } from './fasta.js';
const FEATURE_KEY_COLUMN = 5;
const FEATURE_VALUE_COLUMN = 21;

/**
 * Parse a feature table whose lines follow the GenBank column layout
 * (key at column 6, location/qualifiers from column 22).
 * @param {string[]} lines
 * @param {{ length: number, circular: boolean, warnings: string[] }} context
 * @returns {import('../model.js').Feature[]}
 */
export function parse_feature_table(lines, { length, circular, warnings }) {
  const blocks = [];
  let block = null;
  let qualifier = null;
  for (const line of lines) {
    if (!line.trim()) continue;
    if (line[FEATURE_KEY_COLUMN] !== ' ' && line.length > FEATURE_KEY_COLUMN) {
      block = {
        type: line.slice(FEATURE_KEY_COLUMN, FEATURE_VALUE_COLUMN).trim(),
        location: '',
        qualifiers: [],
      };
      block.location = line.slice(FEATURE_VALUE_COLUMN).trim();
      blocks.push(block);
      qualifier = null;
      continue;
    }
    if (!block) continue;
    const content = line.slice(FEATURE_VALUE_COLUMN).trim();
    if (content.startsWith('/')) {
      const eq = content.indexOf('=');
      qualifier = {
        key: (eq === -1 ? content.slice(1) : content.slice(1, eq)).trim(),
        parts: eq === -1 ? [] : [content.slice(eq + 1)],
      };
      block.qualifiers.push(qualifier);
    } else if (qualifier) {
      qualifier.parts.push(content);
    } else {
      block.location += content;
    }
  }
  const features = [];
  for (const b of blocks) {
    if (b.type === 'source') continue;
    const parsed = parse_location(b.location);
    if (!parsed) {
      warnings.push(`Skipped ${b.type} feature with unreadable location "${b.location}"`);
      continue;
    }
    const segments = parsed.segments.map((s) => clamp_span(s.start, s.end, length)).filter(Boolean);
    if (!segments.length) continue;
    features.push(
      create_feature({
        type: b.type,
        segments,
        strand: parsed.strand,
        qualifiers: build_qualifiers(b.qualifiers),
        circular,
        partial: parsed.partial_start || parsed.partial_end || undefined,
      }),
    );
  }
  return features;
}
function build_qualifiers(raw) {
  const result = {};
  for (const { key, parts } of raw) {
    const joiner = key === 'translation' ? '' : ' ';
    let value = parts.join(joiner).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      value = value.slice(1, -1).replace(/""/g, '"');
    }
    result[key] = key in result ? `${result[key]}; ${value}` : value;
  }
  return result;
}

/**
 * Shared record loop of the flat-file formats: records end at a `//` line.
 * @param {string} text
 * @param {string} format  name used in the error message
 * @param {(lines: string[], warnings: string[]) => object|null} parse_record
 * @returns {import('../model.js').ParseResult}
 */
export function parse_flat_records(text, format, parse_record) {
  const warnings = [];
  const records = [];
  let lines = [];
  const flush = () => {
    if (lines.some((l) => l.trim())) {
      const record = parse_record(lines, warnings);
      if (record) records.push(record);
    }
    lines = [];
  };
  for (const line of split_lines(text)) {
    if (line.startsWith('//')) flush();
    else lines.push(line);
  }
  flush();
  if (!records.length) throw new ParseError(`No sequence data found in ${format} file.`);
  return { records, warnings };
}

/**
 * Build a record from parsed header fields and raw feature-table lines, or null (with a
 * warning) when there is no sequence.
 */
export function finish_record({ name, definition, sequence, topology, feature_lines }, warnings) {
  if (!sequence) {
    warnings.push(`Record "${name}" has no sequence.`);
    return null;
  }
  sequence = normalize_nucleotides(sequence, name, warnings);
  const features = parse_feature_table(feature_lines, {
    length: sequence.length,
    circular: topology === 'circular',
    warnings,
  });
  return create_record({ name, definition, seq: sequence, topology, features });
}

/**
 * @param {string} text
 * @returns {import('../model.js').ParseResult}
 */
export function parse_genbank(text) {
  return parse_flat_records(text, 'GenBank', parse_genbank_record);
}

function parse_genbank_record(lines, warnings) {
  let section = '';
  let name = 'Untitled';
  let topology = 'linear';
  let definition = '';
  const feature_lines = [];
  let sequence = '';
  for (const line of lines) {
    const keyword = /^([A-Z]+)\b/.exec(line)?.[1];
    if (keyword && !line.startsWith(' ')) {
      section = keyword;
      if (keyword === 'LOCUS') {
        const parts = line.trim().split(/\s+/);
        name = parts[1] ?? name;
        if (/\bcircular\b/i.test(line)) topology = 'circular';
      } else if (keyword === 'DEFINITION') {
        definition = line.slice(10).trim();
      }
      continue;
    }
    if (section === 'DEFINITION') definition += ` ${line.trim()}`;
    else if (section === 'FEATURES') feature_lines.push(line);
    else if (section === 'ORIGIN') sequence += uppercase_letters(line);
  }
  return finish_record(
    { name, definition: definition.trim(), sequence, topology, feature_lines },
    warnings,
  );
}
