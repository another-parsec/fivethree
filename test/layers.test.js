// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { define } from '../src/element.js';
import { hoist_window } from '../src/core/layout.js';
import { anchored_segments, create_annotation, resolve_layer } from '../src/core/layers.js';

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
const item = (id, from, to) => ({ id, spans: [[from, to]] });

describe('hoist_window', () => {
  it('keeps an item where it was even when the room above it frees up', () => {
    const items = [item('a', 0, 10), item('b', 5, 15), item('c', 20, 30)];
    const first = hoist_window(items);
    expect(first.tops.get('b')).toBe(1);
    const again = hoist_window([item('b', 5, 15), item('c', 20, 30)], first.placed);
    expect(again.tops.get('b')).toBe(1);
    expect(again.height).toBe(2);
  });

  it('puts a new item as high as it fits, in a gap between items already placed', () => {
    const previous = new Map([
      ['top', { top: 0, choice: 0 }],
      ['low', { top: 2, choice: 0 }],
    ]);
    const { tops } = hoist_window(
      [item('top', 0, 10), item('low', 0, 10), item('new', 5, 8), item('free', 40, 50)],
      previous,
    );
    expect(tops.get('new')).toBe(1);
    expect(tops.get('free')).toBe(0);
  });

  it('never moves a kept item for a new one, whatever their order', () => {
    const previous = new Map([['kept', { top: 0, choice: 0 }]]);
    const { tops } = hoist_window([item('early', 0, 30), item('kept', 20, 40)], previous);
    expect(tops.get('kept')).toBe(0);
    expect(tops.get('early')).toBe(1);
  });

  it('lets kept items move up into room that opened above them once asked to rise', () => {
    const items = [item('blocker', 0, 20), item('b', 10, 30), item('c', 15, 40)];
    const first = hoist_window(items);
    expect([first.tops.get('b'), first.tops.get('c')]).toEqual([1, 2]);
    const rest = [item('b', 10, 30), item('c', 15, 40)];
    const still = hoist_window(rest, first.placed);
    expect([still.tops.get('b'), still.tops.get('c')]).toEqual([1, 2]);
    const risen = hoist_window(rest, still.placed, 0, { rise: true });
    expect([risen.tops.get('b'), risen.tops.get('c')]).toEqual([0, 1]);
    expect(risen.height).toBe(2);
  });

  it('never moves an item down when rising', () => {
    const previous = new Map([
      ['a', { top: 0, choice: 0 }],
      ['b', { top: 1, choice: 0 }],
    ]);
    const { tops } = hoist_window([item('a', 0, 10), item('b', 5, 15)], previous, 0, {
      rise: true,
    });
    expect([tops.get('a'), tops.get('b')]).toEqual([0, 1]);
  });

  it('moves the lower of two kept items that now collide', () => {
    const previous = new Map([
      ['a', { top: 0, choice: 0 }],
      ['b', { top: 0, choice: 0 }],
    ]);
    const { tops, height } = hoist_window([item('a', 0, 10), item('b', 5, 15)], previous);
    expect(tops.get('a')).toBe(0);
    expect(tops.get('b')).toBe(1);
    expect(height).toBe(2);
  });

  it('places items of any height, sliding each up to the first gap tall enough', () => {
    const { tops, height } = hoist_window([
      { id: 'tall', spans: [[0, 10]], height: 60 },
      { id: 'short', spans: [[20, 30]], height: 20 },
      { id: 'under_tall', spans: [[5, 15]], height: 20 },
      { id: 'under_short', spans: [[25, 35]], height: 20 },
    ]);
    expect(tops.get('under_tall')).toBe(60);
    expect(tops.get('under_short')).toBe(20);
    expect(height).toBe(80);
  });

  // A bar at [from, to) whose label of `label` px can go after it, before it, or shortened on it.
  const labeled = (id, from, to, label) => ({
    id,
    options: [
      { spans: [[from, to + label]], side: 'right' },
      { spans: [[from - label, to]], side: 'left', cost: 0.1 },
      { spans: [[from, to]], side: 'short', cost: 1 },
    ],
  });
  const side = (packed, items, id) =>
    items.find((i) => i.id === id).options[packed.choices.get(id)].side;

  it('puts a label before its bar when after it would block the next bar', () => {
    const items = [item('wall', 0, 15), labeled('mid', 60, 70, 40), item('next', 80, 100)];
    const packed = hoist_window(items);
    expect(packed.height).toBe(1);
    expect(side(packed, items, 'mid')).toBe('left');
  });

  it('shortens a label only when that keeps something higher', () => {
    const roomy = [labeled('a', 0, 60, 40)];
    expect(side(hoist_window(roomy), roomy, 'a')).toBe('right');
    const tight = [item('wall', -50, 0), labeled('a', 0, 60, 40), item('next', 62, 90)];
    const packed = hoist_window(tight);
    expect(packed.height).toBe(1);
    expect(side(packed, tight, 'a')).toBe('short');
  });

  it('keeps the label side an item had', () => {
    const items = [labeled('a', 0, 60, 40)];
    const previous = new Map([['a', { top: 0, choice: 1 }]]);
    expect(side(hoist_window(items, previous), items, 'a')).toBe('left');
  });
});

