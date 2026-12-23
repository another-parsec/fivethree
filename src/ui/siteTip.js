/**
 * Hover card for restriction sites in every view (and the side panel): enzyme name, cut type
 * (5' overhang, 3' overhang, or blunt), a double-stranded diagram using the record's actual bases
 * (so IUPAC and Type IIS overhangs show their real sequence), and NEB conditions when known.
 * @module ui/siteTip
 */
import { complement } from '../core/dna.js';
import { enzyme_detail, heat_label } from '../core/enzymeMeta.js';
import { base_at } from '../core/packed.js';
import { el, escape_html, svg_string } from './dom.js';
import { format_number } from './format.js';

const SELECTOR = '[data-enzyme][data-site]:not([data-cluster])';
const GAP = 14;
const FLANK = 2;
const CELL = 11;
const PAD_X = 20;
const SVG_H = 44;
const TOP_Y = 14;
const MID_Y = 22;
const BOT_Y = 36;

/**
 * Signed offset of `site.cut` from `site.start`, shortest way around a circular sequence.
 * @param {number} start
 * @param {number} cut
 * @param {number} n
 * @param {boolean} circular
 */
function cut_offset(start, cut, n, circular) {
  let delta = cut - start;
  if (circular) {
    if (delta > n / 2) delta -= n;
    else if (delta <= -n / 2) delta += n;
  }
  return delta;
}

/**
 * Pure geometry for a site's double-stranded cut diagram, using the record's actual bases.
 * @param {import('../core/model.js').DnaRecord} record
 * @param {import('../core/restriction.js').Site} site
 * @returns {{ top: string, bottom: string, recog_start: number, recog_end: number, top_cut: number, bot_cut: number, kind: 'blunt'|"5'"|"3'", overhang_size: number }}
 */
export function site_cut_model(record, site) {
  const n = record.seq.length;
  const circular = record.topology === 'circular';
  const top_off = cut_offset(site.start, site.cut, n, circular);
  const bot_off = top_off + site.overhang;

  let lo = Math.min(0, top_off, bot_off) - FLANK;
  let hi = Math.max(site.length, top_off, bot_off) + FLANK;
  if (!circular) {
    lo = Math.max(lo, -site.start);
    hi = Math.min(hi, n - site.start);
  } else if (hi - lo > n) {
    hi = lo + n;
  }

  let top = '';
  for (let k = lo; k < hi; k++) {
    const pos = circular ? (((site.start + k) % n) + n) % n : site.start + k;
    top += base_at(record.seq, pos).toUpperCase();
  }
  const overhang_size = Math.abs(site.overhang);
  const kind = overhang_size === 0 ? 'blunt' : site.overhang > 0 ? "5'" : "3'";
  return {
    top,
    bottom: complement(top),
    recog_start: -lo,
    recog_end: site.length - lo,
    top_cut: top_off - lo,
    bot_cut: bot_off - lo,
    kind,
    overhang_size,
  };
}

/** Crisp inline SVG showing both strands, the recognition box, and the stepped cut path. */
function diagram_svg(model) {
  const cols = model.top.length;
  const width = PAD_X * 2 + cols * CELL;
  const rx = PAD_X + model.recog_start * CELL;
  const rw = (model.recog_end - model.recog_start) * CELL;
  const x_top = PAD_X + model.top_cut * CELL;
  const x_bot = PAD_X + model.bot_cut * CELL;

  const recog = svg_string('rect', {
    class: 'f3-stip-recog',
    x: rx - 1,
    y: 2,
    width: rw + 2,
    height: SVG_H - 4,
    rx: 3,
  });

  const ends =
    svg_string('text', { class: 'f3-stip-end', x: 2, y: TOP_Y }, '5\u2032') +
    svg_string('text', { class: 'f3-stip-end', x: 2, y: BOT_Y }, '3\u2032') +
    svg_string('text', { class: 'f3-stip-end', x: width - 14, y: TOP_Y }, '3\u2032') +
    svg_string('text', { class: 'f3-stip-end', x: width - 14, y: BOT_Y }, '5\u2032');

  let bases = '';
  for (let i = 0; i < cols; i++) {
    const x = PAD_X + (i + 0.5) * CELL;
    const t = model.top[i];
    const b = model.bottom[i];
    bases +=
      svg_string('text', { class: `f3-stip-base f3-n-${t}`, x, y: TOP_Y }, t) +
      svg_string('text', { class: `f3-stip-base f3-n-${b}`, x, y: BOT_Y }, b);
  }

  const d =
    x_top === x_bot ? `M${x_top} 3V${SVG_H - 3}` : `M${x_top} 3V${MID_Y}H${x_bot}V${SVG_H - 3}`;
  const cut = svg_string('path', { class: 'f3-stip-cut', d });

  return svg_string(
    'svg',
    {
      class: 'f3-stip-svg',
      width,
      height: SVG_H,
      viewBox: `0 0 ${width} ${SVG_H}`,
      'aria-hidden': 'true',
    },
    `${recog}${ends}${bases}${cut}`,
  );
}

