/**
 * Linear view: the whole sequence on one horizontally scrolling track with a ruler, lane-packed
 * features, restriction sites, and bases that appear as you zoom in. Only the visible window
 * is rendered, so the track can be megabases long.
 * @module ui/linearView
 */
import { complement } from '../core/dna.js';
import { feature_segment_head, span_overlaps_window, split_wrapped_span } from '../core/utils.js';
import {
  count_in_range,
  feature_by_id,
  features_in_range,
  lower_bound,
} from '../core/featureIndex.js';
import { MAX_SITE_SCOPE } from '../core/restriction.js';
import { hoist_window } from '../core/layout.js';
import { find_feature } from '../core/featureFilter.js';
import { codon_at } from '../core/translate.js';
import { resolve_layer } from '../core/layers.js';
import { track_value_at } from '../core/tracks.js';
import { edge_markup, LAYER_LANE, layer_markup, plan_layers, shorten } from './layerMarkup.js';
import {
  split_tracks,
  TRACK_BAND_GAP,
  track_markup,
  track_tip_html,
  tracks_band_height,
} from './trackMarkup.js';
import { codon_tip_html } from './codonTip.js';
import { el, escape_html, frame_throttle, svg_string } from './dom.js';
import { protease_cut_edges, protease_title } from '../core/protease.js';
import { is_primer, is_top_primer, three_prime_end, track_of } from '../core/primer.js';
import { aa_kind, feature_label, format_number, nice_step } from './format.js';
import { clamp_feature_height } from './options.js';
import { bind_view_selection } from './selection.js';
import {
  MAX_SITE_LEVELS,
  MORE_LINE_OFFSET,
  SITE_LEVEL_HEIGHT,
  cut_stagger_dx,
  cut_title,
  more_title,
  pack_site_labels,
  recognition_spans,
  site_key,
} from './siteLabels.js';
import { touches } from './store.js';
import { create_zoom_controls } from './zoomControls.js';
import { mark_svg } from './matchMark.js';
import { ink_for_color, feature_style } from './theme.js';
const PAD = 16;
const RULER_HEIGHT = 36;
const SITE_NAME_WIDTH = 6.4; // px per character of an enzyme name (10.5px type)
const SITE_NAME_GAP = 8;
const SITE_BAND_PAD = 8; // air between the stacked names and the ruler
const LAYER_BAND_GAP = 4; // air under (or over) a band of annotations
const SHRINK_DELAY = 250; // ms a band stays tall after the window no longer needs it
/** ms the track must be still before bars move up into room that opened above them. */
const RISE_DELAY = 300;
const RISE_SLIDE = 180; // ms the move up takes
const LANE_GAP = 6; // space between one lane's bar and the next
const FEATURE_GAP = 6; // between the DNA and the first features when nothing sits between them
/** Amino acids drawn above a coding feature's bar, plus the 1px of air under them. */
const AA_PAD = 19;
const AA_INDEX_ROOM = 8; // px between the strands and the amino acids for the residue numbers
const LETTER_ZOOM = 7;
const STRIP_ZOOM = 2;
/** One strand of letters, or of the colored bars shown a step further out. The pair is stacked. */
const STRAND_LETTER = 18;
const STRAND_STRIP = 6;
const MAX_ZOOM = 10; // pixels per base: zooming in stops once a nucleotide is this wide
/** Screen distance (px) targeted by one arrow-key step when zoomed out past nucleotide level. */
const CARET_STEP_PX = MAX_ZOOM;
/** Multiplier for one zoom-in step (buttons and keys). */
export const ZOOM_STEP = 1.6;
const MAX_CONTENT_WIDTH = 8e6;
/** Infinite mode scrolls over three copies of the track, and browsers cap how wide that can be. */
const MAX_LOOP_WIDTH = 5e6;
const LABEL_CHAR_WIDTH = 6.4;
/** Fewest characters of a feature name worth showing shortened on its bar. */
const MIN_SHORT_NAME = 6;
/** A primer narrower than this (px) is drawn as a marker: a short arrow with its name beside it. */
const PRIMER_LINE_MIN = 24;
const PRIMER_MARKER_LEN = 14;
const PRIMER_MARKER_LANE = 16;
/** Empty space under the track, so the floating zoom controls never cover a feature. */
const ZOOM_CLEARANCE = 56;
/** Below this view height (px) the ruler is not pinned while scrolling: it would cover too much. */
const PIN_MIN_VIEW_HEIGHT = 420;
const RULER_PIN_TOP = 50; // px kept clear above the pinned ruler: the feature-list toggle button
const NOTE_LIFT = 64; // px between the "too many features" note and the axis
/** Room above the track for the selection summary (start, end, length). */
const SEL_TAG_ROOM = 34;
/** Feature bars in one window. Past this the track says to zoom in instead of drawing them all. */
const MAX_VISIBLE_FEATURES = 500;
/** Features to leave on screen when that message is clicked: readable bars, not a solid band. */
const COMFORTABLE_FEATURES = 24;
/** Zooming in on the "too many features" note makes the average feature about this wide (px). */
const TARGET_FEATURE_PX = 200;

/** How many features touch bases [start, end). Stops once `cap` is passed. */
function features_in_window(features, start, end, cap) {
  let count = 0;
  for (const feature of features) {
    for (const segment of feature.segments) {
      if (segment.end > start && segment.start < end) {
        count++;
        break;
      }
    }
    if (count > cap) return count;
  }
  return count;
}

/**
 * Valid zoom (pixels per base) range for a sequence in a viewport.
 * @param {number} length
 * @param {number} viewport_width
 */
export function zoom_limits(length, viewport_width, { max_zoom, min_zoom, infinite } = {}) {
  const whole = Math.max(0.0001, (viewport_width - PAD * 2) / Math.max(1, length));
  const cap = Number.isFinite(max_zoom) && max_zoom > 0 ? max_zoom : MAX_ZOOM;
  const content = infinite === true ? MAX_LOOP_WIDTH : MAX_CONTENT_WIDTH;
  const max = Math.max(whole, Math.min(cap, content / Math.max(1, length)));
  // `fit` is the bottom of the range: the whole sequence, or `min_zoom` if that is closer in.
  const floor = Number.isFinite(min_zoom) && min_zoom > 0 ? Math.min(min_zoom, max) : 0;
  return {
    fit: Math.max(whole, floor),
    max,
  };
}
/** State keys a selection or search step changes; a render touching only these can skip the layout. */
const OVERLAY_KEYS = new Set([
  'selection',
  'caret',
  'anchor',
  'read_strand',
  'read_frame',
  'info',
  'hits',
  'hit_index',
]);

export class LinearView {
  /** @param {import('./viewContract.js').ViewDeps} deps */
  constructor({ $root, store, actions, options, icon, keymap }) {
    this.$root = $root;
    this.store = store;
    this.icon = icon;
    this.keymap = keymap ?? {};
    this.actions = actions;
    this.options = options;
    this.packed = null;
    this.prev_places = new Map(); // where each feature sat in the last window drawn
    this.prev_layer_places = new Map(); // where each annotation sat in the last window drawn
    this.shown = new Map(); // band sizes in use (see `settle`)
    this.shrink_timers = new Map();
    this.offsetTop = 0; // vertical centering of a short track
    this.schedule_draw = frame_throttle(() => this.draw());
  }
  /** Thickness of a feature bar; read on every draw so `feature_height` can change live. */
  get bar_h() {
    return clamp_feature_height(this.options.feature_height);
  }
  get lane_h() {
    return this.bar_h + LANE_GAP;
  }
  mount($container) {
    this.$scroll = el('div', 'f3-lin', {
      tabindex: -1,
    });
    this.$content = el('div', 'f3-lin-content').appendTo(this.$scroll);
    this.$ruler = el('div', 'f3-lin-ruler').appendTo(this.$content);
    this.$svg = el('div', 'f3-lin-stage').appendTo(this.$content);
    $container.append(this.$scroll);
    // The zoom controls float over the track (a sibling of the scroller, so they never scroll).
    this.zoom_controls = create_zoom_controls({
      icon: this.icon,
      keymap: this.keymap,
      actions: this.actions,
      store: this.store,
      step: ZOOM_STEP,
      infinite: () => this.options.infinite === true,
      limits: (length, width) => zoom_limits(length, width, this.options),
    });
    $container.append(this.zoom_controls.$el);
    this.$note = el('button', 'f3-lin-note', {
      type: 'button',
    })
      .html(
        `<i class="${this.icon('zoom_in')}" aria-hidden="true"></i><span>Too many features to show. Zoom in.</span>`,
      )
      .hide()
      .on('click', () =>
        this.note_mode === 'sites' ? this.zoom_sites_in() : this.zoom_features_in(),
      )
      .appendTo($container);
    this.$hover = el('div', 'f3-hover-layer').appendTo(this.$content);
    this.$tip = el('div', 'f3-base-tip').hide().appendTo(this.$content);
    // A lane the width of the selection holding a pill that the browser pins (position: sticky) to
    // the visible part of it, so it never lags or jitters while the track scrolls sideways.
    this.$sel_tag = el('div', 'f3-lin-seltag').hide().appendTo(this.$content);
    this.$sel_pill = el('div', 'f3-lin-seltag-pill').appendTo(this.$sel_tag);
    this.$scroll.on('mousemove.fivethree', (e) => this.show_hover(e.originalEvent));
    this.$scroll.on('mouseleave.fivethree', () => this.clear_hover());
    this.$scroll.on('scroll.fivethree', () => {
      this.wrap_scroll();
      this.schedule_draw();
    });
    this.$scroll.on('scroll.fivethree_pin', () => this.update_pin());
    // Scrolling moves the track under a still pointer without any mouseleave: drop the hover.
    this.$scroll.on('scroll.fivethree_hover', () => this.clear_hover());
    this.$scroll.on('click.fivethree', '[data-fid]', (e) => {
      const id = e.currentTarget.getAttribute('data-fid');
      this.actions.select_feature(id, e.shiftKey);
      if ((e.originalEvent ?? e).detail === 2) {
        this.framed_on_click = id;
        this.actions.frame_feature?.(id);
      } else {
        this.framed_on_click = null;
      }
    });
    this.$scroll.on('click.fivethree', '[data-aid]', (e) => {
      this.actions.select_annotation?.(
        e.currentTarget.getAttribute('data-aid'),
        e.shiftKey,
        e.originalEvent ?? e,
      );
    });
    // Only a double click zooms in on a feature; a single click just selects it.
    this.$scroll.on('dblclick.fivethree', '[data-fid]', (e) => {
      const id = e.currentTarget.getAttribute('data-fid');
      if (this.framed_on_click === id) {
        this.framed_on_click = null;
        return;
      }
      this.actions.frame_feature?.(id);
    });
    this.$scroll.on('click.fivethree', '[data-more]', (e) => {
      const [first, last] = e.currentTarget.getAttribute('data-more').split(',').map(Number);
      this.zoom_to_range(first - 4, last + 4);
    });
    this.$scroll.on('wheel.fivethree', (e) => {
      const event = e.originalEvent;
      if (this.options.zoom_enabled === false) return;
      if (!event.ctrlKey && !event.metaKey) return; // plain scrolling keeps scrolling
      event.preventDefault();
      // Proportional, so a trackpad pinch (many tiny deltas) and a mouse wheel (big notches) both
      // feel smooth.
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
      const factor = Math.max(0.6, Math.min(1.6, Math.exp(-delta * 0.01)));
      this.zoom_at(factor, event.clientX - this.$scroll[0].getBoundingClientRect().left);
    });
    this.unbind_drag = bind_view_selection(this.$scroll, this);
  }
  destroy() {
    for (const timer of this.shrink_timers.values()) clearTimeout(timer);
    clearTimeout(this.rise_timer);
    this.unbind_drag?.();
    this.zoom_controls?.destroy();
    this.$note?.remove();
    this.$scroll?.remove();
  }

