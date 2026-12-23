/**
 * A small tooltip for features, in every view: hover a feature's bar or label and see its name,
 * kind and the one or two facts that matter for it: length and weight for a protein, melting
 * temperature for a primer, length for anything else.
 * @module ui/featureTip
 */
import { is_protein_feature } from '../core/featureFilter.js';
import { gc_content } from '../core/dna.js';
import { feature_length, feature_sequence } from '../core/model.js';
import { is_primer, primer_tm } from '../core/primer.js';
import { selection_info } from '../core/selectionInfo.js';
import { el, escape_html } from './dom.js';
import { mark_html } from './matchMark.js';
import { format_bp, format_tm, format_weight, format_number } from './format.js';
import { feature_color } from './theme.js';
import { feature_by_id } from '../core/featureIndex.js';

/** The elements that mean "a feature is under the pointer" in the three views. */
const SELECTOR = '[data-fid]:not(input)';
/** Controls inside the side panel's rows never open the feature card. */
const SKIP = '.f3-feature-list-copy, .f3-feature-list-copy-menu';
const GAP = 14;

const stats_cache = new WeakMap();

/** The facts worth a glance, as short strings. */
function facts(record, f) {
  const length = feature_length(f);
  if (is_primer(f)) {
    const tm = primer_tm(record, f);
    const gc = Math.round(gc_content(feature_sequence(record, f)) * 100);
    return [tm === null ? null : `Tm ${format_tm(tm)}`, `${format_number(length)} nt`, `GC ${gc}%`];
  }
  if (is_protein_feature(f)) {
    if (!stats_cache.has(f)) {
      const { stats } = selection_info(
        record,
        {
          start: f.start,
          end: f.end,
        },
        {
          feature: f,
        },
      );
      stats_cache.set(f, stats);
    }
    const stats = stats_cache.get(f);
    if (stats) {
      const frame =
        f.source === 'orf' && f.qualifiers?.frame ? `frame ${f.qualifiers.frame}` : null;
      return [`${format_number(stats.length)} aa`, format_weight(stats.weight), frame];
    }
  }
  return [format_bp(length)];
}

/** Auto-annotated features say so, with how well they matched. */
function origin(f) {
  if (f.source !== 'auto') return null;
  return f.identity !== undefined && f.identity < 1
    ? `auto-annotated \u00b7 ${Math.round(f.identity * 100)}%`
    : 'auto-annotated';
}

/** Longest primer sequence spelled out in the card; longer ones are cut with an ellipsis. */
const MAX_SEQ = 60;

/**
 * A primer's sequence 5' to 3' (colored by base) and the strand it lies along: a forward primer
 * matches the top strand, a reverse primer is the reverse complement of the top strand, so it
 * matches the bottom strand.
 */
function primer_html(record, f) {
  const seq = feature_sequence(record, f).toUpperCase();
  if (!seq) return '';
  const bases = [...seq.slice(0, MAX_SEQ)]
    .map((b) => `<i class="f3-n-${b}">${escape_html(b)}</i>`)
    .join('');
  const more = seq.length > MAX_SEQ ? '\u2026' : '';
  const reverse = f.strand === -1;
  const where = reverse
    ? 'Matches the bottom strand (reverse complement of the top strand)'
    : 'Matches the top strand';
  return `<div class="f3-ftip-seq"><span>5\u2032</span><code>${bases}${more}</code><span>3\u2032</span></div><div class="f3-ftip-facts">${where} \u00b7 anneals to the ${reverse ? 'top' : 'bottom'} strand</div>`;
}

/**
 * @param {import('../core/model.js').DnaRecord} record
 * @param {import('../core/model.js').Feature} f
 * @param {string} [color]  CSS color for the swatch
 * @param {{ needle: string, exact: boolean }|null} [search]  a by-name search to highlight
 * @returns {string} HTML
 */
function feature_tip_html(record, f, color = '', search = null) {
  const arrow = f.strand === -1 ? ' \u2190' : f.strand === 1 ? ' \u2192' : '';
  const kind = `${escape_html(f.category ?? f.type)}${arrow}`;
  const line = [...facts(record, f), origin(f)].filter(Boolean).map(escape_html).join(' \u00b7 ');
  // The feature's color is the color of its name (no separate swatch).
  const name_style = color ? ` style="color:${escape_html(color)}"` : '';
  const seq = is_primer(f) ? primer_html(record, f) : '';
  return `<div class="f3-ftip-head"><b${name_style}>${mark_html(f.name, search)}</b><span>${kind}</span></div><div class="f3-ftip-facts">${line}</div>${details_html(f)}${seq}`;
}

/** Longest note shown in the card; longer ones are cut with an ellipsis. */
const MAX_NOTE = 200;

/** Product and note, when the feature has them (and they say more than its name). */
function details_html(f) {
  const q = f.qualifiers ?? {};
  const text = (value) => String(Array.isArray(value) ? value.join('; ') : (value ?? '')).trim();
  const product = text(q.product);
  let note = text(q.note);
  if (note.length > MAX_NOTE) note = `${note.slice(0, MAX_NOTE - 1).trimEnd()}\u2026`;
  const rows = [];
  if (product && product.toLowerCase() !== String(f.name).toLowerCase())
    rows.push(['Product', product]);
  if (note && note.toLowerCase() !== String(f.name).toLowerCase()) rows.push(['Note', note]);
  return rows
    .map(
      ([label, value]) =>
        `<div class="f3-ftip-detail"><span>${label}</span> ${escape_html(value)}</div>`,
    )
    .join('');
}

/**
 * @param {Object} deps
 * @param {import('./mini.js').Dom} deps.$root
 * @param {import('./store.js').Store} deps.store
 * @param {Record<string,string>} deps.feature_colors
 */
export function bind_feature_tip({ $root, store, feature_colors }) {
  const $tip = el('div', 'f3-feature-tip', {
    role: 'tooltip',
  })
    .hide()
    .appendTo($root);
  let shown_id = null;
  const hide = () => {
    shown_id = null;
    $tip.hide();
  };
  const place = (event) => {
    const box = $root[0].getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    const width = $tip.outerWidth();
    const height = $tip.outerHeight();
    // Below and to the right of the pointer, flipped when that would leave the viewer.
    const left = x + GAP + width > box.width - 4 ? Math.max(4, x - GAP - width) : x + GAP;
    const top = y + GAP + height > box.height - 4 ? Math.max(4, y - GAP - height) : y + GAP + 4;
    $tip.css({
      left,
      top,
    });
  };
  $root.on('mousemove.fivethree', (event) => {
    if (event.target.closest?.(SKIP)) return shown_id && hide();
    const target = event.target.closest?.(SELECTOR);
    const { record, features } = store.state;
    const id = target?.getAttribute('data-fid');
    const feature = id && record ? feature_by_id(features, id) : null;
    if (!feature) return shown_id && hide();
    if (id !== shown_id) {
      shown_id = id;
      $tip
        .html(
          feature_tip_html(
            record,
            feature,
            feature_color(feature, feature_colors),
            store.state.search_name,
          ),
        )
        .show();
    }
    place(event);
  });
  $root.on('mouseleave.fivethree mousedown.fivethree', hide);
  $root[0].addEventListener('scroll', hide, true);
  return hide;
}