/**
 * @param {import('../core/model.js').DnaRecord} record
 * @param {import('../core/restriction.js').Site} site
 * @param {{ cuts?: number, enzyme?: import('../core/restriction.js').Enzyme|null }} [extra]
 */
export function site_tip_html(record, site, { cuts = 1, enzyme = null } = {}) {
  const model = site_cut_model(record, site);
  const badge =
    model.kind === 'blunt'
      ? 'Blunt'
      : `${model.kind === "5'" ? '5\u2032' : '3\u2032'} overhang \u00b7 ${model.overhang_size} nt`;
  const count = cuts === 1 ? '1 cut' : `${format_number(cuts)} cuts`;
  const meta = [heat_label(enzyme), enzyme_detail(enzyme)].filter(Boolean).join(' \u00b7 ');
  const footer = meta ? `<div class="f3-ftip-facts">${escape_html(meta)}</div>` : '';
  return `<div class="f3-ftip-head"><b>${escape_html(site.enzyme)}</b><span>${escape_html(badge)}</span></div><div class="f3-ftip-facts">Cut after ${format_number(site.cut)} \u00b7 ${count}</div>${diagram_svg(model)}${footer}`;
}

/**
 * @param {Object} deps
 * @param {import('./mini.js').Dom} deps.$root
 * @param {import('./store.js').Store} deps.store
 */
export function bind_site_tip({ $root, store }) {
  const $tip = el('div', 'f3-feature-tip f3-site-tip', {
    role: 'tooltip',
  })
    .hide()
    .appendTo($root);
  let shown_key = null;
  const hide = () => {
    shown_key = null;
    $tip.hide();
  };
  const place = (event) => {
    const box = $root[0].getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    const width = $tip.outerWidth();
    const height = $tip.outerHeight();
    const left = x + GAP + width > box.width - 4 ? Math.max(4, x - GAP - width) : x + GAP;
    const top = y + GAP + height > box.height - 4 ? Math.max(4, y - GAP - height) : y + GAP + 4;
    $tip.css({ left, top });
  };
  $root.on('mousemove.fivethree', (event) => {
    if (store.state.ui?.site_tips === false) return shown_key && hide();
    const target = event.target.closest?.(SELECTOR);
    const { record, sites, all_sites, enzymes } = store.state;
    if (!target || !record) return shown_key && hide();
    const name = target.getAttribute('data-enzyme');
    const start = Number(target.getAttribute('data-site').split(',')[0]);
    const pool = all_sites ?? sites;
    const site =
      sites.find((s) => s.enzyme === name && s.start === start) ??
      pool.find((s) => s.enzyme === name && s.start === start);
    if (!site) return shown_key && hide();
    const key = `${name}:${start}:${site.cut}`;
    if (key !== shown_key) {
      shown_key = key;
      let cuts = 0;
      for (const s of pool) if (s.enzyme === name) cuts++;
      const enzyme = enzymes?.find((e) => e.name === name) ?? null;
      $tip.html(site_tip_html(record, site, { cuts, enzyme })).show();
    }
    place(event);
  });
  $root.on('mouseleave.fivethree mousedown.fivethree', hide);
  $root[0].addEventListener('scroll', hide, true);
  return hide;
}
