// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { define } from '../src/element.js';
import {
  create_track,
  format_track_value,
  resolved_range,
  sample_track_window,
  track_value_at,
  update_track_data,
} from '../src/core/tracks.js';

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

describe('core/tracks', () => {
  const linear = { length: 10, circular: false };
  const circular = { length: 10, circular: true };

  it('creates dense tracks from Arrays and TypedArrays with gaps', () => {
    const t = create_track(
      { id: 'cov', name: 'Coverage', values: [0, 5, null, 10, 2, 4, NaN, 8, 6, 1] },
      linear,
    );
    expect(t.kind).toBe('dense');
    expect(t.data_min).toBe(0);
    expect(t.data_max).toBe(10);
    expect(track_value_at(t, 1)).toEqual({ value: 5, start: 1, end: 2 });
    expect(track_value_at(t, 2)).toBeNull();
    expect(track_value_at(t, 6)).toBeNull();

    const typed = create_track(
      { id: 'f32', values: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) },
      linear,
    );
    expect(typed.kind).toBe('dense');
    expect(track_value_at(typed, 9)?.value).toBe(10);
  });

  it('creates sparse tracks with 1-based intervals and circular origin wrapping', () => {
    const t = create_track(
      {
        id: 'gc',
        values: [
          { start: 9, end: 2, value: 0.75 },
          { start: 4, end: 6, value: 0.4 },
        ],
      },
      circular,
    );
    expect(t.kind).toBe('sparse');
    expect(track_value_at(t, 0)?.value).toBe(0.75); // base 1
    expect(track_value_at(t, 1)?.value).toBe(0.75); // base 2
    expect(track_value_at(t, 2)).toBeNull(); // base 3 (gap)
    expect(track_value_at(t, 4)?.value).toBe(0.4); // base 5
    expect(track_value_at(t, 9)?.value).toBe(0.75); // base 10
  });

  it('validates bad inputs', () => {
    expect(() => create_track({ id: 'bad id!', values: [] }, linear)).toThrow(TypeError);
    expect(() => create_track({ id: 'a', values: [1, 2] }, linear)).toThrow(RangeError);
    expect(() => create_track({ id: 'a', type: 'scatter', values: [] }, linear)).toThrow(
      RangeError,
    );
    expect(() => create_track({ id: 'a', min: 10, max: 5, values: [] }, linear)).toThrow(
      RangeError,
    );
    expect(() =>
      create_track({ id: 'a', values: [{ start: 9, end: 2, value: 1 }] }, linear),
    ).toThrow(RangeError);
  });

  it('downsamples dense and sparse windows cleanly', () => {
    const n = 1000;
    const vals = new Float32Array(n);
    for (let i = 0; i < n; i++) vals[i] = i;
    const t = create_track({ id: 'ramp', values: vals }, { length: n, circular: false });

    const exact = sample_track_window(t, 10, 20, 100);
    expect(exact).toHaveLength(10);
    expect(exact[0]).toEqual({ start: 10, end: 11, value: 10, min: 10, max: 10 });

    const binned = sample_track_window(t, 0, 1000, 50);
    expect(binned).toHaveLength(50);
    expect(binned[0].start).toBe(0);
    expect(binned[0].end).toBe(20);
    expect(binned[0].min).toBe(0);
    expect(binned[0].max).toBe(19);
    expect(binned[0].value).toBeCloseTo(9.5);
  });

  it('preserves values on update_track_data and adjusts default height on type switch', () => {
    const old = create_track(
      { id: 't1', type: 'line', values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
      linear,
    );
    expect(old.height).toBe(44);
    const heat = update_track_data(old, { type: 'heatmap', color: '#e11d48' }, linear);
    expect(heat.type).toBe('heatmap');
    expect(heat.height).toBe(16);
    expect(track_value_at(heat, 4)?.value).toBe(5);
  });

  it('resolves non-zero range and formats values compactly', () => {
    const flat = create_track({ id: 'flat', values: [5, 5, 5, 5, 5, 5, 5, 5, 5, 5] }, linear);
    const range = resolved_range(flat);
    expect(range.max).toBeGreaterThan(range.min);
    expect(format_track_value(0)).toBe('0');
    expect(format_track_value(1250, 'x')).toBe('1,250x');
    expect(format_track_value(0.54321, '%')).toBe('0.5432%');
  });
});