describe('annotation model', () => {
  const record = (circular = false) => ({
    length: 100,
    circular,
    feature: (id) =>
      id === 'cds000001'
        ? { id, start: 9, end: 39, strand: 1, segments: [{ start: 9, end: 39 }] }
        : id === 'rev000001'
          ? { id, start: 9, end: 39, strand: -1, segments: [{ start: 9, end: 39 }] }
          : undefined,
  });
  const make = (spec, circular) =>
    create_annotation(spec, record(circular), 'L', new Set(), 'test');

  it('reads a junction between two bases', () => {
    expect(make({ kind: 'junction', after: 20 }).at).toBe(20);
    expect(make({ kind: 'junction', between: [20, 21] }).at).toBe(20);
    expect(() => make({ kind: 'junction', between: [20, 22] })).toThrow(/neighbouring/);
    expect(() => make({ kind: 'junction', after: 101 })).toThrow(RangeError);
    expect(() => make({ kind: 'junction' })).toThrow(TypeError);
    expect(() => make({ kind: 'junction', between: [100, 1] })).toThrow(RangeError); // linear
    expect(make({ kind: 'junction', between: [100, 1] }, true).at).toBe(100);
  });

  it('keeps a region on the origin as two pieces', () => {
    const wrapped = make({ kind: 'region', start: 95, end: 5 }, true);
    expect(wrapped.segments).toEqual([
      { start: 94, end: 100 },
      { start: 0, end: 5 },
    ]);
  });

  it('reads a sub-range of a feature along its own strand', () => {
    const f = record().feature('cds000001');
    expect(anchored_segments(f, 1, 3)).toEqual([{ start: 9, end: 12 }]);
    const r = record().feature('rev000001');
    expect(anchored_segments(r, 1, 3)).toEqual([{ start: 36, end: 39 }]);
  });

  it('follows a feature when it moves, and drops out when it is gone', () => {
    const note = make({ kind: 'region', feature: 'cds000001', from: 4, to: 6, text: 'x' });
    const layer = { id: 'L', items: [note] };
    const moved = (id) => ({
      id,
      start: 49,
      end: 79,
      strand: 1,
      segments: [{ start: 49, end: 79 }],
    });
    expect(resolve_layer(layer, moved)[0].segments).toEqual([{ start: 52, end: 55 }]);
    expect(resolve_layer(layer, () => undefined)).toEqual([]);
  });
});

