// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import { define } from '../src/element.js';
import { create_record } from '../src/core/model.js';
import { detect_features } from '../src/core/detect.js';
import { normalize_extra } from '../src/core/extraLibrary.js';
import {
  ENZYMES,
  as_custom_enzyme,
  find_sites,
  make_enzyme,
  merge_enzymes,
} from '../src/core/restriction.js';
import { random_dna } from './helpers/fixtures.js';

describe('your own restriction enzymes', () => {
  it('writes an enzyme as a compact row or a { name, site } object', () => {
    expect(make_enzyme('MyI GA^TTCC')).toMatchObject({
      name: 'MyI',
      site: 'GATTCC',
      top: 2,
      bottom: 4,
      palindromic: false,
    });
    expect(make_enzyme(['BsaI2', 'GGTCTC', 7, 11])).toMatchObject({ top: 7, bottom: 11 });
    expect(make_enzyme({ name: 'MyII', site: 'ggatg', cut: [10, 14], temp: 55 })).toMatchObject({
      site: 'GGATG',
      top: 10,
      bottom: 14,
      temp: 55,
    });
    expect(make_enzyme('Pal GG^CC').palindromic).toBe(true);
  });

  it('says what is wrong with a bad definition', () => {
    expect(() => make_enzyme('x')).toThrow(/needs a site/);
    expect(() => make_enzyme('My GAXTC')).toThrow(/IUPAC/);
    expect(() => make_enzyme({ name: 'a b', site: 'GG^CC' })).toThrow(/name/);
    expect(() => make_enzyme(['A', 'GGTCTC'])).toThrow(/cut/);
    expect(() => merge_enzymes(['A GG^CC', 'A GA^TC'])).toThrow(/twice/);
    expect(as_custom_enzyme({ name: 'MyI', site: 'GA^TTCC' })).toEqual({
      name: 'MyI',
      site: 'GA^TTCC',
    });
    expect(() => as_custom_enzyme('MyI GA^TTCC')).toThrow(/name, site/);
  });

  it('replaces a built-in of the same name and keeps the rest', () => {
    const merged = merge_enzymes(['EcoRI GA^ATTC', 'Foo GG^CCNN']);
    expect(merged.find((e) => e.name === 'EcoRI').site).toBe('GAATTC');
    expect(merged.find((e) => e.name === 'Foo')).toBeTruthy();
    expect(merged.length).toBe(ENZYMES.length + 1);
    expect(merge_enzymes()).toBe(ENZYMES);
  });

  it('finds the sites of a custom enzyme, including IUPAC letters', () => {
    const seq = 'AAAAGATTCCAAAAGATTCCAAAA';
    const sites = find_sites(seq, { enzymes: [make_enzyme('MyI GA^TTCC')] });
    expect(sites.map((s) => s.start)).toEqual([4, 14]);
    expect(
      find_sites('AAGGCCTTAAGGCCAA', { enzymes: [make_enzyme('Foo GG^CCNN')] }).length,
    ).toBeGreaterThan(0);
  });
});

describe('<fivethree-view> custom enzymes and extra library', () => {
  beforeAll(() => define());
  const mount = async (attrs = '') => {
    const el = document.createElement('fivethree-view');
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    document.body.append(el);
    return el;
  };
  const wait_for = async (test, ms = 3000) => {
    const end = Date.now() + ms;
    while (!test()) {
      if (Date.now() > end) throw new Error('timed out');
      await new Promise((r) => setTimeout(r, 20));
    }
  };

  it('adds extra { name, site } enzymes on top of the built-ins', async () => {
    const el = await mount({
      'auto-annotate': 'false',
      restriction: '{"show":true,"filter":"all","custom":[{"name":"MyI","site":"GA^TTCC"}]}',
    });
    el.data = '>t\nAAAAGATTCCAAAAGATTCCAAAA\n';
    await wait_for(() => el.get_sites().length === 2);
    expect(el.get_sites().map((s) => s.enzyme)).toEqual(['MyI', 'MyI']);
    expect(el.get_restriction().custom).toEqual([{ name: 'MyI', site: 'GA^TTCC' }]);

    const added = el.add_enzyme({ name: 'Other', site: 'CC^AAAA' });
    expect(added).toMatchObject({ name: 'Other', site: 'CCAAAA' });
    await wait_for(() => el.get_sites().some((s) => s.enzyme === 'Other'));
    expect(el.get_sites().some((s) => s.enzyme === 'MyI')).toBe(true);
    expect(el.get_restriction().custom.map((e) => e.name)).toEqual(['MyI', 'Other']);

    expect(el.remove_enzyme('MyI')).toBe(true);
    await wait_for(() => !el.get_sites().some((s) => s.enzyme === 'MyI'));
    expect(el.get_restriction().custom.map((e) => e.name)).toEqual(['Other']);

    el.set_restriction({ custom: [{ name: 'OnlyThis', site: 'GG^CC' }] });
    expect(el.get_restriction().custom).toEqual([{ name: 'OnlyThis', site: 'GG^CC' }]);

    expect(() => el.add_enzyme('Bad GAXTC')).toThrow(/name, site/);
    expect(() => el.add_enzyme({ name: 'Bad', site: 'GAXTC' })).toThrow(/IUPAC/);
    el.remove();
  });
});

describe('your own features for auto-annotation', () => {
  const element = random_dna(120, 77);
  const record = () =>
    create_record({
      seq: `${random_dna(300, 5)}${element}${random_dna(300, 6)}`,
      topology: 'linear',
    });

  it('finds them, with defaults filled in', () => {
    const found = detect_features(record(), {
      extra: { dna: [{ name: 'Mine', sequence: element }] },
    });
    const mine = found.find((f) => f.name === 'Mine');
    expect(mine).toBeTruthy();
    expect(mine.type).toBe('misc_feature');
    expect(mine.id).toMatch(/^[a-z0-9]{9}$/);
    expect(detect_features(record()).some((f) => f.name === 'Mine')).toBe(false);
  });

  it('accepts the snake_case detect options', () => {
    const extra = { dna: [{ name: 'Mine', sequence: element }] };
    expect(
      detect_features(record(), { extra, min_identity: 0.99 }).some((f) => f.name === 'Mine'),
    ).toBe(true);
  });

  it('names the entry that is wrong', () => {
    expect(() => normalize_extra({ dna: [{ sequence: 'ACGTACGT' }] })).toThrow(/dna\[0\].*name/);
    expect(() => normalize_extra({ dna: [{ name: 'x', sequence: 'ACGT' }] })).toThrow(/at least 8/);
    expect(() => normalize_extra({ dna: [{ name: 'x', sequence: 'ACGTXXXXZ' }] })).toThrow(
      /letters/,
    );
    expect(() => normalize_extra({ proteins: [{ name: 'p', sequence: 'MKV' }] })).toThrow(
      /at least 20/,
    );
    expect(() => normalize_extra({ snps: [] })).toThrow(/unknown group "snps"/);
    expect(
      normalize_extra({ motifs: [{ name: 'T', peptide: 'dykdddk' }] }).motifs[0],
    ).toMatchObject({ peptide: 'DYKDDDK', type: 'misc_feature' });
  });
});