  // ---- geometry --------------------------------------------------------------------------------

  viewport_width() {
    return this.$scroll[0].clientWidth || this.store.state.width || 600;
  }

  /** Width of one copy of the track in px. In infinite mode the scroller holds three of these. */
  period() {
    return this.store.state.record.seq.length * this.zoom() + PAD * 2;
  }

  /** Where the middle copy starts, in scroller px: 0 normally, one period in infinite mode. */
  shift() {
    return this.looping ? this.period() : 0;
  }

  /** The scroll position measured from the start of the (middle copy of the) track. */
  left() {
    return this.$scroll.scrollLeft() - this.shift();
  }

  /** Scroll so `value` (see `left`) is at the left edge; in infinite mode it wraps into the middle copy. */
  set_left(value) {
    if (!this.looping) return this.$scroll.scrollLeft(value);
    const period = this.period();
    this.$scroll.scrollLeft((((value % period) + period) % period) + period);
  }

  /**
   * Infinite mode: once the view leaves the middle copy, jump a whole number of periods so it is
   * back in it. Every copy looks the same, so the jump cannot be seen.
   */
  wrap_scroll() {
    if (!this.looping || !this.store.state.record) return;
    const period = this.period();
    const at = this.$scroll.scrollLeft();
    if (at < period || at >= period * 2) this.set_left(at - period);
  }

  /**
   * The copies of the track that the window [scrollLeft, scrollLeft + width) touches, each with
   * the window in that copy's own coordinates (`x0`) and where the copy starts (`shift`).
   */
  visible_copies(scroll_left, width) {
    if (!this.looping) return [{ x0: scroll_left, shift: 0 }];
    const period = this.period();
    const first = Math.floor(scroll_left / period);
    const last = Math.floor((scroll_left + width - 1) / period);
    const copies = [];
    for (let k = first; k <= last; k++) {
      const x0 = scroll_left - k * period;
      // A copy holds its bases between PAD and the period minus PAD; the rest is the gap.
      if (x0 < period - PAD + 1 && x0 + width > PAD - 1) copies.push({ x0, shift: k * period });
    }
    return copies.length ? copies : [{ x0: scroll_left - first * period, shift: first * period }];
  }

  /** Current pixels per base. */
  zoom() {
    const { record, zoom } = this.store.state;
    const { fit, max } = zoom_limits(record.seq.length, this.viewport_width(), this.options);
    return Math.min(max, Math.max(fit, zoom ?? fit));
  }

  /** Bases moved by one arrow-key step: 1 at nucleotide zoom, coarser when zoomed out. */
  caret_step() {
    if (!this.store.state.record) return 1;
    const z = this.zoom();
    return z >= LETTER_ZOOM ? 1 : Math.max(1, Math.round(CARET_STEP_PX / z));
  }

  /**
   * Hovering a base gives it a background and shows its position; hovering an amino acid
   * highlights its three bases and shows the codon.
   */
  show_hover(event) {
    const state = this.store.state;
    const { record } = state;
    const track = this.track;
    if (!record || !track) return this.clear_hover();
    const feature_el = event.target.closest?.('[data-fid]');
    if (feature_el) return this.show_feature_hover(feature_el.getAttribute('data-fid'));
    const annotation_el = event.target.closest?.('[data-aid]');
    if (annotation_el) return this.show_annotation_hover(annotation_el.getAttribute('data-aid'));
    if (event.target.closest?.('[data-site], [data-more]')) return this.clear_hover();
    const bounds = this.$content[0].getBoundingClientRect();
    const y = event.clientY - bounds.top - this.offsetTop;
    const z = this.zoom();
    // The copy of the track under the pointer (always the only one outside infinite mode).
    const under = event.clientX - bounds.left;
    const shift = this.looping ? Math.floor(under / this.period()) * this.period() : 0;
    const base = Math.floor((under - shift - PAD) / z);
    if (base < 0 || base >= record.seq.length) return this.clear_hover();
    const track_band = this.track_bands?.find((b) => y >= b.top && y <= b.top + b.height);
    if (track_band) {
      const hit = track_value_at(track_band.track, base);
      const start = hit ? hit.start : base;
      const end = hit ? hit.end : base + 1;
      const left = shift + PAD + start * z;
      const w = Math.max(2, (end - start) * z);
      const cell = (cy, ch, cls = 'f3-hover-cell') =>
        `<div class="${cls}" style="left:${left}px;top:${cy}px;width:${w}px;height:${ch}px"></div>`;
      let html = cell(track_band.top, track_band.height, 'f3-hover-cell f3-track-hover');
      if (track.height > 0) {
        html += cell(track.top, track.strand_h) + cell(track.top + track.strand_h, track.strand_h);
      }
      this.$hover.html(html);
      this.$tip
        .html(track_tip_html(track_band.track, base, hit))
        .css({
          left: left + w / 2,
          top: Math.max(4, this.offsetTop + track_band.top - 22),
        })
        .show();
      return;
    }
    const on_bases = track.height > 0 && y >= track.top && y <= track.top + track.height;
    const band = on_bases ? null : this.aa_band_at(y, base);
    let start = base;
    let end = base + 1;
    let tip = format_number(base + 1);
    if (!on_bases) {
      const codon = band ? codon_at(state.codons.codons_for(band.id), base) : null;
      if (!codon) return this.clear_hover();
      ({ start, end } = codon);
      tip = codon_tip_html(record.seq, codon);
    }
    // Backgrounds sit on the sequence track when it is drawn, else on the codon that was hit.
    const top = track.height > 0 ? track.top : band.top;
    const left = shift + PAD + start * z;
    const cell = (y, h) =>
      `<div class="f3-hover-cell" style="left:${left}px;top:${y}px;width:${(end - start) * z}px;height:${h}px"></div>`;
    // On the sequence, each strand is lit and the ruler between them is left alone.
    this.$hover.html(
      track.height > 0
        ? cell(track.top, track.strand_h) + cell(track.top + track.strand_h, track.strand_h)
        : cell(band.top, band.height),
    );
    this.$tip
      .html(tip)
      .css({
        left: left + ((end - start) * z) / 2,
        top: this.offsetTop + top - 22,
      })
      .show();
  }
  /**
   * Hovering a feature lights the bases it covers and, where translation is shown, the codons
   * that fall within it (so a feature inside a CDS highlights its amino acids too).
   */
  show_feature_hover(id) {
    const feature = feature_by_id(this.store.state.features, id);
    if (!feature) return this.clear_hover();
    this.show_span_hover(feature);
  }
  /** Hovering a layer annotation lights the bases it covers, like a feature does. */
  show_annotation_hover(id) {
    const state = this.store.state;
    const layer = state.layers?.find((l) => l.items.some((i) => i.id === id));
    if (!layer) return this.clear_hover();
    const item = resolve_layer(layer, (fid) => find_feature(state, fid)).find((i) => i.id === id);
    if (!item?.segments?.length) return this.clear_hover();
    this.show_span_hover(item);
  }
  show_span_hover(feature) {
    const z = this.zoom();
    let out = '';
    // Only what is on screen (plus a margin): a feature can span the whole sequence. In infinite
    // mode it can be on screen twice, once in each copy of the track.
    for (const { x0, shift } of this.visible_copies(
      this.$scroll.scrollLeft(),
      this.viewport_width(),
    )) {
      out += this.span_hover_cells(feature, z, x0, shift);
    }
    this.$tip.hide();
    this.$hover.html(out);
  }
  span_hover_cells(feature, z, x0, shift) {
    const { codons } = this.store.state;
    const track = this.track;
    const view_from = Math.floor((x0 - PAD) / z) - 1;
    const view_to = Math.ceil((x0 + this.viewport_width() - PAD) / z) + 1;
    const cell = (from, to, top, height) =>
      `<div class="f3-hover-cell" style="left:${shift + PAD + from * z}px;top:${top}px;width:${(to - from) * z}px;height:${height}px"></div>`;
    let out = '';
    for (const seg of feature.segments) {
      const from = Math.max(seg.start, view_from);
      const to = Math.min(seg.end, view_to);
      if (to <= from) continue;
      if (track.height > 0) {
        out += cell(from, to, track.top, track.strand_h);
        out += cell(from, to, track.top + track.strand_h, track.strand_h);
      }
      for (const band of track.aa_bands ?? []) {
        if (!band.spans.some(([a, b]) => a < to && b > from)) continue;
        const piece = codons.codons_for(band.id);
        let run_start = -1;
        let run_end = -1;
        for (const codon of piece) {
          if (codon.end <= from || codon.start >= to) continue;
          if (codon.start === run_end) run_end = codon.end;
          else {
            if (run_start >= 0) out += cell(run_start, run_end, band.top, band.height);
            run_start = codon.start;
            run_end = codon.end;
          }
        }
        if (run_start >= 0) out += cell(run_start, run_end, band.top, band.height);
      }
    }
    return out;
  }
  clear_hover() {
    this.$hover?.empty();
    this.$tip?.hide();
  }
  base_at(event, dragging = false) {
    if (!dragging && event.target.closest?.('[data-fid], [data-site], [data-more], [data-aid]'))
      return null;
    const { record } = this.store.state;
    // Measured from the start of the copy of the track that is under the pointer.
    const x =
      event.clientX - this.$scroll[0].getBoundingClientRect().left + this.$scroll.scrollLeft();
    const within = this.looping ? ((x % this.period()) + this.period()) % this.period() : x;
    const base = Math.floor((within - PAD) / this.zoom());
    return Math.max(0, Math.min(record.seq.length - 1, base));
  }
  zoom_at(factor, screenX = this.viewport_width() / 2) {
    const before = this.zoom();
    const base = (this.left() + screenX - PAD) / before;
    this.actions.set_zoom(before * factor);
    this.set_left(PAD + base * this.zoom() - screenX);
  }

