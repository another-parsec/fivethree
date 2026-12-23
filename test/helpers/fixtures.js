import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '../../src/core/parsers/index.js';

// Tests run from the project root (also under jsdom, where import.meta.url is not a file: URL).
const dir = join(process.cwd(), 'test', 'fixtures') + '/';
export const read_fixture = (name) => readFileSync(dir + name, 'utf8');

/** Parse a fixture file and return its first record. */
export async function load_record(name) {
  const { records } = await parse(read_fixture(name), {
    file_name: name,
  });
  return records[0];
}

/** Deterministic pseudo-random DNA, so tests are repeatable. */
export function random_dna(length, seed = 1) {
  let state = seed;
  let out = '';
  for (let i = 0; i < length; i++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    out += 'ACGT'[state >>> 30];
  }
  return out;
}