describe('fivethree-view data tracks', () => {
  const seq = 'ATGCGTACGTTAGCTAGCTAGCTA'.repeat(10); // 240 bp

  beforeAll(() => define());
  afterEach(() => {
    for (const el of document.querySelectorAll('fivethree-view')) {
      el.destroy?.();
      el.remove();
    }
  });

  it('adds, updates, toggles, lists and removes tracks and emits track.change', async () => {
    const el = mount();
    await el.load(`>test\n${seq}`);
    const events = [];
    el.addEventListener('track.change', (e) => events.push(e.detail));

    const vals = Array.from({ length: seq.length }, (_, i) => i % 20);
    const added = el.add_track({
      id: 'depth',
      name: 'Read depth',
      type: 'area',
      unit: 'x',
      values: vals,
    });
    expect(added.id).toBe('depth');
    expect(added.range).toEqual({ min: 0, max: 19 });
    expect(el.tracks).toHaveLength(1);
    expect(events.at(-1).change).toBe('add');

    const updated = el.update_track('depth', { max: 50, color: '#10b981' });
    expect(updated.max).toBe(50);
    expect(updated.color).toBe('#10b981');
    expect(events.at(-1).change).toBe('update');

    expect(el.set_track_visibility('depth', false)).toBe(true);
    expect(el.get_tracks()[0].visible).toBe(false);
    expect(el.set_track_visibility('unknown', true)).toBe(false);

    expect(el.remove_track('depth')).toBe(true);
    expect(el.get_tracks()).toEqual([]);
    expect(events.at(-1).change).toBe('remove');
    expect(el.remove_track('depth')).toBe(false);
  });

  it('renders line, area, bar and heatmap tracks in Linear and Sequence views', async () => {
    const el = mount();
    await el.load(`>test\n${seq}`);
    const vals = Array.from({ length: seq.length }, (_, i) => Math.sin(i / 10) * 10);

    el.add_track({ id: 't_line', name: 'Signal', type: 'line', placement: 'above', values: vals });
    el.add_track({
      id: 't_area',
      name: 'Area',
      type: 'area',
      placement: 'above',
      baseline: 0,
      values: vals,
    });
    el.add_track({
      id: 't_bar',
      name: 'Bars',
      type: 'bar',
      placement: 'below',
      color: (v) => (v >= 0 ? '#16a34a' : '#dc2626'),
      values: [
        { start: 1, end: 60, value: 8 },
        { start: 61, end: 120, value: -5 },
      ],
    });
    el.add_track({
      id: 't_heat',
      name: 'Heat',
      type: 'heatmap',
      placement: 'below',
      values: [
        { start: 1, end: 120, value: 0.2 },
        { start: 121, end: 240, value: 0.9 },
      ],
    });

    await wait_for(() => el.shadowRoot.querySelector('.f3-track-line'));
    expect(el.shadowRoot.querySelector('[data-tid="t_line"] .f3-track-line')).toBeTruthy();
    expect(el.shadowRoot.querySelector('[data-tid="t_area"] .f3-track-area')).toBeTruthy();
    expect(el.shadowRoot.querySelector('[data-tid="t_area"] .f3-track-baseline')).toBeTruthy();
    expect(el.shadowRoot.querySelectorAll('[data-tid="t_bar"] .f3-track-bar').length).toBe(2);
    expect(el.shadowRoot.querySelectorAll('[data-tid="t_heat"] .f3-track-heat').length).toBe(2);
    expect(el.shadowRoot.querySelector('[data-tid="t_line"] .f3-track-label')?.textContent).toBe(
      'Signal',
    );

    // Switch to Sequence view and verify tracks render inside wrapped rows.
    el.set_view('sequence');
    await wait_for(() => el.shadowRoot.querySelector('.f3-seq-tracks'));
    expect(el.shadowRoot.querySelector('.f3-seq-tracks [data-tid="t_line"]')).toBeTruthy();
    expect(el.shadowRoot.querySelector('.f3-seq-tracks [data-tid="t_heat"]')).toBeTruthy();
  });

  it('clears tracks when loading a new record', async () => {
    const el = mount();
    await el.load(`>a\n${seq}`);
    el.add_track({ id: 't1', values: [{ start: 1, end: 20, value: 5 }] });
    expect(el.get_tracks()).toHaveLength(1);

    await el.load(`>b\n${seq}`);
    expect(el.get_tracks()).toEqual([]);
  });

  it('supports custom track background colors and disabling the background', async () => {
    const el = mount();
    await el.load(`>bg\n${seq}`);
    const vals = [{ start: 1, end: 120, value: 10 }];

    el.add_track({ id: 'tinted', background: '#f0f9ff', values: vals });
    el.add_track({ id: 'nobg', background: false, values: vals });
    el.add_track({ id: 'trans', background: 'transparent', values: vals });

    await wait_for(() => el.shadowRoot.querySelector('[data-tid="tinted"] .f3-track-bg'));
    expect(
      el.shadowRoot.querySelector('[data-tid="tinted"] .f3-track-bg')?.getAttribute('style'),
    ).toContain('fill:#f0f9ff');
    expect(el.shadowRoot.querySelector('[data-tid="nobg"] .f3-track-bg')).toBeNull();
    expect(el.shadowRoot.querySelector('[data-tid="trans"] .f3-track-bg')).toBeNull();

    el.update_track('nobg', { background: null });
    await wait_for(() => el.shadowRoot.querySelector('[data-tid="nobg"] .f3-track-bg'));
    expect(el.shadowRoot.querySelector('[data-tid="nobg"] .f3-track-bg')).toBeTruthy();
  });
});
