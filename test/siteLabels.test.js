import { describe, expect, it } from 'vitest';
import { MAX_SITE_LEVELS, cut_title, pack_site_labels } from '../src/ui/siteLabels.js';
const CHAR = 8;
const site = (enzyme, cut) => ({
  enzyme,
  start: cut - 2,
  cut,
});
const key = (s) => `${s.enzyme}:${s.start}`;

/** Every drawn name occupies [x, x + width] on its level; every line runs from its level down. */
function collisions(sites, { places }) {
  const found = [];
  const drawn = sites.map((s) => ({
    s,
    x: s.cut * CHAR,
    right: s.cut * CHAR + s.enzyme.length * 6 + 8,
    ...places.get(key(s)),
  }));
  for (const a of drawn) {
    for (const b of drawn) {
      if (a === b || !a.label) continue;
      // b's name over a's name
      if (b.label && a.level === b.level && a.x < b.right && b.x < a.right && a.x <= b.x)
        if (a.x !== b.x || a.s.enzyme < b.s.enzyme) found.push(['text', a.s.enzyme, b.s.enzyme]);
      // b's line (from its level down) through a's name (+8: names start right of their line)
      if (b.level < a.level && b.x > a.x + 7 && b.x < a.right - 4)
        found.push(['line', a.s.enzyme, b.s.enzyme]);
    }
  }
  return found;
}
describe('pack_site_labels', () => {
  it('gives one level to sites that are far apart', () => {
    const sites = [site('EcoRI', 3), site('BamHI', 40), site('XhoI', 90)];
    const packed = pack_site_labels(sites, 0, CHAR);
    expect([...packed.places.values()].map((p) => p.level)).toEqual([0, 0, 0]);
    expect(packed.height).toBe(15); // same as the single row the view always used
  });
  it('stacks the names of a crowded cluster (a multiple cloning site)', () => {
    const names = [
      'NheI',
      'BglII',
      'XhoI',
      'SacI',
      'HindIII',
      'EcoRI',
      'PstI',
      'SalI',
      'AccI',
      'KpnI',
    ];
    const sites = names.map((name, i) => site(name, 100 + i * 3));
    const packed = pack_site_labels(sites, 0, CHAR);
    expect(Math.max(...[...packed.places.values()].map((p) => p.level))).toBeGreaterThan(0);
    expect(collisions(sites, packed)).toEqual([]);
    expect(packed.height).toBeGreaterThan(15);
  });
  it('never overlaps names or draws a line through one, whatever the positions', () => {
    let seed = 7;
    const random = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let round = 0; round < 40; round++) {
      const sites = Array.from(
        {
          length: 12,
        },
        (_, i) => site(`Enz${'x'.repeat(i % 5)}${i}`, Math.floor(random() * 80)),
      );
      expect(collisions(sites, pack_site_labels(sites, 0, CHAR))).toEqual([]);
    }
  });
  it('folds the sites that find no level into one "+N" label and keeps their lines', () => {
    const sites = Array.from(
      {
        length: 30,
      },
      (_, i) => site(`LongEnzymeName${i}`, 10 + i),
    );
    const { places, height, more, levels } = pack_site_labels(sites, 0, CHAR);
    expect(places.size).toBe(30);
    const folded = [...places.values()].filter((p) => p.more);
    expect(folded.length).toBeGreaterThan(0);
    expect(folded.every((p) => !p.label && p.level === MAX_SITE_LEVELS)).toBe(true);
    // Every folded site is counted in exactly one "+N" label.
    expect(more.reduce((sum, group) => sum + group.sites.length, 0)).toBe(folded.length);
    expect(levels).toBe(MAX_SITE_LEVELS + 1);
    expect(height).toBeLessThanOrEqual((MAX_SITE_LEVELS + 1) * 13 + 2);
  });
  it('never draws a name or a line through a "+N" label', () => {
    let seed = 11;
    const random = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let round = 0; round < 40; round++) {
      const sites = Array.from(
        {
          length: 40,
        },
        (_, i) => site(`Enz${i}`, Math.floor(random() * 60)),
      );
      const { places, more } = pack_site_labels(sites, 0, CHAR);
      for (const group of more) {
        const right = group.x + 3 * 6;
        for (const s of sites) {
          const place = places.get(key(s));
          const x = s.cut * CHAR;
          // A line that starts above the label's tier runs through it if it is within its width.
          if (!place.more && x > group.x && x < right) throw new Error(`${s.enzyme} crosses +N`);
        }
      }
    }
  });
});
describe('cut positions', () => {
  it('group thousands with commas', () => {
    expect(cut_title({ enzyme: 'EcoRI', cut: 12345, overhang: 4 })).toBe(
      "EcoRI: cuts after base 12,345 (4-base 5' overhang)",
    );
    expect(cut_title({ enzyme: 'SmaI', cut: 987, overhang: 0 })).toBe(
      'SmaI: cuts after base 987 (blunt)',
    );
  });
});
