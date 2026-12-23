/**
 * A hover dropdown for the plasmid's title in the toolbar, with the key facts about the record:
 * description, size, topology, GC content and the features that matter most (resistance genes,
 * origins, then what else is on it).
 * @module ui/recordTip
 */
import { $ } from './mini.js';
import { gc_content } from '../core/dna.js';
import { el, escape_html } from './dom.js';
import { capitalize, format_bp, format_number } from './format.js';
import { place_above, place_below } from './popover.js';
import { feature_color } from './theme.js';

/** What the pointer rests on to open the dropdown: the plasmid's title in the toolbar. */
const SELECTOR = '.f3-record-name';
const OPEN_DELAY = 180;
const CLOSE_DELAY = 140;
/** Kinds listed first, and how many rows / names to show. */
const FIRST = ['resistance', 'origin'];
const MAX_ROWS = 6;
const MAX_NAMES = 3;

/**
 * The record's features grouped by kind, the important kinds first, then the commonest.
 * @param {import('../core/model.js').Feature[]} features
 */
function key_feature_groups(features) {
  const groups = new Map();
  for (const f of features) {
    const kind = f.category ?? f.type;
    if (!groups.has(kind))
      groups.set(kind, {
        kind,
        features: [],
      });
    groups.get(kind).features.push(f);
  }
  const rank = (g) => (FIRST.includes(g.kind) ? FIRST.indexOf(g.kind) : FIRST.length);
  return [...groups.values()]
    .sort((a, b) => rank(a) - rank(b) || b.features.length - a.features.length)
    .slice(0, MAX_ROWS);
}

/** "AmpR" for one distinct name, "AmpR, KanR" for a few, "12" for many. */
function names_of(group) {
  const names = [...new Set(group.features.map((f) => f.name))];
  return names.length <= MAX_NAMES ? names.join(', ') : format_number(group.features.length);
}

/**
 * @param {import('../core/model.js').DnaRecord} record
 * @param {import('../core/model.js').Feature[]} features
 * @param {Record<string,string>} [feature_colors]
 * @returns {string} HTML
 */
function record_tip_html(record, features, feature_colors = {}) {
  const list = features.filter((f) => f.source !== 'orf');
  const auto = list.filter((f) => f.source === 'auto').length;
  const rows = key_feature_groups(list)
    .map(
      (group) =>
        `<li><i class="f3-ftip-dot" style="background:${feature_color(group.features[0], feature_colors)}"></i><span>${escape_html(group.kind)}</span><b>${escape_html(names_of(group))}</b></li>`,
    )
    .join('');
  const count = list.length
    ? `${format_number(list.length)} feature${list.length === 1 ? '' : 's'}${auto ? ` (${format_number(auto)} auto)` : ''}`
    : 'No features';
  // A description that only repeats the name adds nothing.
  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const note = record.definition && !same(record.definition, record.name) ? record.definition : '';
  const facts = [
    format_bp(record.seq.length),
    capitalize(record.topology),
    `GC ${(gc_content(record.seq) * 100).toFixed(1)}%`,
    count,
  ];
  return `
    <div class="f3-rtip-head"><b>${escape_html(record.name)}</b></div>
    ${note ? `<p class="f3-rtip-note">${escape_html(note)}</p>` : ''}
    <div class="f3-rtip-facts">${facts.map(escape_html).join(' \u00b7 ')}</div>
    ${rows ? `<ul class="f3-rtip-list">${rows}</ul>` : ''}`;
}

/**
 * Open the dropdown when the pointer rests on the record's name; it stays open while the pointer
 * is over the name or the dropdown, and closes shortly after it leaves both.
 * @param {Object} deps
 * @param {import('./mini.js').Dom} deps.$root
 * @param {import('./store.js').Store} deps.store
 * @param {Record<string,string>} deps.feature_colors
 */
export function bind_record_tip({ $root, store, feature_colors }) {
  const $tip = el('div', 'f3-record-tip', {
    role: 'tooltip',
  })
    .hide()
    .appendTo($root);
  let open_timer = null;
  let close_timer = null;
  let anchor = null;
  const hide = () => {
    clearTimeout(open_timer);
    clearTimeout(close_timer);
    anchor = null;
    $tip.hide();
  };
  const show = (target) => {
    const { record, features } = store.state;
    if (!record) return;
    anchor = target;
    $tip.html(record_tip_html(record, features, feature_colors)).show();
    const $anchor = $(target);
    place_below($root, $anchor, $tip);
    // Not enough room below (a name near the bottom): open upward instead.
    const root_box = $root[0].getBoundingClientRect();
    const tip_box = $tip[0].getBoundingClientRect();
    if (tip_box.bottom > root_box.bottom - 4) place_above($root, $anchor, $tip);
  };
  const schedule_close = () => {
    clearTimeout(open_timer);
    clearTimeout(close_timer);
    close_timer = setTimeout(hide, CLOSE_DELAY);
  };
  const keep_open = () => clearTimeout(close_timer);
  $root.on('mouseover.fivethree.recordTip', (event) => {
    const target = event.target.closest?.(SELECTOR);
    if (!target) return;
    keep_open();
    if (target === anchor) return;
    clearTimeout(open_timer);
    open_timer = setTimeout(() => show(target), anchor ? 0 : OPEN_DELAY);
  });
  $root.on('mouseout.fivethree.recordTip', (event) => {
    if (event.target.closest?.(SELECTOR)) schedule_close();
  });
  $tip.on('mouseenter', keep_open).on('mouseleave', schedule_close);
  $root.on('mousedown.fivethree.recordTip', hide);
  $root[0].addEventListener('scroll', hide, true);
  $root.on('keydown.fivethree.recordTip', (event) => event.key === 'Escape' && hide());
  store.subscribe((state, changed) => {
    if (changed?.has('record') || changed?.has('view')) hide();
  });
  return hide;
}
