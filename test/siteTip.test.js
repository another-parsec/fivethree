// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { create_record } from '../src/core/model.js';
import { ENZYMES, find_sites } from '../src/core/restriction.js';
import { $ } from '../src/ui/mini.js';
import { site_cut_model, site_tip_html } from '../src/ui/siteTip.js';
import { Viewer } from '../src/ui/viewer.js';

const enzyme_of = (name) => ENZYMES.find((e) => e.name === name);

describe('site_cut_model', () => {
  it('models a 5-prime overhang (EcoRI) with flanking bases', () => {
    const record = create_record({ name: 't', seq: 'AAAGAATTCTTT', topology: 'linear' });
    const [site] = find_sites(record.seq, { circular: false, enzymes: [enzyme_of('EcoRI')] });
    const m = site_cut_model(record, site);
    expect(m.kind).toBe("5'");
    expect(m.overhang_size).toBe(4);
    expect(m.top).toBe('AAGAATTCTT');
    expect(m.bottom).toBe('TTCTTAAGAA');
    expect(m.top.slice(m.recog_start, m.recog_end)).toBe('GAATTC');
    expect(m.top_cut).toBe(m.recog_start + 1);
    expect(m.bot_cut).toBe(m.recog_start + 5);
  });

  it('models a 3-prime overhang (PstI)', () => {
    const record = create_record({ name: 't', seq: 'AAACTGCAGTTT', topology: 'linear' });
    const [site] = find_sites(record.seq, { circular: false, enzymes: [enzyme_of('PstI')] });
    const m = site_cut_model(record, site);
    expect(m.kind).toBe("3'");
    expect(m.overhang_size).toBe(4);
    expect(m.top.slice(m.recog_start, m.recog_end)).toBe('CTGCAG');
    expect(m.top_cut).toBe(m.recog_start + 5);
    expect(m.bot_cut).toBe(m.recog_start + 1);
  });

  it('models a blunt cut (EcoRV)', () => {
    const record = create_record({ name: 't', seq: 'AAAGATATCTTT', topology: 'linear' });
    const [site] = find_sites(record.seq, { circular: false, enzymes: [enzyme_of('EcoRV')] });
    const m = site_cut_model(record, site);
    expect(m.kind).toBe('blunt');
    expect(m.overhang_size).toBe(0);
    expect(m.top_cut).toBe(m.bot_cut);
    expect(m.top_cut).toBe(m.recog_start + 3);
  });

  it('models Type IIS enzymes on both forward and reverse strands with actual overhang bases', () => {
    // Forward BsaI: GGTCTC N | ACGT (overhang is ACGT, outside recognition site)
    const fwd = create_record({ name: 'f', seq: 'TTGGTCTCACGTAAGG', topology: 'linear' });
    const [f_site] = find_sites(fwd.seq, { circular: false, enzymes: [enzyme_of('BsaI')] });
    const fm = site_cut_model(fwd, f_site);
    expect(fm.kind).toBe("5'");
    expect(fm.overhang_size).toBe(4);
    expect(fm.top.slice(fm.recog_start, fm.recog_end)).toBe('GGTCTC');
    expect(fm.top.slice(fm.top_cut, fm.bot_cut)).toBe('CGTA');

    // Reverse BsaI: GAGACC cuts upstream on top strand (-5 to -1)
    const rev = create_record({ name: 'r', seq: 'GGTTACGTCGAGACCT', topology: 'linear' });
    const [r_site] = find_sites(rev.seq, { circular: false, enzymes: [enzyme_of('BsaI')] });
    const rm = site_cut_model(rev, r_site);
    expect(rm.kind).toBe("5'");
    expect(rm.overhang_size).toBe(4);
    expect(rm.top.slice(rm.recog_start, rm.recog_end)).toBe('GAGACC');
    expect(rm.top.slice(rm.top_cut, rm.bot_cut)).toBe('ACGT');
  });

  it('wraps cleanly across the origin of a circular sequence', () => {
    // EcoRI GAATTC split across end -> start: ...GAA | TTC...
    const record = create_record({ name: 'c', seq: 'TTCCCCCCCCCCCCCCCGAA', topology: 'circular' });
    const [site] = find_sites(record.seq, { circular: true, enzymes: [enzyme_of('EcoRI')] });
    const m = site_cut_model(record, site);
    expect(m.top.slice(m.recog_start, m.recog_end)).toBe('GAATTC');
    expect(m.top_cut).toBe(m.recog_start + 1);
    expect(m.bot_cut).toBe(m.recog_start + 5);
  });

  it('renders the badge, cut path, and NEB conditions in site_tip_html', () => {
    const record = create_record({ name: 't', seq: 'AAAGAATTCTTT', topology: 'linear' });
    const enzyme = enzyme_of('EcoRI');
    const [site] = find_sites(record.seq, { circular: false, enzymes: [enzyme] });
    const html = site_tip_html(record, site, { cuts: 2, enzyme });
    expect(html).toContain('EcoRI');
    expect(html).toContain('5\u2032 overhang \u00b7 4 nt');
    expect(html).toContain('2 cuts');
    expect(html).toContain('f3-stip-cut');
    expect(html).toContain('65\u00b0C, 20 min');
  });
});

