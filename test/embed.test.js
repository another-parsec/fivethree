// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { define } from '../src/element.js';
import { zoom_limits } from '../src/ui/linearView.js';
import { read_fixture } from './helpers/fixtures.js';

const settle = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait_for(check, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('wait_for: timed out');
    await settle(20);
  }
}
const mount = (attributes = 'auto-annotate="false" view="linear"') => {
  document.body.insertAdjacentHTML('beforeend', `<fivethree-view ${attributes}></fivethree-view>`);
  return document.body.lastElementChild;
};

describe('embedding: ui, settingschange, cancelable loads', () => {
  beforeAll(() => define());
  afterEach(() => document.body.replaceChildren());

  it('orders toolbar parts with toolbar_items and hides them with ui', () => {
    const el = mount(
      `auto-annotate="false" toolbar_items='["view_switcher","spacer","record_info"]'`,
    );
    const bar = el.shadowRoot.querySelector('.f3-toolbar');
    const root = el.shadowRoot.querySelector('.f3');
    const toolbar_order = () =>
      [...bar.children]
        .filter((node) => !node.classList.contains('f3-tb-hidden'))
        .map((node) => node.className.match(/f3-ui-([\w-]+)/)?.[1]?.replace(/-/g, '_'))
        .filter(Boolean);
    expect(toolbar_order()).toEqual(['view_switcher', 'record_info']);
    expect(bar.querySelector('.f3-tb-spacer')).toBeTruthy();
    el.set_toolbar_items(['record_info', 'search']);
    expect(el.get_toolbar_items()).toEqual(['record_info', 'search']);
    expect(toolbar_order()).toEqual(['record_info', 'search']);
    el.set_ui({ search: false });
    expect(root.classList.contains('f3-ui-off-search')).toBe(true);
    el.set_ui({ search: true });
    expect(root.classList.contains('f3-ui-off-search')).toBe(false);
  });

  it('hides controls from the ui option and set_ui, and reads them back', () => {
    const el = mount(`auto-annotate="false" ui='{"search":false,"view_switcher":["linear"]}'`);
    const root = el.shadowRoot.querySelector('.f3');
    expect(root.classList.contains('f3-ui-off-search')).toBe(true);
    expect(el.get_ui().view_switcher).toEqual(['linear']);
    el.set_ui({ search: true, status_bar: false });
    expect(root.classList.contains('f3-ui-off-search')).toBe(false);
    expect(root.classList.contains('f3-ui-off-status-bar')).toBe(true);
    const hidden = [...root.querySelectorAll('.f3-view-field option')].filter((o) => o.hidden);
    expect(hidden.map((o) => o.value).sort()).toEqual(['circular', 'sequence']);
  });

  it('reports setting changes once per frame with only what differs', async () => {
    const el = mount();
    const seen = [];
    el.addEventListener('settings.change', (e) => seen.push(e.detail));
    el.set_theme('dark');
    el.set_translations(false);
    el.set_ui({ help: false });
    await settle();
    expect(seen).toHaveLength(1);
    expect(Object.keys(seen[0].changed).sort()).toEqual(['theme', 'translations', 'ui']);
    expect(seen[0].settings.theme).toBe('dark');
    el.set_theme('dark');
    await settle();
    expect(seen).toHaveLength(1);
  });

  it('lets a listener veto an opening with preventDefault or return false', async () => {
    const el = mount();
    const sources = [];
    const veto = (e) => (sources.push(e.detail.source), e.preventDefault());
    el.addEventListener('load.before', veto);
    el.data = read_fixture('U55762.gb');
    await settle(150);
    expect(el.record).toBe(null);
    expect(sources).toEqual(['api']);
    el.removeEventListener('load.before', veto);
    el.options = { on_load_before: () => false };
    el.data = read_fixture('U55762.gb');
    await settle(150);
    expect(el.record).toBe(null);
    el.options = { on_load_before: () => undefined };
    el.data = read_fixture('U55762.gb');
    await wait_for(() => el.record);
  });

  it('fires a cancelable filedrop before the file is opened', async () => {
    const el = mount();
    const dropped = [];
    el.addEventListener('file.drop', (e) => (dropped.push(e.detail.file.name), e.preventDefault()));
    const file = new File([read_fixture('U55762.gb')], 'x.gb');
    const event = new Event('drop', { bubbles: true, cancelable: true });
    event.dataTransfer = { files: [file], types: ['Files'] };
    el.shadowRoot.querySelector('.f3').dispatchEvent(event);
    await settle(150);
    expect(dropped).toEqual(['x.gb']);
    expect(event.defaultPrevented).toBe(true);
    expect(el.record).toBe(null);
  });

  describe('dropping files can be switched off', () => {
    const drop = (el) => {
      const file = new File([read_fixture('U55762.gb')], 'x.gb');
      const event = new Event('drop', { bubbles: true, cancelable: true });
      event.dataTransfer = { files: [file], types: ['Files'] };
      el.shadowRoot.querySelector('.f3').dispatchEvent(event);
      return event;
    };
    const dragover = (el) => {
      const event = new Event('dragover', { bubbles: true, cancelable: true });
      event.dataTransfer = { types: ['Files'], dropEffect: 'copy' };
      el.shadowRoot.querySelector('.f3').dispatchEvent(event);
      return event;
    };

    it('opens a dropped file by default', async () => {
      const el = mount();
      const sources = [];
      el.addEventListener(
        'load.before',
        (e) => (sources.push(e.detail.source), e.preventDefault()),
      );
      drop(el);
      await settle(100);
      expect(sources).toEqual(['drop']);
    });

    it('swallows drops on a readonly viewer instead of letting the browser open the file', async () => {
      const el = mount('auto-annotate="false" view="linear" readonly');
      const event = drop(el);
      await settle(150);
      expect(event.defaultPrevented).toBe(true);
      expect(el.record).toBe(null);
      const over = dragover(el);
      expect(over.defaultPrevented).toBe(true);
      expect(over.dataTransfer.dropEffect).toBe('none');
    });

    it('drop_files=false refuses drops but keeps the Choose file button and its hint-free state', async () => {
      const el = mount('auto-annotate="false" view="linear" drop-files="false"');
      const event = drop(el);
      await settle(150);
      expect(event.defaultPrevented).toBe(true);
      expect(el.record).toBe(null);
      const state = el.shadowRoot.querySelector('.f3-state');
      expect(state.textContent).toContain('Choose file');
      expect(state.textContent).not.toContain('Drop a GenBank');
    });

    it('can be toggled live, without rebuilding the viewer', async () => {
      const el = mount();
      const root = el.shadowRoot.querySelector('.f3');
      const sources = [];
      el.addEventListener(
        'load.before',
        (e) => (sources.push(e.detail.source), e.preventDefault()),
      );
      el.drop_files = false;
      expect(drop(el).defaultPrevented).toBe(true);
      await settle(100);
      expect(sources).toEqual([]);
      el.drop_files = true;
      drop(el);
      await settle(100);
      expect(sources).toEqual(['drop']);
      el.readonly = true;
      expect(drop(el).defaultPrevented).toBe(true);
      await settle(100);
      expect(sources).toEqual(['drop']);
      expect(el.shadowRoot.querySelector('.f3')).toBe(root);
    });
  });

  describe('zoom is configurable', () => {
    it('reads the zoom range from max_zoom and min_zoom', () => {
      const base = zoom_limits(1000, 1032); // 1000 px of track for 1000 bases
      expect(base.fit).toBeCloseTo(1, 5);
      expect(base.max).toBe(10);
      expect(zoom_limits(1000, 1032, { max_zoom: 24 }).max).toBe(24);
      // a floor raises the bottom of the range, and is capped by the top
      expect(zoom_limits(1000, 1032, { min_zoom: 4 }).fit).toBe(4);
      expect(zoom_limits(1000, 1032, { min_zoom: 50, max_zoom: 8 }).fit).toBe(8);
      // nonsense values fall back to the defaults
      expect(zoom_limits(1000, 1032, { max_zoom: -3, min_zoom: 0 })).toEqual(base);
    });

    it('zoom_enabled hides the controls and leaves the browser the ctrl+wheel, live', () => {
      const el = mount();
      el.data = read_fixture('U55762.gb');
      const root = el.shadowRoot.querySelector('.f3');
      expect(root.classList.contains('f3-zoom-disabled')).toBe(false);
      el.zoom_enabled = false;
      expect(root.classList.contains('f3-zoom-disabled')).toBe(true);
      expect(el.shadowRoot.querySelector('.f3')).toBe(root); // no rebuild
      el.zoom_enabled = true;
      expect(root.classList.contains('f3-zoom-disabled')).toBe(false);
    });

    it('reads the zoom attributes', () => {
      const el = mount(
        'auto-annotate="false" view="linear" zoom-enabled="false" max-zoom="30" min-zoom="2"',
      );
      expect(el.zoom_enabled).toBe(false);
      expect(el.max_zoom).toBe(30);
      expect(el.min_zoom).toBe(2);
      expect(el.shadowRoot.querySelector('.f3').classList.contains('f3-zoom-disabled')).toBe(true);
    });
  });

  describe('shortcuts are configurable', () => {
    it('rebinds and disables shortcuts live, keeping tooltips in step', () => {
      const el = mount();
      el.data = read_fixture('U55762.gb');
      const root = el.shadowRoot.querySelector('.f3');
      const zoom_in = () => root.querySelector('[data-f3-action="zoom_in"]');
      el.shortcuts = { zoom_in: 'mod+y', copy: false };
      expect(el.shadowRoot.querySelector('.f3')).toBe(root); // no rebuild
      const keys = el.get_shortcuts();
      expect(keys.zoom_in).toBe('mod+y');
      expect(keys.copy).toBeUndefined();
      expect(keys.zoom_out).toBe('-'); // untouched defaults stay
      if (zoom_in()) expect(zoom_in().title).toMatch(/Y/);
      el.shortcuts = false;
      expect(el.get_shortcuts()).toEqual({});
      el.shortcuts = {};
      expect(el.get_shortcuts().copy).toBe('mod+c');
    });

    it('reads JSON from the attribute and skips unknown actions', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = mount('shortcuts=\'{"copy":"mod+y","nope":"x","find":5}\'');
      expect(el.get_shortcuts().copy).toBe('mod+y');
      expect(el.get_shortcuts().find).toBe('mod+f');
      expect(warn).toHaveBeenCalledTimes(2);
      warn.mockRestore();
    });
  });

  describe('sequence getters', () => {
    it('returns DNA, reverse complement and protein for a range and the selection', async () => {
      const el = mount();
      el.data = '>t\nATGGCCAAATAGCCC\n';
      await wait_for(() => el.record);
      const whole = el.get_sequence();
      expect(whole.dna).toBe('ATGGCCAAATAGCCC');
      expect(whole.reverse_complement).toBe('GGGCTATTTGGCCAT');
      expect(whole.protein).toBe('MAK*P');
      const part = el.get_sequence(1, 9);
      expect(part).toMatchObject({
        start: 1,
        end: 9,
        length: 9,
        wraps_origin: false,
        dna: 'ATGGCCAAA',
        protein: 'MAK',
      });
      el.select(4, 6);
      expect(el.get_sequence().dna).toBe('GCC');
      expect(() => el.get_sequence(0, 3)).toThrow(RangeError);
    });
  });

  describe('feature sequences', () => {
    it('gives every feature lazy sequence and sequences', async () => {
      const el = mount('auto-annotate="false"');
      el.data = `LOCUS       t   15 bp    DNA     linear   01-JAN-2000
FEATURES             Location/Qualifiers
     CDS             1..12
                     /label=gene
     promoter        complement(13..15)
                     /label=prom
ORIGIN
        1 atggccaaat agccc
//
`;
      await wait_for(() => el.features.length);
      const cds = el.features.find((f) => f.type === 'CDS');
      const prom = el.features.find((f) => f.type === 'promoter');
      expect(cds.range).toMatchObject({
        start: 1,
        end: 12,
        length: 12,
        wraps_origin: false,
      });
      expect(cds.range.segments).toEqual([{ start: 1, end: 12 }]);
      expect(prom.range).toMatchObject({ start: 13, end: 15 });
      expect(Object.keys(cds)).not.toContain('range');
      expect(cds.range.start).toBe(cds.start + 1); // range is the public position
      expect(cds.range.end).toBe(cds.end);
      expect(cds.meta).toMatchObject({ kind: 'protein', length: 12, aa_length: 3 });
      expect(cds.meta.weight).toBeGreaterThan(300);
      expect(cds.meta.tm).toBeUndefined();
      expect(prom.meta).toMatchObject({ kind: 'dna', length: 3, gc: 1 });
      expect(Object.keys(cds)).not.toContain('meta');
      expect(cds.sequence).toBe('ATGGCCAAATAG');
      expect(cds.sequences.map((s) => [s.type, s.name])).toEqual([
        ['dna', 'dna'],
        ['dna', 'reverse_complement'],
        ['protein', 'protein'],
      ]);
      expect(cds.sequences.protein).toBe('MAK');
      expect(cds.sequences.find((s) => s.type === 'protein')).toMatchObject({ length: 3 });
      expect(cds.sequences.dna).toBe(cds.sequence);
      // a reverse-strand feature reads on its own strand; no protein for a promoter
      expect(prom.sequence).toBe('GGG');
      expect(prom.sequences.protein).toBeUndefined();
      expect(prom.sequences).toHaveLength(2);
      // not enumerable: stays out of JSON and spreads
      expect(JSON.parse(JSON.stringify(cds)).sequences).toBeUndefined();
      expect(Object.keys(cds)).not.toContain('sequence');
    });
  });

  describe('primer meta', () => {
    it('reports Tm, GC clamp and the 3 prime end for primers', async () => {
      const el = mount('auto-annotate="false"');
      const fwd = 'GTAAAACGACGGCCAGT';
      const rev = 'CAGGAAACAGCTATGAC';
      el.data = `LOCUS       t   60 bp    DNA     linear   01-JAN-2000
FEATURES             Location/Qualifiers
     primer_bind     5..21
                     /label=fwd
     primer_bind     complement(30..46)
                     /label=rev
ORIGIN
        1 aaaa${fwd.toLowerCase()}aaaaaaaa${rev.toLowerCase()}aaaaaaaaaaaaaa
//
`;
      await wait_for(() => el.features.length);
      const f = el.features.find((x) => x.name === 'fwd');
      const r = el.features.find((x) => x.name === 'rev');
      expect(f.meta.kind).toBe('primer');
      expect(f.meta.length).toBe(17);
      expect(f.meta.tm).toBeGreaterThan(40);
      expect(f.meta.tm).toBeLessThan(75);
      expect(f.meta.three_prime).toBe(21); // right end of a forward primer
      expect(r.meta.three_prime).toBe(30); // left end of a reverse primer
      expect(f.meta.gc_clamp).toBeGreaterThanOrEqual(0);
      expect(f.meta.gc_clamp).toBeLessThanOrEqual(5);
    });
  });

  describe('features can be added and removed at runtime', () => {
    it('adds, reports and removes features', async () => {
      const el = mount('auto-annotate="false"');
      el.data = '>t\nATGGCCAAATAGCCCGGGTTTAAACCC\n';
      await wait_for(() => el.record);
      const added = [];
      const removed = [];
      el.addEventListener('feature.add', (e) => added.push(e.detail.features.map((f) => f.name)));
      el.addEventListener('feature.remove', (e) => removed.push(e.detail.feature.name));

      const f = el.add_feature({ start: 1, end: 12, type: 'CDS', name: 'mine', strand: 1 });
      expect(f).toMatchObject({ name: 'mine', type: 'CDS', start: 0, end: 12, strand: 1 });
      expect(f.range).toMatchObject({ start: 1, end: 12 });
      expect(f.sequences.protein).toBe('MAK');
      expect(el.features.map((x) => x.name)).toContain('mine');
      expect(el.record.features.map((x) => x.name)).toContain('mine'); // part of the record
      expect(added).toEqual([['mine']]);

      const rev = el.add_feature({ start: 13, end: 18, strand: -1, name: 'rev' });
      expect(rev.sequence).toBe(
        'CCCGGG'
          .split('')
          .reverse()
          .join('')
          .replace(/./g, (c) => ({ C: 'G', G: 'C' })[c]),
      );
      expect(
        el.add_features([
          { start: 19, end: 21 },
          { start: 22, end: 24, name: 'x' },
        ]),
      ).toHaveLength(2);

      expect(() => el.add_feature({ start: 0, end: 5 })).toThrow(RangeError);
      expect(() => el.add_feature({ start: 5, end: 99 })).toThrow(RangeError);
      expect(() => el.add_feature({ start: 5, end: 3 })).toThrow(RangeError); // linear: no wrap
      expect(() => el.add_feature({ start: 1, end: 3, id: f.id })).toThrow(/already used/);

      expect(el.remove_feature(f.id)).toBe(true);
      expect(el.remove_feature(f.id)).toBe(false);
      expect(el.features.map((x) => x.name)).not.toContain('mine');
      expect(el.record.features.map((x) => x.name)).not.toContain('mine');
      expect(removed).toEqual(['mine']);
    });

    it('wraps the origin on a circular record', async () => {
      const el = mount('auto-annotate="false"');
      el.data = `LOCUS       c   12 bp    DNA     circular 01-JAN-2000
ORIGIN
        1 aaacccgggttt
//
`;
      await wait_for(() => el.record);
      const f = el.add_feature({ start: 11, end: 2, name: 'wrap' });
      expect(f.wraps_origin).toBe(true);
      expect(f.sequence).toBe('TTAA');
      expect(f.range).toMatchObject({ start: 11, end: 2, length: 4 });
    });
  });

  describe('features can be edited by assigning properties', () => {
    it('updates the viewer from f.name, f.color, f.strand and update_feature', async () => {
      const el = mount('auto-annotate="false"');
      el.data = `LOCUS       t   30 bp    DNA     linear   01-JAN-2000
FEATURES             Location/Qualifiers
     CDS             1..12
                     /label=gene
ORIGIN
        1 atggccaaat agcccgggtt taaacccggg
//
`;
      await wait_for(() => el.features.length);
      const edits = [];
      el.addEventListener('feature.change', (e) => edits.push(e.detail.changes));
      const f = el.features[0];
      f.name = 'renamed';
      expect(f.name).toBe('renamed');
      const live = () => el.features.find((x) => x.id === f.id);
      expect(live().name).toBe('renamed'); // the viewer holds the new name
      expect(el.record.features[0].name).toBe('renamed');
      f.name = 'again';
      expect(f.name).toBe('again');
      expect(live().name).toBe('again');
      expect([live().range.start, live().range.end, live().length]).toEqual([1, 12, 12]);
      f.color = '#ff0000';
      expect(live().color).toBe('#ff0000');
      f.strand = -1;
      expect(live().strand).toBe(-1);
      expect(live().meta.length).toBe(12);
      f.qualifiers = { note: 'hi' };
      expect(live().qualifiers.note).toBe('hi');
      expect(edits).toEqual([['name'], ['name'], ['color'], ['strand'], ['qualifiers']]);

      // bad values throw and change nothing
      expect(() => (f.strand = 7)).toThrow(RangeError);
      expect(() => (f.name = '')).toThrow(TypeError);
      expect(f.strand).toBe(-1);

      const moved = el.update_feature(f.id, { start: 13, end: 18, type: 'promoter' });
      expect(moved).toMatchObject({ start: 12, end: 18, type: 'promoter' });
      expect(moved.range).toMatchObject({ start: 13, end: 18 });
      expect(el.update_feature('nope', { name: 'x' })).toBeNull();
      expect(() => el.update_feature(f.id, { start: 0, end: 5 })).toThrow(RangeError);
      expect(() => el.update_feature(f.id, { id: 'z' })).toThrow(TypeError);
      expect(JSON.parse(JSON.stringify(live())).name).toBe('again');
    });

    it('is also writable on event payloads', async () => {
      const el = mount('auto-annotate="false"');
      el.data = '>t\nATGGCCAAATAG\n';
      await wait_for(() => el.record);
      const added = el.add_feature({ start: 1, end: 6, name: 'a' });
      let seen;
      el.addEventListener('feature.change', (e) => (seen = e.detail.feature.name));
      added.name = 'b';
      expect(seen).toBe('b');
      expect(el.features.find((x) => x.id === added.id).name).toBe('b');
    });
  });

  describe('one coordinate rule', () => {
    it('reads and takes 1-based start and end everywhere', async () => {
      const el = mount('auto-annotate="false"');
      el.data = '>t\nATGGCCAAATAGCCCGGGTTTAAACCC\n';
      await wait_for(() => el.record);
      const events = [];
      el.addEventListener('selection.end', (e) => events.push(e.detail));
      el.select(4, 9);
      const sel = el.selection;
      expect(sel).toMatchObject({
        start: 4,
        end: 9,
        length: 6,
        wraps_origin: false,
        sequence: 'GCCAAA',
        feature_id: null,
      });
      expect(events.at(-1)).toMatchObject({ start: sel.start, end: sel.end });

      const a = el.add_feature({ start: 4, end: 9, name: 'a' });
      const b = el.add_feature({ start: a.range.start, end: a.range.end, name: 'b' });
      expect(b.range).toMatchObject({ start: 4, end: 9 });
      expect(b.sequence).toBe(a.sequence);
      const from_range = el.add_feature({ ...a.range, name: 'from-range' });
      expect(from_range.range).toMatchObject({ start: 4, end: 9 });
      expect(from_range.sequence).toBe(a.sequence);
      expect(el.add_feature({ start: 5, end: 5, name: 'one' }).range).toMatchObject({
        start: 5,
        end: 5,
        length: 1,
      });
      expect(() => el.add_feature({ start: 1, end: 3, first: 1 })).toThrow(/start and end/);
      expect(() => el.add_feature({ name: 'x' })).toThrow(TypeError);
      expect(() => el.add_feature({ start: 0, end: 5 })).toThrow(RangeError);

      expect(el.get_sequence(4, 9)).toMatchObject({ start: 4, end: 9, length: 6 });
    });

    it('finds a sequence without adding a feature, then add_feature annotates a hit', async () => {
      const el = mount('auto-annotate="false"');
      expect(el.find('GAATTC')).toEqual([]);
      el.data = '>t\nGGGGGAATTCAAAAGAATTCCCCC\n';
      await wait_for(() => el.record);
      const before = el.get_features().length;
      const hits = el.find('GAATTC');
      expect(hits).toHaveLength(2);
      expect(hits[0]).toMatchObject({
        start: 5,
        end: 10,
        strand: 1,
        identity: 1,
        wraps_origin: false,
      });
      expect(el.get_features()).toHaveLength(before);
      const f = el.add_feature({ ...hits[0], name: 'EcoRI' });
      expect(f.name).toBe('EcoRI');
      expect(f.range).toMatchObject({ start: 5, end: 10 });
      expect(el.get_features().map((x) => x.name)).toContain('EcoRI');
      const fuzzy = el.find('GAATTCAA', { min_identity: 0.8 });
      expect(fuzzy.length).toBeGreaterThanOrEqual(1);
      expect(el.find('nope')).toEqual([]);
    });

    it('reports ORFs with get_orfs and settings with get_orf', async () => {
      const orf = `ATG${'GCT'.repeat(40)}TAA`;
      const el = mount('auto-annotate="false"');
      el.data = `>t\n${'C'.repeat(10)}${orf}${'G'.repeat(10)}\n`;
      await wait_for(() => el.record);
      expect(el.get_orf()).toMatchObject({ show: false });
      expect(el.get_features().filter((f) => f.category === 'orf')).toEqual([]);
      el.set_orf({ min_length: 30 });
      const frames = el.get_orfs();
      expect(frames).toHaveLength(1);
      expect(frames[0]).toMatchObject({ start: 10, strand: 1, visible: false });
      expect(el.get_features().filter((f) => f.category === 'orf')).toEqual([]);
      el.set_orf({ show: true });
      expect(el.get_orfs()).toHaveLength(1);
      expect(el.get_orfs()[0].visible).toBe(true);
      expect(el.get_features().filter((f) => f.category === 'orf')).toEqual([]);
      expect(el.get_orf()).toMatchObject({ show: true, min_length: 30 });
    });

    it('selects and finds features by id', async () => {
      const el = mount('auto-annotate="false"');
      el.data = '>t\nATGGCCAAATAGCCC\n';
      await wait_for(() => el.record);
      const f = el.add_feature({ start: 1, end: 12, name: 'g' });
      expect(el.get_feature(f.id)).toMatchObject({ name: 'g' });
      expect(el.get_feature('nope')).toBeNull();
      expect(el.select_feature(f.id)).toBe(true);
      expect(el.selection).toMatchObject({ start: 1, end: 12, feature_id: f.id });
      expect(el.select_feature('nope')).toBe(false);
    });
  });

  describe('feature ids and queries', () => {
    const GB = `LOCUS       t   30 bp    DNA     linear   01-JAN-2000
FEATURES             Location/Qualifiers
     CDS             1..12
                     /label=lacZ
                     /note=makes beta-gal
     promoter        13..18
                     /label=PlacZ
     primer_bind     complement(20..28)
                     /label=rev1
ORIGIN
        1 atggccaaat agcccgggtt taaacccggg
//
`;
    it('gives every feature a unique nine-character a-z0-9 id', async () => {
      const el = mount('auto-annotate="false"');
      el.data = GB;
      await wait_for(() => el.features.length === 3);
      const ids = el.features.map((f) => f.id);
      for (const id of ids) expect(id).toMatch(/^[a-z0-9]{9}$/);
      expect(new Set(ids).size).toBe(3);
      const added = el.add_feature({ start: 1, end: 3 });
      expect(added.id).toMatch(/^[a-z0-9]{9}$/);
      expect(() => el.add_feature({ start: 1, end: 3, id: 'f1' })).toThrow(TypeError);
      expect(el.add_feature({ start: 1, end: 3, id: 'abc123xyz' }).id).toBe('abc123xyz');
    });

    it('finds features by type, name, category, text and position', async () => {
      const el = mount('auto-annotate="false"');
      el.data = GB;
      await wait_for(() => el.features.length === 3);
      const names = (list) => list.map((f) => f.name);
      expect(names(el.get_features_by_type('cds'))).toEqual(['lacZ']);
      expect(names(el.get_features({ type: ['CDS', 'promoter'] }))).toEqual(['lacZ', 'PlacZ']);
      expect(names(el.get_features_by_name('LACZ'))).toEqual(['lacZ']); // whole, any case
      expect(names(el.get_features({ name: /lac/i }))).toEqual(['lacZ', 'PlacZ']);
      expect(names(el.get_features({ strand: -1 }))).toEqual(['rev1']);
      expect(names(el.get_features({ text: 'beta-gal' }))).toEqual(['lacZ']);
      expect(names(el.get_features({ overlaps: { start: 10, end: 14 } }))).toEqual([
        'lacZ',
        'PlacZ',
      ]);
      expect(names(el.get_features({ within: { start: 1, end: 12 } }))).toEqual(['lacZ']);
      expect(names(el.get_features({ type: 'CDS', strand: -1 }))).toEqual([]);
      expect(el.get_features().length).toBe(3); // no query: everything on the sequence
      el.add_feature({ start: 1, end: 3, type: 'CDS', name: 'AmpR' });
      expect(names(el.get_features_by_category('resistance'))).toEqual(['AmpR']);
      expect(() => el.get_features({ color: 'red' })).toThrow(/unknown filter "color"/);
      expect(() => el.get_features({ type: 5 })).toThrow(TypeError);
    });

    it('hides and shows one feature with f.visible, and finds hidden ones', async () => {
      const el = mount('auto-annotate="false"');
      el.data = GB;
      await wait_for(() => el.features.length === 3);
      const f = el.get_features_by_name('PlacZ')[0];
      expect(f.visible).toBe(true);
      f.visible = false;
      expect(el.get_features().map((x) => x.name)).toContain('PlacZ');
      expect(el.get_features({ visible: true }).map((x) => x.name)).not.toContain('PlacZ');
      expect(el.get_features({ visible: false }).map((x) => x.name)).toEqual(['PlacZ']);
      expect(el.get_feature(f.id).visible).toBe(false);
      const updated = el.update_feature(f.id, { name: 'PlacZ-hidden' });
      expect(updated).toMatchObject({ name: 'PlacZ-hidden', visible: false });
      expect(el.update_feature(f.id, {})).toMatchObject({ name: 'PlacZ-hidden', visible: false });
      expect(el.get_features().map((x) => x.name)).toContain('PlacZ-hidden');
      expect(el.select_feature(f.id)).toBe(true);
      expect(el.selection?.feature_id).toBe(f.id);
      el.set_feature_visibility({ file: false });
      expect(el.get_feature(f.id)).toMatchObject({ name: 'PlacZ-hidden', visible: false });
      expect(el.get_features().map((x) => x.name)).toContain('PlacZ-hidden');
      expect(el.get_features({ visible: true })).toEqual([]);
      expect(el.get_record().features.some((x) => x.name === 'PlacZ-hidden')).toBe(true);
      el.set_feature_visibility({ file: true });
      f.visible = true;
      expect(el.get_features({ visible: true }).map((x) => x.name)).toContain('PlacZ-hidden');
    });
  });

  it('colors bases and codons from a function, and lets go of them again', async () => {
    const el = mount('auto-annotate="false" view="sequence"');
    el.data = read_fixture('U55762.gb');
    await wait_for(() => el.record);
    const events = [];
    el.addEventListener('feature.color', (e) => events.push(e.detail));
    const first_bases = () =>
      [...el.shadowRoot.querySelectorAll('.f3-bases:not(.f3-bases-comp) i')].slice(0, 6);

    const f = el.add_feature({ start: 1, end: 30, color: (i) => (i < 3 ? '#ff0000' : null) });
    await settle();
    expect(first_bases().map((i) => i.style.color)).toEqual([
      'rgb(255, 0, 0)',
      'rgb(255, 0, 0)',
      'rgb(255, 0, 0)',
      '',
      '',
      '',
    ]);
    // The record itself keeps no function: downloads and JSON stay plain.
    expect(
      JSON.parse(JSON.stringify(el.record.features.find((x) => x.id === f.id))).color,
    ).toBeUndefined();
    expect(el.get_feature(f.id).color).toBeUndefined();

    const codons = el.add_feature({ start: 31, end: 60, name: 'cds', type: 'CDS' });
    codons.codon_color = (i, info) => (info.aa === 'M' ? '#00aa00' : '#0000aa');
    await settle();
    expect(events.at(-1)).toMatchObject({ codon_color: true });

    // A plain color, or null, replaces the per-base function.
    el.update_feature(f.id, { color: '#123456' });
    await settle();
    expect(first_bases().map((i) => i.style.color)).toEqual(['', '', '', '', '', '']);
    expect(el.get_feature(f.id).color).toBe('#123456');
    expect(events.at(-1)).toMatchObject({ color: false });

    expect(() => el.update_feature(f.id, { color: 5 })).toThrow(TypeError);
    expect(() => el.update_feature(f.id, { codon_color: 'red' })).toThrow(TypeError);
    expect(() =>
      el.update_feature(f.id, {
        color: () => {
          throw new Error('boom');
        },
      }),
    ).toThrow(/boom/);
    expect(el.get_feature(f.id).color).toBe('#123456');
  });

  it('draws per-residue colors in the linear and circular views', async () => {
    const el = mount('auto-annotate="false" view="circular"');
    el.data = read_fixture('U55762.gb');
    await wait_for(() => el.record);
    el.add_feature({
      start: 100,
      end: 400,
      color: (i) => (Math.floor(i / 50) % 2 ? '#aa0000' : '#00aa00'),
    });
    await settle();
    expect(el.shadowRoot.querySelectorAll('.f3-svg-residue').length).toBeGreaterThan(3);
    el.set_view('linear');
    await settle();
    expect(el.shadowRoot.querySelectorAll('.f3-svg-residue').length).toBeGreaterThan(3);
  });

  it('customizes placeholder and empty-state messages via option and set_messages()', async () => {
    const el = mount(
      `auto-annotate="false" messages='${JSON.stringify({
        empty_title: 'Pick a construct from the sidebar',
        empty_hint: '',
        open_button: 'Upload plasmid',
        search_dna: 'Type bases...',
        search_features: 'Filter annotations',
        no_features: 'No annotations yet',
        no_selection_protein: 'Highlight a region to translate',
      })}'`,
    );
    await settle();
    expect(el.shadowRoot.querySelector('.f3-state-lead').textContent).toBe(
      'Pick a construct from the sidebar',
    );
    expect(el.shadowRoot.querySelector('.f3-state-hint')).toBeNull();
    expect(el.shadowRoot.querySelector('.f3-cta').textContent).toContain('Upload plasmid');

    // Live update before loading.
    el.set_messages({ empty_title: 'Ready for a sequence', empty_hint: 'Drag a file here' });
    expect(el.shadowRoot.querySelector('.f3-state-lead').textContent).toBe('Ready for a sequence');
    expect(el.shadowRoot.querySelector('.f3-state-hint').textContent).toBe('Drag a file here');
    expect(el.get_messages().empty_title).toBe('Ready for a sequence');

    // Load a featureless FASTA to verify search bar, feature list, and info panel messages.
    el.set_messages({
      search_dna: 'Type bases...',
      search_features: 'Filter annotations',
      no_features: 'No annotations yet',
      no_selection_protein: 'Highlight a region to translate',
    });
    await el.load('>empty\nATGCGTACGTACGTACGTACGT\n');
    await settle();
    expect(el.shadowRoot.querySelector('.f3-search-input').getAttribute('placeholder')).toBe(
      'Type bases...',
    );
    el.shadowRoot.querySelector('.f3-feature-list-fab button').click();
    await settle();
    expect(
      el.shadowRoot
        .querySelector('.f3-feature-list [data-role="query"]')
        .getAttribute('placeholder'),
    ).toBe('Filter annotations');
    expect(el.shadowRoot.querySelector('.f3-feature-list-empty').textContent).toContain(
      'No annotations yet',
    );
  });
});
