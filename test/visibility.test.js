import { describe, expect, it } from 'vitest';
import {
  find_feature,
  group_by_class,
  group_by_kind,
  is_protein_feature,
  kind_state,
  sequence_features,
  set_feature_visible,
  set_kind_visible,
  visible_features,
} from '../src/core/featureFilter.js';
import { find_sites, select_sites } from '../src/core/restriction.js';
const feat = (id, start, category, source = 'file') => ({
  id,
  start,
  end: start + 10,
  type: 'misc_feature',
  category,
  source,
});
const file = [feat('a', 30, 'promoter'), feat('b', 10, 'cds'), feat('c', 50, 'promoter')];
const auto = [feat('d', 20, 'primer', 'auto')];
const none = {
  hidden_kinds: new Set(),
  hidden_ids: new Set(),
};
const ids = (list) => list.map((f) => f.id);
describe('sequence_features', () => {
  it('is every file and auto feature, ignoring what is drawn', () => {
    const state = {
      file_features: file,
      auto_features: auto,
      show_file: false,
      show_auto: false,
      hidden_ids: new Set(['a']),
    };
    expect(ids(sequence_features(state))).toEqual(['a', 'b', 'c', 'd']);
    expect(find_feature(state, 'a')?.id).toBe('a');
    expect(find_feature({ ...state, show_file: false }, 'b')?.id).toBe('b');
    expect(find_feature(state, 'missing')).toBeUndefined();
  });
});
describe('visible_features', () => {
  it('merges both sources sorted by position', () => {
    expect(
      ids(
        visible_features({
          file_features: file,
          auto_features: auto,
        }),
      ),
    ).toEqual(['b', 'd', 'a', 'c']);
  });
  it('honors the source switches, hidden kinds and hidden ids', () => {
    const base = {
      file_features: file,
      auto_features: auto,
    };
    expect(
      ids(
        visible_features({
          ...base,
          show_auto: false,
        }),
      ),
    ).toEqual(['b', 'a', 'c']);
    expect(
      ids(
        visible_features({
          ...base,
          show_file: false,
        }),
      ),
    ).toEqual(['d']);
    expect(
      ids(
        visible_features({
          ...base,
          hidden_kinds: new Set(['promoter']),
        }),
      ),
    ).toEqual(['b', 'd']);
    expect(
      ids(
        visible_features({
          ...base,
          hidden_ids: new Set(['b']),
        }),
      ),
    ).toEqual(['d', 'a', 'c']);
  });
});
describe('feature groups', () => {
  it('groups by kind in a stable, meaningful order', () => {
    const groups = group_by_kind([...file, ...auto]);
    expect(groups.map((g) => g.kind)).toContain('promoter');
    const promoters = groups.find((g) => g.kind === 'promoter');
    expect(ids(promoters.features)).toEqual(['a', 'c']);
    expect(promoters.label).toBe('Promoters');
  });
  it('reports a tri-state for a kind', () => {
    const members = file.filter((f) => f.category === 'promoter');
    expect(kind_state(members, none)).toBe('all');
    expect(
      kind_state(members, {
        ...none,
        hidden_ids: new Set(['a']),
      }),
    ).toBe('some');
    expect(
      kind_state(members, {
        ...none,
        hidden_kinds: new Set(['promoter']),
      }),
    ).toBe('none');
  });
  it('hides and shows a whole kind', () => {
    const members = file.filter((f) => f.category === 'promoter');
    const hidden = set_kind_visible(none, 'promoter', members, false);
    expect(hidden.hidden_kinds.has('promoter')).toBe(true);
    const shown = set_kind_visible(
      {
        ...hidden,
        hidden_ids: new Set(['a']),
      },
      'promoter',
      members,
      true,
    );
    expect(shown.hidden_kinds.size).toBe(0);
    expect(shown.hidden_ids.size).toBe(0);
  });
  it('showing one feature of a hidden kind shows only that feature', () => {
    const members = file.filter((f) => f.category === 'promoter');
    const hidden_kind = set_kind_visible(none, 'promoter', members, false);
    const next = set_feature_visible(hidden_kind, members[0], members, true);
    expect(next.hidden_kinds.has('promoter')).toBe(false);
    expect(
      ids(
        visible_features({
          file_features: file,
          auto_features: [],
          ...next,
        }),
      ),
    ).toEqual(['b', 'a']);
    // …and hiding it again leaves a consistent "some" state.
    const again = set_feature_visible(next, members[0], members, false);
    expect(kind_state(members, again)).toBe('none');
  });
});
describe('select_sites', () => {
  // Two EcoRI sites, one BamHI site, in a linear 60-mer.
  const seq = `${'A'.repeat(5)}GAATTC${'A'.repeat(10)}GGATCC${'A'.repeat(10)}GAATTC${'A'.repeat(23)}`;
  const sites = find_sites(seq, {
    circular: false,
  });
  const names = (list) => [...new Set(list.map((s) => s.enzyme))].sort();
  it('filters by cut count', () => {
    expect(
      names(
        select_sites(sites, {
          filter: 'unique',
        }),
      ),
    ).toContain('BamHI');
    expect(
      names(
        select_sites(sites, {
          filter: 'unique',
        }),
      ),
    ).not.toContain('EcoRI');
    expect(
      names(
        select_sites(sites, {
          filter: 'double',
        }),
      ),
    ).toContain('EcoRI');
    expect(
      names(
        select_sites(sites, {
          filter: 'all',
        }),
      ),
    ).toEqual(expect.arrayContaining(['BamHI', 'EcoRI']));
    // Common keeps both, including EcoRI, which cuts twice.
    expect(
      names(
        select_sites(sites, {
          filter: 'common',
        }),
      ),
    ).toEqual(['BamHI', 'EcoRI']);
  });
  it('shows exactly the enzymes chosen in custom mode', () => {
    expect(
      names(
        select_sites(sites, {
          filter: 'custom',
          enzymes: ['EcoRI'],
        }),
      ),
    ).toEqual(['EcoRI']);
    expect(
      select_sites(sites, {
        filter: 'custom',
        enzymes: [],
      }),
    ).toEqual([]);
  });
  it('can be limited to cuts inside a range, including one that wraps the origin', () => {
    const inside = select_sites(sites, {
      filter: 'all',
      within: {
        start: 0,
        end: 20,
      },
    });
    expect(names(inside)).toEqual(['EcoRI']);
    expect(inside.every((s) => s.cut >= 0 && s.cut <= 20)).toBe(true);
    const wrapped = select_sites(sites, {
      filter: 'all',
      within: {
        start: 55,
        end: 10,
      },
    });
    expect(wrapped.every((s) => s.cut >= 55 || s.cut <= 10)).toBe(true);
    expect(wrapped.length).toBeGreaterThan(0);
  });
});
describe('protein vs DNA-only features', () => {
  const make = (type, category, extra = {}) => ({
    id: type,
    type,
    category,
    qualifiers: {},
    ...extra,
  });
  it('only coding features count as protein', () => {
    for (const f of [
      make('CDS'),
      make('CDS', 'resistance'),
      make('misc_feature', 'tag'),
      make('misc_feature', 'linker'),
      make('mat_peptide'),
      make('misc_feature', undefined, {
        qualifiers: {
          translation: 'MKV',
        },
      }),
    ])
      expect(is_protein_feature(f)).toBe(true);
    for (const f of [
      make('promoter'),
      make('rep_origin', 'origin'),
      make('terminator'),
      make('primer_bind', 'primer'),
      make('gene'),
      make('misc_feature'),
    ])
      expect(is_protein_feature(f)).toBe(false);
  });
  it('splits kind groups into protein-coding and DNA elements', () => {
    const features = [make('CDS', 'fluorescent'), make('promoter'), make('rep_origin', 'origin')];
    const sections = group_by_class(group_by_kind(features));
    expect(sections.map((s) => s.cls)).toEqual(['protein', 'dna']);
    expect(sections[0].groups.map((g) => g.kind)).toEqual(['fluorescent']);
    expect(sections[1].groups.map((g) => g.kind).sort()).toEqual(['origin', 'promoter']);
    expect(group_by_class(group_by_kind([make('promoter')])).map((s) => s.cls)).toEqual(['dna']);
  });
});
