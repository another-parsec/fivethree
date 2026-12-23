/**
 * Single entry point for reading any supported sequence file.
 * The format is sniffed from the content first and the file name second.
 * @module core/parsers
 */
import { ParseError } from '../model.js';
import { parse_embl } from './embl.js';
import { parse_fasta, parse_raw } from './fasta.js';
import { parse_genbank } from './genbank.js';
import { parse_gff3 } from './gff3.js';
import { split_lines } from '../utils.js';
import { is_snap_gene, parse_snap_gene } from './snapgene.js';

/** @typedef {'genbank'|'fasta'|'snapgene'|'embl'|'gff3'|'raw'} Format */

const EXTENSION_FORMATS = {
  gb: 'genbank',
  gbk: 'genbank',
  genbank: 'genbank',
  gbff: 'genbank',
  ape: 'genbank',
  fa: 'fasta',
  fasta: 'fasta',
  fna: 'fasta',
  fas: 'fasta',
  seq: 'raw',
  txt: 'raw',
  dna: 'snapgene',
  embl: 'embl',
  gff: 'gff3',
  gff3: 'gff3',
};
const is_gzip = (bytes) => bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
async function gunzip(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new ParseError('This browser cannot open .gz files. Please decompress the file first.');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Guess the format of already-decoded text from its first meaningful line.
 * @param {string} text
 * @returns {Format|null}
 */
function sniff_text(text) {
  const first = split_lines(text).find((line) => line.trim()) ?? '';
  if (/^LOCUS\b/.test(first)) return 'genbank';
  if (/^ID\s+\S+;/.test(first)) return 'embl';
  if (/^##gff-version/.test(first)) return 'gff3';
  if (first.startsWith('>')) return 'fasta';
  if (/^[A-Za-z\s\d]+$/.test(text.slice(0, 2000))) return 'raw';
  return null;
}
const TEXT_PARSERS = {
  genbank: parse_genbank,
  fasta: parse_fasta,
  embl: parse_embl,
  gff3: parse_gff3,
  raw: parse_raw,
};

/** Tell the caller what is happening, then yield so the message can paint before the work. */
async function report_progress(on_progress, message) {
  if (!on_progress) return;
  on_progress(message);
  await new Promise((resolve) => setTimeout(resolve, 0));
}
async function to_bytes(input) {
  if (typeof input === 'string') return null;
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (typeof Blob !== 'undefined' && input instanceof Blob)
    return new Uint8Array(await input.arrayBuffer());
  throw new ParseError('Unsupported input: expected text, bytes or a File.');
}

/**
 * Parse a sequence file of any supported format.
 * @param {string|ArrayBuffer|Uint8Array|Blob} input
 * @param {{ format?: Format|'auto', file_name?: string, on_progress?: (message: string) => void }} [options]
 * @returns {Promise<import('../model.js').ParseResult>}
 */
export async function parse(input, { format = 'auto', file_name = '', on_progress } = {}) {
  let bytes = await to_bytes(input);
  if (bytes && is_gzip(bytes)) {
    await report_progress(on_progress, 'Decompressing file…');
    bytes = await gunzip(bytes);
    file_name = file_name.replace(/\.gz$/i, '');
  }
  await report_progress(on_progress, 'Reading the sequence…');
  if (bytes && (format === 'snapgene' || (format === 'auto' && is_snap_gene(bytes)))) {
    return with_file_name(parse_snap_gene(bytes), file_name);
  }
  const text = (bytes ? new TextDecoder('utf-8').decode(bytes) : input).replace(/^\uFEFF/, '');
  const extension = file_name.split('.').pop()?.toLowerCase() ?? '';
  const resolved = format !== 'auto' ? format : (sniff_text(text) ?? EXTENSION_FORMATS[extension]);
  const parser = TEXT_PARSERS[resolved];
  if (!parser) {
    throw new ParseError(
      'Unrecognized file format. Supported: GenBank, FASTA, SnapGene (.dna), EMBL, GFF3.',
    );
  }
  return with_file_name(parser(text), file_name);
}
function with_file_name(result, file_name) {
  const base = file_name.replace(/\.[^.]+$/, '');
  if (base) {
    for (const record of result.records) {
      if (
        record.name === 'Untitled' ||
        record.name === 'Sequence' ||
        record.name === 'SnapGene sequence'
      ) {
        record.name = base;
      }
    }
  }
  return result;
}