describe('layers on the viewer', () => {
  beforeAll(() => define());
  afterEach(() => document.body.replaceChildren());

  const load = async (seq = 'ATGGCCAAATAGCCCGGGTTTAAACCC'.repeat(4)) => {
    const el = mount();
    el.data = `>t\n${seq}\n`;
    await wait_for(() => el.record);
    return el;
  };

  it('adds layers and annotations in 1-based terms and reads them back', async () => {
    const el = await load();
    const changes = [];
    el.addEventListener('layer.change', (e) => changes.push(e.detail.change));
    el.add_layer({ id: 'domains', name: 'Domains', order: 1 });
    const region = el.add_annotation('domains', { start: 3, end: 12, text: 'kinase' });
    expect(region).toMatchObject({ kind: 'region', start: 3, end: 12, text: 'kinase' });
    const cut = el.add_annotation('domains', { kind: 'junction', after: 20, text: 'cleaved' });
    expect(cut).toMatchObject({ kind: 'junction', after: 20, between: [20, 21] });
    const [layer] = el.get_layers();
    expect(layer.items).toHaveLength(2);
    expect(changes).toEqual(['add', 'add', 'add']);

    expect(el.update_annotation(cut.id, { text: 'cut here', after: 30 })).toMatchObject({
      after: 30,
      text: 'cut here',
    });
    expect(el.update_annotation(region.id, { color: '#c33' }).start).toBe(3);
    expect(el.update_annotation('nope', { text: 'x' })).toBeNull();
    expect(el.remove_annotation(cut.id)).toBe(true);
    expect(el.remove_annotation(cut.id)).toBe(false);
    expect(el.set_layer_visibility('domains', false)).toBe(true);
    expect(el.get_layers()[0].visible).toBe(false);
    expect(el.remove_layer('domains')).toBe(true);
    expect(el.get_layers()).toEqual([]);
    expect(() => el.add_annotation('x', { start: 0, end: 5 })).toThrow(RangeError);
  });

  it('draws regions, brackets and junctions in the Linear view', async () => {
    const el = await load();
    el.add_layer({ id: 'a', order: 1 });
    el.add_layer({ id: 'b', order: 2, placement: 'below' });
    el.add_annotations('a', [
      { start: 2, end: 30, text: 'region one' },
      { kind: 'bracket', start: 10, end: 20, text: 'span' },
      { kind: 'junction', after: 40, text: 'here', strand: 'top' },
    ]);
    el.add_annotation('b', { start: 50, end: 60, text: 'below' });
    await settle(80);
    const items = el.shadowRoot.querySelectorAll('[data-aid]');
    expect(items.length).toBe(4);
    expect(el.shadowRoot.querySelector('.f3-layer-junction')).toBeTruthy();
    expect(el.shadowRoot.querySelector('.f3-layer-region .f3-layer-bar')).toBeTruthy();
    el.set_layer_visibility('a', false);
    await settle(80);
    expect(el.shadowRoot.querySelectorAll('[data-aid]').length).toBe(1);
  });

  it('draws annotations in the Sequence view too', async () => {
    const el = await load();
    el.set_view('sequence');
    el.add_layer({ id: 'a', order: 1 });
    el.add_layer({ id: 'b', order: 2, placement: 'below' });
    el.add_annotations('a', [
      { start: 2, end: 30, text: 'region one' },
      { kind: 'junction', after: 40, text: 'here' },
    ]);
    el.add_annotation('b', { start: 50, end: 60, text: 'below' });
    await settle(80);
    expect(
      el.shadowRoot.querySelectorAll('.f3-seq-layers [data-aid]').length,
    ).toBeGreaterThanOrEqual(3);
    el.set_layer_visibility('a', false);
    await settle(80);
    // Rows are narrow here, so a mark running over several rows is drawn once in each.
    expect(el.shadowRoot.querySelectorAll('.f3-seq-layers [data-layer="a"]').length).toBe(0);
    expect(
      el.shadowRoot.querySelectorAll('.f3-seq-layers [data-layer="b"]').length,
    ).toBeGreaterThan(0);
  });

  it('sizes the Linear track from the features in the window, not the deepest pile-up anywhere', async () => {
    const el = await load('ACGT'.repeat(1000));
    el.add_features(
      Array.from({ length: 8 }, (_, i) => ({
        start: 10 + i * 20,
        end: 400 - i * 10,
        type: [
          'gene',
          'promoter',
          'terminator',
          'rep_origin',
          'misc_feature',
          'CDS',
          'tag',
          'enhancer',
        ][i],
        name: `feature number ${i}`,
      })),
    );
    el.add_feature({ start: 3500, end: 3600, name: 'lonely' });
    el.set_zoom(2);
    await settle(80);
    const height = () =>
      Number(el.shadowRoot.querySelector('.f3-lin-stage svg').getAttribute('height'));
    const crowded = height();
    const scroller = el.shadowRoot.querySelector('.f3-lin');
    scroller.scrollLeft = 2 * 3400;
    scroller.dispatchEvent(new Event('scroll'));
    await settle(120);
    expect(height()).toBeLessThan(crowded - 40);
  });

  it('draws marks that follow a feature in strips under its bar, which keeps its height', async () => {
    const el = await load();
    const f = el.add_feature({ start: 10, end: 90, type: 'CDS', name: 'prot' });
    const bar_ys = () => {
      const bar = el.shadowRoot.querySelector(`.f3-lin-stage [data-fid="${f.id}"] .f3-svg-bar`);
      const ys = [...bar.getAttribute('d').matchAll(/,([\d.]+)/g)].map((m) => Number(m[1]));
      return [Math.min(...ys), Math.max(...ys)];
    };
    await settle(80);
    const [plain_top, plain_bottom] = bar_ys();
    const a = el.add_annotation('doms', { feature: f.id, from: 4, to: 30, text: 'domain' });
    const b = el.add_annotation('doms', { feature: f.id, from: 20, to: 60, text: 'core' });
    const free = el.add_annotation('doms', { start: 10, end: 20, text: 'elsewhere' });
    await settle(80);
    const [bar_top, bar_bottom] = bar_ys();
    expect(bar_bottom - bar_top).toBeCloseTo(plain_bottom - plain_top);
    const mark = (id) => el.shadowRoot.querySelector(`[data-aid="${id}"] .f3-layer-bar`);
    const y = (id) => Number(mark(id).getAttribute('y'));
    // Just under the bar; an overlapping mark stacks under the first.
    const bottom = (id) => y(id) + Number(mark(id).getAttribute('height'));
    expect(y(a.id)).toBeGreaterThan(bar_bottom);
    expect(y(a.id) - bar_bottom).toBeLessThan(2);
    expect(y(b.id)).toBeGreaterThan(bottom(a.id));
    expect(y(b.id) - bottom(a.id)).toBeLessThan(2);
    // Names sit under the strips, in the mark's color.
    const name_y = (id) =>
      Number(
        el.shadowRoot.querySelector(`[data-aid="${id}"] .f3-layer-edge-text`).getAttribute('y'),
      );
    expect(
      el.shadowRoot.querySelector(`[data-aid="${a.id}"] .f3-layer-edge-text`).textContent,
    ).toBe('domain');
    expect(name_y(a.id)).toBeGreaterThan(bottom(b.id));
    expect(name_y(b.id)).toBeGreaterThan(bottom(b.id));
    expect(y(free.id)).toBeLessThan(bar_top); // a plain mark stays in its band above
    expect(el.shadowRoot.querySelector(`[data-aid="${a.id}"]`).classList).toContain(
      'f3-layer-attached',
    );
  });

  it('selects a region, or puts the caret on a junction, when clicked', async () => {
    const el = await load();
    const clicked = [];
    const events = [];
    el.addEventListener('annotation.click', (e) => {
      clicked.push(e.detail.annotation.kind);
      events.push(e.detail.event);
    });
    const region = el.add_annotation('doms', { start: 5, end: 14, text: 'r' });
    const cut = el.add_annotation('doms', { kind: 'junction', after: 30 });
    await settle(80);
    el.shadowRoot
      .querySelector(`[data-aid="${region.id}"]`)
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(el.get_selection()).toMatchObject({ start: 5, end: 14 });
    el.shadowRoot
      .querySelector(`[data-aid="${cut.id}"]`)
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(el.get_selection()).toBeNull();
    expect(clicked).toEqual(['region', 'junction']);
    expect(events.every((ev) => ev instanceof Event)).toBe(true);
  });

  it('orients bracket ticks and labels toward the sequence for above and below layers', async () => {
    const el = await load();
    el.add_layer({ id: 'over', placement: 'above' });
    el.add_layer({ id: 'under', placement: 'below' });
    const above = el.add_annotation('over', { kind: 'bracket', start: 10, end: 50, text: 'top' });
    const below = el.add_annotation('under', {
      kind: 'bracket',
      start: 10,
      end: 50,
      text: 'bottom',
    });
    await settle(80);
    const parse_bracket = (id) => {
      const g = el.shadowRoot.querySelector(`[data-aid="${id}"]`);
      const d = g.querySelector('.f3-layer-line').getAttribute('d');
      // M{left},{tick_y}V{line_y}H{right}V{tick_y}
      const [, tick_y, line_y] = d.match(/^M[^,]+,([\d.]+)V([\d.]+)H/).map(Number);
      const text_y = Number(g.querySelector('.f3-layer-text').getAttribute('y'));
      return { tick_y, line_y, text_y };
    };
    const top_b = parse_bracket(above.id);
    // Above the sequence: ticks point down toward the sequence, label sits above the rule.
    expect(top_b.tick_y).toBeGreaterThan(top_b.line_y);
    expect(top_b.text_y).toBeLessThan(top_b.line_y);
    const bot_b = parse_bracket(below.id);
    // Below the features: ticks point up toward the features, label sits below the rule.
    expect(bot_b.tick_y).toBeLessThan(bot_b.line_y);
    expect(bot_b.text_y).toBeGreaterThan(bot_b.line_y);
  });

  it('packs overlapping annotations by kind (junction nearest sequence, bracket outermost) and keeps junction leaders when zoomed out', async () => {
    const el = await load('ACGT'.repeat(500));
    el.add_layer({ id: 'domains', placement: 'above' });
    const region = el.add_annotation('domains', {
      kind: 'region',
      start: 100,
      end: 800,
      text: 'Reporter cassette',
    });
    const bracket = el.add_annotation('domains', {
      kind: 'bracket',
      start: 200,
      end: 900,
      text: 'EGFP ORF',
    });
    const junction = el.add_annotation('domains', {
      kind: 'junction',
      after: 199,
      text: 'Start',
    });
    el.set_zoom(0.5); // zoomed out past strip zoom (seq_height === 0)
    await settle(80);
    const hit_y = (id) =>
      Number(el.shadowRoot.querySelector(`[data-aid="${id}"] .f3-layer-hit`).getAttribute('y'));
    // In an above layer, larger y is closer to the sequence: bracket < region < junction.
    expect(hit_y(bracket.id)).toBeLessThan(hit_y(region.id));
    expect(hit_y(region.id)).toBeLessThan(hit_y(junction.id));
    // Zoomed-out junction still draws its dashed leader down to the zoomed-out sequence backbone.
    const leader = el.shadowRoot.querySelector(`[data-aid="${junction.id}"] .f3-layer-leader`);
    const backbone = el.shadowRoot.querySelector('.f3-lin-backbone');
    expect(leader).toBeTruthy();
    expect(backbone).toBeTruthy();
    expect(Number(leader.getAttribute('y2'))).toBeCloseTo(Number(backbone.getAttribute('y1')));
  });

  it('repeats annotation labels on every row in Sequence view without clipping at row edges', async () => {
    const el = await load('ACGT'.repeat(120)); // 480 bp -> multiple rows
    el.set_view('sequence');
    el.add_layer({ id: 'domains', placement: 'above' });
    const region = el.add_annotation('domains', {
      kind: 'region',
      start: 20,
      end: 360,
      text: 'Reporter cassette',
    });
    const bracket = el.add_annotation('domains', {
      kind: 'bracket',
      start: 20,
      end: 360,
      text: 'EGFP ORF',
    });
    await settle(80);
    const region_nodes = [
      ...el.shadowRoot.querySelectorAll(`.f3-seq-layers [data-aid="${region.id}"]`),
    ];
    const bracket_nodes = [
      ...el.shadowRoot.querySelectorAll(`.f3-seq-layers [data-aid="${bracket.id}"]`),
    ];
    expect(region_nodes.length).toBeGreaterThanOrEqual(3);
    expect(bracket_nodes.length).toBeGreaterThanOrEqual(3);
    for (const g of [...region_nodes, ...bracket_nodes]) {
      const svg_w = Number(g.closest('svg').getAttribute('width'));
      const text = g.querySelector('text');
      expect(text).toBeTruthy();
      expect(text.textContent.length).toBeGreaterThan(0);
      const x = Number(text.getAttribute('x'));
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(svg_w);
    }
  });

  it('lists associated annotations in the right info panel and counts them in the left feature list', async () => {
    const el = await load();
    const f = el.add_feature({ start: 20, end: 80, type: 'CDS', name: 'egfp' });
    el.add_layer({ id: 'domains', name: 'Domains' });
    const anchored = el.add_annotation('domains', {
      feature: f.id,
      from: 5,
      to: 25,
      text: 'Chromophore',
    });
    const overlapping = el.add_annotation('domains', {
      kind: 'bracket',
      start: 20,
      end: 80,
      text: 'EGFP ORF',
    });
    el.add_annotation('domains', { start: 1, end: 10, text: 'Unrelated' });
    el.select_feature(f.id);
    if (!el.shadowRoot.querySelector('.f3-panel-open')) {
      el.shadowRoot.querySelector('[data-action="panel"]').click();
    }
    if (!el.shadowRoot.querySelector('.f3-feature-list-open')) {
      el.shadowRoot.querySelector('.f3-feature-list-fab button').click();
    }
    await settle(80);
    // Right info panel shows an Annotations section with the two associated marks (not Unrelated).
    const sec = el.shadowRoot.querySelector('.f3-panel [data-sec="annotations"]');
    expect(sec).toBeTruthy();
    const names = [...sec.querySelectorAll('.f3-count-name')].map((n) => n.textContent);
    expect(names).toEqual(['Chromophore', 'EGFP ORF']);
    // Clicking an annotation row in the panel selects it and emits annotation.click.
    const clicked = [];
    el.addEventListener('annotation.click', (e) => clicked.push(e.detail.annotation.id));
    sec
      .querySelector(`[data-aid="${overlapping.id}"]`)
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicked).toEqual([overlapping.id]);
    expect(el.get_selection()).toMatchObject({ start: 20, end: 80 });
    // Left feature list row shows the annotation count in its metadata.
    const row = el.shadowRoot.querySelector(`.f3-feature-list-item[data-fid="${f.id}"]`);
    expect(row.querySelector('.f3-feature-list-meta').textContent).toContain('2 annotations');
    // Anchored mark came first in the list.
    expect(sec.querySelector('[data-aid]').getAttribute('data-aid')).toBe(anchored.id);
  });

  it('deduplicates exact duplicate annotations idempotently within a layer', async () => {
    const el = await load();
    const changes = [];
    el.addEventListener('layer.change', (e) => changes.push(e.detail));
    const first = el.add_annotation('notes', { start: 10, end: 25, text: 'Motif', color: '#e11' });
    const again = el.add_annotation('notes', { start: 10, end: 25, text: 'Motif', color: '#e11' });
    expect(again.id).toBe(first.id);
    expect(changes).toHaveLength(1);
    expect(el.get_layers().find((l) => l.id === 'notes').items).toHaveLength(1);
    // A distinct annotation on the same bases is still added.
    const other = el.add_annotation('notes', { start: 10, end: 25, text: 'Other', color: '#e11' });
    expect(other.id).not.toBe(first.id);
    expect(el.get_layers().find((l) => l.id === 'notes').items).toHaveLength(2);
  });
});
