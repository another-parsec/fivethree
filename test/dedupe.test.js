import { describe, expect, it } from 'vitest';
import {
  dedupe_features,
  feature_content_key,
  is_duplicate,
  without_duplicates,
} from '../src/core/dedupe.js';
import { detect_features } from '../src/core/detect.js';
import { visible_features } from '../src/core/featureFilter.js';
import { create_feature, create_record } from '../src/core/model.js';
import { LIBRARY } from '../src/data/features.js';
const make = (type, name, start, end, extra = {}) =>
  create_feature({
    type,
    name,
    segments: [
      {
        start,
        end,
      },
    ],
    ...extra,
  });
describe('is_duplicate', () => {
  it('treats the same span on the same strand as one feature, whatever the type or name', () => {
    expect(is_duplicate(make('misc_feature', 'a', 0, 100), make('promoter', 'b', 0, 100))).toBe(
      true,
    );
    expect(is_duplicate(make('CDS', 'a', 0, 100), make('gene', 'b', 3, 100))).toBe(true);
  });
  it('keeps features that merely overlap or sit inside a longer one', () => {
    expect(is_duplicate(make('promoter', 'CMV', 0, 600), make('promoter', 'T7', 570, 590))).toBe(
      false,
    );
    expect(is_duplicate(make('CDS', 'a', 0, 100), make('CDS', 'b', 50, 150))).toBe(false);
  });
  it('keeps the same span on opposite strands', () => {
    expect(
      is_duplicate(
        make('CDS', 'a', 0, 100),
        make('CDS', 'a', 0, 100, {
          strand: -1,
        }),
      ),
    ).toBe(false);
  });
  it('treats a same-named feature almost inside another as one', () => {
    const whole = make('promoter', 'CMV promoter', 0, 600);
    expect(is_duplicate(whole, make('promoter', 'cmv  Promoter', 20, 400))).toBe(true);
    expect(is_duplicate(whole, make('promoter', 'SV40 promoter', 20, 400))).toBe(false);
  });
  it('compares wrapped features by their pieces', () => {
    const wrap = (name) =>
      create_feature({
        type: 'CDS',
        name,
        circular: true,
        segments: [
          {
            start: 90,
            end: 100,
          },
          {
            start: 0,
            end: 20,
          },
        ],
      });
    expect(is_duplicate(wrap('a'), wrap('b'))).toBe(true);
    expect(is_duplicate(wrap('a'), make('CDS', 'c', 30, 80))).toBe(false);
  });
  it('never merges two ORFs, which overlap legitimately in other frames', () => {
    const orf = (start, end) =>
      make('misc_feature', 'ORF', start, end, {
        category: 'orf',
      });
    expect(is_duplicate(orf(0, 300), orf(1, 301))).toBe(false);
  });
});
describe('dedupe_features', () => {
  it('keeps the CDS and drops the gene over it', () => {
    const out = dedupe_features([
      make('gene', 'g', 0, 30),
      make('CDS', 'g', 0, 30),
      make('gene', 'h', 50, 80),
    ]);
    expect(out.map((f) => `${f.type}:${f.start}`)).toEqual(['CDS:0', 'gene:50']);
  });
  it('prefers the file over detected features over ORFs, then the more specific type', () => {
    const orf = make('misc_feature', 'ORF', 0, 100, {
      source: 'orf',
      category: 'orf',
    });
    const auto = make('promoter', 'auto', 0, 100, {
      source: 'auto',
    });
    const generic = make('misc_feature', 'note', 0, 100);
    const specific = make('promoter', 'real', 0, 100);
    expect(dedupe_features([orf, auto, generic])).toEqual([generic]);
    expect(dedupe_features([generic, specific])).toEqual([specific]);
  });
  it('keeps the order of what remains and never alters its input', () => {
    const input = [
      make('CDS', 'a', 200, 300),
      make('gene', 'a', 200, 300),
      make('CDS', 'b', 0, 50),
    ];
    const out = dedupe_features(input);
    expect(out.map((f) => f.name)).toEqual(['a', 'b']);
    expect(out[0]).toBe(input[0]);
    expect(input).toHaveLength(3);
  });
  it('inherits a detected category onto an uncategorized file feature without mutating input', () => {
    const file = make('misc_feature', 'affinity handle', 0, 24);
    const auto = make('misc_feature', 'Strep-tag II', 0, 24, {
      source: 'auto',
      category: 'tag',
    });
    const out = dedupe_features([file, auto]);
    expect(out).toHaveLength(1);
    expect(out[0].name).toBe('affinity handle');
    expect(out[0].source).toBe('file');
    expect(out[0].category).toBe('tag');
    expect(file.category).toBeUndefined();
  });
  it('computes identical content keys regardless of id or qualifier key order', () => {
    const a = make('CDS', 'gfp', 10, 100, { qualifiers: { note: 'green', product: 'GFP' } });
    const b = make('CDS', 'gfp', 10, 100, { qualifiers: { product: 'GFP', note: 'green' } });
    const diff_name = make('CDS', 'egfp', 10, 100, {
      qualifiers: { note: 'green', product: 'GFP' },
    });
    expect(feature_content_key(a)).toBe(feature_content_key(b));
    expect(feature_content_key(a)).not.toBe(feature_content_key(diff_name));
  });
});
describe('without_duplicates', () => {
  it('returns only the candidates that are new', () => {
    const known = [make('misc_feature', 'tet', 0, 100)];
    const fresh = make('promoter', 'x', 200, 300, {
      source: 'auto',
    });
    const repeat = make('CDS', 'tetR', 0, 100, {
      source: 'auto',
    });
    expect(without_duplicates(known, [repeat, fresh])).toEqual([fresh]);
  });
});
describe('every source combined', () => {
  const sources = (file, auto = [], orf = []) => ({
    file_features: file,
    auto_features: auto,
    orf_features: orf,
    show_orfs: true,
  });
  it('shows an ORF only once when the file already annotates it as a misc_feature', () => {
    const file = [make('misc_feature', 'tetracycline resistance gene', 1580, 2771)];
    const orf = make('misc_feature', 'ORF 396 aa', 1580, 2771, {
      source: 'orf',
      category: 'orf',
    });
    const other = make('misc_feature', 'ORF 50 aa', 100, 250, {
      source: 'orf',
      category: 'orf',
    });
    const shown = visible_features(sources(file, [], [orf, other]));
    expect(shown.map((f) => f.name)).toEqual(['ORF 50 aa', 'tetracycline resistance gene']);
  });
  it('shows one copy when the file and detection both name a promoter', () => {
    const file = [make('regulatory', 'CMV promoter', 0, 589)];
    const auto = [
      make('promoter', 'CMV promoter', 0, 568, {
        source: 'auto',
        category: 'promoter',
      }),
    ];
    expect(visible_features(sources(file, auto)).map((f) => f.source)).toEqual(['file']);
  });
  it('still lists detected features when the file features are switched off', () => {
    const file = [make('regulatory', 'CMV promoter', 0, 589)];
    const auto = [
      make('promoter', 'CMV promoter', 0, 568, {
        source: 'auto',
        category: 'promoter',
      }),
    ];
    expect(
      visible_features({
        ...sources(file, auto),
        show_file: false,
      }),
    ).toEqual(auto);
  });
});
describe('detect_features', () => {
  it('does not repeat a file feature that has a different type', () => {
    const entry = LIBRARY.dna.find((e) => e.name === 'f1 ori');
    const seq = `${'ACGTTGCA'.repeat(10)}${entry.sequence}${'TGCATGCA'.repeat(10)}`;
    const at = {
      start: 80,
      end: 80 + entry.sequence.length,
    };
    const plain = create_record({
      seq,
      topology: 'linear',
    });
    expect(detect_features(plain).some((f) => f.name === 'f1 ori')).toBe(true);
    const annotated = create_record({
      seq,
      topology: 'linear',
      features: [make('misc_feature', 'my origin', at.start, at.end)],
    });
    expect(detect_features(annotated).some((f) => f.name === 'f1 ori')).toBe(false);
  });
});
