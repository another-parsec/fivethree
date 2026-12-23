// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { define } from '../src/element.js';
import { $ } from '../src/ui/mini.js';
import { Viewer } from '../src/ui/viewer.js';
import { EVENTS, callback_keys, range_detail } from '../src/ui/events.js';
import { read_fixture } from './helpers/fixtures.js';

const settle = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait_for(check, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('wait_for: timed out');
    await settle(20);
  }
}

/** A loaded viewer that records every public event it fires, in order. */
async function make_viewer(attributes = 'auto-annotate="false" view="linear"') {
  document.body.insertAdjacentHTML('beforeend', `<fivethree-view ${attributes}></fivethree-view>`);
  const el = document.body.lastElementChild;
  el.data = read_fixture('U55762.gb');
  await wait_for(() => el.record);
  const seen = [];
  for (const name of EVENTS) el.addEventListener(name, (e) => seen.push([name, e.detail]));
  const only = (name) => seen.filter(([n]) => n === name).map(([, detail]) => detail);
  return { el, seen, only };
}

/** A viewer built directly, to reach the actions the views call for a pointer drag. */
async function make_direct() {
  const host = document.createElement('div');
  document.body.append(host);
  const viewer = new Viewer($(host), { auto_annotate: false });
  await viewer.load(read_fixture('U55762.gb'), { file_name: 'U55762.gb' });
  const seen = [];
  for (const name of EVENTS)
    host.addEventListener(`fivethree:${name.replace(/\./g, ':')}`, (e) =>
      seen.push([name, e.detail]),
    );
  const only = (name) => seen.filter(([n]) => n === name).map(([, detail]) => detail);
  return { viewer, only };
}

const hover = (node, type = 'mouseover') =>
  node.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));

describe('public events', () => {
  beforeAll(() => define());
  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it('lists every event once and accepts the old callback spelling', () => {
    expect(new Set(EVENTS).size).toBe(EVENTS.length);
    expect(callback_keys('selection.change')).toEqual(['on_selection_change']);
    expect(callback_keys('view.change')).toEqual(['on_view_change']);
  });

  it('describes a range with 1-based start and end, across the origin too', () => {
    const record = { seq: 'ACGTACGTAC' };
    expect(range_detail(record, null)).toBeNull();
    expect(range_detail(record, { start: 2, end: 5 })).toMatchObject({
      start: 3,
      end: 5,
      length: 3,
      wraps_origin: false,
      sequence: 'GTA',
      feature_id: null,
    });
    expect(range_detail(record, { start: 8, end: 2 })).toMatchObject({
      start: 9,
      end: 2,
      length: 4,
      wraps_origin: true,
      sequence: 'ACAC',
    });
  });

  it('fires selectend once for an API selection, after select', async () => {
    const { el, seen, only } = await make_viewer();
    el.select(10, 20);
    expect(seen.map(([name]) => name).filter((n) => n.startsWith('selection'))).toEqual([
      'selection.change',
      'selection.end',
    ]);
    expect(only('selection.end')[0]).toMatchObject({ start: 10, end: 20, length: 11 });
    el.clear_selection();
    expect(only('selection.end').at(-1)).toBeNull();
  });

  it('holds selectend back until the pointer is released', async () => {
    const { viewer, only } = await make_direct();
    viewer.actions.begin_select(10, false);
    viewer.actions.drag_select(10, 20);
    viewer.actions.drag_select(10, 30);
    expect(only('selection.change')).toHaveLength(3);
    expect(only('selection.end')).toHaveLength(0);
    viewer.actions.end_select();
    expect(only('selection.end')).toEqual([expect.objectContaining({ start: 11, end: 31 })]);
    viewer.actions.end_select(); // a stray release says nothing
    expect(only('selection.end')).toHaveLength(1);
  });

  it('reports the caret as a position and the base after it', async () => {
    const { el, only } = await make_viewer();
    el.select(5, 9);
    expect(only('caret.change').at(-1)).toEqual({ position: 9, base: 10 });
    el.clear_selection();
    expect(only('caret.change').at(-1)).toEqual({ position: 9, base: 10 });
  });

  it('fires selectfeature with the feature and its range', async () => {
    const { el, only } = await make_viewer();
    const feature = el.features.find((f) => f.type === 'CDS');
    el.shadowRoot.querySelector(`.f3-feature-list-item[data-fid="${feature.id}"]`)?.click();
    const [event] = only('feature.select');
    expect(event.feature.range).toMatchObject({
      start: feature.start + 1,
      end: feature.end,
    });
    expect(event.selection).toMatchObject({ start: feature.start + 1, end: feature.end });
    expect(event.selection.feature_id).toBe(feature.id);
  });

  it('reports hover as enter and leave, and clicks on features', async () => {
    const { el, only } = await make_viewer();
    const feature = el.features[0];
    const node = el.shadowRoot.querySelector(`.f3-feature-list-item[data-fid="${feature.id}"]`);
    hover(node);
    hover(node.firstElementChild ?? node); // same feature: no second event
    expect(only('feature.hover')).toHaveLength(1);
    expect(only('feature.hover')[0].feature.id).toBe(feature.id);
    node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(only('feature.click')[0].feature.id).toBe(feature.id);
    // The click selected the feature and redrew the list, so look the row up again.
    el.shadowRoot
      .querySelector(`.f3-feature-list-item[data-fid="${feature.id}"]`)
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(only('feature.dblclick')[0].feature.id).toBe(feature.id);
    hover(el.shadowRoot.querySelector('.f3-statusbar'));
    expect(only('feature.hover').at(-1).feature).toBeNull();
    expect(only('feature.hover')).toHaveLength(2);
  });

  it('reports the display settings only when they really change', async () => {
    const { el, only } = await make_viewer();
    el.set_restriction({ show: true, filter: 'all' });
    expect(only('restriction.change').at(-1)).toMatchObject({ show: true, filter: 'all' });
    const count = only('restriction.change').length;
    el.set_restriction({ show: true, filter: 'all' });
    expect(only('restriction.change')).toHaveLength(count);
    el.set_feature_visibility({ hide: ['promoter'] });
    expect(only('feature.visibility').at(-1)).toMatchObject({ hide: ['promoter'], auto: true });
  });

  it('batches rotation into one event per frame', async () => {
    const { viewer, only } = await make_direct();
    for (const degrees of [10, 20, 30]) viewer.actions.set_rotation(degrees);
    expect(only('rotation.change')).toHaveLength(0);
    await settle(60);
    expect(only('rotation.change')).toEqual([{ rotation: 30 }]);
  });

  it('fires annotate.done with the auto-annotated features', async () => {
    const { el, only } = await make_viewer('view="linear"');
    el.annotate();
    await wait_for(() => only('annotate.done').length > 0);
    expect(Array.isArray(only('annotate.done')[0].features)).toBe(true);
  });

  it('calls option callbacks and bubbles fivethree: events for the new events too', async () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<fivethree-view auto-annotate="false"></fivethree-view>',
    );
    const el = document.body.lastElementChild;
    const on_selection_end = vi.fn();
    const bubbled = vi.fn();
    document.body.addEventListener('fivethree:selection:end', bubbled);
    el.options = { on_selection_end };
    el.data = read_fixture('U55762.gb');
    await wait_for(() => el.record);
    el.select(1, 4);
    expect(on_selection_end).toHaveBeenCalledWith(expect.objectContaining({ start: 1, end: 4 }));
    expect(bubbled).toHaveBeenCalledTimes(1);
  });
});