describe('site hover cut preview in Viewer', () => {
  let viewer;
  let $el;

  afterEach(() => {
    viewer?.destroy();
    $el?.remove();
    viewer = null;
    $el = null;
  });

  const SEQ = '>pTest circular\n' + 'CCCCCCCCCCGAATTCCCCCCCCCCCGGATCCCCCCCCCC';

  async function mount(options = {}) {
    $el = $('<div style="width:800px;height:480px"></div>').appendTo(document.body);
    viewer = new Viewer($el, {
      auto_annotate: false,
      view: 'sequence',
      restriction: { show: true, filter: 'all' },
      ...options,
    });
    await viewer.load(SEQ);
    return viewer;
  }

  it('shows the cut preview on hover and respects ui.site_tips', async () => {
    await mount();

    const $site = $el.find('.f3-site[data-enzyme="EcoRI"]').first();
    expect($site.length).toBe(1);

    $site[0].dispatchEvent(
      new MouseEvent('mousemove', { bubbles: true, clientX: 120, clientY: 120 }),
    );
    const $tip = $el.find('.f3-site-tip');
    expect($tip.css('display')).not.toBe('none');
    expect($tip.text()).toContain('EcoRI');
    expect($tip.text()).toContain('5\u2032 overhang');
    expect($tip.find('.f3-stip-cut').length).toBe(1);

    // Disabling ui.site_tips hides it and prevents reopening on hover.
    viewer.set_ui({ site_tips: false });
    expect($el.find('.f3').hasClass('f3-ui-off-site-tips')).toBe(true);
    $site[0].dispatchEvent(
      new MouseEvent('mousemove', { bubbles: true, clientX: 125, clientY: 125 }),
    );
    expect($tip.css('display')).toBe('none');

    // Re-enabling restores it.
    viewer.set_ui({ site_tips: true });
    expect($el.find('.f3').hasClass('f3-ui-off-site-tips')).toBe(false);
    $site[0].dispatchEvent(
      new MouseEvent('mousemove', { bubbles: true, clientX: 130, clientY: 130 }),
    );
    expect($tip.css('display')).not.toBe('none');
  });

  it('can be toggled from the Settings popover', async () => {
    await mount();

    $el.find('.f3-settings-btn').trigger('click');
    const $toggle = $el.find('[data-ui="site_tips"]');
    expect($toggle.length).toBe(1);
    expect($toggle.prop('checked')).toBe(true);

    $toggle.prop('checked', false).trigger('change');
    expect(viewer.store.state.ui.site_tips).toBe(false);
    expect($el.find('.f3').hasClass('f3-ui-off-site-tips')).toBe(true);
  });
});
