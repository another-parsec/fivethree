import { describe, expect, it } from 'vitest';
import { infer_category } from '../src/core/category.js';
import { create_feature } from '../src/core/model.js';
import { feature_color, feature_ink, feature_style } from '../src/ui/theme.js';
const make = (type, name, extra = {}) =>
  create_feature({
    type,
    name,
    segments: [
      {
        start: 0,
        end: 30,
      },
    ],
    ...extra,
  });
describe('infer_category', () => {
  it('calls every antibiotic resistance gene a resistance, however it is named', () => {
    for (const name of ['AmpR', 'KanR/NeoR', 'CmR', 'HygR', 'PuroR', 'bla', 'NptII']) {
      expect(
        infer_category({
          type: 'CDS',
          name,
        }),
        name,
      ).toBe('resistance');
    }
    expect(
      infer_category({
        type: 'CDS',
        name: 'x',
        qualifiers: {
          product: 'beta-lactamase',
        },
      }),
    ).toBe('resistance');
    for (const name of ['chloramphenicol resistance gene', 'neomycin phosphotransferase']) {
      expect(
        infer_category({
          type: 'misc_feature',
          name,
        }),
        name,
      ).toBe('resistance');
      expect(
        infer_category({
          type: 'CDS',
          name,
        }),
        name,
      ).toBe('resistance');
    }
  });
  it('does not mistake other genes for resistance', () => {
    expect(
      infer_category({
        type: 'CDS',
        name: 'lacZ alpha',
      }),
    ).toBeUndefined();
    expect(
      infer_category({
        type: 'promoter',
        name: 'AmpR promoter',
      }),
    ).toBeUndefined();
    expect(
      infer_category({
        type: 'misc_feature',
        name: 'AmpR promoter',
      }),
    ).toBeUndefined();
    expect(
      infer_category({
        type: 'misc_feature',
        name: 'part of IS1 from Tn9',
      }),
    ).toBeUndefined();
  });
  it('recognizes origins named in a generic feature', () => {
    for (const name of ['ori', 'pUC ori', 'f1 ori', 'oriT']) {
      expect(
        infer_category({
          type: 'misc_feature',
          name,
        }),
        name,
      ).toBe('origin');
    }
    expect(
      infer_category({
        type: 'misc_feature',
        name: 'Origin story',
      }),
    ).toBeUndefined();
    expect(
      infer_category({
        type: 'CDS',
        name: 'ori',
      }),
    ).toBeUndefined();
  });
  it('recognizes peptide tags and linkers from file features without catching DNA polylinkers', () => {
    for (const name of ['6xHis tag', 'Strep-tag II', '3xFLAG', 'HA tag', 'c-Myc', 'SpyTag']) {
      expect(infer_category({ type: 'misc_feature', name }), name).toBe('tag');
    }
    for (const name of ['(G4S)2 linker', 'GS linker', 'flexible linker']) {
      expect(infer_category({ type: 'misc_feature', name }), name).toBe('linker');
    }
    expect(infer_category({ type: 'misc_feature', name: 'pUC polylinker' })).toBeUndefined();
    expect(infer_category({ type: 'CDS', name: 'His-TEV-EGFP-3C-Strep' })).toBeUndefined();
    expect(infer_category({ type: 'promoter', name: 'T7 promoter' })).toBeUndefined();
  });
});
describe('feature colors', () => {
  it('uses a color stored in the file', () => {
    const a = make('CDS', 'AmpR', {
      color: '#ff0000',
    });
    const b = make('CDS', 'KanR', {
      color: '#00ff00',
    });
    expect(a.category).toBe('resistance');
    expect(feature_color(a)).toBe('#ff0000');
    expect(feature_color(b)).toBe('#00ff00');
  });
  it('shades a kind from the name, and hashes the rest, the same way every time', () => {
    const amp = feature_color(make('CDS', 'AmpR'));
    const kan = feature_color(make('CDS', 'KanR'));
    expect(amp).toContain('--fivethree-f-resistance');
    expect(kan).toContain('--fivethree-f-resistance');
    expect(amp).not.toBe(kan);
    expect(feature_color(make('CDS', 'AmpR'))).toBe(amp);
    const later = feature_color(make('misc_feature', 'alpha'));
    const first = feature_color(make('misc_feature', 'zeta'));
    feature_color(make('misc_feature', 'alpha'));
    expect(feature_color(make('misc_feature', 'zeta'))).toBe(first);
    expect(first).toMatch(/--fivethree-p-\d/);
    expect(later).toMatch(/--fivethree-p-\d/);
    expect(first).not.toBe(later);
  });
  it('colors origins from the origin color, with dark label text', () => {
    const typed = make('rep_origin', 'ori');
    const named = make('misc_feature', 'f1 ori');
    expect(feature_color(typed)).toContain('--fivethree-f-origin');
    expect(feature_color(named)).toContain('--fivethree-f-origin');
    expect(feature_ink(typed)).toBe('var(--fivethree-f-origin-ink)');
    expect(feature_ink(make('CDS', 'AmpR'))).toBeNull();
  });
  it('lets feature_colors override a kind, and a file color still colors unclassified features', () => {
    const ori = make('rep_origin', 'ori');
    expect(
      feature_color(ori, {
        origin: '#123456',
        rep_origin: '#123456',
      }),
    ).toBe('#123456');
    expect(
      feature_ink(ori, {
        rep_origin: '#123456',
      }),
    ).toBe('#fff');
    expect(
      feature_ink(ori, {
        rep_origin: '#ffff99',
      }),
    ).toBe('#181818');
    expect(
      feature_ink(
        make('CDS', 'mystery', {
          color: '#ffffcc',
        }),
      ),
    ).toBe('#181818');
    expect(
      feature_color(
        make('CDS', 'mystery', {
          color: '#abcdef',
        }),
      ),
    ).toBe('#abcdef');
  });
  it('tints near-white bar colors so features stay visible on the map', () => {
    const white = make('CDS', 'tag', {
      color: '#ffffff',
    });
    expect(feature_color(white)).not.toBe('#ffffff');
    expect(feature_color(white).toLowerCase()).toMatch(/^#[0-9a-f]{6}$/);
    expect(feature_style(white).light).toBe(false);
    expect(feature_color(make('CDS', 'AmpR', { color: '#8068b4' }))).toBe('#8068b4');
  });
  it('reads colors in color(srgb ...) form, so mixed theme colors get no hairline edge', () => {
    const mixed = make('CDS', 'neo', { color: 'color(srgb 0.678824 0.477647 0.721177)' });
    expect(feature_style(mixed).light).toBe(false);
  });
  it('uses the theme ORF tokens so ORFs adapt to light/dark themes and overrides', () => {
    const orf = make('ORF', 'ORF 120 aa', { source: 'orf', category: 'orf' });
    expect(feature_style(orf)).toEqual({
      color: 'var(--fivethree-f-orf)',
      ink: 'var(--fivethree-f-orf-ink)',
      light: false,
    });
    expect(feature_color(orf, { orf: '#2563eb' })).toBe('#2563eb');
  });
});
