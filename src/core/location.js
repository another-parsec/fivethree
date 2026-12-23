/**
 * Parser for GenBank/EMBL feature locations such as
 * `complement(join(100..200,300..>400))`.
 * @module core/location
 */

/**
 * @typedef {{ segments: {start:number,end:number}[], strand: 1|-1, partial_start: boolean, partial_end: boolean }} ParsedLocation
 */

function split_top_level(text) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);
  return parts;
}
function parse_range(text) {
  // Remote references (e.g. "J00194.1:100..202") point to another record; ignore them.
  if (text.includes(':')) return null;
  const m = /^([<>]?)(\d+)(?:(?:\.\.|\^|\.)([<>]?)(\d+))?$/.exec(text);
  if (!m) return null;
  const first = Number(m[2]);
  const last = m[4] === undefined ? first : Number(m[4]);
  return {
    start: Math.min(first, last) - 1,
    end: Math.max(first, last),
    partial_start: m[1] === '<',
    partial_end: m[3] === '>',
  };
}

/**
 * Parse a location string into 0-based half-open segments (in file order).
 * Returns null when nothing usable is found.
 * @param {string} text
 * @returns {ParsedLocation|null}
 */
export function parse_location(text) {
  const loc = text.replace(/\s+/g, '');
  const complement = /^complement\((.*)\)$/i.exec(loc);
  if (complement) {
    const inner = parse_location(complement[1]);
    return (
      inner && {
        ...inner,
        strand: inner.strand === 1 ? -1 : 1,
      }
    );
  }
  const compound = /^(?:join|order|bond)\((.*)\)$/i.exec(loc);
  if (compound) {
    const parts = split_top_level(compound[1]).map(parse_location).filter(Boolean);
    if (!parts.length) return null;
    return {
      segments: parts.flatMap((p) => p.segments),
      strand: parts[0].strand,
      partial_start: parts[0].partial_start,
      partial_end: parts[parts.length - 1].partial_end,
    };
  }
  const range = parse_range(loc);
  if (!range) return null;
  return {
    segments: [
      {
        start: range.start,
        end: range.end,
      },
    ],
    strand: 1,
    partial_start: range.partial_start,
    partial_end: range.partial_end,
  };
}

/**
 * Format segments back into a GenBank location string (1-based inclusive).
 * @param {{start:number,end:number}[]} segments
 * @param {1|-1|0} strand
 * @returns {string}
 */
export function format_location(segments, strand) {
  const ranges = segments.map((s) =>
    s.end - s.start === 1 ? `${s.end}` : `${s.start + 1}..${s.end}`,
  );
  const body = ranges.length > 1 ? `join(${ranges.join(',')})` : ranges[0];
  return strand === -1 ? `complement(${body})` : body;
}