  /**
   * Zoom toward the middle of the window until about {@link COMFORTABLE_FEATURES} features
   * fit across it. One click on the "too many features" note.
   */
  zoom_features_in() {
    const { record, features } = this.store.state;
    if (!record) return;
    const z = this.zoom();
    const width = this.viewport_width();
    const left = this.left();
    const n = record.seq.length;
    const b0 = Math.max(0, Math.floor((left - PAD) / z));
    const b1 = Math.min(n, Math.ceil((left + width - PAD) / z));
    const count = this.store.state.feature_index
      ? count_in_range(this.store.state.feature_index, b0, b1)
      : features_in_window(features, b0, b1, Number.POSITIVE_INFINITY);
    const span = Math.max(1, b1 - b0);
    const density = count / span;
    const room = Math.max(1, width - PAD * 2);
    const wanted_bases = density > 0 ? COMFORTABLE_FEATURES / density : span;
    const { max } = zoom_limits(n, width, this.options);
    // Aim for the average feature to be about TARGET_FEATURE_PX wide.
    let total = 0;
    let seen = 0;
    for (const f of features ?? []) {
      if (f.end > f.start) {
        total += f.end - f.start;
        seen++;
      }
    }
    const by_width = seen ? TARGET_FEATURE_PX / (total / seen) : 0;
    const fallback = room / Math.max(1, wanted_bases);
    const target = by_width ? Math.min(by_width, fallback) : fallback;
    const next = Math.min(max, Math.max(z * ZOOM_STEP, target));
    const center = (b0 + b1) / 2;
    this.actions.set_zoom(next);
    this.set_left(PAD + center * this.zoom() - width / 2);
  }

  /** Zoom the center of the view to a span small enough to scan restriction sites. */
  zoom_sites_in() {
    const { record } = this.store.state;
    if (!record) return;
    const width = this.viewport_width();
    const [b0, b1] = this.visible_range();
    const center = (b0 + b1) / 2;
    const target_span = Math.min(record.seq.length, Math.round(MAX_SITE_SCOPE * 0.5));
    const { max } = zoom_limits(record.seq.length, width, this.options);
    const next = Math.min(
      max,
      Math.max(this.zoom() * ZOOM_STEP, Math.max(1, width - PAD * 2) / target_span),
    );
    this.actions.set_zoom(next);
    this.set_left(PAD + center * this.zoom() - width / 2);
  }

  /**
   * Zoom so bases [start, end) are centered. `fill` is the share of the viewport width they
   * should occupy (a feature click uses 0.8). Omit it to fill the track, leaving a little margin.
   */
  zoom_to_range(start, end, fill) {
    const span = end - start;
    if (span <= 0) return;
    const width = this.viewport_width();
    const room =
      fill === null || fill === undefined
        ? Math.max(1, width - PAD * 2 - 48)
        : Math.max(1, width * fill);
    this.actions.set_zoom(room / span);
    const z = this.zoom();
    this.set_left(PAD + ((start + end) / 2) * z - width / 2);
  }

  /** The bases currently in view, as [start, end). */
  visible_range() {
    const { record } = this.store.state;
    const z = this.zoom();
    const left = this.left();
    const n = record.seq.length;
    const start = Math.max(0, Math.floor((left - PAD) / z));
    const end = Math.min(n, Math.ceil((left + this.viewport_width() - PAD) / z));
    return [start, Math.max(start + 1, end)];
  }

  /** Bring roughly bases [start, end) into view (used when switching views). */
  show_range(start, end) {
    this.zoom_to_range(start, end, null);
  }

  /** Zoom a feature so it covers about 80% of the linear view, centered. */
  frame_feature(id) {
    const feature =
      feature_by_id(this.store.state.features, id) ?? find_feature(this.store.state, id);
    if (!feature) return;
    if (feature.end > feature.start) {
      this.zoom_to_range(feature.start, feature.end, 0.8);
      return;
    }
    const seg = feature.segments?.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
    if (seg && seg.end > seg.start) this.zoom_to_range(seg.start, seg.end, 0.8);
  }
  reveal(base) {
    const z = this.zoom();
    const left = this.left();
    const width = this.viewport_width();
    let x = PAD + base * z;
    // Looping: the copy of the base that is nearest the middle of the view.
    if (this.looping) x += Math.round((left + width / 2 - x) / this.period()) * this.period();
    if (x < left + 40 || x > left + width - 40) this.set_left(x - width / 2);
  }

  // ---- rendering -------------------------------------------------------------------------------

  render(state, changed) {
    if (this.redraw_overlay(state, changed)) return;
    if (
      touches(
        changed,
        'record',
        'features',
        'zoom',
        'width',
        'sites',
        'show_sites',
        'layers',
        'tracks',
      )
    ) {
      this.packed = null;
      // What is on screen keeps its place through added, edited or removed features and layers
      // (new ones fill in around it); a zoom change is handled by `forget_places_unless`.
      if (touches(changed, 'record')) {
        this.prev_places = new Map();
        this.prev_layer_places = new Map();
      }
      this.shown.clear();
    }
    const z = this.zoom();
    const period = state.record.seq.length * z + PAD * 2;
    const looping = this.options.infinite === true;
    const before = {
      scroll: this.$scroll.scrollLeft(),
      looping: this.looping,
      period: this.last_period,
      z: this.last_zoom,
    };
    this.looping = looping;
    this.last_period = period;
    this.last_zoom = z;
    this.$scroll.toggleClass('f3-lin-infinite', looping);
    this.$content.css('width', looping ? period * 3 : period);
    if (looping && !before.looping) {
      // Entering infinite mode: the same place, now in the middle copy.
      this.$scroll.scrollLeft(before.scroll + period);
    } else if (!looping && before.looping) {
      this.$scroll.scrollLeft(before.scroll - before.period);
    } else if (looping && before.z && before.z !== z) {
      // Zoomed with the view held still (slider, fit): keep the middle of the view where it was.
      const width = this.viewport_width();
      const middle = before.scroll - before.period + width / 2;
      const base = (middle - PAD) / before.z;
      this.set_left(PAD + base * z - width / 2);
    }
    this.zoom_controls.update(state);
    this.draw();
  }

  /**
   * Places what is in (or near) the window, in pixel space so labels that spill outside a bar
   * still get room: everything as high as it fits, and nothing that was already on screen moves
   * until the track is still (see hoist_window and `draw`). Primers are placed in lanes; feature
   * bars by their px `height_of`.
   */
  pack_features(features, z, height_of) {
    const { record } = this.store.state;
    const total = (record?.seq.length ?? 0) * z;
    const by_id = new Map(features.map((f) => [f.id, f]));
    const items = features.map((f) => {
      if (is_primer(f)) return { id: f.id, options: this.primer_options(f, z) };
      const spans = f.segments.map((seg) => [seg.start * z, seg.end * z]);
      return {
        id: f.id,
        options: label_options(f.name, spans, total),
        height: height_of(f.id),
        priority: f.source === 'orf' ? 1 : 0,
      };
    });
    // Each primer track and the feature bars are placed on their own.
    const place = (track) =>
      hoist_window(
        items.filter((item) => track_of(by_id.get(item.id)) === track),
        this.prev_places,
        // No extra gap: spans already include label padding, and a gap would push a feature that
        // merely abuts its neighbor (TEV site -> His8) down a lane although the row above is free.
        0,
        { rise: this.rising },
      );
    const [above, below, rest] = [place('above'), place('below'), place('features')];
    const lanes = new Map([...above.tops, ...below.tops]);
    const labels = new Map();
    const spans = new Map();
    for (const item of items) {
      const choice = [above, below, rest].find((p) => p.choices.has(item.id)).choices.get(item.id);
      labels.set(item.id, item.options[choice].label);
      spans.set(item.id, item.options[choice].spans);
    }
    this.prev_places = new Map([...above.placed, ...below.placed, ...rest.placed]);
    // Primer lanes are only as tall as a marker while every primer in the window is one.
    const primers = features.filter(is_primer);
    const markers = primers.length > 0 && primers.every((f) => this.primer_is_marker(f, z));
    this.packed = {
      z,
      features,
      lanes,
      tops: rest.tops,
      labels,
      spans,
      height: rest.height,
      above_count: above.height,
      below_count: below.height,
      primer_markers: markers,
    };
    return this.packed;
  }

  /**
   * Places kept from the last draw only mean something at the same zoom and bar height (the view
   * can be resized under a fitted zoom without any state change, and `feature_height` is live).
   */
  forget_places_unless(z) {
    const key = `${z}:${this.lane_h}`;
    if (this.places_key === key) return;
    this.prev_places = new Map();
    this.prev_layer_places = new Map();
    this.places_key = key;
  }

  /** Too narrow at this zoom for a line and arrowhead: drawn as a small arrow with its name beside. */
  primer_is_marker(f, z) {
    const seg = f.segments[three_prime_end(f).segment];
    return (seg.end - seg.start) * z < PRIMER_LINE_MIN;
  }

  /** Where a primer and its label can go, for hoist_window. */
  primer_options(f, z) {
    const { record } = this.store.state;
    const three = three_prime_end(f);
    const text_w = feature_label(record, f).length * LABEL_CHAR_WIDTH;
    const spans = f.segments.map((seg) => [seg.start * z, seg.end * z]);
    const [left, right] = spans[three.segment];
    if (this.primer_is_marker(f, z)) {
      const [from, to] = marker_extent(left, right);
      const others = spans.filter((_, i) => i !== three.segment);
      return [
        { spans: [[from, to + 4 + text_w], ...others], label: 'right' },
        { spans: [[from - 4 - text_w, to], ...others], label: 'left', cost: 0.1 },
      ];
    }
    // The name ends at the 3' tick and runs back along the primer.
    const reach = Math.max(right - left, text_w + 14);
    spans[three.segment] = f.strand === -1 ? [left, left + reach] : [right - reach, right];
    return [{ spans, label: 'line' }];
  }

