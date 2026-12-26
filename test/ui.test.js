// @vitest-environment jsdom
import { $ } from '../src/ui/mini.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { visible_range } from '../src/ui/featureListPanel.js';
import { zoom_limits } from '../src/ui/linearView.js';
import { METHODS } from '../src/ui/plugin.js';
import { Viewer } from '../src/ui/viewer.js';
import { read_fixture } from './helpers/fixtures.js';

/** jsdom has no layout, so `:visible` is always false: look at the display style instead. */
const shown = ($node) => $node[0].style.display !== 'none';

/** A 60 bp record with one promoter (DNA only) and one CDS (protein-coding). */
const TINY_GENBANK = `LOCUS       TINY        60 bp    DNA     linear   SYN 01-JAN-2020
FEATURES             Location/Qualifiers
     promoter        1..20
                     /label=P1
     CDS             21..50
                     /label=C1
                     /codon_start=1
ORIGIN
        1 gcgcgcgcgc gcgcgcgcgc atggcttctg aagagctcaa agacgattaa tttttttttt
//
`;

/** Two primers (forward 1..20, reverse 41..60) around a CDS. */
const PRIMER_GENBANK = TINY_GENBANK.replace(
  '     promoter        1..20\n                     /label=P1\n     CDS             21..50',
  `     primer_bind     1..20
                     /label=Fwd1
     primer_bind     complement(41..60)
                     /label=Rev1
     CDS             21..40`,
);
const settle = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