  /**
   * Tiers for the enzyme names over the whole sequence (not just the visible window), so names
   * keep their tier while scrolling and the band keeps its height.
   */
  pack_sites(sites, z) {
    if (this.packed_sites?.z === z && this.packed_sites.sites === sites) return this.packed_sites;
    const pack = pack_site_labels(sites, 0, z, {
      text_width: SITE_NAME_WIDTH,
      gap: SITE_NAME_GAP,
    });
    this.packed_sites = {
      z,
      sites,
      ...pack,
    };
    return this.packed_sites;
  }
  /**
   * A count that grows at once and shrinks after a short pause (then the view is drawn again).
   * @param {string} key
   * @param {number} wanted
   */
  settle(key, wanted) {
    const shown = this.shown.get(key);
    if (shown === undefined || wanted >= shown) {
      clearTimeout(this.shrink_timers.get(key));
      this.shrink_timers.delete(key);
      this.shown.set(key, wanted);
      return wanted;
    }
    if (!this.shrink_timers.has(key)) {
      this.shrink_timers.set(
        key,
        setTimeout(() => {
          this.shrink_timers.delete(key);
          this.shown.delete(key);
          this.schedule_draw();
        }, SHRINK_DELAY),
      );
    }
    return shown;
  }

  /** How many name tiers the sites between bases `from` and `to` use. */
  window_site_levels(sites, { places }, from, to) {
    let levels = 0;
    const lo = lower_bound(sites, from - 40, (site) => site.start);
    for (let i = lo; i < sites.length && sites[i].start < to + 40; i++) {
      const place = places.get(site_key(sites[i]));
      if (!place) continue;
      levels = Math.max(levels, place.more ? MAX_SITE_LEVELS + 1 : place.level + 1);
    }
    return levels;
  }

  /**
   * @param {{ rise?: boolean }} [opts]  `rise`: the track has been still for a moment, so bars may
   *        move up into room that opened above them (with a short slide). Any other draw keeps them
   *        where they are and schedules one of these.
   */
  draw({ rise = false } = {}) {
    const state = this.store.state;
    if (!state.record) return;
    clearTimeout(this.rise_timer);
    if (!rise) {
      this.rise_timer = setTimeout(() => this.draw({ rise: true }), RISE_DELAY);
    }
    this.wrap_scroll();
    const scroll_left = this.$scroll.scrollLeft();
    const width = this.viewport_width();
    const before = rise ? this.item_offsets() : null;
    this.rising = rise;
    // One drawing of the track, or two in infinite mode while the seam is in view (the end of one
    // copy and the start of the next, side by side).
    const copies = this.visible_copies(scroll_left, width);
    const build = () => copies.map(({ x0 }) => this.build_markup(state, x0, x0 + width, width));
    let built = build();
    // Band sizes grow at once and are shared, so a second pass gives every copy the same layout.
    if (built.length > 1) built = build();
    const { ruler_top, axis } = built[built.length - 1];
    const features_capped = built.some((b) => b.features_capped);
    const sites_capped = Boolean(state.show_sites && state.site_scope?.kind === 'too_wide');
    const show_note = features_capped || sites_capped;
    const height = Math.max(...built.map((b) => b.height));
    const markup = built.map((b) => b.markup).join('');
    const ruler = built.map((b) => b.ruler).join('');
    this.rising = false;
    this.$svg[0].innerHTML = markup;
    if (before) this.slide_from(before);
    this.$ruler[0].innerHTML = ruler;
    this.ruler_top = ruler_top;
    // A track shorter than the view sits in the vertical middle (clear of the zoom controls).
    const room = this.$scroll[0].clientHeight;
    this.offsetTop =
      room > 0 ? Math.max(0, Math.min((room - height) / 2, room - height - ZOOM_CLEARANCE)) : 0;
    this.offsetTop = Math.max(this.offsetTop, SEL_TAG_ROOM);
    if (this.$note) {
      this.note_mode = features_capped ? 'features' : 'sites';
      if (show_note) {
        const text =
          features_capped && sites_capped
            ? 'Too many features and restriction sites to show. Zoom in.'
            : features_capped
              ? 'Too many features to show. Zoom in.'
              : 'Zoom in to see restriction sites.';
        this.$note.find('span').text(text);
      }
      this.$note.toggle(show_note);
      // Above the ruler labels (those sit 12px over the axis). Pinned to the view, so it follows
      // the centered track, and never slides up into the toolbar.
      // Lifted well clear of the axis so it never sits on the sequence line.
      if (show_note) this.$note.css('top', Math.max(18, this.offsetTop + axis - NOTE_LIFT));
    }
    this.$svg.css({
      width,
      height,
    });
    // Sits at its place in the track; the stage above it is pulled back over it (negative margin).
    this.$ruler.css({
      height: RULER_HEIGHT,
      marginTop: ruler_top,
      marginBottom: -(ruler_top + RULER_HEIGHT),
      width,
    });
    this.$content.css('paddingTop', this.offsetTop); // padding, not margin: a margin would collapse
    this.$hover.css('top', this.offsetTop);
    this.$content.css('height', Math.max(room, this.offsetTop + height + ZOOM_CLEARANCE));
    this.update_selection_tag(state);
    this.update_pin();
    this.actions.on_viewport_change?.();
  }

  /** Each drawn feature and annotation, with its y relative to the track. */
  item_offsets() {
    const offsets = new Map();
    const svg = this.$svg[0].firstElementChild;
    if (!svg) return offsets;
    const origin = svg.getBoundingClientRect().top;
    for (const node of svg.querySelectorAll('[data-fid]:not(.f3-pcut), [data-aid]')) {
      const fid = node.getAttribute('data-fid');
      const key = fid ? `f:${fid}` : `a:${node.getAttribute('data-aid')}`;
      offsets.set(key, { node, y: node.getBoundingClientRect().top - origin });
    }
    return offsets;
  }

  /** Slides every item that moved since `before` (see item_offsets) from where it was. */
  slide_from(before) {
    for (const [key, { node, y }] of this.item_offsets()) {
      const was = before.get(key)?.y;
      if (was === undefined || Math.abs(was - y) < 0.5) continue;
      node.animate?.([{ transform: `translateY(${was - y}px)` }, { transform: 'translateY(0)' }], {
        duration: RISE_SLIDE,
        easing: 'ease-out',
      });
    }
  }

  /**
   * With many feature lanes the track scrolls vertically. The ruler is pinned by the browser
   * (CSS `position: sticky`, so it never lags a frame behind the scroll); this only switches on
   * its background, and the header strip above it, once it has actually reached the pin line.
   */
  update_pin() {
    if (!this.$ruler) return;
    // In a short view the pinned header (pin offset + ruler) would hide a large part of the track,
    // including primer names that can then never be scrolled clear of it: let the ruler scroll.
    const short = this.$scroll[0].clientHeight < PIN_MIN_VIEW_HEIGHT;
    // Stays `sticky` either way: `left: 0` is what keeps it over the stage while scrolling sideways.
    // `top: auto` just drops the vertical pin.
    this.$ruler.css('top', short ? 'auto' : '');
    if (short) return this.$ruler.removeClass('f3-pinned');
    const natural = this.offsetTop + (this.ruler_top ?? 0);
    this.$ruler.toggleClass('f3-pinned', this.$scroll.scrollTop() + RULER_PIN_TOP > natural);
  }

  /** A small label above the selection: start \u2013 end, and how many bases (with GC and Tm). */
  update_selection_tag(state) {
    const { selection, record, info } = state;
    if (!selection || !record) return this.$sel_tag.hide();
    const n = record.seq.length;
    const { start, end } = selection;
    const wraps_origin = end <= start;
    const length = wraps_origin ? n - start + end : end - start;
    if (length <= 0) return this.$sel_tag.hide();
    const z = this.zoom();
    // In infinite mode, the copy of the selection that is nearest the middle of the view.
    const period = this.looping ? this.period() : 0;
    const view_middle = this.$scroll.scrollLeft() + this.viewport_width() / 2;
    const shift = period ? Math.floor(view_middle / period) * period : 0;
    const left = shift + PAD + start * z;
    const right = shift + PAD + (wraps_origin ? n : end) * z;
    const parts = [
      `<b>${format_number(length)}</b> ${length === 1 ? 'base' : 'bases'}`,
      `<span class="f3-lin-seltag-range">${format_number(start + 1)}\u2013${format_number(end === 0 ? n : end)}</span>`,
    ];
    if (info && info.length === length) {
      parts.push(`${Math.round(info.gc * 100)}% GC`);
      if (info.tm !== null && info.tm !== undefined)
        parts.push(`Tm ${Math.round(info.tm * 10) / 10}\u00b0C`);
    }
    this.$sel_pill.html(parts.join('<i></i>'));
    this.$sel_tag.show();
    // The lane is the selection itself (at least as wide as the pill); scrolling is left to CSS.
    const tag_w = this.$sel_pill.outerWidth() || 160;
    const lane_w = Math.max(right - left, tag_w);
    const lane_x = right - left >= tag_w ? left : (left + right) / 2 - tag_w / 2;
    this.$sel_tag.css({
      left: lane_x,
      width: lane_w,
      top: this.offsetTop - SEL_TAG_ROOM + 6,
    });
  }

  /**
   * SVG for the window [x0, x1) of the track, in content pixels.
   * @returns {{ markup: string, ruler: string, ruler_top: number, height: number, features_capped: boolean, axis: number }}
   */
  build_markup(state, x0, x1, width) {
    const { record, features, sites, show_sites, selection, codons } = state;
    const z = this.zoom();
    const seq = record.seq;
    const n = seq.length;
    const x_of = (base) => PAD + base * z;
    const b0 = Math.max(0, Math.floor((x0 - PAD) / z));
    const b1 = Math.min(n, Math.ceil((x1 - PAD) / z));
    // More features than the window can usefully draw: skip them and ask for a closer view.
    const window_pad = Math.ceil(240 / Math.max(z, 0.05));
    const window_from = Math.max(0, b0 - window_pad);
    const window_to = Math.min(n, b1 + window_pad);
    const features_capped = state.feature_index
      ? count_in_range(state.feature_index, b0, b1, MAX_VISIBLE_FEATURES + 1) > MAX_VISIBLE_FEATURES
      : features_in_window(features, b0, b1, MAX_VISIBLE_FEATURES) > MAX_VISIBLE_FEATURES;
    const visible_features = state.feature_index
      ? features_in_range(state.feature_index, window_from, window_to)
      : features;
    const site_pack = show_sites && sites.length ? this.pack_sites(sites, z) : null;
    // Tiers stay as packed over the whole sequence (so names never change tier while scrolling),
    // but the band is only as tall as the tiers used by the sites in this window.
    const site_levels = this.settle(
      'sites',
      site_pack ? this.window_site_levels(sites, site_pack, window_from, window_to) : 0,
    );
    const site_band = site_levels ? site_levels * SITE_LEVEL_HEIGHT + SITE_BAND_PAD : 0;
    const ruler_top = site_band;
    const axis = ruler_top + RULER_HEIGHT - 4;
    this.forget_places_unless(z);
    // Annotation layers: one band each, packed for this window. The ones above the sequence sit
    // between the ruler and the primers; the ones below sit under the features.
    const layer_plan = plan_layers(
      state,
      x_of,
      x0,
      x1,
      this.prev_layer_places,
      (id) => feature_by_id(features, id) ?? find_feature(state, id),
      // Features drawn as bars in this window: marks that follow one are drawn under it.
      new Set(
        features_capped
          ? []
          : visible_features.filter((f) => track_of(f) === 'features').map((f) => f.id),
      ),
      this.rising,
    );
    this.prev_layer_places = layer_plan.placed;
    // A feature with marks of its own keeps its bar; its lane makes room under it for their strips
    // and names.
    const below = (id) => layer_plan.attached.get(id)?.below ?? 0;
    // A coding feature's amino acids are part of its own slot, directly above its bar, so a bar
    // pushed down by an earlier feature takes its translation with it.
    const show_codons = codons.length > 0 && z >= 3.5;
    const aa_of = new Set();
    if (show_codons && !features_capped) {
      for (const f of visible_features)
        if (codons.has(f.id) && track_of(f) === 'features') aa_of.add(f.id);
    }
    const aa_pad = (id) => (aa_of.has(id) ? AA_PAD : 0);
    const packed = features_capped
      ? {
          lanes: new Map(),
          tops: new Map(),
          labels: new Map(),
          spans: new Map(),
          height: 0,
          above_count: 0,
          below_count: 0,
          primer_markers: false,
        }
      : this.pack_features(visible_features, z, (id) => aa_pad(id) + this.lane_h + below(id));
    const { lanes, tops, labels, primer_markers } = packed;
    const primer_lane_h = primer_markers ? PRIMER_MARKER_LANE : this.lane_h;
    // The bands that sit between the ruler and the features move the sequence when they change
    // size: they grow at once but shrink only after a pause, so scrolling past a gap in the
    // annotations does not make the sequence bob up and down.
    const above_count = this.settle('above', packed.above_count);
    const below_count = this.settle('below', packed.below_count);
    // Lanes for primers on the top strand, between the ruler and the sequence (lane 0 touches it).
    const above_band = above_count * primer_lane_h;
    const band_lanes = (plans, side) =>
      plans.map((plan) => this.settle(`layer:${side}:${plan.layer.id}`, plan.lane_count));
    const above_lanes = band_lanes(layer_plan.above, 'above');
    const below_lanes = band_lanes(layer_plan.below, 'below');
    const band_h = (lane_count) => (lane_count ? lane_count * LAYER_LANE + LAYER_BAND_GAP : 0);
    const { above: tracks_above, below: tracks_below } = split_tracks(state.tracks);
    const tracks_above_h = tracks_band_height(tracks_above);
    const tracks_below_h = tracks_band_height(tracks_below);
    const tracks_above_top = ruler_top + RULER_HEIGHT + 4;
    const layers_above_top = tracks_above_top + tracks_above_h;
    const layers_above_h = above_lanes.reduce((sum, c) => sum + band_h(c), 0);
    const seq_top = layers_above_top + layers_above_h + above_band + (above_count ? 2 : 0);
    // Both strands, touching: the sequence, then its complement. Nothing until zoomed in enough.
    const strand_h = z >= LETTER_ZOOM ? STRAND_LETTER : z >= STRIP_ZOOM ? STRAND_STRIP : 0;
    const seq_height = strand_h * 2;
    // Reverse primers sit directly under the complement strand (lane 0 touches it), then the
    // features. Each coding feature's translation is inside its own slot, above its bar.
    const below_top = seq_top + seq_height + (seq_height ? 4 : 0);
    const below_band = below_count ? below_count * primer_lane_h + 4 : 0;
    const after_primers = below_top + below_band + (seq_height && !below_band ? 2 : 0);
    // Room for the residue numbers above the amino acids, so they clear the strand above.
    const feature_top = show_codons
      ? after_primers + (aa_of.size ? AA_INDEX_ROOM : 0)
      : below_band
        ? after_primers + 10
        : seq_top + seq_height + FEATURE_GAP;
    const aa_top = (id) => (aa_of.has(id) && tops.has(id) ? feature_top + tops.get(id) : null);
    const bar_y = (id) => feature_top + (tops.get(id) ?? 0) + aa_pad(id);
    const aa_bands = [];
    if (show_codons) {
      for (const feature of visible_features) {
        const top = aa_top(feature.id);
        if (top === null) continue;
        aa_bands.push({
          id: feature.id,
          top,
          height: 18,
          spans: feature.segments.map((seg) => [seg.start, seg.end]),
        });
      }
    }
    this.track = {
      top: seq_top,
      height: seq_height,
      aa_bands,
      strand_h,
    };
    const features_bottom = feature_top + Math.max(this.lane_h, packed.height);
    const layers_below_top = features_bottom + 4;
    const layers_below_h = below_lanes.reduce((sum, c) => sum + band_h(c), 0);
    const tracks_below_top = layers_below_top + layers_below_h;
    const below_extras = layers_below_h + tracks_below_h;
    const height = features_bottom + (below_extras ? 4 + below_extras : 0) + 16;
    // Search hits and the selection sit in groups of their own (behind and in front of the track),
    // so stepping through hits or moving the selection only rewrites those (see `redraw_overlay`).
    const overlay = this.overlay_markup(state, x_of, b0, b1, height);
    let body = `<g class="f3-lin-under">${overlay.under}</g>`;
    const ruler_content = this.ruler_markup(x_of, b0, b1, x1 - x0, axis, z, n);
    // The ruler is its own element (see `$ruler`), so the browser can pin it while scrolling.
    const ruler = svg_string(
      'svg',
      { xmlns: 'http://www.w3.org/2000/svg', class: 'f3-svg', width, height: RULER_HEIGHT },
      `<g transform="translate(${-x0},${-ruler_top})">${ruler_content}</g>`,
    );
    if (site_pack)
      body += this.sites_markup(
        sites,
        site_pack,
        x_of,
        x0,
        x1,
        site_band,
        window_from,
        window_to,
        seq_top,
        strand_h,
        seq_height,
        z,
      );
    if (seq_height) body += this.bases_markup(seq, b0, b1, z, x_of, seq_top, strand_h);
    else if (layers_above_h || tracks_above_h || above_count || below_count) {
      // Subtle DNA axis when zoomed out past strip zoom so above-layers, primers, and junction
      // leaders visually land on the sequence track.
      body += svg_string('line', {
        class: 'f3-lin-backbone',
        x1: Math.max(x0, x_of(0)),
        x2: Math.min(x1, x_of(n)),
        y1: seq_top,
        y2: seq_top,
      });
    }
    // The letters are drawn later, on top of the cut line.
    let codon_labels = '';
    if (show_codons) {
      let shapes = '';
      for (const band of aa_bands) {
        const drawn = this.codons_markup(
          codons.codons_for(band.id),
          z,
          x_of,
          x0,
          x1,
          band.top,
          window_from,
          window_to,
        );
        shapes += drawn.shapes;
        codon_labels += drawn.labels;
      }
      body += shapes;
      body += this.protease_lines_markup(
        state.protease_cuts,
        x_of,
        x0,
        x1,
        (id) => aa_top(codons.owner_of(id) ?? id),
        selection,
      );
    }
    if (site_pack) {
      // Shown (by ui/enzymeFocus) while an enzyme name is hovered: the bases it recognizes and the
      // cut, over the sequence strip so the recognized bases are tinted too.
      const band_top = ruler_top + RULER_HEIGHT - 4;
      const band_bottom = seq_top + (seq_height || 8);
      body += this.recognition_markup(
        sites,
        x_of,
        z,
        n,
        x0,
        x1,
        band_top,
        band_bottom,
        window_from,
        window_to,
        seq_top,
        strand_h,
        seq_height,
      );
    }
    if (!features_capped)
      body += this.features_markup(
        visible_features,
        lanes,
        z,
        x_of,
        x0,
        x1,
        bar_y,
        selection,
        state.record.seq.length,
        primer_markers ? seq_top - 2 - primer_lane_h : seq_top - 4 - this.bar_h,
        below_top,
        { labels, primer_lane_h, primer_markers },
      );
    const seq_geometry = { top: seq_top, strand_h, height: seq_height };
    const layer_ctx = { x_of, x0, x1, seq: seq_geometry, root: this.$root?.[0] };
    // Marks that follow a feature: in strips under its bar.
    for (const [host, plan] of layer_plan.attached) {
      body += edge_markup(plan, bar_y(host), this.bar_h, layer_ctx);
    }
    // Nearest the sequence first: above it that is the bottom of the stack.
    let cursor = layers_above_top + layers_above_h;
    layer_plan.above.forEach((plan, i) => {
      const h = band_h(above_lanes[i]);
      cursor -= h;
      body += layer_markup(plan, cursor, { ...layer_ctx, over: true, count: above_lanes[i] });
    });
    cursor = layers_below_top;
    layer_plan.below.forEach((plan, i) => {
      body += layer_markup(plan, cursor, { ...layer_ctx, over: false, count: below_lanes[i] });
      cursor += band_h(below_lanes[i]);
    });
    // Numeric data tracks: above tracks sit between the ruler and annotation layers; below tracks
    // sit under the below annotation layers. Lower `order` is nearer the sequence.
    const tx0 = Math.max(x0, x_of(0));
    const tx1 = Math.min(x1, x_of(n));
    const track_ctx = { x_of, b0, b1, x0: tx0, x1: tx1 };
    const track_bands = [];
    let t_cursor = tracks_above_top + tracks_above_h;
    for (const tr of tracks_above) {
      t_cursor -= tr.height + TRACK_BAND_GAP;
      track_bands.push({ track: tr, top: t_cursor, height: tr.height });
      body += track_markup(tr, t_cursor, track_ctx);
    }
    t_cursor = tracks_below_top;
    for (const tr of tracks_below) {
      track_bands.push({ track: tr, top: t_cursor, height: tr.height });
      body += track_markup(tr, t_cursor, track_ctx);
      t_cursor += tr.height + TRACK_BAND_GAP;
    }
    this.track_bands = track_bands;
    body += codon_labels; // above the protease cut, so a letter is never hidden by the line
    // On top of everything, so the ends of a selection (and the caret) are easy to spot.
    body += `<g class="f3-lin-over">${overlay.over}</g>`;
    this.drawn = {
      x0,
      x1,
      height,
      b0,
      b1,
      feature_id: selection?.feature_id ?? null,
      hits: state.hits,
    };

    const markup = svg_string(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg',
        class: 'f3-svg',
        width,
        height,
      },
      `<g transform="translate(${-x0},0)">${body}</g>`,
    );
    const export_layer = `<g transform="translate(${-x0},0)">${body}${ruler_content}</g>`;
    return {
      markup,
      export_layer,
      ruler,
      ruler_top,
      height,
      features_capped,
      axis,
    };
  }
  /**
   * What changes while stepping through search hits or moving the selection: the hit and selection
   * bands (`under`, behind the track) and the selection ends or caret (`over`, in front of it).
   */
  overlay_markup(state, x_of, b0, b1, height) {
    const { record, selection, caret, hits, hit_index } = state;
    const n = record.seq.length;
    let under = '';
    const band = (start, end, cls) => {
      const left = x_of(start);
      under += svg_string('rect', {
        class: cls,
        x: left,
        y: 0,
        width: Math.max(1, x_of(end) - left),
        height,
      });
    };
    for (const [i, hit] of hits.entries()) {
      if (!span_overlaps_window(hit.start, hit.end, n, b0, b1)) continue;
      const cls = i === hit_index ? 'f3-svg-hit-current' : 'f3-svg-hit';
      for (const [a, b] of split_wrapped_span(hit.start, hit.end, n)) band(a, b, cls);
    }
    let over = '';
    if (selection) {
      for (const [a, b] of split_wrapped_span(selection.start, selection.end, n))
        band(a, b, 'f3-svg-sel');
      for (const pos of [selection.start, selection.end]) {
        over += svg_string('line', {
          class: 'f3-svg-sel-edge',
          x1: x_of(pos),
          x2: x_of(pos),
          y1: 0,
          y2: height,
        });
        // A downward triangle on top of each end, so a selection reads as one at a glance.
        over += svg_string('path', {
          class: 'f3-svg-sel-tri',
          d: `M${x_of(pos) - 6} 0 L${x_of(pos) + 6} 0 L${x_of(pos)} 9 Z`,
        });
      }
    } else if (caret !== null) {
      // A single position is the same full-height mark as one end of a selection, and it blinks.
      over += svg_string('line', {
        class: 'f3-svg-caret',
        x1: x_of(caret),
        x2: x_of(caret),
        y1: 0,
        y2: height,
      });
    }
    return { under, over };
  }

  /**
   * Selection-only changes (stepping through hits, moving the caret): rewrite just the overlay
   * groups of the drawn track instead of laying out and drawing everything again.
   * @returns {boolean} false when a full draw is needed
   */
  redraw_overlay(state, changed) {
    // Infinite mode draws several copies of the track: a full draw is simplest.
    if (this.looping || this.options.infinite === true) return false;
    const drawn = this.drawn;
    const svg = this.$svg[0].firstElementChild;
    const under = svg?.querySelector('.f3-lin-under');
    const over = svg?.querySelector('.f3-lin-over');
    if (!drawn || !under || !over) return false;
    if (![...changed].every((key) => OVERLAY_KEYS.has(key))) return false;
    // A selected feature is drawn highlighted in the track itself.
    if ((state.selection?.feature_id ?? null) !== drawn.feature_id) return false;
    // Scrolled since the last draw (e.g. to reveal a hit): the window itself has to be redrawn.
    if (Math.abs(this.$scroll.scrollLeft() - drawn.x0) > 0.5) return false;
    const z = this.zoom();
    const { b0, b1, height } = drawn;
    const x_of = (base) => PAD + base * z;
    const markup = this.overlay_markup(state, x_of, b0, b1, height);
    under.innerHTML = markup.under;
    over.innerHTML = markup.over;
    this.update_selection_tag(state);
    return true;
  }

  ruler_markup(x_of, b0, b1, viewport_width, baseline, z, n) {
    let out = svg_string('line', {
      class: 'f3-svg-axis',
      x1: x_of(b0),
      x2: x_of(b1),
      y1: baseline,
      y2: baseline,
    });
    const step = nice_step(viewport_width / z, viewport_width / 110);
    const minor = step >= 5 ? step / 5 : step;
    for (let pos = Math.ceil(b0 / minor) * minor; pos <= b1; pos += minor) {
      const major = pos % step === 0;
      out += svg_string('line', {
        class: major ? 'f3-svg-tick' : 'f3-svg-tick-minor',
        x1: x_of(pos),
        x2: x_of(pos),
        y1: baseline,
        y2: baseline - (major ? 8 : 4),
      });
      if (major && pos > 0 && pos <= n) {
        out += svg_string(
          'text',
          {
            class: 'f3-svg-ruler',
            x: x_of(pos),
            y: baseline - 12,
          },
          format_number(pos),
        );
      }
    }
    return out;
  }

  /**
   * Cut line through the sequence: straight, or staggered across both strands for a sticky end.
   * @param {string} line_class  `f3-svg-site-line` or `f3-svg-recog-cut`
   */
  cut_lines_svg(
    site,
    x,
    y1,
    y_end,
    seq_top,
    strand_h,
    seq_height,
    z,
    from,
    to,
    line_class,
    { folded = false } = {},
  ) {
    const both = seq_height >= 2 * strand_h && strand_h > 0;
    const through = seq_height > 0;
    const extra = folded ? ' f3-svg-site-line-more' : '';
    if (!through || !both || !site.overhang) {
      return svg_string('line', {
        class: `${line_class}${extra}`,
        x1: x,
        x2: x,
        y1,
        y2: y_end,
      });
    }
    const y_mid = seq_top + strand_h;
    const dx = cut_stagger_dx(site, from, to, z);
    if (!dx) {
      return svg_string('line', {
        class: `${line_class}${extra}`,
        x1: x,
        x2: x,
        y1,
        y2: y_end,
      });
    }
    const x2 = x + dx;
    let out = svg_string('line', {
      class: `${line_class}${extra}`,
      x1: x,
      x2: x,
      y1,
      y2: y_mid,
    });
    out += svg_string('line', {
      class: 'f3-svg-cut-step',
      x1: Math.min(x, x2),
      x2: Math.max(x, x2),
      y1: y_mid,
      y2: y_mid,
    });
    out += svg_string('line', {
      class: 'f3-svg-cut-low',
      x1: x2,
      x2: x2,
      y1: y_mid,
      y2: y_end,
    });
    return out;
  }

  /** Hidden until its enzyme is hovered: a tint over the recognized bases and a mark at the cut. */
  recognition_markup(
    sites,
    x_of,
    z,
    n,
    x0,
    x1,
    top,
    bottom,
    from = 0,
    to = Infinity,
    seq_top = 0,
    strand_h = 0,
    seq_height = 0,
  ) {
    let out = '';
    const lo = lower_bound(sites, from - 40, (site) => site.start);
    for (let i = lo; i < sites.length && sites[i].start < to + 40; i++) {
      const site = sites[i];
      const cut = x_of(site.cut);
      if (cut < x0 - 200 || cut > x1 + 200) continue;
      let parts = '';
      for (const [a, b] of recognition_spans(site, n)) {
        const x = x_of(a);
        const width = Math.max(2, (b - a) * z);
        parts += svg_string('rect', {
          class: 'f3-svg-recog-band',
          x,
          y: top,
          width,
          height: bottom - top,
        });
      }
      parts += this.cut_lines_svg(
        site,
        cut,
        top,
        bottom,
        seq_top,
        strand_h,
        seq_height,
        z,
        from,
        to,
        'f3-svg-recog-cut',
      );
      out += svg_string(
        'g',
        {
          class: 'f3-svg-recog',
          'data-sid': site_key(site),
        },
        parts,
      );
    }
    return out;
  }
  sites_markup(
    sites,
    { places, more },
    x_of,
    x0,
    x1,
    site_band,
    from = 0,
    to = Infinity,
    seq_top = 0,
    strand_h = 0,
    seq_height = 0,
    z = 1,
  ) {
    let out = '';
    const lo = lower_bound(sites, from - 40, (site) => site.start);
    for (let i = lo; i < sites.length && sites[i].start < to + 40; i++) {
      const site = sites[i];
      const x = x_of(site.cut);
      if (x < x0 - 80 || x > x1 + 80) continue;
      const { level, label, more: folded } = places.get(site_key(site));
      const top = 2 + level * SITE_LEVEL_HEIGHT;
      const y1 = folded ? top + MORE_LINE_OFFSET : top;
      const ruler_bottom = site_band + RULER_HEIGHT - 4;
      const y_end = seq_height > 0 ? seq_top + seq_height : ruler_bottom;
      const line = this.cut_lines_svg(
        site,
        x,
        y1,
        y_end,
        seq_top,
        strand_h,
        seq_height,
        z,
        from,
        to,
        'f3-svg-site-line',
        {
          folded,
        },
      );
      const name = label
        ? svg_string(
            'text',
            {
              class: 'f3-svg-site',
              x: x + 3,
              y: top + 9,
            },
            mark_svg(site.enzyme, this.store.state.search_name, {
              prefix: true,
            }),
          )
        : '';
      out += svg_string(
        'g',
        {
          class: 'f3-site-hit',
          'data-site': `${site.start},${site.length}`,
          'data-enzyme': site.enzyme,
        },
        `${line}${name}${this.store.state.ui?.site_tips === false ? `<title>${escape_html(cut_title(site))}</title>` : ''}`,
      );
    }
    // Names that did not fit are one "+N" label over their lines; click it to zoom in on them.
    for (const group of more) {
      const x = x_of(group.sites[0].cut);
      if (x < x0 - 80 || x > x1 + 80) continue;
      const cuts = group.sites.map((s) => s.cut);
      out += svg_string(
        'g',
        {
          class: 'f3-more-hit',
          'data-more': `${Math.min(...cuts)},${Math.max(...cuts)}`,
        },
        svg_string(
          'text',
          {
            class: 'f3-svg-site-more',
            x: x + 3,
            y: 2 + group.level * SITE_LEVEL_HEIGHT + 9,
          },
          `+${format_number(group.sites.length)}`,
        ) + `<title>${escape_html(more_title(group))}</title>`,
      );
    }
    return out;
  }
  /**
   * The two strands in the window: the sequence, then the complement directly under it (3' to 5',
   * so each pair lines up). Letters when close, colored bars one step further out.
   */
  bases_markup(seq, b0, b1, z, x_of, top, strand_h) {
    const forward = seq.slice(b0, b1);
    const letters = z >= LETTER_ZOOM;
    const colors = this.store.state.residue_colors?.bases;
    const strand = (bases, y, comp) => {
      const extra = comp ? ' f3-svg-comp' : '';
      let out = '';
      for (let i = 0; i < bases.length; i++) {
        const base = bases[i];
        const own = colors?.get(b0 + i);
        if (letters) {
          out += svg_string(
            'text',
            {
              class: `f3-svg-base f3-n-${base}${extra}`,
              x: x_of(b0 + i) + z / 2,
              y: y + strand_h - 4,
              style: own ? `fill:${own}` : undefined,
            },
            base,
          );
        } else {
          out += svg_string('rect', {
            class: `f3-svg-strip f3-r-${base}${extra}`,
            x: x_of(b0 + i),
            y,
            width: z + 0.5,
            height: strand_h,
            style: own ? `fill:${own}` : undefined,
          });
        }
      }
      return out;
    };
    return strand(forward, top, false) + strand(complement(forward), top + strand_h, true);
  }
  codons_markup(codons, z, x_of, x0, x1, top, from = 0, to = Infinity) {
    let shapes = '';
    let labels = '';
    const cut_edges = protease_cut_edges(this.store.state.protease_cuts);
    const lo = lower_bound(codons, from - 3, (codon) => codon.start);
    for (let i = lo; i < codons.length && codons[i].start < to; i++) {
      const codon = codons[i];
      const left = x_of(codon.start);
      if (left + z * 3 < x0 || left > x1) continue;
      // A chevron per codon: forward points right, reverse left. Each joint straddles the base
      // boundary by half its depth, so a point and the next codon's notch share one edge.
      const w = z * 3;
      const d = Math.min(4, w / 3);
      const h = d / 2;
      const mid = top + 8;
      // The first and last codon of a run end in a clean vertical edge, as do the two residues a
      // protease cuts between.
      const prev = codons[i - 1];
      const next = codons[i + 1];
      const rev = codon.strand === -1;
      const strand = rev ? -1 : 1;
      const joined_left =
        prev &&
        prev.strand === codon.strand &&
        prev.end === codon.start &&
        !cut_edges.has(`${strand}:${codon.start}`);
      const joined_right =
        next &&
        next.strand === codon.strand &&
        next.start === codon.end &&
        !cut_edges.has(`${strand}:${codon.end}`);
      const bottom = top + 16;
      const left_side = !joined_left
        ? [
            [left, top],
            [left, bottom],
          ]
        : rev
          ? [
              [left + h, top],
              [left - h, mid],
              [left + h, bottom],
            ]
          : [
              [left - h, top],
              [left + h, mid],
              [left - h, bottom],
            ];
      const right_side = !joined_right
        ? [
            [left + w, top],
            [left + w, bottom],
          ]
        : rev
          ? [
              [left + w + h, top],
              [left + w - h, mid],
              [left + w + h, bottom],
            ]
          : [
              [left + w - h, top],
              [left + w + h, mid],
              [left + w - h, bottom],
            ];
      // Pull each side in by half a pixel so adjacent codons have 1px of air between them.
      const inset = (side, dx) => side.map(([x, y]) => [x + dx, y]);
      const pts = [
        ...inset(left_side, 0.5).slice(0, 1),
        ...inset(right_side, -0.5),
        ...inset(left_side, 0.5).slice(1).reverse(),
      ];
      const kind = aa_kind(codon.aa, codon.n);
      const table = this.store.state.residue_colors;
      const own = table && (table.codons.get(codon.start + 1) ?? table.bases.get(codon.start + 1));
      shapes += svg_string('polygon', {
        class: kind ? `f3-svg-aa-${kind}` : i % 2 ? 'f3-svg-codon-b' : 'f3-svg-codon-a',
        points: pts.map((p) => p.join(',')).join(' '),
        style: own ? `fill:${own}` : undefined,
      });
      if (z * 3 >= 10)
        labels += svg_string(
          'text',
          {
            class: 'f3-svg-aa',
            x: left + z * 1.5,
            y: top + 12,
            style: own
              ? `fill:${ink_for_color(own, this.$root?.[0]) ?? 'currentColor'}`
              : undefined,
          },
          codon.aa,
        );
      // A tiny residue index above every tenth amino acid; drawn over the existing space, so
      // nothing moves.
      if (codon.n % 10 === 0 && z * 3 >= 10)
        labels += svg_string(
          'text',
          {
            class: 'f3-svg-aa-index',
            x: left + z * 1.5,
            y: top - 1,
          },
          String(codon.n),
        );
    }
    return { shapes, labels };
  }
  features_markup(
    features,
    lanes,
    z,
    x_of,
    x0,
    x1,
    top_of,
    selection,
    seq_length,
    above_top,
    below_top,
    { labels, primer_lane_h, primer_markers },
  ) {
    let out = '';
    for (const f of features) {
      const { color, ink, light } = feature_style(f, this.options.feature_colors, this.$root?.[0]);
      const bar_class = light ? 'f3-svg-bar f3-bar-light' : 'f3-svg-bar';
      if (is_primer(f)) {
        const over = is_top_primer(f);
        const y = over
          ? above_top - lanes.get(f.id) * primer_lane_h
          : below_top + lanes.get(f.id) * primer_lane_h;
        const marker = primer_markers || this.primer_is_marker(f, z);
        out += marker
          ? this.primer_marker_markup(
              f,
              y,
              color,
              z,
              x_of,
              x0,
              x1,
              selection,
              over,
              labels.get(f.id),
            )
          : this.primer_markup(f, y, color, z, x_of, x0, x1, selection, over);
        continue;
      }
      const y = top_of(f.id);
      const label_width = f.name.length * LABEL_CHAR_WIDTH + 10;
      const label = labels.get(f.id) ?? 'in';
      let parts = '';
      let names = '';
      let visible = false;
      f.segments.forEach((seg, i) => {
        const left = x_of(seg.start);
        const w = Math.max(1.5, (seg.end - seg.start) * z);
        if (left + w + label_width < x0 || left > x1) return;
        visible = true;
        const head = feature_segment_head(f, i);
        const tip = Math.min(8, w / 2);
        const orf = f.source === 'orf';
        const fill = orf ? `color-mix(in srgb, ${color} 14%, var(--fivethree-bg))` : color;
        const stroke =
          orf && color !== 'var(--fivethree-f-orf)' ? `;--fivethree-orf-stroke:${color}` : '';
        parts += svg_string('path', {
          class: bar_class,
          d: bar_path(left, y, w, head, this.bar_h, tip),
          style: `fill:${fill}${stroke}`,
        });
        parts += this.residue_strip(f, seg, left, w, y, head, z, x0, x1);
        if (i > 0) {
          const previous = f.segments[i - 1];
          if (seg.start > previous.end) {
            parts += svg_string('line', {
              class: 'f3-svg-join',
              x1: x_of(previous.end),
              x2: left,
              y1: y + this.bar_h / 2,
              y2: y + this.bar_h / 2,
            });
          }
        }
        // The visible part of the bar, so a label stays readable while its bar scrolls past.
        const shown_left = Math.max(left, x0);
        const shown_right = Math.min(left + w, x1);
        const shown_width = shown_right - shown_left;
        if (i === 0 || shown_width >= label_width) {
          // Placed as packed: on the bar (shortened to its visible part if need be), or beside it.
          const place = shown_width >= label_width ? 'in' : label;
          const inside = place === 'in' || place === 'short';
          const flip = place === 'left';
          // After the bar, it is cut short of the end of the sequence.
          const room = inside ? shown_width - 10 : x_of(seq_length) + PAD - (left + w + 4);
          const shown = flip ? f.name : shorten(f.name, room, LABEL_CHAR_WIDTH);
          if (!shown) return;
          names += svg_string(
            'text',
            {
              class: inside ? 'f3-svg-label-in' : flip ? 'f3-svg-label-flip' : 'f3-svg-label-out',
              x: inside ? (shown_left + shown_right) / 2 : flip ? left - 4 : left + w + 4,
              y: y + this.bar_h / 2 + 4,
              ...(inside &&
                (f.source === 'orf' || ink) && {
                  style: `fill:${f.source === 'orf' ? 'var(--fivethree-f-orf-ink)' : ink}`,
                }),
            },
            mark_svg(shown, this.store.state.search_name),
          );
        }
      });
      if (!visible) continue;
      const protease = this.store.state.protease_cuts?.get(f.id);
      if (protease) parts += this.protease_notch_svg(protease, x_of(protease.cut), y);
      parts += names;
      const classes = ['f3-feat'];
      if (selection?.feature_id === f.id) classes.push('f3-selected');
      if (f.source === 'auto') classes.push('f3-auto');
      if (f.source === 'orf') classes.push('f3-orf');
      out += svg_string(
        'g',
        {
          class: classes.join(' '),
          'data-fid': f.id,
          'aria-label': feature_title(f),
        },
        parts,
      );
    }
    return out;
  }

  /** Where a protease cuts a site's bar: a line across it under a small downward wedge. */
  protease_notch_svg(protease, x, y) {
    const bottom = y + this.bar_h;
    return this.cut_stroke(x, y - 2, bottom + 2) + this.cut_wedge(x, y);
  }

  /** A protease cut: a white outline with the colored line on top of it. */
  cut_stroke(x, y1, y2, extra = '') {
    const line = (cls) => svg_string('line', { class: cls, x1: x, x2: x, y1, y2 });
    return line('f3-svg-pcut-halo') + line(`f3-svg-pcut${extra}`);
  }

  /** The small wedge above a cut on a feature bar, outlined the same way. */
  cut_wedge(x, y) {
    const d = `M${x - 4} ${y - 6} L${x + 4} ${y - 6} L${x} ${y - 1} Z`;
    return svg_string('path', { class: 'f3-svg-pcut-tri', d });
  }

  /** Each protease cut as a line down through the translation, between two amino acids. */
  protease_lines_markup(cuts, x_of, x0, x1, aa_top, selection) {
    let out = '';
    for (const protease of cuts?.values() ?? []) {
      const codon_top = aa_top(protease.feature_id);
      if (codon_top === null) continue;
      const x = x_of(protease.cut);
      if (x < x0 - 10 || x > x1 + 10) continue;
      const selected = selection?.feature_id === protease.feature_id ? ' f3-selected' : '';
      out += svg_string(
        'g',
        { class: `f3-feat f3-pcut${selected}`, 'data-fid': protease.feature_id },
        svg_string('rect', {
          class: 'f3-svg-pcut-hit',
          x: x - 4,
          y: codon_top,
          width: 8,
          height: 18,
        }) +
          this.cut_stroke(x, codon_top - 2, codon_top + 20, ' f3-svg-pcut-aa') +
          `<title>${escape_html(protease_title(protease))}</title>`,
      );
    }
    return out;
  }

  /** The amino-acid band under the pointer at `base`, if the pointer is on one. */
  aa_band_at(y, base) {
    for (const band of this.track?.aa_bands ?? []) {
      if (y < band.top || y > band.top + band.height) continue;
      if (band.spans.some(([from, to]) => base >= from && base < to)) return band;
    }
    return null;
  }

  /**
   * The per-residue colors of a feature as bars laid over its bar (one per run of equal color,
   * and at most one per pixel when zoomed out). The tip of an arrow stays the feature's color.
   */
  residue_strip(f, seg, left, w, y, head, z, x0, x1) {
    const colors = this.store.state.residue_colors?.by_feature.get(f.id)?.bases;
    if (!colors) return '';
    const step = Math.max(1, Math.ceil(1 / z));
    const a = Math.max(seg.start, Math.floor((Math.max(left, x0) - left) / z) + seg.start);
    const b = Math.min(seg.end, Math.ceil((Math.min(left + w, x1) - left) / z) + seg.start);
    const tip = head ? Math.min(this.bar_h / 2, w) : 0;
    let out = '';
    let run = null;
    const flush = () => {
      if (!run) return;
      let from = left + (run.from - seg.start) * z;
      let to = left + (run.to - seg.start) * z;
      if (head === 1) to = Math.min(to, left + w - tip);
      if (head === -1) from = Math.max(from, left + tip);
      if (to > from) {
        out += svg_string('rect', {
          class: 'f3-svg-residue',
          x: from,
          y,
          width: to - from + 0.4,
          height: this.bar_h,
          style: `fill:${run.color}`,
        });
      }
      run = null;
    };
    for (let p = a; p < b; p += step) {
      const c = colors.get(p);
      if (run && run.color === c && run.to === p) run.to = Math.min(p + step, b);
      else {
        flush();
        if (c) run = { color: c, from: p, to: Math.min(p + step, b) };
      }
    }
    flush();
    return out;
  }

  /**
   * Half-arrowhead (a harpoon) at the 3' end, pointing the direction of extension: its tip sits on
   * the primer line and its barb is on the side away from the sequence, so the primer reads like
   * `______>` lying on its strand.
   */
  primer_arrow(x, line_y, color, forward, w = 8, over = true) {
    const barb = over ? line_y - 6 : line_y + 6;
    const tip = forward ? x + w : x - w;
    const points = `${x},${barb} ${tip},${line_y} ${x},${line_y}`;
    return svg_string('polygon', {
      class: 'f3-svg-primer-arrow',
      points,
      style: `fill:${color}`,
    });
  }

  /**
   * A primer: a thin line along its span, a tick at its 3' end, and its name and Tm beside the
   * tick, running back along the primer.
   */
  primer_markup(f, y, color, z, x_of, x0, x1, selection, over) {
    const { record } = this.store.state;
    const text = feature_label(record, f);
    // The name runs back from the tick: leftward from the right-hand 3' end of a forward primer.
    const leftward = f.strand !== -1;
    // The line is the edge nearest the sequence: bottom of a primer above it, top of one below.
    const line_y = over ? y + this.bar_h - 2 : y + 2;
    const three = three_prime_end(f);
    const text_width = text.length * LABEL_CHAR_WIDTH;
    let parts = '';
    let visible = false;
    f.segments.forEach((seg, i) => {
      const left = x_of(seg.start);
      const w = Math.max(1.5, (seg.end - seg.start) * z);
      const reach = i === three.segment ? text_width + 14 : 0;
      const from = leftward ? left + w - Math.max(w, reach) : left;
      const to = leftward ? left + w : left + Math.max(w, reach);
      if (to < x0 || from > x1) return;
      visible = true;
      // A transparent bar over the span makes the thin line easy to hover and click.
      parts += svg_string('rect', {
        class: 'f3-svg-bar f3-svg-primer-hit',
        x: left,
        y,
        width: w,
        height: this.bar_h,
      });
      parts += svg_string('line', {
        class: 'f3-svg-primer-line',
        x1: left,
        x2: left + w,
        y1: line_y,
        y2: line_y,
        style: `stroke:${color}`,
      });
      if (i !== three.segment) return;
      // The arrowhead sits inside the primer: its tip is the 3' end, so it never overhangs.
      const head = Math.min(8, w);
      const tick_x = leftward ? left + w - head : left + head;
      parts += this.primer_arrow(tick_x, line_y, color, f.strand !== -1, head, over);
      // The name normally runs back along the primer. Where it would leave the part of the track
      // on screen (the edge of the view, or an end of the sequence) it would be cut off, so it
      // flips to the other side of the tick, if the text fits there.
      const edge = 4;
      const min_x = x0 + edge;
      const max_x = Math.min(x1, x_of(record.seq.length) + PAD) - edge;
      const fits_left = tick_x - 5 - text_width >= min_x;
      const fits_right = tick_x + 5 + text_width <= max_x;
      let run_left = leftward;
      if (leftward && !fits_left && fits_right) run_left = false;
      else if (!leftward && !fits_right && fits_left) run_left = true;
      parts += svg_string(
        'text',
        {
          class: 'f3-svg-primer-label',
          x: run_left ? tick_x - 5 : tick_x + 5,
          y: over ? y + 11 : y + 15,
          'text-anchor': run_left ? 'end' : 'start',
        },
        mark_svg(text, this.store.state.search_name),
      );
    });
    if (!visible) return '';
    const classes = ['f3-feat', 'f3-primer'];
    if (selection?.feature_id === f.id) classes.push('f3-selected');
    if (f.source === 'auto') classes.push('f3-auto');
    return svg_string(
      'g',
      {
        class: classes.join(' '),
        'data-fid': f.id,
        'aria-label': feature_title(f, text),
      },
      parts,
    );
  }

  /**
   * A primer too short at this zoom to draw as a line: a solid arrow centered on where it binds,
   * pointing the way it extends, with its name and Tm beside it (`side` is where it was packed).
   */
  primer_marker_markup(f, y, color, z, x_of, x0, x1, selection, over, side = 'right') {
    const { record } = this.store.state;
    const text = feature_label(record, f);
    const text_w = text.length * LABEL_CHAR_WIDTH;
    const seg = f.segments[three_prime_end(f).segment];
    const [from, to] = marker_extent(x_of(seg.start), x_of(seg.end));
    const left_label = side === 'left';
    if (Math.max(to + 4 + text_w, from) < x0 || Math.min(from - 4 - text_w, to) > x1) return '';
    const mid = y + PRIMER_MARKER_LANE / 2;
    const forward = f.strand !== -1;
    // Tail, then a head twice as wide as the shaft at the 3' end.
    const [tail, tip] = forward ? [from, to] : [to, from];
    const neck = tip - (forward ? 6 : -6);
    const points = [
      [tail, mid - 1.5],
      [neck, mid - 1.5],
      [neck, mid - 4.5],
      [tip, mid],
      [neck, mid + 4.5],
      [neck, mid + 1.5],
      [tail, mid + 1.5],
    ];
    let parts = svg_string('rect', {
      class: 'f3-svg-bar f3-svg-primer-hit',
      x: left_label ? from - 4 - text_w : from,
      y,
      width: to - from + 4 + text_w,
      height: PRIMER_MARKER_LANE,
    });
    parts += svg_string('polygon', {
      class: 'f3-svg-primer-marker',
      points: points.map((p) => p.join(',')).join(' '),
      style: `fill:${color}`,
    });
    parts += svg_string(
      'text',
      {
        class: 'f3-svg-primer-label',
        x: left_label ? from - 4 : to + 4,
        y: mid + 3.5,
        'text-anchor': left_label ? 'end' : 'start',
      },
      mark_svg(text, this.store.state.search_name),
    );
    const classes = ['f3-feat', 'f3-primer', 'f3-primer-marker'];
    if (over) classes.push('f3-primer-over');
    if (selection?.feature_id === f.id) classes.push('f3-selected');
    if (f.source === 'auto') classes.push('f3-auto');
    return svg_string(
      'g',
      { class: classes.join(' '), 'data-fid': f.id, 'aria-label': feature_title(f, text) },
      parts,
    );
  }

  /** Standalone SVG of the currently visible viewport for export. */
  export_svg() {
    const state = this.store.state;
    const scroll_left = this.$scroll.scrollLeft();
    const width = this.viewport_width();
    const copies = this.visible_copies(scroll_left, width);
    const build = () => copies.map(({ x0 }) => this.build_markup(state, x0, x0 + width, width));
    let built = build();
    if (built.length > 1) built = build();
    const height = Math.max(...built.map((b) => b.height));
    const markup = svg_string(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg',
        class: 'f3-svg',
        width,
        height,
        viewBox: `0 0 ${width} ${height}`,
      },
      built.map((b) => b.export_layer).join(''),
    );
    return {
      markup,
      width,
      height,
    };
  }
}
/**
 * Ways to label a feature bar, for hoist_window: on the bar when the name fits, else after it,
 * before it, or shortened on it (only when that lets the bar sit higher).
 * @param {string} name
 * @param {[number, number][]} spans  the bar's segments in px; the label goes with the first
 * @param {number} total  px width of the whole sequence
 */