/** Poll until `check()` is truthy (or fail after `timeout` ms). */
async function wait_for(check, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('wait_for: timed out');
    await settle(50);
  }
}
describe('Viewer (jsdom smoke test)', () => {
  let $el;
  let genbank;
  /** The Viewer under test; `start` builds it, `fv(name, ...args)` calls a METHODS entry on it. */
  let current_viewer = null;
  const start = (options) => {
    current_viewer?.destroy();
    current_viewer = new Viewer($el, options);
  };
  const fv = (name, ...args) => METHODS[name](current_viewer, ...args);
  const stop = () => {
    current_viewer?.destroy();
    current_viewer = null;
  };
  beforeAll(() => {
    genbank = read_fixture('U55762.gb');
  });
  beforeEach(() => {
    $el = $('<div id="v" style="width:800px;height:500px"></div>').appendTo(document.body);
  });
  afterEach(() => {
    stop();
    $el.remove();
  });
  async function mount(options = {}) {
    start({
      auto_annotate: false,
      ...options,
    });
    await fv('load', genbank, {
      file_name: 'U55762.gb',
    });
    await settle();
    return $el;
  }
  it('names each step while a file loads', async () => {
    start({
      auto_annotate: false,
    });
    const seen = [];
    const note = () => {
      const text = $el.find('.f3-state[data-kind="loading"] .f3-state-lead').text();
      if (text && seen.at(-1) !== text) seen.push(text);
    };
    const obs = new MutationObserver(note);
    obs.observe($el[0], {
      subtree: true,
      childList: true,
      characterData: true,
    });
    fv('load', TINY_GENBANK);
    await wait_for(() => $el.find('.f3-state')[0].style.display === 'none');
    obs.disconnect();
    expect(seen).toEqual(['Reading file…', 'Reading the sequence…']);
  });
  it('shows a quiet empty state until something is loaded', async () => {
    start({
      auto_annotate: false,
    });
    const $state = $el.find('.f3-state');
    expect($state.attr('data-kind')).toBe('empty');
    expect($state[0].style.display).not.toBe('none');
    expect($state.find('.f3-state-lead').text()).toBe('Load a DNA file to view its features');
    await fv('load', genbank, {
      file_name: 'U55762.gb',
    });
    await settle();
    expect($el.find('.f3-state')[0].style.display).toBe('none');
  });
  it('renders the toolbar and a view', async () => {
    await mount();
    expect($el.find('.f3').length).toBe(1);
    expect($el.find('.f3-toolbar, .f3-tools').length).toBeGreaterThan(0);
    expect(fv('get_record').seq.length).toBe(4733);
  });
  it('returns values from getters', async () => {
    await mount();
    fv('set_view', 'linear');
    expect(fv('get_view')).toBe('linear');
    expect(Array.isArray(fv('get_features'))).toBe(true);
  });
  it.each(['linear', 'sequence', 'circular'])(
    'renders the %s view without errors',
    async (view) => {
      await mount({
        view,
      });
      expect(fv('get_view')).toBe(view);
      await settle(60);
      expect($el.find('.f3-stage').children().length).toBeGreaterThan(0);
    },
  );
  it('selects a 1-based inclusive range and reports it', async () => {
    await mount();
    fv('select', 10, 20);
    const selection = fv('get_selection');
    expect(selection).toMatchObject({
      start: 10,
      end: 20,
      length: 11,
    });
    expect(selection.sequence).toBe(fv('get_record').seq.slice(9, 20));
    fv('clear_selection');
    expect(fv('get_selection')).toBeNull();
  });
  it('rejects invalid select() arguments instead of corrupting state', async () => {
    await mount();
    expect(() =>
      fv('select', {
        start: 1,
        end: 60,
      }),
    ).toThrow(TypeError);
    expect(() => fv('select', 0, 5)).toThrow(TypeError);
    expect(() => fv('select', 1, 99999)).toThrow(RangeError);
    expect(fv('get_selection')).toBeNull();
  });
  it('emits events for selection', async () => {
    await mount();
    const on_select = vi.fn();
    $el.on('fivethree:selection:end', on_select);
    fv('select', 1, 3);
    expect(on_select).toHaveBeenCalledTimes(1);
  });
  it('copies the selection through the native copy event', async () => {
    await mount();
    fv('select', 1, 6);
    const setData = vi.fn();
    const event = new Event('copy', {
      bubbles: true,
      cancelable: true,
    });
    event.clipboardData = {
      setData,
    };
    $el.find('.f3')[0].dispatchEvent(event);
    expect(setData).toHaveBeenCalledWith('text/plain', fv('get_record').seq.slice(0, 6));
    expect(event.defaultPrevented).toBe(true);
  });
  it('hides gene features that merely repeat a CDS', async () => {
    await mount();
    const names = fv('get_features').filter((f) => /egfp/i.test(f.name));
    expect(names).toHaveLength(1);
  });
  it('filters restriction sites by preset, custom enzymes and selection', async () => {
    await mount();
    expect(fv('get_sites')).toEqual([]);
    fv('set_restriction', {
      show: true,
      filter: 'unique',
    });
    const unique = fv('get_sites');
    expect(unique.length).toBeGreaterThan(0);
    fv('set_restriction', {
      enzymes: ['EcoRI', 'BamHI'],
    });
    expect(new Set(fv('get_sites').map((s) => s.enzyme))).toEqual(
      new Set(['EcoRI', 'BamHI'].filter((name) => fv('get_sites').some((s) => s.enzyme === name))),
    );
    fv('set_restriction', {
      filter: 'all',
    });
    const all = fv('get_sites');
    fv('select', 1, 200);
    fv('set_restriction', {
      within_selection: true,
    });
    const within = fv('get_sites');
    expect(within.length).toBeLessThan(all.length);
    expect(within.every((s) => s.cut >= 0 && s.cut <= 200)).toBe(true);
    // The restriction follows the selection as it changes.
    fv('select', 1, 20);
    expect(fv('get_sites').length).toBeLessThanOrEqual(within.length);
  });
  it('starts with the configured restriction enzymes and hidden feature kinds', async () => {
    await mount({
      restriction: {
        show: true,
        enzymes: ['EcoRI'],
      },
      hide_features: ['cds'],
    });
    expect(fv('get_sites').every((s) => s.enzyme === 'EcoRI')).toBe(true);
    expect(fv('get_features').some((f) => (f.category ?? f.type) === 'cds')).toBe(false);
  });
  it('shows and hides features by source, kind and id', async () => {
    await mount();
    const all = fv('get_features');
    expect(all.length).toBeGreaterThan(1);
    fv('set_feature_visibility', {
      file: false,
    });
    expect(fv('get_features', { visible: true })).toHaveLength(0);
    fv('set_feature_visibility', {
      file: true,
    });
    expect(fv('get_features')).toHaveLength(all.length);
    const kind = all[0].category ?? all[0].type;
    fv('set_feature_visibility', {
      hide: [kind],
    });
    expect(
      fv('get_features', { visible: true }).every((f) => (f.category ?? f.type) !== kind),
    ).toBe(true);
    fv('set_feature_visibility', {
      hide: [],
      hide_ids: [all[0].id],
    });
    expect(fv('get_features', { visible: true }).map((f) => f.id)).not.toContain(all[0].id);
  });
  it('clears a selected feature when that feature gets hidden', async () => {
    await mount();
    const feature = fv('get_features')[0];
    $el.find(`[data-fid="${feature.id}"]`).first().trigger('click');
    fv('set_view', 'linear');
    fv('set_feature_visibility', {
      hide_ids: [feature.id],
    });
    expect(fv('get_selection')?.feature_id).not.toBe(feature.id);
  });
  it('lists features in the side panel with search highlighting', async () => {
    start({
      auto_annotate: false,
      view: 'linear',
    });
    await fv('load', TINY_GENBANK);
    await settle(80);
    const $side = $el.find('.f3-feature-list');
    expect($el.find('.f3-feature-list-fab [aria-pressed="true"]').length).toBeGreaterThan(0);
    expect($side.hasClass('f3-feature-list-open')).toBe(true);
    expect($el.find('.f3-feature-list-item')).toHaveLength(2);
    const $search = $el.find('.f3-feature-list-search input');
    $search[0].focus();
    $search.val('C1').trigger('input');
    await settle(30);
    expect($search.val()).toBe('C1');
    expect($el.find('.f3-feature-list-item')).toHaveLength(1);
    expect($el.find('.f3-feature-list mark.f3-mark').text()).toBe('C1');
    const $clear = $el.find('.f3-feature-list-clear');
    expect($clear.prop('hidden')).toBe(false);
    $clear.trigger('click');
    expect($search.val()).toBe('');
    expect($el.find('.f3-feature-list-item')).toHaveLength(2);
    expect($clear.prop('hidden')).toBe(true);
    $search.val('C1').trigger('input');
    $el.find('.f3-feature-list-search i').first().trigger('click');
    expect(document.activeElement).toBe($search[0]);
    const id = $el.find('.f3-feature-list-item').attr('data-fid');
    $el.find(`.f3-feature-list-item[data-fid="${id}"]`).trigger('click');
    expect(fv('get_selection')?.feature_id).toBe(id);
  });
  it('double-clicking a feature in the side panel highlights in circular, scrolls in sequence, and centers in linear', async () => {
    const long_gb = [
      'LOCUS       TEST_LONG               600 bp    DNA     circular SYN 01-JAN-2026',
      'FEATURES             Location/Qualifiers',
      '     promoter        10..40',
      '                     /label="P1"',
      '     CDS             420..540',
      '                     /label="LateCDS"',
      'ORIGIN',
      ...Array.from(
        { length: 10 },
        (_, i) => `${String(i * 60 + 1).padStart(9)} ${'atgcgtagct'.repeat(6)}`,
      ),
      '//',
    ].join('\n');
    start({
      auto_annotate: false,
      view: 'circular',
    });
    await fv('load', long_gb);
    await settle(60);
    const late = fv('get_features').find((f) => f.name === 'LateCDS');
    const row = $el.find(`.f3-feature-list-item[data-fid="${late.id}"]`)[0];
    // Clicking keeps the row element in place so a browser double-click still targets it.
    $(row).trigger('click');
    expect($el.find(`.f3-feature-list-item[data-fid="${late.id}"]`)[0]).toBe(row);

    // Circular view: double-click highlights the feature arc on the ring.
    $(row).trigger('dblclick');
    expect($el.find(`.f3-circ .f3-feat.f3-highlight[data-fid="${late.id}"]`)).toHaveLength(1);

    // Sequence view: double-click scrolls to the feature.
    fv('set_view', 'sequence');
    await settle(40);
    const seq_view = current_viewer.current_view;
    seq_view.$scroll.scrollTop(0);
    $el.find(`.f3-feature-list-item[data-fid="${late.id}"]`).trigger('dblclick');
    expect(seq_view.$scroll.scrollTop()).toBeGreaterThan(0);

    // Linear view: double-click zooms and centers the feature.
    fv('set_view', 'linear');
    await settle(40);
    const lin_view = current_viewer.current_view;
    $el.find(`.f3-feature-list-item[data-fid="${late.id}"]`).trigger('dblclick');
    const span = late.end - late.start;
    const viewport = lin_view.viewport_width();
    const { max } = zoom_limits(fv('get_record').seq.length, viewport);
    const expected_zoom = Math.min(max, (viewport * 0.8) / span);
    expect(lin_view.zoom()).toBeCloseTo(expected_zoom, 5);
    const expected_left = 16 + ((late.start + late.end) / 2) * lin_view.zoom() - viewport / 2;
    expect(lin_view.$scroll.scrollLeft()).toBeCloseTo(expected_left, 1);
  });
  it('subsets the feature list by type and lists primers and enzymes on their own tabs', async () => {
    start({
      auto_annotate: false,
      view: 'linear',
      restriction: {
        show: true,
        filter: 'all',
      },
    });
    await fv('load', PRIMER_GENBANK);
    await settle(80);
    expect($el.find('[data-tab="features"]').attr('aria-selected')).toBe('true');
    expect($el.find('.f3-feature-list-item')).toHaveLength(1);
    expect($el.find('.f3-feature-list-item').text()).toMatch(/C1/);
    expect($el.find('.f3-feature-list-class i').attr('class')).toContain('f3-i-protein');
    const $kind = $el.find('.f3-feature-list-kind select');
    expect(
      $kind
        .find('option')
        .map((_, o) => o.value)
        .get(),
    ).toContain('CDS');
    $kind.val('CDS').trigger('change');
    expect($el.find('.f3-feature-list-item')).toHaveLength(1);
    $el.find('[data-tab="primers"]').trigger('click');
    expect($el.find('.f3-feature-list-head h3').text()).toBe('Primers');
    expect($el.find('.f3-feature-list-kind').not('.f3-feature-list-cutters').prop('hidden')).toBe(
      true,
    );
    expect($el.find('.f3-feature-list-item')).toHaveLength(2);
    expect($el.find('.f3-feature-list-item').text()).toMatch(/\d+ nt/);
    expect($el.find('.f3-feature-list-item').text()).toMatch(/°C/);
    expect($el.find('.f3-feature-list-class i').attr('class')).toContain('f3-i-dna');
    $el.find('[data-tab="enzymes"]').trigger('click');
    await settle(40);
    expect($el.find('.f3-feature-list-head h3').text()).toBe('Enzymes');
    expect($el.find('.f3-feature-list-body').text().length).toBeGreaterThan(0);
  });
  it('keeps the side list searchable while show on map hides features, primers, and enzymes', async () => {
    start({
      auto_annotate: false,
      view: 'linear',
      restriction: {
        show: true,
        filter: 'all',
      },
    });
    await fv('load', PRIMER_GENBANK);
    await settle(80);
    const names = () => fv('get_features').map((feature) => feature.name);
    expect(names()).toEqual(expect.arrayContaining(['C1', 'Fwd1', 'Rev1']));
    expect($el.find('[data-role="show-map"]').prop('checked')).toBe(true);
    $el.find('[data-role="show-map"]').prop('checked', false).trigger('change');
    await settle(30);
    const drawn = () => fv('get_features', { visible: true }).map((feature) => feature.name);
    expect(names()).toContain('C1');
    expect(drawn()).not.toContain('C1');
    expect(names()).toEqual(expect.arrayContaining(['Fwd1', 'Rev1']));
    expect($el.find('.f3-feature-list-item')).toHaveLength(1);
    expect($el.find('.f3-feature-list-eye').attr('aria-pressed')).toBe('false');
    $el.find('[data-role="show-map"]').prop('checked', true).trigger('change');
    await settle(30);
    expect(names()).toContain('C1');
    $el.find('.f3-feature-list-eye').trigger('click');
    await settle(30);
    expect(names()).toContain('C1');
    expect(drawn()).not.toContain('C1');
    expect($el.find('.f3-feature-list-item')).toHaveLength(1);
    $el.find('[data-tab="primers"]').trigger('click');
    expect($el.find('.f3-feature-list-item')).toHaveLength(2);
    $el.find('[data-role="show-map"]').prop('checked', false).trigger('change');
    await settle(30);
    expect(names()).toEqual(expect.arrayContaining(['Fwd1', 'Rev1']));
    expect(drawn()).not.toEqual(expect.arrayContaining(['Fwd1', 'Rev1']));
    expect($el.find('.f3-feature-list-item')).toHaveLength(2);
    $el.find('.f3-feature-list-search input').val('Fwd').trigger('input');
    expect($el.find('.f3-feature-list-item')).toHaveLength(1);
    expect($el.find('.f3-feature-list-item').text()).toMatch(/Fwd1/);
    $el.find('.f3-feature-list-search input').val('').trigger('input');
    $el.find('[data-tab="enzymes"]').trigger('click');
    await settle(40);
    const enzyme_rows = () => $el.find('.f3-feature-list-item').length;
    const listed = enzyme_rows();
    expect(listed).toBeGreaterThan(0);
    expect($el.find('.f3-svg-site, .f3-site-hit').length).toBeGreaterThan(0);
    $el.find('[data-role="show-map"]').prop('checked', false).trigger('change');
    await settle(30);
    expect(enzyme_rows()).toBe(listed);
    expect($el.find('.f3-feature-list-item-hidden').length).toBe(listed);
    expect($el.find('.f3-svg-site, .f3-site-hit')).toHaveLength(0);
  });
  it('lists recognition sequences and filters single, double, and all cutters', async () => {
    const seq = `${'a'.repeat(5)}gaattc${'a'.repeat(10)}ggatcc${'a'.repeat(10)}gaattc${'a'.repeat(23)}`;
    let origin = 'ORIGIN\n';
    for (let i = 0; i < seq.length; i += 60) {
      const chunk = seq
        .slice(i, i + 60)
        .match(/.{1,10}/g)
        .join(' ');
      origin += `${String(i + 1).padStart(9, ' ')} ${chunk}\n`;
    }
    const record = `LOCUS       CUTS        ${seq.length} bp    DNA     linear   SYN 01-JAN-2020
FEATURES             Location/Qualifiers
ORIGIN
${origin}//
`;
    start({
      auto_annotate: false,
      view: 'linear',
      restriction: {
        show: true,
        filter: 'unique',
      },
    });
    await fv('load', record);
    await settle(80);
    const enzymes = () => new Set(fv('get_sites').map((site) => site.enzyme));
    expect(enzymes().has('BamHI')).toBe(true);
    expect(enzymes().has('EcoRI')).toBe(false);
    $el.find('[data-tab="enzymes"]').trigger('click');
    await settle(40);
    const $cutters = $el.find('[data-role="cutters"]');
    expect($cutters.val()).toBe('unique');
    expect($el.find('[data-role="filter"]').prop('hidden')).toBe(false);
    $el.find('.f3-feature-list-search input').val('GGATCC').trigger('input');
    expect($el.find('.f3-feature-list-item').text()).toMatch(/BamHI/);
    expect($el.find('.f3-feature-list-site').text()).toBe('GGATCC');
    expect($el.find('.f3-feature-list-cuts').text()).toBe('1\u00d7');
    expect($el.find('.f3-feature-list-item').text()).not.toMatch(/37\u00b0C/);
    expect($el.find('.f3-feature-list-item').attr('title')).toBe('Not heat inactivated');
    expect(fv('get_sites').some((site) => site.enzyme === 'BamHI')).toBe(true);
    $el.find('.f3-feature-list-eye').first().trigger('click');
    await settle(30);
    expect(fv('get_sites').some((site) => site.enzyme === 'BamHI')).toBe(false);
    expect($el.find('.f3-feature-list-item')).toHaveLength(1);
    expect($el.find('.f3-feature-list-eye').attr('aria-pressed')).toBe('false');
    $el.find('.f3-feature-list-eye').trigger('click');
    await settle(30);
    expect(fv('get_sites').some((site) => site.enzyme === 'BamHI')).toBe(true);
    $el.find('.f3-feature-list-search input').val('').trigger('input');
    $cutters.val('double').trigger('change');
    await settle(40);
    expect(enzymes().has('EcoRI')).toBe(true);
    expect(enzymes().has('BamHI')).toBe(false);
    $el.find('.f3-feature-list-search input').val('GAATTC').trigger('input');
    expect($el.find('.f3-feature-list-item').length).toBeGreaterThan(0);
    expect($el.find('.f3-feature-list-site').text()).toContain('GAATTC');
    expect($el.find('.f3-feature-list-enzyme').text()).toContain('EcoRI');
    expect($el.find('.f3-feature-list-cuts').first().text()).toBe('2\u00d7');
    expect($el.find('.f3-feature-list-item').first().attr('title')).toMatch(/65°C, 20 min/);
    expect($el.find('.f3-feature-list-item').first().attr('title')).toMatch(/overlapping CpG/);
    $cutters.val('all').trigger('change');
    await settle(40);
    expect(enzymes().has('EcoRI')).toBe(true);
    expect(enzymes().has('BamHI')).toBe(true);
    $el.find('[data-tab="features"]').trigger('click');
    expect($el.find('.f3-feature-list-cutters').prop('hidden')).toBe(true);
  });
  it('virtualizes the feature list', async () => {
    const count = 80;
    const features = Array.from({ length: count }, (_, i) => {
      const start = i * 3 + 1;
      return `     misc_feature    ${start}..${start + 1}\n                     /label=Feat${i}`;
    }).join('\n');
    const length = count * 3;
    const seq = 'a'.repeat(length);
    let origin = 'ORIGIN\n';
    for (let i = 0; i < seq.length; i += 60) {
      const chunk = seq
        .slice(i, i + 60)
        .match(/.{1,10}/g)
        .join(' ');
      origin += `${String(i + 1).padStart(9, ' ')} ${chunk}\n`;
    }
    const gb = `LOCUS       BIG${String(length).padStart(12, ' ')} bp    DNA     linear   SYN 01-JAN-2020
FEATURES             Location/Qualifiers
${features}
${origin}//
`;
    start({ auto_annotate: false, view: 'linear' });
    await fv('load', gb);
    await settle(80);
    const mounted = () => $el.find('.f3-feature-list-item');
    expect($el.find('.f3-feature-list-count').text()).toMatch(/80/);
    expect(mounted().length).toBeGreaterThan(0);
    expect(mounted().length).toBeLessThan(count);
    expect(mounted().first().text()).toContain('Feat0');
    expect(visible_range({ scroll: 60 * 48, height: 48 * 24, count })).toEqual({
      start: 52,
      end: 80,
    });
    const body = $el.find('.f3-feature-list-body')[0];
    body.scrollTop = 60 * 48;
    $el.find('.f3-feature-list-body').trigger('scroll');
    const names = mounted()
      .map((_, node) => node.textContent)
      .get();
    expect(names.some((name) => name.includes('Feat0'))).toBe(false);
    expect(names.some((name) => name.includes('Feat60'))).toBe(true);
  });
  it('keeps feature and enzyme controls in the side panel rather than the toolbar', async () => {
    await mount();
    expect($el.find('.f3-toolbar [aria-label="Restriction sites"]')).toHaveLength(0);
    expect($el.find('.f3-toolbar [aria-label="Features"]')).toHaveLength(0);
    expect($el.find('.f3-feature-list-tabs [data-tab="features"]')).toHaveLength(1);
    expect($el.find('.f3-feature-list-tabs [data-tab="enzymes"]')).toHaveLength(1);
  });
  it('stacks enzyme names in the Linear view like the Sequence view, so none overlap', async () => {
    await mount({
      view: 'linear',
      restriction: {
        show: true,
        filter: 'unique',
      },
    });
    const viewer = current_viewer;
    /** The whole track at a zoom, parsed: the enzyme names and the cut lines. */
    const track = (zoom) => {
      viewer.actions.set_zoom(zoom);
      const { markup } = viewer.current_view.build_markup(viewer.store.state, 0, 1e7, 1e7);
      const $svg = $('<div>').html(markup);
      const names = $svg
        .find('.f3-svg-site')
        .map((_, n) => ({
          text: n.textContent,
          x: +n.getAttribute('x'),
          y: +n.getAttribute('y'),
        }))
        .get();
      return {
        names,
        sites: $svg.find('.f3-site-hit').length,
      };
    };
    const overlapping = (names) =>
      names.filter((a, i) =>
        names.some(
          (b, j) =>
            j > i &&
            a.y === b.y &&
            a.x < b.x + b.text.length * 6.4 &&
            b.x < a.x + a.text.length * 6.4,
        ),
      );

    // Fully zoomed out: the cloning site is crammed, so names use several tiers and never collide.
    const crowded = track(0.01);
    expect(new Set(crowded.names.map((n) => n.y)).size).toBeGreaterThan(1);
    expect(overlapping(crowded.names)).toEqual([]);

    // Zoomed in far enough, every site gets its name.
    const close = track(4);
    expect(close.sites).toBeGreaterThan(10);
    expect(close.names).toHaveLength(close.sites);
    expect(overlapping(close.names)).toEqual([]);
  });
  it('draws a line at the start and end of a selection in every view', async () => {
    const edges = {
      sequence: '.f3-sel-edge',
      linear: '.f3-svg-sel-edge',
      circular: '.f3-svg-sel-edge',
    };
    for (const [view, selector] of Object.entries(edges)) {
      await mount({
        view,
      });
      fv('select', 3, 10); // inside the first row, which jsdom always renders
      await settle(60);
      expect($el.find(selector), view).toHaveLength(2);
      if (view === 'circular') {
        const html = $el.find('.f3-svg').html();
        expect(html.indexOf('f3-svg-sel')).toBeGreaterThan(html.indexOf('f3-feat'));
      }
      stop();
    }
  });
  it('blinks a single-position cursor the full height of a selection', async () => {
    const length_of = (node) => {
      const dx = +node.getAttribute('x2') - +node.getAttribute('x1');
      const dy = +node.getAttribute('y2') - +node.getAttribute('y1');
      return Math.hypot(dx, dy);
    };
    for (const view of ['sequence', 'linear', 'circular']) {
      await mount({
        view,
      });
      fv('select', 3, 10);
      await settle(60);
      const edge_sel = view === 'sequence' ? '.f3-sel-edge' : '.f3-svg-sel-edge';
      const caret_sel = view === 'sequence' ? '.f3-caret' : '.f3-svg-caret';
      const edge = $el.find(edge_sel)[0];
      const span = view === 'sequence' ? edge.style.height : length_of(edge);
      // Place the cursor inside that same span (clearing would leave it on the end boundary).
      current_viewer.actions.begin_select(4);
      await settle(60);
      const caret = $el.find(caret_sel);
      expect(caret, view).toHaveLength(1);
      if (view === 'sequence') expect(caret[0].style.height).toBe(span);
      else expect(length_of(caret[0])).toBeCloseTo(span, 1); // coordinates are written to 2 decimals
      stop();
    }
  });
  it('draws both strands of DNA in the Linear view once zoomed in', async () => {
    await mount({
      view: 'linear',
    });
    const viewer = current_viewer;
    const seq = viewer.store.state.record.seq;
    const paint = (zoom) => {
      viewer.actions.set_zoom(zoom);
      const { markup } = viewer.current_view.build_markup(viewer.store.state, 0, 1e7, 1e7);
      return $('<div>').html(markup);
    };
    const text = (nodes) =>
      nodes
        .map((_, n) => n.textContent)
        .get()
        .join('');
    const pair = (base) => ({ A: 'T', T: 'A', G: 'C', C: 'G' })[base] ?? base;
    const letters = paint(12);
    const top = letters.find('.f3-svg-base:not(.f3-svg-comp)');
    const lower = letters.find('.f3-svg-base.f3-svg-comp');
    expect(text(top)).toBe(String(seq));
    expect(text(lower)).toBe([...seq].map(pair).join(''));
    expect(+lower[0].getAttribute('y') - +top[0].getAttribute('y')).toBe(18);
    // One step further out the two strands are colored bars, still paired.
    const strips = paint(3);
    const upper_bars = strips.find('.f3-svg-strip:not(.f3-svg-comp)');
    const lower_bars = strips.find('.f3-svg-strip.f3-svg-comp');
    expect(upper_bars).toHaveLength(seq.length);
    expect(lower_bars).toHaveLength(seq.length);
    expect(lower_bars[0].getAttribute('class')).toContain(`f3-r-${pair(seq.base(0))}`);
    expect(+lower_bars[0].getAttribute('y') - +upper_bars[0].getAttribute('y')).toBe(6);
  });
  it('bolds the GC percentage when the content is high', async () => {
    start({
      auto_annotate: false,
    });
    await fv('load', TINY_GENBANK);
    await settle(60);
    const gc = () =>
      $el
        .find('.f3-facts dt')
        .filter((_, node) => node.textContent === 'GC content')
        .next('dd');
    // The whole record is 53.3% GC: shown, but not bold.
    expect(gc().text()).toBe('53.3%');
    expect(gc().find('b')).toHaveLength(0);
    fv('select', 1, 20); // the GC-only prefix
    await settle(60);
    expect(gc().text()).toBe('100.0%');
    expect(gc().find('b')).toHaveLength(1);
    fv('select', 51, 60); // the poly-T tail
    await settle(60);
    expect(gc().text()).toBe('0.0%');
    expect(gc().find('b')).toHaveLength(0);
  });
  it('colors the melting temperature from cold to hot', async () => {
    await mount({
      view: 'sequence',
    });
    const tm_of = (start, end) => {
      fv('select', start, end);
      return $el.find('.f3-tm');
    };
    const short = tm_of(1, 12); // few bases: cold
    expect(short).toHaveLength(1);
    expect(short.attr('style')).toContain('hsl(');
    const cold = short.attr('style');
    const hot = tm_of(1, 40).attr('style'); // more bases: hotter, so a different color
    expect(hot).not.toBe(cold);
  });
  it('continues a circular sequence on its last row with its start again, faded', async () => {
    const loop = () => $el.find('.f3-bases-loop:not(.f3-bases-comp)');

    // 60 bp in rows of 40: the last row holds 20 bases and has room for 20 more.
    start({
      auto_annotate: false,
      view: 'sequence',
      bases_per_line: 40,
    });
    await fv('load', TINY_GENBANK.replace('linear', 'circular'));
    await settle(60);
    const seq = fv('get_record').seq;
    expect($el.find('.f3-row-wrap')).toHaveLength(0); // no separate row
    expect($el.find('.f3-row')).toHaveLength(2);
    expect(loop()).toHaveLength(1);
    expect(loop().closest('.f3-row').find('.f3-gutter').text()).toBe('41'); // the last row
    expect(loop().text()).toBe(seq.slice(0, 20).toUpperCase());
    expect($el.find('.f3-loop .f3-loop-mark')).toHaveLength(1); // the "origin" seam mark
    // With the complement on, the seam spans both strands: two line heights and the gap between.
    expect(parseFloat($el.find('.f3-loop')[0].style.height)).toBeGreaterThan(22 * 2 - 1);
    // The complementary strand loops too.
    expect($el.find('.f3-bases-loop.f3-bases-comp')).toHaveLength(1);

    // A last row that is exactly full has no room, and a linear sequence just ends.
    start({
      bases_per_line: 30,
    });
    await settle(60);
    expect(loop()).toHaveLength(0);
    start({
      bases_per_line: 40,
    });
    await fv('load', TINY_GENBANK);
    await settle(60);
    expect(loop()).toHaveLength(0);
  });
  it('marks the origin at the top of the circular map', async () => {
    start({
      auto_annotate: false,
      view: 'circular',
    });
    await fv('load', TINY_GENBANK.replace('linear', 'circular'));
    await settle(60);
    const origin = $el.find('.f3-svg-origin');
    expect(origin).toHaveLength(1);
    expect(origin.find('.f3-svg-origin-flag')).toHaveLength(1); // an arrow, no line
    expect(origin.find('line')).toHaveLength(0);
    expect(origin.find('title').text()).toContain('base 1');
  });
  describe('find bar', () => {
    const open = async (view = 'linear') => {
      start({
        auto_annotate: false,
        view,
      });
      await fv('load', TINY_GENBANK);
      await settle(60);
      $el.find('.f3-toolbar [aria-label="Find sequence"]').trigger('click');
    };
    const type = async (text) => {
      $el.find('.f3-search-input').val(text).trigger('input');
      await settle(220);
    };
    const count = () => $el.find('.f3-search-count').text();
    it('has an x inside the box that appears with text and clears it', async () => {
      await open();
      const $clear = $el.find('.f3-search-clear');
      expect(
        $el.find('.f3-search-field .f3-search-input, .f3-search-field .f3-search-clear'),
      ).toHaveLength(2);
      expect($clear.css('display')).toBe('none');
      await type('GCGC');
      expect($clear.css('display')).not.toBe('none');
      expect(Number(count().replace(/,/g, ''))).toBeGreaterThan(0);
      $clear.trigger('click');
      expect($el.find('.f3-search-input').val()).toBe('');
      expect($clear.css('display')).toBe('none');
      expect(count()).toBe('');
      expect(fv('get_record')).toBeTruthy();
    });
    it('Escape clears the text first, then closes the bar', async () => {
      await open();
      await type('GCGC');
      const press = () =>
        $el.find('.f3-search-input').trigger(
          $.Event('keydown', {
            key: 'Escape',
          }),
        );
      press();
      expect($el.find('.f3-search-input').val()).toBe('');
      expect($el.find('.f3-searchbar').css('display')).not.toBe('none');
      press();
      expect($el.find('.f3-searchbar').css('display')).toBe('none');
    });
    const mode_select = () => $el.find('.f3-searchbar .f3-field-select');
    const set_mode = (name) => mode_select().val(name).trigger('change');
    it('has a Mode dropdown (DNA or Protein) that decides how a sequence is read', async () => {
      await open('sequence');
      expect($el.find('.f3-search-mode').text()).toMatch(/^Mode/);
      expect(mode_select().val()).toBe('dna');

      // MASEEL = codons 21..38 of the CDS (M A S E E L K D D *): not DNA, so DNA mode finds nothing.
      await type('MASEEL');
      expect(count()).toBe('0');
      set_mode('protein');
      expect(mode_select().val()).toBe('protein');
      expect(count()).toBe('1');
      expect($el.find('.f3-hl-hit-current, .f3-hl-hit').length).toBeGreaterThan(0);

      // Reading it back from the DNA: the selected bases translate to the peptide.
      $el.find('.f3-search-input').trigger(
        $.Event('keydown', {
          key: 'Enter',
        }),
      );
      await settle(60);
      expect(fv('get_selection')).toMatchObject({
        start: 21,
        end: 38,
      });
      expect($el.find('.f3-panel').text()).toMatch(/Length\s*6 aa/);

      // "AS" is valid in both modes: the switch decides.
      await type('AS');
      expect(Number(count().replace(/,/g, ''))).toBeGreaterThan(0);
      set_mode('dna');
      expect(count()).not.toBe('1'); // as DNA it is something else (or nothing)
    });
    it('finds features and enzymes by name, in either mode', async () => {
      await open('sequence');
      await type('p1'); // the promoter P1 (1..20)
      expect(count()).toBe('1');
      $el.find('.f3-search-input').trigger(
        $.Event('keydown', {
          key: 'Enter',
        }),
      );
      await settle(60);
      expect(fv('get_selection')).toMatchObject({
        start: 1,
        end: 20,
      }); // selected as a feature
      expect(fv('get_selection').feature_id).toBeTruthy();
      set_mode('protein');
      expect(count()).toBe('1');
      await type('zzzz');
      expect(count()).toBe('0');
    });
    it('highlights the matching part of a name wherever it is drawn', async () => {
      await open('sequence');
      await type('p1'); // P1 is the promoter, found by its name
      expect($el.find('.f3-search-count').text()).toBe('1');
      expect($el.find('.f3-bar .f3-mark').first().text()).toBe('P1');
      // Part of a longer name: only the matching letters.
      await type('c1');
      expect($el.find('.f3-bar .f3-mark').first().text()).toBe('C1');
      for (const view of ['linear', 'circular']) {
        fv('set_view', view);
        await settle(60);
        expect($el.find('.f3-svg-mark').length, view).toBeGreaterThan(0);
        expect($el.find('.f3-svg-mark').first().text().toLowerCase(), view).toBe('c1');
      }

      // A DNA search marks nothing, and closing the search clears the marks.
      await type('GCGC');
      expect($el.find('.f3-mark, .f3-svg-mark')).toHaveLength(0);
      await type('c1');
      $el.find('.f3-search-input').trigger(
        $.Event('keydown', {
          key: 'Escape',
        }),
      );
      $el.find('.f3-search-input').trigger(
        $.Event('keydown', {
          key: 'Escape',
        }),
      );
      await settle(60);
      expect($el.find('.f3-mark, .f3-svg-mark')).toHaveLength(0);
    });
    it('says when nothing is found', async () => {
      await open();
      await type('12');
      expect(count()).toBe('0');
      expect($el.find('.f3-search-count').hasClass('f3-search-bad')).toBe(true);
    });
  });
  it('draws no chevrons inside features that span several rows', async () => {
    // CDS 21..50 on 30-base rows: it starts in row 1 and runs into row 2.
    start({
      auto_annotate: false,
      view: 'sequence',
      bases_per_line: 30,
    });
    await fv('load', TINY_GENBANK);
    await settle(60);
    const cds = $el
      .find('.f3-bar[data-fid]')
      .filter((_, bar) => bar.getAttribute('aria-label').startsWith('C1'));
    expect(cds).toHaveLength(2);
    // Features carry no chevrons inside their bars, however many rows they span.
    expect($el.find('.f3-bar-cont, .f3-bar-dir-fwd, .f3-bar-dir-rev')).toHaveLength(0);
  });
  it('draws primers as a line with a tick at the 3 prime end and their Tm, in every view', async () => {
    expect(PRIMER_GENBANK).toContain('primer_bind');
    // One strand drawn: the primers' tracks are above and below it, other features below.
    start({
      auto_annotate: false,
      view: 'sequence',
      bases_per_line: 30,
      complement: false,
    });
    await fv('load', PRIMER_GENBANK);
    await settle(60);
    const bars = (cls) => $el.find(`.f3-bar.f3-primer${cls}`);
    expect(bars('')).toHaveLength(2);
    expect(bars('.f3-primer-fwd.f3-primer-tick')).toHaveLength(1);
    expect(bars('.f3-primer-rev.f3-primer-tick')).toHaveLength(1);
    expect(bars('.f3-primer-head')).toHaveLength(2);
    expect(bars('.f3-primer-fwd').text()).toMatch(/Fwd1 · \d+ °C/);
    expect(bars('.f3-primer-rev').text()).toMatch(/Rev1 · \d+ °C/);
    // The forward primer sits above the bases and the reverse one below, line nearest the bases.
    const top = (node) => parseFloat(node.style.top);
    const bases_top = top($el.find('.f3-row .f3-bases')[0]);
    const over = bars('.f3-primer-over');
    const under = bars('.f3-primer-under');
    expect(over).toHaveLength(1);
    expect(over.is('.f3-primer-fwd')).toBe(true);
    expect(top(over[0]) + 14).toBeLessThanOrEqual(bases_top);
    expect(under).toHaveLength(1);
    // Reverse primers have their own track, between the sequence and the other features.
    const cds_in_row = $el
      .find('.f3-bar[data-fid]:not(.f3-primer)')
      .filter((_, bar) => bar.getAttribute('aria-label').startsWith('C1') && top(bar) > bases_top);
    expect(top(under[0])).toBeLessThan(Math.max(...cds_in_row.toArray().map(top)));
    expect(under.is('.f3-primer-rev')).toBe(true);
    // Primers are not arrows, and other features are not drawn as primers.
    expect($el.find('.f3-primer.f3-bar-fwd, .f3-primer.f3-bar-rev')).toHaveLength(0);
    // The CDS (21..40) crosses a row break, so it has two pieces.
    expect($el.find('.f3-bar[data-fid]:not(.f3-primer)')).toHaveLength(2);
    fv('set_view', 'linear');
    await settle(60);
    expect($el.find('.f3-feat.f3-primer')).toHaveLength(2);
    expect($el.find('.f3-svg-primer-label').text()).toMatch(
      /Fwd1 · \d+ °CRev1 · \d+ °C|Rev1 · \d+ °CFwd1 · \d+ °C/,
    );
    // The forward primer's line is above the reverse one's, and the sequence is between them.
    const line_y = (name) =>
      parseFloat(
        $el
          .find('.f3-feat.f3-primer')
          .filter((_, g) => g.textContent.startsWith(name))
          .find('.f3-svg-primer-line')
          .attr('y1'),
      );
    expect(line_y('Fwd1')).toBeLessThan(line_y('Rev1'));
    const bar_y = parseFloat(
      $el
        .find('.f3-feat:not(.f3-primer) .f3-svg-bar')
        .first()
        .attr('d')
        .match(/M[\d.]+,?\s*([\d.]+)/)[1],
    );
    expect(line_y('Rev1')).toBeLessThan(bar_y);
    // One line and one 3' arrowhead per primer.
    expect($el.find('.f3-feat.f3-primer .f3-svg-primer-line')).toHaveLength(2);
    expect($el.find('.f3-feat.f3-primer .f3-svg-primer-arrow')).toHaveLength(2);
    expect($el.find('.f3-feat.f3-primer').attr('aria-label')).toMatch(/°C/);
    fv('set_view', 'circular');
    await settle(60);
    expect($el.find('.f3-feat.f3-primer')).toHaveLength(2);
    expect($el.find('.f3-feat.f3-primer .f3-svg-primer-arrow')).toHaveLength(2);
    expect($el.find('.f3-feat.f3-primer').first().attr('aria-label')).toMatch(/°C/);
  });
  it('draws a primer too short to see at the zoom as an arrow with its name beside it', async () => {
    start({ auto_annotate: false, view: 'linear' });
    await fv('load', `>long\n${'ACGT'.repeat(1500)}\n`);
    await settle(60);
    fv('add_features', [
      { start: 11, end: 30, type: 'primer_bind', name: 'F1' },
      { start: 3001, end: 3020, type: 'primer_bind', strand: -1, name: 'R1' },
    ]);
    await settle(60);
    const markers = $el.find('.f3-feat.f3-primer-marker');
    expect(markers).toHaveLength(2);
    expect(markers.find('.f3-svg-primer-marker')).toHaveLength(2);
    expect(markers.text()).toMatch(/F1 · \d+ °C/);
    fv('set_zoom', 8);
    const scroller = $el.find('.f3-lin')[0];
    scroller.scrollLeft = 0;
    scroller.dispatchEvent(new Event('scroll'));
    await settle(60);
    expect($el.find('.f3-primer-marker')).toHaveLength(0);
    expect($el.find('.f3-svg-primer-line').length).toBeGreaterThan(0);
  });
  it('deduplicates exact duplicate features idempotently in add_feature / add_features', async () => {
    const added_events = [];
    await mount({
      view: 'linear',
      on_feature_add: (detail) => added_events.push(detail.features.length),
    });
    const before = fv('get_record').features.length;
    const spec = { start: 10, end: 40, type: 'misc_feature', name: 'My motif', color: '#123456' };
    const first = fv('add_feature', spec);
    const second = fv('add_feature', spec);
    expect(second.id).toBe(first.id);
    expect(fv('get_record').features).toHaveLength(before + 1);
    expect(added_events).toEqual([1]);
    // Batch with an internal duplicate + a distinct feature on the same span.
    const batch = fv('add_features', [
      spec,
      { start: 10, end: 40, type: 'misc_feature', name: 'Different name', color: '#123456' },
      { start: 10, end: 40, type: 'misc_feature', name: 'Different name', color: '#123456' },
    ]);
    expect(batch[0].id).toBe(first.id);
    expect(batch[1].id).toBe(batch[2].id);
    expect(batch[1].id).not.toBe(first.id);
    expect(fv('get_record').features).toHaveLength(before + 2);
    expect(added_events).toEqual([1, 1]);
  });
  it('hides a feature from the right-click menu, in every view', async () => {
    for (const view of ['linear', 'circular', 'sequence']) {
      document.body.innerHTML = '';
      start({ auto_annotate: false, view });
      await fv('load', TINY_GENBANK);
      await settle(60);
      const $feat = $el.find('[data-fid]:not(input)').first();
      expect($feat.length, view).toBeGreaterThan(0);
      const before = $el.find('[data-fid]:not(input)').length;
      $feat[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      const $hide = $el
        .find('.f3-ctx-menu button')
        .filter((i, b) => /Hide feature/.test(b.textContent));
      expect($hide.length, view).toBe(1);
      $hide[0].click();
      await settle(60);
      expect($el.find('[data-fid]:not(input)').length, view).toBeLessThan(before);
    }
  });
  it('loops the Linear view in infinite mode: three copies wide, jumping back to the middle one', async () => {
    start({ auto_annotate: false, view: 'linear', infinite: true });
    await fv('load', `>long\n${'ACGT'.repeat(500)}\n`);
    await settle(60);
    fv('set_zoom', 8);
    await settle(60);
    const scroller = $el.find('.f3-lin')[0];
    const period = 2000 * 8 + 32;
    expect($el.find('.f3-lin-content')[0].style.width).toBe(`${period * 3}px`);
    expect($el.find('.f3-lin.f3-lin-infinite')).toHaveLength(1);
    // Scrolling off the left of the middle copy lands in the same place one period further on.
    scroller.scrollLeft = period - 100;
    scroller.dispatchEvent(new Event('scroll'));
    expect(scroller.scrollLeft).toBe(period * 2 - 100);
    // At the seam both ends of the sequence are drawn, one SVG per copy.
    await settle(60);
    expect($el.find('.f3-lin-stage > svg')).toHaveLength(2);
    // The button in the zoom controls turns it off, and shows it is on.
    const loop = $el.find('.f3-zoom [data-f3-action="toggle_infinite"]')[0];
    expect(loop.getAttribute('aria-pressed')).toBe('true');
    loop.click();
    await settle(30);
    expect(fv('get_infinite')).toBe(false);
    expect(loop.getAttribute('aria-pressed')).toBe('false');
    fv('set_infinite', false);
    await settle(30);
    expect($el.find('.f3-lin-content')[0].style.width).toBe(`${period}px`);
    expect(fv('get_infinite')).toBe(false);
  });
  it('folds the sites of a very crowded spot into one "+N" label that zooms in when clicked', async () => {
    // The multiple cloning site of pEGFP-N1, squeezed into a short sequence.
    const mcs =
      'AAAAAAAAAAGCTAGCGCTACCGGACTCAGATCTCGAGCTCAAGCTTCGAATTCTGCAGTCGACGGTACCGCGGGCCCGGGATCCACCGGTCGCCACCAAAAAAAAAA';
    start({
      auto_annotate: false,
      view: 'linear',
      restriction: {
        show: true,
        filter: 'all',
      },
    });
    await fv('load', `>mcs\n${mcs}\n`);
    await settle(80);
    const names = $el.find('.f3-svg-site');
    const more = $el.find('.f3-more-hit');
    expect(names.length).toBeGreaterThan(5);
    expect(more.length).toBeGreaterThan(0);
    const folded = more
      .find('.f3-svg-site-more')
      .toArray()
      .map((label) => {
        expect(label.textContent).toMatch(/^\+\d+$/);
        return parseInt(label.textContent.slice(1), 10);
      })
      .reduce((sum, count) => sum + count, 0);
    // Every site keeps its line; the folded ones are drawn thinner and carry no name.
    const lines = $el.find('.f3-site-hit .f3-svg-site-line');
    expect(lines).toHaveLength(names.length + folded);
    expect(lines.filter('.f3-svg-site-line-more')).toHaveLength(folded);
    expect(more.first().find('title').text()).toMatch(/zoom in/);
    const before = $el.find('.f3-zoom input[type=range]').val();
    more.first().trigger('click');
    await settle(80);
    expect($el.find('.f3-zoom input[type=range]').val()).not.toBe(before);
  });
  it('fades everything but the hovered enzyme, keeping all of its sites bright', async () => {
    // EcoRI cuts twice, BamHI once.
    const seq = `AAAAAAAAAAGAATTCAAAAAAAAAAGGATCCAAAAAAAAAAGAATTCAAAAAAAAAA`;
    for (const view of ['sequence', 'linear']) {
      start({
        auto_annotate: false,
        view,
        restriction: {
          show: true,
          filter: 'all',
        },
      });
      await fv('load', `>two\n${seq}\n`);
      await settle(80);
      const hover = (node, type) =>
        node.dispatchEvent(
          new MouseEvent(type, {
            bubbles: true,
            relatedTarget: null,
          }),
        );
      const eco = $el.find('[data-enzyme="EcoRI"]');
      expect(eco.length).toBeGreaterThanOrEqual(2); // both cut sites carry the enzyme
      expect($el.find('[data-enzyme="BamHI"]').length).toBeGreaterThanOrEqual(1);
      hover(eco[0], 'mouseover');
      const root = $el.find('.f3');
      expect(root.hasClass('f3-enz-focus')).toBe(true);
      // Each site has its recognized bases (and, in the Linear view, its cut) ready to light up.
      const recog = view === 'linear' ? '.f3-svg-recog' : '.f3-hl-recog';
      // (The Sequence view draws one per row a site touches, so it can be more than one per site.)
      expect($el.find(`${recog}[data-sid^="EcoRI:"]`).length).toBeGreaterThanOrEqual(2);
      expect($el.find(`${recog}[data-sid^="BamHI:"]`).length).toBeGreaterThanOrEqual(1);
      if (view === 'linear') {
        const first = $el.find('.f3-svg-recog[data-sid^="EcoRI:"]').first();
        expect(first.find('.f3-svg-recog-band')).toHaveLength(1);
        expect(first.find('.f3-svg-recog-cut')).toHaveLength(1);
      }
      // The rule that keeps this enzyme bright names it, so every one of its sites stays lit.
      expect(root.find('style').text()).toContain('[data-enzyme="EcoRI"]');
      expect(root.find('style').text()).toContain('[data-sid^="EcoRI:"]');
      expect(root.find('style').text()).not.toContain('BamHI');
      hover(eco[0], 'mouseout');
      expect(root.hasClass('f3-enz-focus')).toBe(false);
      expect(root.find('style').text()).toBe('');
    }
  });
  it('puts the find bar above the view only, so the info panel does not move', async () => {
    await mount({
      view: 'linear',
    });
    expect($el.find('.f3-stage > .f3-searchbar + .f3-views')).toHaveLength(1);
    expect($el.find('.f3-panel .f3-searchbar, .f3 > .f3-searchbar')).toHaveLength(0);
  });
  it('has a "View as" dropdown for Circular, Linear and Sequence that follows the view', async () => {
    start({
      auto_annotate: false,
      view: 'circular',
    });
    await fv('load', TINY_GENBANK);
    await settle(60);
    const $select = $el.find('.f3-view-field .f3-field-select');
    expect($el.find('.f3-view-field').text()).toMatch(/^View as/);
    expect(
      $select
        .find('option')
        .map((_, o) => o.textContent)
        .get(),
    ).toEqual(['Circular', 'Linear', 'Sequence']);
    expect($select.val()).toBe('circular');
    $select.val('sequence').trigger('change');
    expect(fv('get_view')).toBe('sequence');
    fv('set_view', 'linear');
    expect($select.val()).toBe('linear');
  });
  it('keeps the zoom controls inside the Linear view, not in the top bar', async () => {
    await mount({
      view: 'linear',
    });
    expect($el.find('.f3-toolbar [aria-label="Zoom in"]')).toHaveLength(0);
    expect($el.find('.f3-views > .f3-zoom [aria-label="Zoom in"]')).toHaveLength(1);
    fv('set_view', 'circular');
    expect($el.find('[aria-label="Zoom in"]')).toHaveLength(0);
    fv('set_view', 'linear');
    expect($el.find('[aria-label="Zoom in"]')).toHaveLength(1);
    expect($el.find('.f3-rotate')).toHaveLength(0); // the rotation slider is the map's
  });
  it('flips the floating navigator vertical when the map is narrow', async () => {
    await mount({
      view: 'linear',
    });
    const views = $el.find('.f3-views')[0];
    let w = 600;
    let h = 400;
    Object.defineProperty(views, 'clientWidth', { get: () => w, configurable: true });
    Object.defineProperty(views, 'clientHeight', { get: () => h, configurable: true });
    window.dispatchEvent(new Event('resize'));
    expect(views.classList.contains('f3-nav-vertical')).toBe(false);
    expect(views.classList.contains('f3-nav-short')).toBe(false);
    w = 260;
    window.dispatchEvent(new Event('resize'));
    expect(views.classList.contains('f3-nav-vertical')).toBe(true);
    expect(views.classList.contains('f3-nav-short')).toBe(false);
    h = 260;
    window.dispatchEvent(new Event('resize'));
    expect(views.classList.contains('f3-nav-vertical')).toBe(true);
    expect(views.classList.contains('f3-nav-short')).toBe(true);
    w = 420;
    h = 400;
    window.dispatchEvent(new Event('resize'));
    expect(views.classList.contains('f3-nav-vertical')).toBe(false);
    expect(views.classList.contains('f3-nav-short')).toBe(false);
  });
  it('zooms the linear view with the slider, buttons and zoom-to-selection', async () => {
    await mount({
      view: 'linear',
    });
    const width = () => $el.find('.f3-lin-content').width();
    const fit = width();
    $el.find('[aria-label="Zoom in"]').trigger('click');
    expect(width()).toBeGreaterThan(fit * 1.5);
    $el.find('[aria-label="Fit to window"]').trigger('click');
    expect(width()).toBe(fit);
    const slider = $el.find('.f3-zoom-slider');
    slider.val(1000).trigger('input');
    const max = width();
    expect(max).toBeGreaterThan(fit * 10);
    // Zooming in stops once a nucleotide is 10px wide.
    const bases = fv('get_record').seq.length;
    expect((max - 32) / bases).toBeCloseTo(10, 5);
    slider.val(0).trigger('input');
    expect(width()).toBe(fit);

    // Zoom to a selection: the selected bases now fill most of the viewport.
    fv('select', 100, 140);
    $el.find('[aria-label="Zoom to selection"]').trigger('click');
    const per_base = (width() - 2 * 24) / fv('get_record').seq.length;
    expect(per_base * 41).toBeGreaterThan(0.5 * $el.find('.f3-lin').width());
  });
  it('hides linear-view features past 500 in the window and says to zoom in', async () => {
    const count = 501;
    const span = 10;
    const length = count * span;
    let table = '';
    for (let i = 0; i < count; i++) {
      const start = i * span + 1;
      table += `     misc_feature    ${start}..${start + 4}\n                     /label=F${i}\n`;
    }
    const gb = `LOCUS       MANY        ${length} bp    DNA     linear   SYN 01-JAN-2020
FEATURES             Location/Qualifiers
${table}ORIGIN
${'a'.repeat(length)}
//
`;
    start({
      auto_annotate: false,
      view: 'linear',
    });
    await fv('load', gb);
    await settle(80);
    expect(fv('get_features')).toHaveLength(count);
    expect($el.find('.f3-lin .f3-feat')).toHaveLength(0);
    const $note = $el.find('.f3-lin-note');
    expect($note.text()).toMatch(/too many features to show/i);
    expect($note.text()).toMatch(/zoom in/i);
    expect($note.css('display')).not.toBe('none');
    // The message sits above the ruler, not across it.
    const axis = current_viewer.current_view.offsetTop + 32;
    expect(parseFloat($note.css('top'))).toBeLessThan(axis);

    // Clicking it zooms in far enough to read the features, and stops short of the closest zoom.
    const fit = $el.find('.f3-lin-content').width();
    $note.trigger('click');
    await settle(60);
    const shown = $el.find('.f3-lin .f3-feat').length;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThanOrEqual(500);
    expect($el.find('.f3-lin-note').css('display')).toBe('none');
    const per_base = ($el.find('.f3-lin-content').width() - 32) / length;
    expect($el.find('.f3-lin-content').width()).toBeGreaterThan(fit);
    expect(per_base).toBeGreaterThan(1);
    expect(per_base).toBeLessThan(10);
  });
  it('zooms a clicked linear-view feature to about 80% of the width', async () => {
    start({
      auto_annotate: false,
      view: 'linear',
    });
    await fv('load', TINY_GENBANK);
    await settle(60);
    const id = $el.find('.f3-lin [data-fid]').first().attr('data-fid');
    $el.find(`.f3-lin [data-fid="${id}"]`).trigger('click');
    expect(fv('get_selection')).toMatchObject({
      feature_id: id,
      start: 1,
      end: 20,
    });
    $el.find(`.f3-lin [data-fid="${id}"]`).trigger('dblclick');
    const view = current_viewer.current_view;
    const feature = fv('get_features').find((f) => f.id === id);
    const span = feature.end - feature.start;
    const viewport = view.viewport_width();
    const { max } = zoom_limits(fv('get_record').seq.length, viewport);
    const expected = Math.min(max, (viewport * 0.8) / span);
    expect(view.zoom()).toBeCloseTo(expected, 5);
  });
  describe('sequence box in the info panel', () => {
    const copy_stub = () => {
      document.execCommand = vi.fn(() => true);
    };
    it('shows the selected DNA, switches to protein and back', async () => {
      await mount();
      // With nothing selected the box offers the whole record, DNA only.
      expect($el.find('.f3-seqbox-body i').length).toBeGreaterThan(0);
      expect($el.find('.f3-seqbox [data-mode="protein"]').prop('disabled')).toBe(true);
      fv('select', 1, 12);
      const $card = $el.find('.f3-panel .f3-seqbox');
      expect($card).toHaveLength(1);
      expect($card.find('.f3-seqbox-body').text().replace(/\s/g, '')).toBe(
        fv('get_record').seq.slice(0, 12),
      );
      $card.find('[data-mode="protein"]').trigger('click');
      expect($card.find('.f3-seqbox-body').text()).toMatch(/^[A-Z*]{4}$/);
      $card.find('[data-mode="dna"]').trigger('click');
      expect($card.find('.f3-seqbox-body i').length).toBe(12);
    });
    it('shows the reverse complement and copies it', async () => {
      copy_stub();
      await mount();
      fv('select', 1, 12);
      const $card = $el.find('.f3-seqbox');
      $card.find('[data-role="revcomp"]').trigger('click');
      const dna = fv('get_record').seq.slice(0, 12);
      const expected = [...dna]
        .reverse()
        .map(
          (b) =>
            ({
              A: 'T',
              T: 'A',
              C: 'G',
              G: 'C',
            })[b] ?? b,
        )
        .join('');
      expect($card.find('.f3-seqbox-body').text().replace(/\s/g, '')).toBe(expected);
      expect($card.find('[data-role="revcomp"]').attr('aria-pressed')).toBe('true');
      expect($card.find('[data-mode="dna"]').hasClass('f3-active')).toBe(true);
      const copied = [];
      document.execCommand = vi.fn(() => {
        copied.push(document.querySelector('textarea')?.value);
        return true;
      });
      $card.find('[data-role="copy"]').trigger('click');
      await settle(20);
      expect(copied[0]).toBe(expected);
      expect($card.find('[data-role="copy"] i').attr('class')).toContain('f3-i-check');
    });
    it('disables the protein view when fewer than three bases are selected', async () => {
      await mount();
      fv('select', 1, 2);
      expect($el.find('.f3-seqbox [data-mode="protein"]').prop('disabled')).toBe(true);
    });
    it('copy button turns into a check mark, then back', async () => {
      copy_stub();
      await mount();
      fv('select', 1, 12);
      const $button = $el.find('.f3-seqbox [data-role="copy"]');
      expect($button.find('i').attr('class')).toContain('f3-i-copy');
      $button.trigger('click');
      await settle(20);
      expect($button.find('i').attr('class')).toContain('f3-i-check');
      expect($button.hasClass('f3-copied')).toBe(true);
      await settle(1700);
      expect($button.find('i').attr('class')).toContain('f3-i-copy');
    });
    it('has just DNA and Protein modes, with icons, and reverse complement inside DNA', async () => {
      await mount();
      fv('select', 1, 12);
      const $box = $el.find('.f3-seqbox');
      expect(
        $box
          .find('[data-mode]')
          .map((_, n) => n.dataset.mode)
          .get(),
      ).toEqual(['dna', 'protein']);
      expect($box.find('[data-mode="dna"] i').attr('class')).toContain('f3-i-dna');
      expect($box.find('[data-mode="protein"] i').length).toBe(1);
      expect($box.find('[data-role="revcomp"]')).toHaveLength(1);

      // The toggle is an icon only, and belongs to DNA: hidden in Protein mode.
      expect($box.find('[data-role="revcomp"]').text().trim()).toBe('');
      expect($box.find('[data-role="revcomp"]').prop('hidden')).toBe(false);
      $box.find('[data-mode="protein"]').trigger('click');
      expect($box.find('[data-role="revcomp"]').prop('hidden')).toBe(true);
      $box.find('[data-mode="dna"]').trigger('click');
      expect($box.find('[data-role="revcomp"]').prop('hidden')).toBe(false);
    });
    it('shows the six reading frames in a compact strip and jumps to the longest open frame', async () => {
      await mount();
      // Frame +1 hits immediate stop codons (TAA), while frame +3 has an open stretch of 8 aa.
      const seq = 'TAA'.repeat(2) + 'CC' + 'GCT'.repeat(8);
      await fv('load', `>frames\n${seq}\n`);
      await settle();
      fv('select', 1, seq.length);
      const $box = $el.find('.f3-seqbox');
      $box.find('[data-mode="protein"]').trigger('click');

      const $strip = $box.find('.f3-seqbox-framepick');
      expect($strip.prop('hidden')).toBe(false);
      expect(
        $strip
          .find('button')
          .map((_, n) => n.textContent)
          .get(),
      ).toEqual(['+1', '+2', '+3', '\u22121', '\u22122', '\u22123']);
      expect($strip.find('.f3-seqbox-framepick-sep')).toHaveLength(1);
      expect($strip.find('button.f3-longest').length).toBeGreaterThanOrEqual(1);

      const $jump = $box.find('.f3-seqbox-note button[data-frame]');
      expect($jump).toHaveLength(1);
      const best_strand = $jump.attr('data-strand');
      const best_frame = $jump.attr('data-frame');
      $jump.trigger('click');

      const $active = $box.find('.f3-seqbox-framepick button.f3-active');
      expect($active.attr('data-strand')).toBe(best_strand);
      expect($active.attr('data-frame')).toBe(best_frame);
      expect($box.find('.f3-seqbox-note button[data-frame]')).toHaveLength(0);
      expect($box.find('.f3-seqbox-note').text()).toMatch(/aa open/);

      // Hovering a frame pill shows the mini ORF/stop preview card; leaving hides it.
      const $tip = $box.find('.f3-frame-tip');
      expect($tip.prop('hidden')).toBe(true);
      $strip.find('button[data-strand="1"][data-frame="0"]').trigger('mouseover');
      expect($tip.prop('hidden')).toBe(false);
      expect($tip.find('.f3-frame-bar-stop').length).toBeGreaterThanOrEqual(2);
      expect($tip.find('.f3-frame-snippet').text().length).toBeGreaterThan(0);
      $strip.trigger('mouseout');
      expect($tip.prop('hidden')).toBe(true);

      // Hovering the ORF label highlights the ORF residues in the box.
      const $body = $box.find('.f3-seqbox-body');
      expect($body.find('i[data-orf="1"]').length).toBeGreaterThan(0);
      $box.find('[data-role="scroll-orf"]').trigger('mouseover');
      expect($body.hasClass('f3-seqbox-orf-hi')).toBe(true);
      $box.find('[data-role="scroll-orf"]').trigger('mouseout');
      expect($body.hasClass('f3-seqbox-orf-hi')).toBe(false);

      // Copy ORF copies only the stop-free longest open stretch.
      let copied = '';
      const orig_clip = navigator.clipboard;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text) => (copied = text) },
      });
      Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: true });
      $box.find('[data-role="copy-orf"]').trigger('click');
      await settle(20);
      expect(copied.length).toBeGreaterThan(0);
      expect(copied).not.toContain('*');
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: orig_clip });

      // Select ORF trims the selection to the ORF bases and stays in Protein mode.
      const before = fv('get_selection');
      $box.find('[data-role="select-orf"]').trigger('click');
      await settle();
      const after = fv('get_selection');
      expect(after.end - after.start).toBeLessThan(before.end - before.start);
      expect($box.find('[data-mode="protein"]').hasClass('f3-active')).toBe(true);

      // Switching back to DNA hides the strip and clears the note.
      $box.find('[data-mode="dna"]').trigger('click');
      expect($strip.prop('hidden')).toBe(true);
      expect($box.find('.f3-seqbox-note').text()).toBe('');
    });
    it('explains the copy and reverse complement buttons on hover', async () => {
      await mount();
      fv('select', 1, 12);
      const $box = $el.find('.f3-seqbox');
      const $copy = $box.find('[data-role="copy"]');
      const $flip = $box.find('[data-role="revcomp"]');
      expect($copy.attr('title')).toBe('Copy DNA sequence');
      expect($flip.attr('title')).toMatch(/reverse complement.*opposite strand/i);
      $flip.trigger('click');
      expect($copy.attr('title')).toBe('Copy reverse complement');
      expect($flip.attr('title')).toMatch(/click to show the sequence as it is/i);
      $box.find('[data-mode="protein"]').trigger('click');
      expect($copy.attr('title')).toBe('Copy protein sequence');
      expect($copy.attr('aria-label')).toBe($copy.attr('title'));
    });
    it('strips stop codons (*) when copying a protein', async () => {
      start({ auto_annotate: false, view: 'linear' });
      // ATG GCC TAA AAA TGA -> M A * K *
      fv(
        'load',
        `LOCUS       pStop 15 bp DNA linear
FEATURES             Location/Qualifiers
     CDS             1..15
                     /label=StopCDS
ORIGIN
        1 atggcctaaa aatga
//
`,
      );
      await settle();

      let copied = '';
      const orig_clip = navigator.clipboard;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text) => (copied = text) },
      });
      Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: true });

      try {
        // Copying the selected protein removes both internal and trailing '*' while keeping them in the UI.
        fv('select', 1, 15);
        await settle();
        const $box = $el.find('.f3-seqbox');
        $box.find('[data-mode="protein"]').trigger('click');
        expect($box.find('.f3-seqbox-body').text().replace(/\s/g, '')).toBe('MA*K*');
        $box.find('[data-role="copy"]').trigger('click');
        await settle(20);
        expect(copied).toBe('MAK');

        // Copying a feature's protein via its context menu also removes both internal and trailing '*'.
        copied = '';
        $el
          .find('.f3-lin [data-fid]')
          .first()[0]
          .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        const $copy_protein = $el
          .find('.f3-menu .f3-menu-item')
          .filter((_, n) => n.textContent.trim() === 'Copy protein');
        expect($copy_protein).toHaveLength(1);
        $copy_protein.trigger('click');
        await settle(20);
        expect(copied).toBe('MAK');

        // Selecting only a stop codon does not copy '*'.
        copied = '';
        fv('select', 7, 9); // TAA -> *
        await settle();
        fv('copy', 'protein');
        await settle(20);
        expect(copied).toBe('');
      } finally {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: orig_clip });
      }
    });
    it('scrolls through the whole sequence, drawing only the rows in view', async () => {
      await mount();
      const seq = 'ACGT'.repeat(1250); // 5,000 bases, 125 rows of 40 in jsdom
      await fv('load', `>long\n${seq}\n`);
      await settle();
      const $body = $el.find('.f3-seqbox-body');
      const drawn = () => $body.find('i');
      expect($el.find('.f3-seqbox-space').css('height')).toBe('3500px');
      expect(drawn().length).toBeGreaterThan(0);
      expect(drawn().length).toBeLessThan(1000);
      expect($body.text()).not.toContain('more');
      const scroll_to = (y) => {
        $body[0].scrollTop = y;
        $body.trigger('scroll');
      };
      scroll_to(1400); // row 50 = bases 2,001...
      expect(drawn().filter((_, n) => n.getAttribute('data-i') === '2000')).toHaveLength(1);
      scroll_to(3500);
      expect(drawn().filter((_, n) => n.getAttribute('data-i') === '4999')).toHaveLength(1);
      expect(drawn().length).toBeLessThan(1000);
    });
    it('draws the hover labels itself, and puts the title back afterward', async () => {
      await mount();
      fv('select', 1, 12);
      const flip = $el.find('.f3-seqbox [data-role="revcomp"]')[0];
      const title = flip.getAttribute('title');
      const over = (node, type) =>
        node.dispatchEvent(
          new MouseEvent(type, {
            bubbles: true,
            relatedTarget: null,
          }),
        );
      over(flip, 'mouseover');
      await settle(450);
      const $tip = $el.find('.f3-tooltip');
      expect($tip.css('display')).not.toBe('none');
      expect($tip.text()).toBe(title);
      expect(flip.hasAttribute('title')).toBe(false); // no second, native tooltip

      over(flip, 'mouseout');
      expect($el.find('.f3-tooltip').css('display')).toBe('none');
      expect(flip.getAttribute('title')).toBe(title);
    });
    it('labels every base and amino acid on hover', async () => {
      await mount();
      fv('select', 1, 12);
      const $box = $el.find('.f3-seqbox');
      const $bases = $box.find('.f3-seqbox-body i');
      expect($bases).toHaveLength(12);
      const hover = (node) =>
        node.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: null }));
      const tip = () => $box.find('.f3-base-tip').text().replace(/\s+/g, ' ');
      hover($bases.get(0));
      expect(tip()).toBe('1');
      hover($bases.get(11));
      expect(tip()).toBe('12');
      $box.find('[data-mode="protein"]').trigger('click');
      const $aa = $box.find('.f3-seqbox-body i');
      expect($aa.length).toBeGreaterThan(0);
      hover($aa.get(0));
      expect(tip()).not.toBe('');
    });
    it('marks every 10th letter with a position index without polluting text selection', async () => {
      await mount();
      fv('select', 1, 30);
      const $box = $el.find('.f3-seqbox');
      const dna_idx = $box
        .find('.f3-seqbox-body i[data-idx]')
        .map((_, n) => n.getAttribute('data-idx'))
        .get();
      expect(dna_idx).toEqual(['10', '20', '30']);
      expect($box.find('.f3-seqbox-body').text().replace(/\s/g, '')).toHaveLength(30);
      $box.find('[data-mode="protein"]').trigger('click');
      const aa_idx = $box
        .find('.f3-seqbox-body i[data-idx]')
        .map((_, n) => n.getAttribute('data-idx'))
        .get();
      expect(aa_idx).toEqual(['10']);
      expect($box.find('.f3-seqbox-body').text().replace(/\s/g, '')).toHaveLength(10);
      const $toggle = $box.find('[data-role="indices"]');
      expect($toggle.attr('aria-pressed')).toBe('true');
      expect($box.find('.f3-seqbox-body').hasClass('f3-seqbox-indices')).toBe(true);
      $toggle.trigger('click');
      expect($toggle.attr('aria-pressed')).toBe('false');
      expect($box.find('.f3-seqbox-body').hasClass('f3-seqbox-indices')).toBe(false);
      // Shorter than 10 letters: no index can appear, so the toggle hides and the row stays compact.
      $toggle.trigger('click');
      fv('select', 1, 6);
      expect($toggle.prop('hidden')).toBe(true);
      expect($box.find('.f3-seqbox-body').hasClass('f3-seqbox-indices')).toBe(false);
    });
    it('has reverse complement, indices toggle, and copy beside the DNA / Protein switcher', async () => {
      await mount();
      fv('select', 1, 12);
      const $tools = $el.find('.f3-seqbox-head > .f3-seqbox-modes + .f3-seqbox-tools');
      expect($tools).toHaveLength(1);
      expect(
        $tools
          .children()
          .map((_, n) => n.dataset.role)
          .get(),
      ).toEqual(['revcomp', 'indices', 'copy']);
      expect($el.find('.f3-panel [data-action^="copy-"]')).toHaveLength(0);
      expect($el.find('.f3-selcard')).toHaveLength(0);
    });
    it('keeps the copied check mark when the panel re-renders', async () => {
      copy_stub();
      await mount();
      fv('select', 1, 12);
      $el.find('.f3-seqbox [data-role="copy"]').trigger('click');
      await settle(20);
      fv('select', 1, 12);
      expect($el.find('.f3-seqbox [data-role="copy"] i').attr('class')).toContain('f3-i-check');
    });
    it('falls back to the whole sequence when the selection is cleared', async () => {
      await mount();
      fv('select', 1, 12);
      expect($el.find('.f3-seqbox-body i')).toHaveLength(12);
      fv('clear_selection');
      expect($el.find('.f3-panel .f3-seqbox')).toHaveLength(1);
      expect($el.find('.f3-seqbox-body i').length).toBeGreaterThan(12);
    });
  });
  it('marks where a protease cuts in the Linear and Sequence views, and explains it in the panel', async () => {
    // MGSSHHHHHH ENLYFQG MASK*, with the TEV site at 41..61.
    const seq =
      'cccccccccc' +
      'atgggcagcagccatcatcatcatcatcac' +
      'gaaaacctgtattttcagggc' +
      'atggcgagcaaataa' +
      'cccccccccc';
    const origin = seq
      .match(/.{1,60}/g)
      .map((line, i) => `${String(i * 60 + 1).padStart(9)} ${line.match(/.{1,10}/g).join(' ')}`)
      .join('\n');
    start({ auto_annotate: false, view: 'linear' });
    fv(
      'load',
      `LOCUS       TEVTEST     ${seq.length} bp    DNA     linear   SYN 01-JAN-2020
FEATURES             Location/Qualifiers
     CDS             11..76
                     /label=His-TEV-tail
     misc_feature    41..61
                     /label=TEV site
ORIGIN
${origin}
//
`,
    );
    await settle(60);
    const site = fv('get_features').find((f) => f.name === 'TEV site');
    // A wedge on the site's bar, and a line through the translation (zoomed in on 86 bp).
    expect($el.find(`.f3-feat[data-fid="${site.id}"] .f3-svg-pcut-tri`).length).toBe(1);
    expect($el.find('.f3-svg-pcut-dna, .f3-pcut-dna').length).toBe(0);
    expect($el.find(`.f3-pcut[data-fid="${site.id}"] .f3-svg-pcut-aa`).length).toBe(1);
    $el.find(`.f3-pcut[data-fid="${site.id}"]`).trigger('click');
    await settle(30);
    const panel = $el.find('.f3-panel').text();
    expect(panel).toContain('Protease site');
    expect(panel).toContain('TEV protease');
    expect(panel).toContain('ENLYFQ\u2193G');
    expect(panel).toContain('between bases 58 and 59');
    expect(panel).toMatch(/N-terminal\s*1\u201316 · 16 aa/);
    expect($el.find('.f3-seqbox-protease .f3-cutmark').length).toBe(1);

    fv('set_view', 'sequence');
    await settle(60);
    expect($el.find('.f3-pcut-dna').length).toBe(0);
    expect($el.find(`.f3-pcut-aa[data-fid="${site.id}"]`).length).toBe(1);
    expect($el.find(`.f3-pcut-notch[data-fid="${site.id}"]`).length).toBe(1);
    // TEV site is inside His-TEV-tail in-frame, so the translation is drawn once (22 codons), not twice.
    const letters = $el
      .find('.f3-aa-codon')
      .filter((_, node) => node.textContent.trim().length > 0);
    expect(letters.length).toBe(22);
    $el.find(`.f3-pcut-aa[data-fid="${site.id}"]`).trigger('click');
    await settle(30);
    expect(fv('get_selection').feature_id).toBe(site.id);
  });

  it('translates protein-coding features only', async () => {
    start({
      auto_annotate: false,
      view: 'linear',
    });
    await fv('load', TINY_GENBANK);
    await settle(60);
    const features = fv('get_features');
    const cds = features.find((f) => f.type === 'CDS');
    const dna_only = features.find((f) =>
      ['promoter', 'rep_origin', 'terminator'].includes(f.type),
    );
    expect(cds && dna_only).toBeTruthy();
    const select = async (feature) => {
      // The bar on the map, not the row (or its eye) in the side panel.
      $el.find(`[data-fid="${feature.id}"]`).not('.f3-feature-list *').first().trigger('click');
      await settle(30);
    };
    await select(cds);
    expect($el.find('.f3-panel').text()).toContain('Isoelectric point');
    expect($el.find('.f3-seqbox [data-mode="protein"]').prop('disabled')).toBe(false);
    expect($el.find('.f3-seqbox [data-mode="protein"]').hasClass('f3-active')).toBe(true);
    expect($el.find('.f3-seqbox-body').text().replace(/\s/g, '')).toBe('MASEELKDD*');
    await select(dna_only);
    expect(fv('get_selection').feature_id).toBe(dna_only.id);
    expect($el.find('.f3-panel').text()).not.toContain('Isoelectric point');
    expect($el.find('.f3-panel .f3-badge-class').text()).toBe('DNA');
    expect($el.find('.f3-seqbox [data-mode="protein"]').prop('disabled')).toBe(true);
    expect($el.find('.f3-seqbox [data-mode="protein"]').attr('title')).toMatch(/DNA-only/);

    // A plain selection of bases is still translatable, and opens on the DNA.
    fv('select', 1, 30);
    expect($el.find('.f3-seqbox [data-mode="protein"]').prop('disabled')).toBe(false);
    expect($el.find('.f3-seqbox [data-mode="dna"]').hasClass('f3-active')).toBe(true);
  });
  it('keeps a translation on its feature when an earlier feature pushes that feature down', async () => {
    const coding = `ATG${'GCT'.repeat(70)}TAA`;
    const seq = coding + 'T'.repeat(20);
    const gene_end = 40;
    const genbank = `LOCUS       SHIFT       ${seq.length} bp    DNA     linear   SYN 01-JAN-2020
FEATURES             Location/Qualifiers
     gene            1..${gene_end}
                     /label=G1
     CDS             1..${coding.length}
                     /label=C1
                     /codon_start=1
ORIGIN
        1 ${seq}
//
`;
    start({
      auto_annotate: false,
      view: 'sequence',
      bases_per_line: 50,
    });
    await fv('load', genbank);
    await settle(60);
    const top = (node) => parseFloat(node.style.top);
    const named = (row, name) =>
      $(row)
        .find('.f3-bar[data-fid]')
        .filter((_, bar) => bar.getAttribute('aria-label').startsWith(name));
    const rows = $el.find('.f3-row').get();
    const gene = named(rows[0], 'G1')[0];
    const cds = named(rows[0], 'C1')[0];
    const aa = $(rows[0]).find('.f3-aa-codon')[0];
    // The gene takes the lane, so the CDS drops, and its amino acids drop with it.
    expect(top(cds)).toBeGreaterThan(top(gene));
    expect(top(aa)).toBeGreaterThan(top(gene));
    expect(top(cds)).toBeGreaterThan(top(aa));
    expect(top(cds) - top(aa)).toBeLessThan(24);
    // On the next row the gene is gone, so the CDS is not still sitting in the lower lane.
    expect(named(rows[1], 'G1')).toHaveLength(0);
    expect(named(rows[1], 'C1')).toHaveLength(1);
    const cds_next = named(rows[1], 'C1')[0];
    const aa_next = $(rows[1]).find('.f3-aa-codon')[0];
    expect(top(cds_next)).toBeLessThan(top(cds));
    expect(top(aa_next)).toBeLessThan(top(cds_next));
    expect(top(cds_next) - top(aa_next)).toBeLessThan(24);

    fv('set_view', 'linear');
    await settle(30);
    current_viewer.actions.set_zoom(8);
    await settle(60);
    const bar_y = (name) => {
      const path = $el
        .find('.f3-feat')
        .filter((_, node) => node.getAttribute('aria-label')?.startsWith(name))
        .find('path')
        .attr('d');
      return parseFloat(/M[-0-9.]+,([-0-9.]+)/.exec(path)[1]);
    };
    const letter_y = parseFloat($el.find('.f3-svg-aa').attr('y'));
    expect(bar_y('G1')).toBeLessThan(letter_y);
    expect(bar_y('C1')).toBeGreaterThan(letter_y);
  });
  it('shows a CDS translation when the linear map is too far out to letter each codon', async () => {
    const coding = `ATG${'GCT'.repeat(220)}TAA`;
    const seq = `${'T'.repeat(40)}${coding}`;
    const genbank = `LOCUS       LONG        ${seq.length} bp    DNA     linear   SYN 01-JAN-2020
FEATURES             Location/Qualifiers
     CDS             41..${seq.length}
                     /label=LongCDS
ORIGIN
        1 ${seq}
//
`;
    start({
      auto_annotate: false,
      view: 'linear',
    });
    await fv('load', genbank);
    await settle(60);
    $el.find('.f3-lin [data-fid]').first().trigger('click');
    await settle(30);
    const protein = `M${'A'.repeat(220)}*`;
    expect($el.find('.f3-seqbox-body').text().replace(/\s/g, '')).toBe(protein);
    // Zoomed out, the map does not letter each codon.
    expect($el.find('.f3-svg-aa')).toHaveLength(0);
  });
  it('omits Tm for selections above 80 bp', async () => {
    await mount();
    fv('select', 1, 60);
    expect($el.find('.f3-panel dt').text()).toContain('Tm');
    fv('select', 1, 200);
    expect($el.find('.f3-panel dt').text()).not.toContain('Tm');
  });
  it('Sequence view: cut lines through the sequence and recognition sites on hover', async () => {
    start({
      auto_annotate: false,
      view: 'sequence',
      restriction: {
        show: true,
        filter: 'all',
      },
    });
    await fv('load', `>x\n${'A'.repeat(4)}GAATTC${'A'.repeat(40)}\n`);
    await settle(60);
    const $site = $el.find('.f3-site');
    expect($site.length).toBeGreaterThan(0);
    const $first = $site.filter((_, n) => n.textContent === 'EcoRI');
    expect($first).toHaveLength(1);
    const $hl = $el.find('.f3-hl-recog').filter((_, n) => n.dataset.sid === $first[0].dataset.sid);
    expect($hl.length).toBeGreaterThan(0);
    expect($hl.hasClass('f3-on')).toBe(false);
    $first[0].dispatchEvent(
      new MouseEvent('mouseover', {
        bubbles: true,
      }),
    );
    expect($el.find('.f3-hl-recog.f3-on').length).toBeGreaterThan(0);
    $first[0].dispatchEvent(
      new MouseEvent('mouseout', {
        bubbles: true,
      }),
    );
    expect($el.find('.f3-hl-recog.f3-on').length).toBe(0);

    // Scrolling away (no mouseout ever comes) ends the hover too, here and in the page-wide fade.
    $first[0].dispatchEvent(
      new MouseEvent('mouseover', {
        bubbles: true,
      }),
    );
    expect($el.find('.f3-hl-recog.f3-on').length).toBeGreaterThan(0);
    expect($el.find('.f3').hasClass('f3-enz-focus')).toBe(true);
    $el.find('.f3-seq')[0].dispatchEvent(new Event('scroll'));
    expect($el.find('.f3-hl-recog.f3-on').length).toBe(0);
    expect($el.find('.f3').hasClass('f3-enz-focus')).toBe(false);
  });
  it('Sequence view: a sticky end is cut at different places on the two strands', async () => {
    const draw = async (seq, complement) => {
      start({
        auto_annotate: false,
        view: 'sequence',
        complement,
        restriction: {
          show: true,
          filter: 'all',
        },
      });
      await fv('load', `>x\n${seq}\n`);
      await settle(60);
    };
    const num = (node, prop) => parseFloat(node.style[prop]);

    // EcoRI G^AATTC leaves a 4-base 5' overhang: the bottom strand is cut 4 bases to the right.
    await draw(`${'A'.repeat(4)}GAATTC${'A'.repeat(40)}`, true);
    const $eco = $el.find('.f3-site').filter((_, n) => n.textContent === 'EcoRI');
    expect($eco.attr('title')).toMatch(/4-base 5' overhang/);
    const step = $eco.find('.f3-cut-step')[0];
    const low = $eco.find('.f3-cut-low')[0];
    expect(step).toBeTruthy();
    expect(low).toBeTruthy();
    // The lower line sits 4 bases to the right of the upper one, and the step joins them.
    const dx = num(low, 'left') - 3;
    expect(dx).toBeGreaterThan(0);
    expect(num(step, 'width')).toBe(dx + 2);
    expect(num(low, 'top')).toBe(num(step, 'top'));

    // A blunt cutter (SmaI CCC^GGG) is a single straight line; so is one strand on its own.
    await draw(`${'A'.repeat(4)}CCCGGG${'A'.repeat(40)}`, true);
    const $sma = $el.find('.f3-site[data-enzyme="SmaI"]');
    expect($sma).toHaveLength(1);
    expect($sma.find('.f3-cut-step')).toHaveLength(0);
    expect($sma.attr('title')).toMatch(/blunt/);
    await draw(`${'A'.repeat(4)}GAATTC${'A'.repeat(40)}`, false);
    expect($el.find('.f3-site .f3-cut-step')).toHaveLength(0);

    // The Linear view uses the same staggered cut when zoomed in enough to letter the bases.
    start({
      auto_annotate: false,
      view: 'linear',
      complement: true,
      restriction: {
        show: true,
        filter: 'all',
      },
    });
    await fv('load', `>x\n${'A'.repeat(4)}GAATTC${'A'.repeat(40)}\n`);
    await settle(60);
    const viewer = current_viewer;
    viewer.actions.set_zoom(12);
    await settle(60);
    const z = viewer.current_view.zoom();
    expect(z).toBeGreaterThanOrEqual(7); // letters shown
    const $lin_eco = $el.find('.f3-site-hit[data-enzyme="EcoRI"]');
    expect($lin_eco.find('.f3-svg-cut-step')).toHaveLength(1);
    expect($lin_eco.find('.f3-svg-cut-low')).toHaveLength(1);
    const $step = $lin_eco.find('.f3-svg-cut-step');
    expect(parseFloat($step.attr('x2')) - parseFloat($step.attr('x1'))).toBeCloseTo(4 * z, 0);
    const cut_x = parseFloat($lin_eco.find('.f3-svg-site-line').first().attr('x1'));
    expect(parseFloat($lin_eco.find('.f3-svg-cut-low').attr('x1')) - cut_x).toBeCloseTo(4 * z, 0);
  });
  it('Sequence view: hovering a base highlights it; hovering an amino acid shows its codon', async () => {
    start({
      auto_annotate: false,
      view: 'sequence',
    });
    await fv('load', TINY_GENBANK);
    await settle(60);
    fv('select', 21, 50); // the CDS, so codons exist
    await settle(60);
    const view = current_viewer.current_view;
    const { per_line, char_width, gutter } = view.layout;
    const hover = (base, below = 0) => {
      const [cell] = view.cell_rects(base, base + 1);
      $el.find('.f3-seq')[0].dispatchEvent(
        new MouseEvent('mousemove', {
          bubbles: true,
          clientX: cell.left + 1,
          clientY: cell.top + 1 + below,
        }),
      );
    };
    const cells = () => $el.find('.f3-hover-cell');
    const tip = () => $el.find('.f3-base-tip');
    expect(gutter + per_line * char_width).toBeGreaterThan(0);

    // A base: lit on both strands, with its 1-based position.
    hover(5);
    expect(cells()).toHaveLength(2);
    expect(tip().text()).toBe('6');

    // An amino acid (under the pair of strands): the codon's bases are highlighted and named.
    hover(21, 48);
    expect(cells().length).toBeGreaterThan(0);
    expect(tip().text().replace(/\s/g, '')).toMatch(/^ATGMet\(M\)/); // ATG = Met; may include residue index in feature
    expect(tip().find('i')).toHaveLength(3);

    // Leaving clears it.
    $el.find('.f3-seq')[0].dispatchEvent(
      new MouseEvent('mouseout', {
        bubbles: true,
      }),
    );
    expect(cells()).toHaveLength(0);
    expect(shown(tip())).toBe(false);
  });
  describe('info panel sections', () => {
    it('fold behind a chevron and stay folded when the panel redraws', async () => {
      start({
        auto_annotate: false,
        view: 'linear',
        panel: true,
      });
      await fv('load', TINY_GENBANK);
      await settle(60);
      const toggle = (id) => $el.find(`.f3-panel [data-fold="${id}"]`);
      const section = (id) => $el.find(`.f3-panel [data-sec="${id}"]`);
      expect(toggle('types')).toHaveLength(1);
      expect(toggle('types').find('i').length).toBe(1); // the chevron
      expect(toggle('types').attr('aria-expanded')).toBe('true');
      expect(section('types').hasClass('f3-sec-folded')).toBe(false);
      toggle('types').trigger('click');
      expect(toggle('types').attr('aria-expanded')).toBe('false');
      expect(section('types').hasClass('f3-sec-folded')).toBe(true);

      // Selecting something redraws the panel; clearing the selection brings the overview back folded.
      fv('select', 21, 50);
      await settle(60);
      expect(toggle('protein')).toHaveLength(1); // the selection's own sections
      fv('clear_selection');
      await settle(60);
      expect(section('types').hasClass('f3-sec-folded')).toBe(true);
      toggle('types').trigger('click');
      expect(section('types').hasClass('f3-sec-folded')).toBe(false);
    });
  });
  describe('download button', () => {
    it('floats in the lower left in every view once a record is loaded', async () => {
      start({
        auto_annotate: false,
        view: 'circular',
      });
      await fv('load', TINY_GENBANK);
      await settle(60);
      const toolbar_button = () => $el.find('.f3-toolbar [aria-label="Download"]');
      const floating = () => $el.find('.f3-download [aria-label="Download"]');
      expect(floating()).toHaveLength(1);
      expect(toolbar_button().css('display')).toBe('none');
      floating().trigger('click');
      const items = $el.find('.f3-menu .f3-menu-item');
      expect(
        items
          .map((_, i) => i.textContent)
          .get()
          .join('|'),
      ).toMatch(/FASTA file.*GenBank file.*SVG image.*PNG image/);
      floating().trigger('click'); // closes again
      expect($el.find('.f3-menu')).toHaveLength(0);
      for (const view of ['linear', 'sequence', 'circular']) {
        fv('set_view', view);
        await settle(60);
        expect(floating()).toHaveLength(1);
        expect(toolbar_button().css('display')).toBe('none');
      }
    });

    it('exports only the visible Linear viewport (with ruler) when zoomed and scrolled', async () => {
      await mount({ view: 'linear' });
      fv('set_zoom', 4);
      await settle(60);
      const linear = current_viewer.current_view;
      const view_w = linear.viewport_width();
      const scroll_left = 1200;
      linear.$scroll.scrollLeft(scroll_left);
      linear.draw();

      const { markup, width, height } = linear.export_svg();
      expect(width).toBe(view_w);
      expect(width).toBeLessThan(fv('get_record').seq.length * 4);
      expect(height).toBeGreaterThan(0);
      expect(markup).toContain(`viewBox="0 0 ${width} ${height}"`);
      expect(markup).toContain(`translate(${-scroll_left},0)`);
      expect(markup).toContain('f3-svg-axis');
    });
  });
  describe('rotating the Circular view', () => {
    const origin_angle = () => {
      // The origin flag points at base 1: its tip is at the rotated top of the ring.
      const path = $el.find('.f3-svg-origin-flag').attr('d');
      const [x, y] = path
        .match(/M([\d.-]+) ([\d.-]+)/)
        .slice(1)
        .map(Number);
      const svg = $el.find('.f3-svg');
      const cx = Number(svg.attr('width')) / 2;
      const cy = Number(svg.attr('height')) / 2;
      return ((Math.atan2(x - cx, cy - y) * 180) / Math.PI + 360) % 360;
    };
    const wheel = (deltaY) =>
      $el.find('.f3-circ')[0].dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaY,
        }),
      );
    it('turns with the scroll wheel, with a slider and reset button in the lower right', async () => {
      start({
        auto_annotate: false,
        view: 'circular',
      });
      await fv('load', TINY_GENBANK);
      await settle(60);
      const $slider = $el.find('.f3-rotate .f3-zoom-slider');
      expect($slider).toHaveLength(1);
      expect($slider.val()).toBe('0');
      expect($el.find('.f3-rotate-value').text()).toBe('0\u00b0');
      expect($el.find('.f3-rotate .f3-btn').prop('disabled')).toBe(true);
      expect(Math.round(origin_angle()) % 360).toBe(0);
      wheel(120); // scrolling down turns it clockwise: 0.25 degrees per pixel
      expect($slider.val()).toBe('30');
      expect($el.find('.f3-rotate-value').text()).toBe('30\u00b0');
      expect(Math.round(origin_angle())).toBe(30);
      wheel(-200);
      expect($slider.val()).toBe('340'); // and the other way, past the start
      expect(Math.round(origin_angle())).toBe(340);

      // The slider and the API do the same; reset turns it back.
      $slider.val('90').trigger('input');
      expect(Math.round(origin_angle())).toBe(90);
      fv('set_rotation', 450);
      expect($slider.val()).toBe('90');
      $el.find('.f3-rotate .f3-btn').trigger('click');
      expect($slider.val()).toBe('0');
      expect(Math.round(origin_angle()) % 360).toBe(0);
    });
    it('keeps base positions right when turned, and ctrl + scroll is left alone', async () => {
      start({
        auto_annotate: false,
        view: 'circular',
        rotation: 90,
      });
      await fv('load', TINY_GENBANK);
      await settle(60);
      const view = current_viewer.current_view;
      expect(Math.round(origin_angle())).toBe(90);
      // Base 1 is now at the right (3 o'clock): a click there is in the first bases.
      const box = $el.find('.f3-svg')[0].getBoundingClientRect();
      const { cx, cy, radius } = view.geometry;
      const base = view.base_at({
        clientX: box.left + cx + radius,
        clientY: box.top + cy + 1,
        target: document.body,
      });
      expect(base).toBeLessThan(3);
      wheel(0);
      const ctrl = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: 100,
        ctrlKey: true,
      });
      $el.find('.f3-circ')[0].dispatchEvent(ctrl);
      expect(ctrl.defaultPrevented).toBe(false);
      expect($el.find('.f3-rotate .f3-zoom-slider').val()).toBe('90');
    });
  });
  describe('record hover dropdown', () => {
    const fire = (node, type) =>
      node.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
        }),
      );
    const tip = () => $el.find('.f3-record-tip');
    it('shows the key facts when the pointer rests on the plasmid name, and closes after it leaves', async () => {
      start({
        auto_annotate: false,
        view: 'circular',
      });
      fv(
        'load',
        TINY_GENBANK.replace(
          'LOCUS       TINY        60 bp    DNA     linear',
          'LOCUS       TINY        60 bp    DNA     circular',
        ),
      );
      await settle(60);
      expect(tip().css('display')).toBe('none');
      const name = $el.find('.f3-record-name')[0];
      fire(name, 'mouseover');
      await settle(300);
      expect(tip().css('display')).not.toBe('none');
      expect(tip().text()).toMatch(/TINY/);
      expect(tip().text()).toMatch(/60 bp · Circular · GC \d+\.\d%/);
      expect(tip().text()).toMatch(/2 features/);
      expect(tip().find('li').text()).toMatch(/promoterP1/);
      expect(tip().find('li').text()).toMatch(/CDSC1/);
      fire(name, 'mouseout');
      await settle(60);
      expect(tip().css('display')).not.toBe('none'); // a moment to reach the dropdown
      await settle(250);
      expect(tip().css('display')).toBe('none');

      // Only the toolbar title opens it, not the name in the middle of the Circular view.
      fire($el.find('.f3-svg-center-name')[0], 'mouseover');
      await settle(300);
      expect(tip().css('display')).toBe('none');
      // Escape closes it.
      fire(name, 'mouseover');
      await settle(300);
      expect(tip().css('display')).not.toBe('none');
      $el.find('.f3-toolbar')[0].dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
        }),
      );
      expect(tip().css('display')).toBe('none');
    });
  });
  describe('feature hover tip', () => {
    const hover = (node) =>
      node.dispatchEvent(
        new MouseEvent('mousemove', {
          bubbles: true,
          clientX: 40,
          clientY: 40,
        }),
      );
    const tip = () => $el.find('.f3-feature-tip');
    it('shows a protein its length and weight, a primer its Tm and anything else its length', async () => {
      start({
        auto_annotate: false,
        view: 'sequence',
        bases_per_line: 60,
      });
      await fv('load', PRIMER_GENBANK);
      await settle(60);
      expect(tip().css('display')).toBe('none');
      const bar = (name) =>
        $el
          .find('.f3-bar[data-fid]')
          .filter((_, b) => b.getAttribute('aria-label').startsWith(name))[0];
      hover(bar('C1'));
      expect(tip().css('display')).not.toBe('none');
      expect(tip().text()).toMatch(/C1CDS/);
      expect(tip().text()).toMatch(/\d+ aa · [\d.]+ (kDa|Da)/);
      hover(bar('Fwd1'));
      expect(tip().text()).toMatch(/Fwd1/);
      expect(tip().text()).toMatch(/Tm \d+ °C · 20 nt · GC \d+%/);

      // Moving onto something that is not a feature hides it.
      hover($el.find('.f3-seq')[0]);
      expect(tip().css('display')).toBe('none');
    });
    it('works on the Linear and Circular views too, and has no native tooltip to double it', async () => {
      start({
        auto_annotate: false,
        view: 'linear',
      });
      await fv('load', PRIMER_GENBANK);
      await settle(60);
      for (const view of ['linear', 'circular']) {
        fv('set_view', view);
        await settle(60);
        const feat = $el.find('.f3-feat:not(.f3-primer)')[0];
        hover(feat);
        expect(tip().text()).toMatch(/C1/);
        expect(tip().text()).toMatch(/\d+ aa/);
        hover($el.find('.f3-feat.f3-primer')[0]);
        expect(tip().text()).toMatch(/Tm \d+ °C/);
        expect($el.find('.f3-feat > title')).toHaveLength(0);
      }
    });
  });
  it('lights the DNA (and codons) under a feature hovered in the Linear view', async () => {
    start({ auto_annotate: false, view: 'linear' });
    await fv('load', PRIMER_GENBANK);
    await settle(60);
    current_viewer.actions.set_zoom(12);
    await settle(60);
    const feat = $el.find('.f3-feat:not(.f3-primer)')[0];
    feat.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 40, clientY: 40 }));
    const cells = $el.find('.f3-hover-cell');
    expect(cells.length).toBeGreaterThanOrEqual(2); // both strands
    $el.find('.f3-lin-scroll, .f3-scroll').first().trigger('mouseleave');
  });
  describe('Sequence view strands', () => {
    const top = (node) => parseFloat(node.style.top);
    const REVERSE_CDS = PRIMER_GENBANK.replace(
      'CDS             21..40',
      'CDS             complement(21..40)\n                     /label=R1',
    );
    const strands = () => ({
      upper: top($el.find('.f3-row .f3-bases:not(.f3-bases-comp)')[0]),
      lower: top($el.find('.f3-row .f3-bases-comp')[0]),
    });
    it('draws the complementary strand under the sequence, with forward features above and reverse ones below', async () => {
      start({
        auto_annotate: false,
        view: 'sequence',
        bases_per_line: 60,
      });
      await fv('load', REVERSE_CDS);
      await settle(60);
      const { upper, lower } = strands();
      expect(lower).toBe(upper + 22); // the pair sits together, even with amino acids
      const seq = fv('get_record').seq;
      expect($el.find('.f3-bases-comp').text()).toBe(
        [...seq]
          .map(
            (c) =>
              ({
                A: 'T',
                T: 'A',
                G: 'C',
                C: 'G',
              })[c] ?? c,
          )
          .join(''),
      );
      const bar = (title) =>
        $el
          .find('.f3-bar[data-fid]')
          .filter((_, b) => b.getAttribute('aria-label').startsWith(title))[0];
      expect(top(bar('Fwd1'))).toBeLessThan(upper); // forward primer: above the top strand
      expect(top(bar('Rev1'))).toBeGreaterThan(lower); // reverse primer: below the bottom strand
      expect(top(bar('R1'))).toBeGreaterThan(lower); // reverse CDS: below the bottom strand
    });
    it('can hide the complementary strand and adjust the space between rows, not between the strands', async () => {
      start({
        auto_annotate: false,
        view: 'sequence',
        bases_per_line: 60,
        strand_gap: 4,
      });
      await fv('load', REVERSE_CDS);
      await settle(60);
      const row_height = () => parseFloat($el.find('.f3-row')[0].style.height);
      const tight = {
        ...strands(),
        row: row_height(),
      };
      fv('set_strand_gap', 40);
      await settle(60);
      const wide = {
        ...strands(),
        row: row_height(),
      };
      // The two strands of a pair stay together; the extra space is between one row and the next.
      expect(wide.lower - wide.upper).toBe(22);
      expect(tight.lower - tight.upper).toBe(22);
      expect(wide.row).toBe(tight.row + 36);
      // The slider and the toggle in the view do the same.
      expect($el.find('.f3-strands .f3-zoom-slider').val()).toBe('40');
      $el.find('.f3-strands .f3-btn').trigger('click');
      await settle(60);
      expect($el.find('.f3-bases-comp')).toHaveLength(0);
      expect($el.find('.f3-strands .f3-btn').attr('aria-pressed')).toBe('false');
      fv('set_complement', true);
      fv('set_strand_gap', 500);
      await settle(60);
      expect($el.find('.f3-bases-comp')).toHaveLength(1);
      expect($el.find('.f3-strands .f3-zoom-slider').val()).toBe('60'); // clamped
    });
  });
  describe('amino acids and ORFs', () => {
    const aa_letters = () =>
      $el
        .find('.f3-aa-codon')
        .map((_, n) => n.textContent)
        .get()
        .join('');
    const aa_text = (selector) =>
      $el
        .find(selector)
        .map((_, n) => n.textContent)
        .get();
    async function sequence_view(options = {}) {
      start({
        auto_annotate: false,
        view: 'sequence',
        ...options,
      });
      await fv('load', TINY_GENBANK);
      await settle(60);
    }
    it('translates coding features without any selection, and only those', async () => {
      await sequence_view();
      expect(fv('get_selection')).toBeNull();
      // C1 is CDS 21..50 = ATG GCT TCT GAA GAG CTC AAA GAC GAT TAA
      expect(aa_letters()).toBe('MASEELKDD*');
    });
    it('keeps a feature translation when a highlighted region covers it', async () => {
      await sequence_view();
      // Inside the CDS, but in another frame: the CDS amino acids stay, nothing is replaced.
      fv('select', 22, 49);
      await settle(60);
      expect(aa_letters()).toBe('MASEELKDD*');
      // A highlight past the CDS does not add a second translation; the map letters feature codons.
      fv('select', 1, 60);
      await settle(60);
      expect(aa_letters()).toBe('MASEELKDD*');
    });
    it('marks stops red and the start methionine bold green', async () => {
      await sequence_view();
      expect(aa_text('.f3-aa-stop')).toEqual(['*']);
      expect(aa_text('.f3-aa-start')).toEqual(['M']);
    });
    it('colors the other amino acids by class', async () => {
      await sequence_view();
      const letters = (kind) => aa_text(`.f3-aa-${kind}`).join('');
      // M A S E E L K D D *
      expect(letters('hydro')).toBe('AL');
      expect(letters('polar')).toBe('S');
      expect(letters('acidic')).toBe('EEDD');
      expect(letters('basic')).toBe('K');
      expect(letters('cys')).toBe('');
    });
    it('can switch the amino acids off and on', async () => {
      await sequence_view({
        translations: false,
      });
      expect(aa_letters()).toBe('');
      fv('set_translations', true);
      expect(aa_letters()).toBe('MASEELKDD*');
    });
    it('shows the 1-based residue number within the feature when hovering an amino acid', async () => {
      await sequence_view();
      const view = current_viewer.current_view;
      const [cell] = view.cell_rects(29, 30); // 5th codon (GAG) starts at base 30 -> bases 27..29 is codon 4
      const codon = current_viewer.store.state.codons.at(29);
      expect(codon).toMatchObject({
        aa: 'E',
        n: 4,
        of: 'C1',
      });
      $el.find('.f3-seq')[0].dispatchEvent(
        new MouseEvent('mousemove', {
          bubbles: true,
          clientX: cell.left + 1,
          clientY: cell.top + 49,
        }),
      );
      expect($el.find('.f3-base-tip').text()).toContain('4 in C1');
    });
    it('clips amino acid chevrons cleanly to row edges and draws 1-base stubs without duplicating letters', async () => {
      // 22 codons starting at 0-based index 1 with bases_per_line=20 exercises all three row
      // alignments: 1+2 split at base 20, flush codon boundary at base 40, and 2+1 split at base 60.
      const coding = `ATG${'GCT'.repeat(20)}TAA`;
      const seq = `C${coding}${'C'.repeat(13)}`;
      const genbank = `LOCUS       WRAP        ${seq.length} bp    DNA     linear   SYN 01-JAN-2020
FEATURES             Location/Qualifiers
     CDS             2..${1 + coding.length}
                     /label=WrapCDS
ORIGIN
        1 ${seq}
//
`;
      start({
        auto_annotate: false,
        view: 'sequence',
        bases_per_line: 20,
      });
      await fv('load', genbank);
      await settle(60);
      expect(aa_letters()).toBe(`M${'A'.repeat(20)}*`);
      const view = current_viewer.current_view;
      const row_width = 20 * view.layout.char_width;
      const rows = $el.find('.f3-row').get();
      expect(rows).toHaveLength(4);
      // Every chevron stays strictly within [0, row_width] — no gutter overhang or right overflow.
      for (const row of rows) {
        for (const node of $(row).find('.f3-aa-codon').get()) {
          const left = parseFloat(node.style.left);
          const width = parseFloat(node.style.width);
          expect(left).toBeGreaterThanOrEqual(0);
          expect(left + width).toBeLessThanOrEqual(row_width + 0.01);
        }
      }
      // Row 0 ends with a 1-base stub for codon [19,22) flush to the right edge, letter on row 1.
      const r0_last = $(rows[0]).find('.f3-aa-codon').last()[0];
      expect(r0_last.textContent).toBe('');
      expect(parseFloat(r0_last.style.left) + parseFloat(r0_last.style.width)).toBeCloseTo(
        row_width,
        2,
      );
      const r1_first = $(rows[1]).find('.f3-aa-codon').first()[0];
      expect(r1_first.textContent).toBe('A');
      expect(parseFloat(r1_first.style.left)).toBe(0);
      // Row 2 ends with the 2-base half of codon [58,61), and row 3 starts with its 1-base stub.
      const r2_last = $(rows[2]).find('.f3-aa-codon').last()[0];
      expect(r2_last.textContent).toBe('A');
      expect(parseFloat(r2_last.style.left) + parseFloat(r2_last.style.width)).toBeCloseTo(
        row_width,
        2,
      );
      const r3_first = $(rows[3]).find('.f3-aa-codon').first()[0];
      expect(r3_first.textContent).toBe('');
      expect(parseFloat(r3_first.style.left)).toBe(0);
      expect(r3_first.className).toContain('f3-aa-hydro');
    });
    it('finds ORFs on request and lists them as a feature kind', async () => {
      const orf = `ATG${'GCT'.repeat(40)}TAA`;
      start({
        auto_annotate: false,
        view: 'linear',
      });
      await fv('load', `>x\n${'C'.repeat(10)}${orf}${'G'.repeat(10)}\n`);
      await settle(60);
      expect(fv('get_orfs')).toHaveLength(0);
      fv('set_orf', {
        show: true,
        min_length: 30,
      });
      const orfs = fv('get_orfs');
      expect(orfs).toHaveLength(1);
      expect(orfs[0]).toMatchObject({
        start: 10,
        end: 10 + orf.length,
        strand: 1,
      });
      fv('set_orf', {
        min_length: 50,
      });
      expect(fv('get_orfs')).toHaveLength(0);
    });
    it('does not count ORFs in the info panel Features total or Feature types list', async () => {
      const orf = `ATG${'GCT'.repeat(40)}TAA`;
      start({
        auto_annotate: false,
        view: 'linear',
        orf: { show: true, min_length: 30 },
      });
      await fv('load', `>x\n${'C'.repeat(10)}${orf}${'G'.repeat(10)}\n`);
      await settle(60);
      expect(fv('get_orfs')).toHaveLength(1);
      const features_row = [...$el.find('.f3-facts dt')].find((dt) => dt.textContent === 'Features')
        ?.nextElementSibling?.textContent;
      expect(features_row).toBe('0');
      expect($el.find('[data-browse-kind="orf"]')).toHaveLength(0);
    });
    it('does not list an ORF that is an annotated CDS', async () => {
      await sequence_view({
        orf: {
          show: true,
          min_length: 3,
        },
      });
      const kinds = fv('get_features').map((f) => f.category ?? f.type);
      expect(kinds).toContain('CDS');
      expect(kinds).not.toContain('orf');
    });
    it('double-clicking an ORF always selects it and frames it in linear or sequence view', async () => {
      const orf_seq = `ATG${'GCT'.repeat(40)}TAA`;
      const seq = `${'C'.repeat(420)}${orf_seq}${'G'.repeat(80)}`;
      const gb = [
        `LOCUS       TEST_ORF                ${seq.length} bp    DNA     circular SYN 01-JAN-2026`,
        'ORIGIN',
        ...Array.from(
          { length: Math.ceil(seq.length / 60) },
          (_, i) =>
            `${String(i * 60 + 1).padStart(9)} ${seq.slice(i * 60, (i + 1) * 60).toLowerCase()}`,
        ),
        '//',
      ].join('\n');
      start({
        auto_annotate: false,
        view: 'circular',
        orf: { show: false, min_length: 30 },
      });
      await fv('load', gb);
      await settle(60);

      // Open the ORFs tab while in Circular view with ORFs hidden on the map.
      $el.find('[data-tab="orfs"]').trigger('click');
      await settle(40);
      const orf = fv('get_orfs')[0];
      expect(orf).toBeTruthy();

      // Double-clicking an ORF in the side panel from Circular view selects it, switches to Linear, and zooms to it.
      $el.find(`.f3-feature-list-item[data-fid="${orf.id}"]`).trigger('dblclick');
      await settle(40);
      expect(fv('get_view')).toBe('linear');
      expect(fv('get_selection')).toMatchObject({
        feature_id: orf.id,
        start: orf.start + 1,
        end: orf.end,
      });
      const lin_view = current_viewer.current_view;
      const span = orf.end - orf.start;
      const viewport = lin_view.viewport_width();
      const { max } = zoom_limits(fv('get_record').seq.length, viewport);
      expect(lin_view.zoom()).toBeCloseTo(Math.min(max, (viewport * 0.8) / span), 5);
      // Info panel recognizes the selected ORF even while show_orfs is false.
      expect($el.find('.f3-panel h3').text()).toContain(orf.name);

      // Double-clicking an ORF directly on the Circular map (with ORFs shown) also selects it and zooms in Linear.
      fv('set_orf', { show: true });
      fv('set_view', 'circular');
      fv('clear_selection');
      await settle(40);
      $el.find(`.f3-circ [data-fid="${orf.id}"]`).first().trigger('dblclick');
      await settle(40);
      expect(fv('get_view')).toBe('linear');
      expect(fv('get_selection')?.feature_id).toBe(orf.id);

      // Double-clicking an ORF in Sequence view stays in Sequence view, selects it, and scrolls to it.
      fv('set_view', 'sequence');
      fv('clear_selection');
      await settle(40);
      const seq_view = current_viewer.current_view;
      seq_view.$scroll.scrollTop(0);
      $el.find(`.f3-feature-list-item[data-fid="${orf.id}"]`).trigger('dblclick');
      expect(fv('get_view')).toBe('sequence');
      expect(fv('get_selection')?.feature_id).toBe(orf.id);
      expect(seq_view.$scroll.scrollTop()).toBeGreaterThan(0);

      // Double-clicking an ORF bar directly in Sequence view also selects and frames it.
      fv('clear_selection');
      const bar = $el.find(`.f3-seq .f3-bar[data-fid="${orf.id}"]`)[0];
      expect(bar).toBeTruthy();
      seq_view.$scroll.scrollTop(0);
      $(bar).trigger('dblclick');
      expect(fv('get_view')).toBe('sequence');
      expect(fv('get_selection')?.feature_id).toBe(orf.id);
      expect(seq_view.$scroll.scrollTop()).toBeGreaterThan(0);
    });
  });
  it('circular view: numbers sit outside the backbone and labels fit inside or go outside', async () => {
    await mount({
      view: 'circular',
    });
    await settle(60);
    const svg = $el.find('svg.f3-svg')[0];
    const backbone = svg.querySelector('.f3-svg-backbone');
    const r = Number(backbone.getAttribute('r'));
    const cx = Number(backbone.getAttribute('cx'));
    const cy = Number(backbone.getAttribute('cy'));
    const ruler = [...svg.querySelectorAll('.f3-svg-ruler')];
    expect(ruler.length).toBeGreaterThan(2);
    for (const text of ruler) {
      const distance = Math.hypot(
        Number(text.getAttribute('x')) - cx,
        Number(text.getAttribute('y')) - cy,
      );
      expect(distance).toBeGreaterThan(r);
    }
    const inside = svg.querySelectorAll('textPath').length;
    const outside = svg.querySelectorAll('text.f3-svg-label').length;
    expect(inside + outside).toBe(fv('get_features').length);
    for (const caption of svg.querySelectorAll('text.f3-svg-label')) {
      expect(caption.getAttribute('style')).toMatch(/^fill:/); // colored by feature type
    }
  });
  it('shows an error state for unreadable input and recovers on a valid file', async () => {
    start({
      auto_annotate: false,
    });
    await fv('load', 'this is not a sequence file !!!');
    await settle();
    expect(fv('get_record')).toBeNull();
    await fv('load', '>seq\nACGTACGTACGT\n');
    await settle();
    expect(String(fv('get_record').seq)).toBe('ACGTACGTACGT');
  });
  it('cleans up on destroy', async () => {
    await mount();
    stop();
    expect($el.find('.f3').length).toBe(0);
  });
  it('runs auto-annotation on the main thread when Workers are unavailable', async () => {
    start({
      auto_annotate: true,
      view: 'linear',
    });
    await fv('load', read_fixture('L09137.gb'), {
      file_name: 'L09137.gb',
    });
    const auto_features = () => fv('get_features').filter((f) => f.source === 'auto');
    await wait_for(() => auto_features().length > 0);
    expect(auto_features().length).toBeGreaterThan(0);

    // Selecting one says "Auto" in a purple badge, with the details on hover.
    $el
      .find(`[data-fid="${auto_features()[0].id}"]`)
      .not('.f3-feature-list *')
      .first()
      .trigger('click');
    await settle(30);
    const $badge = $el.find('.f3-panel .f3-badge-auto');
    expect($badge).toHaveLength(1);
    expect($badge.text().trim()).toBe('Auto');
    expect($badge.attr('title')).toMatch(/^Auto-annotated/);
  });
  it('scales left/right arrow movement with zoom in linear view', async () => {
    await mount({ view: 'linear' });
    await settle(40);
    const root = $el.find('.f3')[0];
    const press = (key, opts = {}) =>
      root.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...opts }));

    // Zoomed out (fit to viewport on ~4.7 kb plasmid): step is much coarser than 1 bp.
    current_viewer.actions.move_to(1000);
    const zoomed_out_step = current_viewer.current_view.caret_step();
    expect(zoomed_out_step).toBeGreaterThan(10);
    press('ArrowRight');
    expect(current_viewer.store.state.caret).toBe(1000 + zoomed_out_step);
    press('ArrowLeft');
    expect(current_viewer.store.state.caret).toBe(1000);
    press('ArrowRight', { shiftKey: true });
    expect(current_viewer.store.state.selection).toEqual({
      start: 1000,
      end: 1000 + zoomed_out_step,
    });
    // Jump (Ctrl/Cmd + Arrow) scales by the same zoom-proportional step.
    current_viewer.actions.move_to(1000);
    const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true };
    press('ArrowRight', mod);
    expect(current_viewer.store.state.caret).toBe(1000 + zoomed_out_step * 10);

    // Mid zoom: coarser than 1 bp, finer than zoomed out.
    current_viewer.actions.zoom_to(1);
    const mid_step = current_viewer.current_view.caret_step();
    expect(mid_step).toBeGreaterThan(1);
    expect(mid_step).toBeLessThan(zoomed_out_step);
    current_viewer.actions.move_to(500);
    press('ArrowRight');
    expect(current_viewer.store.state.caret).toBe(500 + mid_step);

    // Nucleotide level (letters visible): 1 nucleotide per step, 10 per jump.
    current_viewer.actions.zoom_to(8);
    expect(current_viewer.current_view.caret_step()).toBe(1);
    current_viewer.actions.move_to(500);
    press('ArrowRight');
    expect(current_viewer.store.state.caret).toBe(501);
    press('ArrowRight', { shiftKey: true });
    expect(current_viewer.store.state.selection).toEqual({ start: 501, end: 502 });
    current_viewer.actions.move_to(500);
    press('ArrowRight', mod);
    expect(current_viewer.store.state.caret).toBe(510);

    // Sequence view always steps by 1 nucleotide.
    fv('set_view', 'sequence');
    await settle(40);
    current_viewer.actions.move_to(500);
    press('ArrowRight');
    expect(current_viewer.store.state.caret).toBe(501);
  });
});