function label_options(name, spans, total) {
  const [[left, right], ...rest] = spans;
  const label_w = name.length * LABEL_CHAR_WIDTH + 10;
  if (label_w <= right - left) return [{ spans, label: 'in' }];
  const options = [];
  if (right + 4 + label_w <= total + PAD)
    options.push({ spans: [[left, right + 4 + label_w], ...rest], label: 'right' });
  if (left - 4 - label_w >= -PAD)
    options.push({ spans: [[left - 4 - label_w, right], ...rest], label: 'left', cost: 0.1 });
  if (Math.floor((right - left - 10) / LABEL_CHAR_WIDTH) - 1 >= MIN_SHORT_NAME)
    options.push({ spans, label: 'short', cost: 1 });
  // No room on either side: after the bar, cut to what fits before the end of the sequence.
  if (!options.length)
    options.push({ spans: [[left, Math.max(right, total + PAD)], ...rest], label: 'right' });
  return options;
}

/** The px a primer marker covers: a short arrow centered on the primer. */
function marker_extent(left, right) {
  const mid = (left + right) / 2;
  return [mid - PRIMER_MARKER_LEN / 2, mid + PRIMER_MARKER_LEN / 2];
}

function bar_path(x, y, w, head, h, tip = Math.min(8, w / 2)) {
  if (head === 1)
    return `M${x},${y}H${x + w - tip}L${x + w},${y + h / 2}L${x + w - tip},${y + h}H${x}Z`;
  if (head === -1)
    return `M${x + w},${y}H${x + tip}L${x},${y + h / 2}L${x + tip},${y + h}H${x + w}Z`;
  return `M${x},${y}H${x + w}V${y + h}H${x}Z`;
}
function feature_title(f, name = f.name) {
  const note =
    f.identity !== undefined && f.identity < 1
      ? ` - ${Math.round(f.identity * 100)}% identity`
      : '';
  return `${name} (${f.type})${f.source === 'auto' ? ` - auto-annotated${note}` : ''}`;
}
