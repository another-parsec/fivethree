/**
 * Circular view: a plasmid map with arc features, tick marks, restriction sites and
 * collision-free labels with leader lines.
 * @module ui/circularView
 */
import { pack_lanes } from '../core/layout.js';
import { feature_by_id } from '../core/featureIndex.js';
import { thin_features } from '../core/thin.js';
import { feature_segment_head, split_wrapped_span } from '../core/utils.js';
import { touches } from './store.js';
import { mark_svg } from './matchMark.js';
import { el, escape_html, svg_string } from './dom.js';
import { is_primer, three_prime_end } from '../core/primer.js';
import { feature_label, format_bp, format_number, nice_step } from './format.js';
import { create_rotation_controls } from './rotationControls.js';
import { clamp_feature_height, DEFAULT_FEATURE_HEIGHT } from './options.js';
import { bind_view_selection, site_range } from './selection.js';
import { cut_title, site_key } from './siteLabels.js';
import { feature_color, feature_ink, feature_style } from './theme.js';
const TICK_LABEL_MIN_RADIUS = 80; // below this the numbers would crowd the ring
const TAU = Math.PI * 2;
/** Above this many features the ring draws only the largest ones in each region. */
const MAX_FEATURES = 500;
/** Scrolling turns the plasmid this many degrees per pixel of wheel movement. */
const DEGREES_PER_WHEEL_PX = 0.25;
const BAR = 15; // feature bar thickness at full size
const LANE_STEP = 19; // distance between lanes at full size
const MIN_LANE_STEP = 7;
const MIN_RADIUS = 80;
const CENTER_CLEARANCE = 56; // radius kept free for the ruler and the center caption
const RING_GAP = 8; // space between the backbone and the outermost feature lane
const LABEL_COLUMN_GAP = 56; // labels line up in a column this far outside the backbone
const LABEL_HEIGHT = 14;
const LABEL_MAX_CHARS = 28;
const LABEL_CHAR_WIDTH = 6.4; // average glyph width of the 11px label font
const MIN_ARC_PX = 1.5;
/** How long a double-clicked feature stays highlighted on the ring. */
const HIGHLIGHT_MS = 1200;
const HEAD_PX = 9;
const INSIDE_CHAR_WIDTH = 6; // average glyph width of the inside label font
const INSIDE_FONT_PX = 10.5;

/** The segment of a feature that carries its label. */
/** A label cut to fit: a site gives its short name, a primer keeps its Tm and cuts the name. */
let measure_context;
/** Rendered width of a label in px: measured when a canvas is available, else estimated. */
function label_width(text) {
  if (measure_context === undefined) {
    try {
      measure_context = document.createElement('canvas').getContext('2d') ?? null;
      if (measure_context)
        measure_context.font = '500 11px system-ui, -apple-system, "Segoe UI", sans-serif';
    } catch {
      measure_context = null;
    }
  }
  return measure_context ? measure_context.measureText(text).width : text.length * LABEL_CHAR_WIDTH;
}

/** The longest start of `base` (plus `tail`) that fits `max_px`, ending in an ellipsis. */
function cut_to_fit(base, tail, max_px, min_chars = 1) {
  for (let n = base.length - 1; n >= min_chars; n--) {
    const candidate = `${base.slice(0, n).trimEnd()}\u2026${tail}`;
    if (label_width(candidate) <= max_px) return candidate;
  }
  return null;
}

/**
 * A label cut to fit `max_px`: a site gives its short name, a primer keeps its Tm and cuts the
 * name. The result is always inside the room, never clipped by the edge of the stage.
 */
function fit_label({ text, short, tail = '' }, max_px) {
  const full = text + tail;
  if (label_width(full) <= max_px) return full;
  if (short === undefined && tail) {
    const kept = cut_to_fit(text, tail, max_px, 3);
    if (kept) return kept;
  }
  const base = short ?? text;
  if (label_width(base) <= max_px) return base;
  return cut_to_fit(base, '', max_px) ?? '\u2026';
}
const longest_segment = (f) =>
  [...f.segments].sort((a, b) => b.end - b.start - (a.end - a.start))[0];

/**
 * Choose which labels fit in a column. Cutting the list at the column height would keep only
 * the labels nearest the top; instead the column is cut into bands from top to bottom and each
 * band offers its largest feature first (sites count as largest), so labels stay spread out.
 */
function pick_labels(labels, limit) {
  if (labels.length <= limit) return labels;
  const bands = Math.max(1, Math.min(limit, 24));
  const lo = Math.min(...labels.map((l) => l.y));
  const hi = Math.max(...labels.map((l) => l.y));
  const buckets = Array.from({ length: bands }, () => []);
  for (const l of labels) {
    const i = Math.min(bands - 1, Math.floor(((l.y - lo) / Math.max(1, hi - lo)) * bands));
    buckets[i].push(l);
  }
  const rank = (l) => (l.kind === 'site' ? Number.POSITIVE_INFINITY : (l.span ?? 0));
  for (const b of buckets) b.sort((a, c) => rank(c) - rank(a));
  const kept = [];
  for (let round = 0; kept.length < limit; round++) {
    const tier = buckets.map((b) => b[round]).filter(Boolean);
    if (!tier.length) break;
    tier.sort((a, c) => rank(c) - rank(a));
    kept.push(...tier.slice(0, limit - kept.length));
  }
  return kept;
}

/** The plasmid name in the middle may span at most this share of the ring's diameter. */
const CENTER_NAME_SHARE = 0.9;
/** Width of one character of the center name (15px monospace). */
const CENTER_NAME_CHAR = 9;

/** Shorten a name to `max` characters by replacing its middle with an ellipsis. */
function middle_ellipsis(text, max) {
  if (text.length <= max || max < 5) return text;
  const keep = max - 1;
  const head = Math.ceil(keep / 2);
  return `${text.slice(0, head)}\u2026${text.slice(text.length - (keep - head))}`;
}

/** Geometry helper bound to a circle center. */
function create_polar(cx, cy) {
  return (radius, angle) => [cx + radius * Math.sin(angle), cy - radius * Math.cos(angle)];
}

/** Annular sector path from angle a0 to a1 (clockwise). */
function annulus_sector(polar, r0, r1, a0, a1) {
  const f = (p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${f(polar(r0, a0))}L${f(polar(r1, a0))}A${r1},${r1} 0 ${large} 1 ${f(polar(r1, a1))}L${f(polar(r0, a1))}A${r0},${r0} 0 ${large} 0 ${f(polar(r0, a0))}Z`;
}

/** Annular sector path from angle a0 to a1 (clockwise), optionally ending in an arrow head. */
function sector_path(polar, r0, r1, a0, a1, head, head_angle) {
  const use_head = head !== 0 && a1 - a0 > head_angle * 1.2;
  if (!use_head) return annulus_sector(polar, r0, r1, a0, a1);
  const f = (p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
  const mid = (r0 + r1) / 2;
  const large = (from, to) => (to - from > Math.PI ? 1 : 0);
  const body_start = use_head && head === -1 ? a0 + head_angle : a0;
  const body_end = use_head && head === 1 ? a1 - head_angle : a1;
  let d = `M${f(polar(r0, body_start))}L${f(polar(r1, body_start))}`;
  if (use_head && head === -1)
    d = `M${f(polar(r0, body_start))}L${f(polar(mid, a0))}L${f(polar(r1, body_start))}`;
  d += `A${r1},${r1} 0 ${large(body_start, body_end)} 1 ${f(polar(r1, body_end))}`;
  d +=
    use_head && head === 1
      ? `L${f(polar(mid, a1))}L${f(polar(r0, body_end))}`
      : `L${f(polar(r0, body_end))}`;
  d += `A${r0},${r0} 0 ${large(body_start, body_end)} 0 ${f(polar(r0, body_start))}Z`;
  return d;
}

/**
 * Spread label anchors vertically so they do not overlap, keeping order.
 * @param {{ y: number }[]} labels  sorted by y; `y` is updated in place
 * @param {number} top
 * @param {number} bottom
 */
/**
 * Sites whose labels would land on top of each other (closer than one label height at
 * `label_radius`) become one cluster, so a polylinker is one name and one leader.
 * @param {{ cut: number }[]} sites
 * @param {(base: number) => number} angle_of
 * @param {number} gap  minimum angle, in radians, between two separate labels
 */
export function cluster_sites(sites, angle_of, gap) {
  const sorted = [...sites].sort((a, b) => a.cut - b.cut);
  const clusters = [];
  for (const site of sorted) {
    const angle = angle_of(site.cut);
    const last = clusters[clusters.length - 1];
    if (last && angle - last.angle <= gap) last.sites.push(site);
    else
      clusters.push({
        angle,
        sites: [site],
      });
  }
  if (clusters.length > 1) {
    const first = clusters[0];
    const last = clusters[clusters.length - 1];
    if (first.angle + TAU - last.angle <= gap) {
      first.sites = [...last.sites, ...first.sites];
      const mid = first.sites[Math.floor((first.sites.length - 1) / 2)];
      first.angle = angle_of(mid.cut);
      clusters.pop();
    }
  }
  return clusters;
}
export function spread_labels(labels, top, bottom) {
  const n = labels.length;
  for (let i = 0; i < n; i++) {
    labels[i].y = Math.max(labels[i].y, i ? labels[i - 1].y + LABEL_HEIGHT : top);
  }
  const overflow = n ? labels[n - 1].y - bottom : 0;
  if (overflow > 0) {
    labels[n - 1].y = bottom;
    for (let i = n - 2; i >= 0; i--) {
      labels[i].y = Math.min(labels[i].y, labels[i + 1].y - LABEL_HEIGHT);
    }
  }
}
export class CircularView {
  /** @param {import('./viewContract.js').ViewDeps} deps */
  constructor({ $root, store, actions, options, icon }) {
    this.$root = $root;
    this.icon = icon;
    this.uid = Math.random().toString(36).slice(2, 7);
    this.store = store;
    this.actions = actions;
    this.options = options;
    this.geometry = null;
    this.last_markup = '';
    this.packed = null;
    this.highlighted_id = null;
    this.highlight_timer = null;
  }
  mount($container) {
    this.$wrap = el('div', 'f3-circ', {
      tabindex: -1,
    });
    $container.append(this.$wrap);
    this.$wrap.on('click.fivethree', '[data-fid]', (e) => {
      const id = e.currentTarget.getAttribute('data-fid');
      this.actions.select_feature(id, e.shiftKey);
      if ((e.originalEvent ?? e).detail === 2) {
        this.framed_on_click = id;
        this.actions.frame_feature?.(id);
      } else {
        this.framed_on_click = null;
      }
    });
    this.$wrap.on('dblclick.fivethree', '[data-fid]', (e) => {
      const id = e.currentTarget.getAttribute('data-fid');
      if (this.framed_on_click === id) {
        this.framed_on_click = null;
        return;
      }
      this.actions.frame_feature?.(id);
    });
    // Scrolling over the map turns the plasmid; the slider in the lower right shows how far.
    this.$wrap.on('wheel.fivethree', (e) => {
      if (this.options.rotation_enabled === false) return; // let the page scroll
      const event = e.originalEvent;
      if (event.ctrlKey || event.metaKey) return; // a pinch or a browser zoom
      event.preventDefault();
      const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      const pixels = delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
      this.actions.rotate_by(pixels * DEGREES_PER_WHEEL_PX);
    });
    this.rotate_controls = create_rotation_controls({
      icon: this.icon,
      actions: this.actions,
    });
    $container.append(this.rotate_controls.$el);
    this.unbind_drag = bind_view_selection(this.$wrap, this);

    // The selection summary (length, range, GC, Tm) lives outside the SVG, which is rewritten on every draw.
    this.$sel_tag = el('div', 'f3-lin-seltag f3-circ-seltag').hide().appendTo($container);
    this.$sel_pill = el('div', 'f3-lin-seltag-pill').appendTo(this.$sel_tag);

    // Hovering a folded "EcoRI +7" label opens the full list; clicking a row picks that enzyme.
    this.$flyout = el('div', 'f3-circ-flyout').hide().appendTo($container);
    this.$wrap.on('mouseover.fivethree', '[data-cluster]', (e) =>
      this.open_flyout(e.currentTarget),
    );
    this.$wrap.on('mouseout.fivethree', '[data-cluster]', () => this.close_flyout_soon());
    this.$flyout.on('mouseenter.fivethree', () => clearTimeout(this.flyout_timer));
    this.$flyout.on('mouseleave.fivethree', () => this.close_flyout_soon());
    this.$flyout.on('click.fivethree', '[data-site]', (e) => {
      const [start, end] = site_range(e.currentTarget);
      this.actions.select_site(start, end, e.currentTarget.getAttribute('data-enzyme'), e.shiftKey);
      this.close_flyout();
    });
  }

  /** Show the enzymes behind a folded label, next to it. */
  open_flyout(label) {
    clearTimeout(this.flyout_timer);
    const members = label.getAttribute('data-cluster');
    if (this.flyout_for === members && this.$flyout.is(':visible')) return;
    const by_key = new Map(
      [...(this.store.state.sites ?? []), ...(this.store.state.all_sites ?? [])].map((s) => [
        site_key(s),
        s,
      ]),
    );
    const sites = members
      .split('|')
      .map((key) => by_key.get(key))
      .filter(Boolean);
    if (sites.length < 2) return;
    this.flyout_for = members;
    this.$flyout.html(
      sites
        .map(
          (s) =>
            `<button type="button" class="f3-circ-flyout-row" data-site="${s.start},${s.length}" data-enzyme="${escape_html(s.enzyme)}" title="${escape_html(cut_title(s))}">${escape_html(s.enzyme)}<span>${format_number(s.cut)}</span></button>`,
        )
        .join(''),
    );
    this.$flyout.show();
    // Start at the label, grow away from the map, and stay inside the stage.
    const stage = this.$wrap[0].getBoundingClientRect();
    const box = label.getBoundingClientRect();
    const height = this.$flyout.outerHeight();
    const width = this.$flyout.outerWidth();
    const gap = 8;
    const on_right = box.left + box.width / 2 > stage.left + stage.width / 2;
    // Beside the label, never over it: outside it if there is room, else on the map side.
    let left = on_right ? box.right - stage.left + gap : box.left - stage.left - gap - width;
    if (left < 4 || left + width > stage.width - 4)
      left = on_right ? box.left - stage.left - gap - width : box.right - stage.left + gap;
    const top = Math.max(4, Math.min(box.top - stage.top - 4, stage.height - height - 4));
    this.$flyout.css({
      top,
      left: Math.max(4, Math.min(left, stage.width - width - 4)),
      right: 'auto',
    });
  }
  close_flyout_soon() {
    clearTimeout(this.flyout_timer);
    this.flyout_timer = setTimeout(() => this.close_flyout(), 160);
  }
  close_flyout() {
    clearTimeout(this.flyout_timer);
    this.flyout_for = null;
    this.$flyout?.hide();
  }
  destroy() {
    clearTimeout(this.flyout_timer);
    clearTimeout(this.highlight_timer);
    this.highlighted_id = null;
    this.$flyout?.remove();
    this.$sel_tag?.remove();
    this.unbind_drag?.();
    this.rotate_controls?.destroy();
    this.$wrap?.remove();
  }
  /** Size of a feature bar relative to the default; read on every draw so it can change live. */
  get scale() {
    return clamp_feature_height(this.options.feature_height) / DEFAULT_FEATURE_HEIGHT;
  }
  render(state = this.store.state, changed = new Set()) {
    if (!state.record) return;
    const width = this.$wrap[0].clientWidth || state.width || 600;
    const height = this.$wrap[0].clientHeight || state.height || 500;
    this.rotate_controls?.update(state);
    this.update_selection_tag(state);
    if (touches(changed, 'record', 'features')) this.packed = null;
    const markup = this.build_markup(state, width, height);
    if (markup !== this.last_markup) {
      this.last_markup = markup;
      this.$wrap[0].innerHTML = markup;
      this.close_flyout(); // its label may have moved or gone
    }
  }
  /** A small label at the top of the map for the selection: how many bases, start \u2013 end, GC and Tm. */
  update_selection_tag(state) {
    const { selection, record, info } = state;
    if (!this.$sel_tag) return;
    if (!selection || !record) return this.$sel_tag.hide();
    const n = record.seq.length;
    const { start, end } = selection;
    const length = end <= start ? n - start + end : end - start;
    if (length <= 0) return this.$sel_tag.hide();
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
    this.$sel_tag.css({ left: 0, right: 0, top: 8 }).show();
  }

  /** Drags travel around the ring and keep the side they started on. */
  get wraps() {
    return true;
  }

  base_at(event, dragging = false) {
    if (!this.geometry) return null;
    if (!dragging && event.target.closest?.('[data-fid], [data-site]')) return null;
    const svg_el = this.$wrap.find('svg')[0];
    if (!svg_el) return null;
    const box = svg_el.getBoundingClientRect();
    const dx = event.clientX - (box.left + this.geometry.cx);
    const dy = event.clientY - (box.top + this.geometry.cy);
    const radius = Math.hypot(dx, dy);
    const { radius: R } = this.geometry;
    const limit = this.geometry.outer ?? R;
    if (!dragging && (radius < R * 0.3 || radius > limit * 1.15)) return null;
    const angle = (Math.atan2(dx, -dy) - this.rotation_of(this.store.state) + TAU * 2) % TAU;
    const n = this.store.state.record.seq.length;
    return Math.min(n - 1, Math.floor((angle / TAU) * n));
  }

  /** The plasmid's turn in radians. */
  rotation_of(state) {
    return ((state.rotation ?? 0) / 360) * TAU;
  }

  /** Circular maps have no scrolling; nothing to reveal. */
  reveal() {}

  /** Briefly highlight a feature on the ring (used on double-click from the side panel). */
  frame_feature(id) {
    const feature = feature_by_id(this.store.state.features, id);
    if (!feature) return;
    clearTimeout(this.highlight_timer);
    if (this.highlighted_id === id && this.$wrap?.[0]) {
      for (const node of this.$wrap[0].querySelectorAll('.f3-highlight')) {
        node.classList.remove('f3-highlight');
        void node.getBoundingClientRect();
        node.classList.add('f3-highlight');
      }
    } else {
      this.highlighted_id = id;
      this.render();
    }
    this.highlight_timer = setTimeout(() => {
      this.highlighted_id = null;
      this.render();
    }, HIGHLIGHT_MS);
  }

  /** Past MAX_FEATURES the smallest features are left out, the largest kept in every region. */
  thinned_features(state, n) {
    const { features, selection, match_ids } = state;
    // Features a search or the list filter found are always drawn.
    const ids = match_ids ? [...match_ids] : [];
    if (selection?.feature_id) ids.push(selection.feature_id);
    if (this.highlighted_id && this.highlighted_id !== selection?.feature_id)
      ids.push(this.highlighted_id);
    const keep = ids.join('\0');
    const cache = this.thin_cache;
    if (cache && cache.source === features && cache.n === n && cache.keep === keep)
      return cache.features;
    const result = thin_features(features, n, {
      limit: MAX_FEATURES,
      keep: ids,
    });
    // Same array back when nothing was dropped, so lane packing keeps its own cache.
    this.thin_cache = { source: features, n, keep, features: result.features };
    return result.features;
  }

  pack_feature_lanes(features, n, gap) {
    if (this.packed?.features === features && this.packed.n === n && this.packed.gap === gap)
      return this.packed;
    const items = features.map((f) => ({
      id: f.id,
      spans: f.segments.map((s) => [s.start, s.end]),
      priority: f.source === 'orf' ? 1 : 0,
    }));
    const packed = pack_lanes(items, gap);
    this.packed = { features, n, gap, lanes: packed.lanes, lane_count: packed.lane_count };
    return this.packed;
  }

  build_markup(state, width, height) {
    const { record, sites, show_sites, selection, caret, hits, hit_index } = state;
    const n = record.seq.length;
    const features = this.thinned_features(state, n);
    const lane_gap = Math.max(1, n * 0.003);
    const { lanes, lane_count } = this.pack_feature_lanes(features, n, lane_gap);
    const label_margin = 164;
    const radius = Math.max(MIN_RADIUS, Math.min(height / 2 - 36, (width - label_margin * 2) / 2));
    const outer_radius = radius;
    const cx = width / 2;
    const cy = height / 2;
    this.geometry = {
      cx,
      cy,
      radius,
      outer: outer_radius,
    };
    const polar = create_polar(cx, cy);
    const turn = this.rotation_of(state);
    const angle_of = (base) => (base / n) * TAU + turn;
    // The backbone is the outer ring and every feature lives inside it. With many overlapping
    // features on a small ring the lanes thin out rather than cover the center caption.
    const fit =
      (radius - CENTER_CLEARANCE - RING_GAP - BAR * this.scale) / Math.max(1, lane_count - 1);
    const step = Math.max(MIN_LANE_STEP, Math.min(LANE_STEP * this.scale, fit));
    this.bar = Math.min(BAR * this.scale, step - 2);
    const lane_radius = (lane) => radius - RING_GAP - this.bar / 2 - lane * step;
    const inner_edge = lane_radius(Math.max(1, lane_count) - 1) - this.bar / 2;
    const min_angle = MIN_ARC_PX / radius;
    // Names go on the feature itself when they fit along its arc, and outside otherwise.
    const inside = this.plan_inside_labels(features, lanes, lane_radius, n);
    let body = svg_string('circle', {
      class: 'f3-svg-backbone',
      cx,
      cy,
      r: radius,
    });
    const labels = this.labels_markup(polar, {
      // While a search or filter is on, only the matches are named, so all of them fit.
      features: features.filter(
        (f) => !inside.has(f.id) && (!state.match_ids || state.match_ids.has(f.id)),
      ),
      sites: show_sites ? sites : [],
      radius: outer_radius,
      angle_of,
      anchor_for: (f) => lane_radius(lanes.get(f.id)) + this.bar / 2,
      width,
      height,
      cx,
      cy,
    });
    // Leader lines go underneath the features they point at.
    body += labels.leaders;
    body += this.ticks_markup(polar, n, outer_radius, angle_of);
    body += this.features_markup(polar, features, lanes, lane_radius, angle_of, min_angle, inside);
    // The selection sits over the bars so the span stays visible across them.
    body += this.range_markup(
      polar,
      selection,
      caret,
      hits,
      hit_index,
      radius + 3,
      inner_edge - 3,
      angle_of,
      n,
    );
    body += labels.captions;
    // The name must stay inside the innermost feature lane: use the chord of that circle at the
    // text's far edge (name baseline is 6px above center, plus roughly a cap height).
    const name_drop = 6 + 12;
    const free_radius = Math.max(0, inner_edge - 6);
    const chord = 2 * Math.sqrt(Math.max(0, free_radius ** 2 - name_drop ** 2));
    const center_width = Math.min(radius * 2 * CENTER_NAME_SHARE, chord);
    body += svg_string(
      'text',
      {
        class: 'f3-svg-center-name',
        x: cx,
        y: cy - 6,
      },
      `${escape_html(middle_ellipsis(record.name, Math.floor(center_width / CENTER_NAME_CHAR)))}<title>${escape_html(record.name)}</title>`,
    );
    body += svg_string(
      'text',
      {
        class: 'f3-svg-center-meta',
        x: cx,
        y: cy + 14,
      },
      `${format_bp(n)}`,
    );
    return svg_string(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg',
        class: 'f3-svg',
        width,
        height,
        viewBox: `0 0 ${width} ${height}`,
      },
      body,
    );
  }

  /** Position marks and numbers just outside the backbone. */
  ticks_markup(polar, n, radius, angle_of) {
    const step = nice_step(n, 10);
    const show_labels = radius > TICK_LABEL_MIN_RADIUS;
    let out = '';
    for (let pos = step; pos < n; pos += step) {
      const a = angle_of(pos);
      const [x1, y1] = polar(radius, a);
      const [x2, y2] = polar(radius + 6, a);
      out += svg_string('line', {
        class: 'f3-svg-tick',
        x1,
        y1,
        x2,
        y2,
      });
      if (show_labels) {
        // Start just past the tick, then push the label out along the radial direction by the
        // half-extent of its box in that direction, so its nearest edge clears the tick at every angle.
        const label = format_number(pos);
        const [bx, by] = polar(radius + 8, a);
        const [ox, oy] = polar(radius + 9, a);
        const dx = ox - bx;
        const dy = oy - by;
        const half_w = (label.length * 6) / 2;
        const half_h = 4;
        const push = Math.abs(dx) * half_w + Math.abs(dy) * half_h + 1;
        out += svg_string(
          'text',
          {
            class: 'f3-svg-ruler',
            x: bx + dx * push,
            y: by + dy * push + 3.5,
          },
          label,
        );
      }
    }
    return out + this.origin_markup(polar, radius, show_labels, angle_of(0));
  }

  /** Where the sequence begins (base 1, straight up until the plasmid is turned): an arrow above the ring pointing down at it. */
  origin_markup(polar, radius, show_label, angle = 0) {
    const spread = 5.5 / radius;
    const [tip_x, tip_y] = polar(radius + 3, angle);
    const [left_x, left_y] = polar(radius + 12, angle - spread);
    const [right_x, right_y] = polar(radius + 12, angle + spread);
    const [tx, ty] = polar(radius + 24, angle);
    let out = svg_string('path', {
      class: 'f3-svg-origin-flag',
      d: `M${tip_x} ${tip_y}L${left_x} ${left_y}L${right_x} ${right_y}Z`,
    });
    if (show_label)
      out += svg_string(
        'text',
        {
          class: 'f3-svg-origin-text',
          x: tx,
          y: ty + 3.5,
        },
        '1',
      );
    return svg_string(
      'g',
      {
        class: 'f3-svg-origin',
      },
      svg_string('title', {}, 'Origin: base 1') + out,
    );
  }
  range_markup(polar, selection, caret, hits, hit_index, r_out, r_in, angle_of, n) {
    const arc = (start, end, cls) => {
      const parts = split_wrapped_span(start, end, n);
      return parts
        .map(([a, b]) =>
          svg_string('path', {
            class: cls,
            d: sector_path(
              polar,
              r_in,
              r_out,
              angle_of(a),
              Math.max(angle_of(b), angle_of(a) + 0.01),
              0,
              0,
            ),
          }),
        )
        .join('');
    };
    let out = '';
    for (const [i, hit] of hits.entries())
      out += arc(hit.start, hit.end, i === hit_index ? 'f3-svg-hit-current' : 'f3-svg-hit');
    const radial = (pos, cls) => {
      const [x1, y1] = polar(r_in, angle_of(pos));
      const [x2, y2] = polar(r_out, angle_of(pos));
      return svg_string('line', {
        class: cls,
        x1,
        y1,
        x2,
        y2,
      });
    };
    if (selection) {
      out += arc(selection.start, selection.end, 'f3-svg-sel');
      // A radial line at the very start and end of the selection, the full depth of the ring.
      for (const pos of [selection.start, selection.end]) out += radial(pos, 'f3-svg-sel-edge');
      // A small triangle on the outer end of each edge, pointing in at the ring.
      for (const pos of [selection.start, selection.end]) {
        const angle = angle_of(pos);
        const [tx, ty] = polar(r_out - 9, angle);
        const [lx, ly] = polar(r_out, angle - 6 / r_out);
        const [rx, ry] = polar(r_out, angle + 6 / r_out);
        out += svg_string('path', {
          class: 'f3-svg-sel-tri',
          d: `M${lx} ${ly} L${rx} ${ry} L${tx} ${ty} Z`,
        });
      }
    } else if (caret !== null) {
      // A single position is that same radial line, and it blinks.
      out += radial(caret, 'f3-svg-caret');
    }
    return out;
  }

  /**
   * Which features can carry their own name along the arc: the longest segment must be at least as
   * long as the text (plus the arrow head) and the bar thick enough to hold it.
   * @returns {Map<string, { start: number, end: number }>}  feature id -> segment to label
   */
  plan_inside_labels(features, lanes, lane_radius, n) {
    const plan = new Map();
    if (this.bar < 11) return plan;
    for (const f of features) {
      if (is_primer(f)) continue; // a thin line has no room for text
      const seg = longest_segment(f);
      const arc = ((seg.end - seg.start) / n) * TAU * lane_radius(lanes.get(f.id));
      const head = f.strand === 0 ? 0 : HEAD_PX;
      if (arc - head - 8 >= f.name.length * INSIDE_CHAR_WIDTH) plan.set(f.id, seg);
    }
    return plan;
  }

  /** Text running along a lane, upright on both halves of the map. */
  inside_label(polar, f, seg, r, angle_of, index) {
    const ink =
      f.source === 'orf'
        ? 'var(--fivethree-f-orf-ink)'
        : feature_ink(f, this.options.feature_colors, this.$root?.[0]);
    const a0 = angle_of(seg.start);
    const a1 = angle_of(seg.end);
    const lower = Math.cos((a0 + a1) / 2) < 0; // bottom half: reverse the path to keep text upright
    // The baseline sits half a cap height off the lane center so the text looks centered.
    const radius = r + (lower ? 1 : -1) * (INSIDE_FONT_PX * 0.34);
    const [from, to] = lower ? [a1, a0] : [a0, a1];
    const [x0, y0] = polar(radius, from);
    const [x1, y1] = polar(radius, to);
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const id = `f3-tp-${this.uid}-${index}`;
    const path = svg_string('path', {
      id,
      d: `M${x0.toFixed(2)},${y0.toFixed(2)}A${radius},${radius} 0 ${large} ${lower ? 0 : 1} ${x1.toFixed(2)},${y1.toFixed(2)}`,
      fill: 'none',
    });
    const text = svg_string(
      'text',
      {
        class: 'f3-svg-label-in',
        style: `font-size:${INSIDE_FONT_PX}px${ink ? `;fill:${ink}` : ''}`,
      },
      svg_string(
        'textPath',
        {
          href: `#${id}`,
          startOffset: '50%',
        },
        mark_svg(f.name, this.store.state.search_name),
      ),
    );
    return `<defs>${path}</defs>${text}`;
  }
  /**
   * A feature's per-residue colors as annular sectors over its arc: one per run of equal color,
   * grouped so a long feature never needs more than a few thousand. The tip of an arrow keeps the
   * feature's color.
   */
  residue_arcs(polar, f, seg, r, angle_of, a0, a1, head) {
    const state = this.store.state;
    const colors = state.residue_colors?.by_feature.get(f.id)?.bases;
    if (!colors) return '';
    const n = state.record.seq.length;
    const per_base = (TAU / n) * r;
    const step = Math.max(1, Math.ceil(0.8 / per_base));
    const tip = head && a1 - a0 > (HEAD_PX / r) * 1.2 ? HEAD_PX / r : 0;
    const from_limit = head === -1 ? a0 + tip : a0;
    const to_limit = head === 1 ? a1 - tip : a1;
    let out = '';
    let run = null;
    const flush = () => {
      if (!run) return;
      const from = Math.max(angle_of(run.from), from_limit);
      const to = Math.min(angle_of(run.to), to_limit);
      if (to > from) {
        out += svg_string('path', {
          class: 'f3-svg-residue',
          d: sector_path(polar, r - this.bar / 2, r + this.bar / 2, from, to + 0.0006, 0, 0),
          style: `fill:${run.color}`,
        });
      }
      run = null;
    };
    for (let p = seg.start; p < seg.end; p += step) {
      const c = colors.get(p);
      if (run && run.color === c && run.to === p) run.to = Math.min(p + step, seg.end);
      else {
        flush();
        if (c) run = { color: c, from: p, to: Math.min(p + step, seg.end) };
      }
    }
    flush();
    return out;
  }
  features_markup(polar, features, lanes, lane_radius, angle_of, min_angle, inside = new Map()) {
    let out = '';
    let index = 0;
    for (const f of features) {
      const r = lane_radius(lanes.get(f.id));
      const { color, light } = feature_style(f, this.options.feature_colors, this.$root?.[0]);
      const arc_class = light ? 'f3-svg-arc f3-bar-light' : 'f3-svg-arc';
      const selected = this.store.state.selection?.feature_id === f.id ? ' f3-selected' : '';
      const highlighted = this.highlighted_id === f.id ? ' f3-highlight' : '';
      const auto = (f.source === 'auto' ? ' f3-auto' : '') + (f.source === 'orf' ? ' f3-orf' : '');
      let paths = '';
      const primer = is_primer(f);
      const three = primer ? three_prime_end(f) : null;
      f.segments.forEach((seg, i) => {
        const a0 = angle_of(seg.start);
        const a1 = Math.max(angle_of(seg.end), a0 + min_angle);
        if (primer) {
          const inner = r - this.bar / 2;
          // A transparent bar to hover and click, a thin arc along the span, and a tick out at the 3' end.
          paths += svg_string('path', {
            class: 'f3-svg-arc',
            d: sector_path(polar, inner, r + this.bar / 2, a0, a1, 0, 0),
            style: 'fill:transparent',
          });
          paths += svg_string('path', {
            class: arc_class,
            d: sector_path(polar, inner, inner + 2.2, a0, a1, 0, 0),
            style: `fill:${color}`,
          });
          if (i === three.segment) {
            const angle = f.strand === -1 ? a0 : a1;
            const along = f.strand === -1 ? -1 : 1;
            // The arrowhead sits inside the primer: its tip is the 3' end, so it never overhangs.
            const head = Math.min(8, Math.abs(a1 - a0) * r);
            const base = angle - along * (head / r);
            // Centered on the thin primer arc, like the arrowhead in the other views.
            const mid = inner + 1.1;
            const [tip_x, tip_y] = polar(mid, angle);
            // A half-arrow lying on the line: its barb points out for a forward primer, in for a reverse one.
            const [in_x, in_y] = polar(f.strand === -1 ? mid - 5 : mid, base);
            const [out_x, out_y] = polar(f.strand === -1 ? mid : mid + 5, base);
            paths += svg_string('polygon', {
              class: 'f3-svg-primer-arrow',
              points: `${in_x.toFixed(2)},${in_y.toFixed(2)} ${tip_x.toFixed(2)},${tip_y.toFixed(2)} ${out_x.toFixed(2)},${out_y.toFixed(2)}`,
              style: `fill:${color}`,
            });
          }
          return;
        }
        const head = feature_segment_head(f, i);
        const orf = f.source === 'orf';
        const fill = orf ? `color-mix(in srgb, ${color} 14%, var(--fivethree-bg))` : color;
        const stroke =
          orf && color !== 'var(--fivethree-f-orf)' ? `;--fivethree-orf-stroke:${color}` : '';
        paths += svg_string('path', {
          class: arc_class,
          d: sector_path(polar, r - this.bar / 2, r + this.bar / 2, a0, a1, head, HEAD_PX / r),
          style: `fill:${fill}${stroke}`,
        });
        paths += this.residue_arcs(polar, f, seg, r, angle_of, a0, a1, head);
      });
      const seg = inside.get(f.id);
      const label = seg ? this.inside_label(polar, f, seg, r, angle_of, index++) : '';
      out += svg_string(
        'g',
        {
          class: `f3-feat${primer ? ' f3-primer' : ''}${selected}${highlighted}${auto}`,
          'data-fid': f.id,
          'aria-label': `${feature_label(this.store.state.record, f)} (${f.type})`,
        },
        `${paths}${label}`,
      );
    }
    return out;
  }

  /**
   * Labels sit in two straight columns (left and right of the map) so they read like a list.
   * Leader lines are returned separately so they can be drawn under the features.
   * @returns {{ leaders: string, captions: string }}
   */
  labels_markup(polar, { features, sites, radius, angle_of, anchor_for, width, height, cx, cy }) {
    const candidates = [];
    const { record } = this.store.state;
    for (const f of features) {
      const seg = longest_segment(f);
      candidates.push({
        kind: 'feature',
        text: f.name,
        tail: feature_label(record, f).slice(f.name.length),
        // a primer's Tm, kept when the name is cut
        id: f.id,
        color: feature_color(f, this.options.feature_colors),
        angle: angle_of((seg.start + seg.end) / 2),
        span: f.segments.reduce((sum, s) => sum + s.end - s.start, 0),
        reach: anchor_for(f), // the leader starts on the feature itself, inside the backbone
      });
    }
    const label_radius = radius + 30;
    // One label per spot: sites closer than a label's height share a name and a leader.
    for (const cluster of cluster_sites(
      sites,
      angle_of,
      LABEL_HEIGHT / Math.max(label_radius, 1),
    )) {
      const first = cluster.sites[0];
      const start = Math.min(...cluster.sites.map((site) => site.start));
      const end = Math.max(...cluster.sites.map((site) => site.start + site.length));
      const single = cluster.sites.length === 1;
      candidates.push({
        kind: 'site',
        enzyme: single ? first.enzyme : undefined,
        text: single
          ? `${first.enzyme} (${format_number(first.cut)})`
          : cluster.sites.map((site) => `${site.enzyme} (${format_number(site.cut)})`).join(', '),
        short: single ? first.enzyme : `${first.enzyme} +${cluster.sites.length - 1}`,
        // A folded label lists its sites on hover (see `open_flyout`).
        members: single ? undefined : cluster.sites.map(site_key).join('|'),
        site: `${start},${end - start}`,
        angle: cluster.angle,
        reach: radius + 2, // sites sit on the backbone
      });
    }
    const per_side = Math.floor((label_radius * 2) / LABEL_HEIGHT);
    const sides = {
      right: [],
      left: [],
    };
    for (const c of candidates) {
      const side = Math.sin(c.angle) >= 0 ? 'right' : 'left';
      sides[side].push({
        ...c,
        y: polar(label_radius, c.angle)[1],
      });
    }
    let leaders = '';
    let captions = '';
    for (const [side, labels] of Object.entries(sides)) {
      const sign = side === 'right' ? 1 : -1;
      const lx = cx + sign * (radius + LABEL_COLUMN_GAP);
      labels.sort((a, b) => a.y - b.y || (a.kind === 'site') - (b.kind === 'site'));
      const kept = pick_labels(labels, per_side).sort(
        (a, b) => a.y - b.y || (a.kind === 'site') - (b.kind === 'site'),
      );
      spread_labels(kept, Math.max(12, cy - label_radius), Math.min(height - 8, cy + label_radius));
      for (const label of kept) {
        const [ax, ay] = polar(label.reach, label.angle);
        const [ex, ey] = polar(radius + LABEL_COLUMN_GAP - 20, label.angle);
        // Truncate to what fits between the column and the edge of the stage.
        const room = sign === 1 ? width - lx - 10 : lx - 10;
        const max_px = Math.max(
          4 * LABEL_CHAR_WIDTH,
          Math.min(LABEL_MAX_CHARS * LABEL_CHAR_WIDTH, room),
        );
        const text = fit_label(label, max_px);
        const point = (x, y) => `${x.toFixed(1)},${y.toFixed(1)}`;
        if (label.kind === 'site') {
          // Black where it meets the plasmid (the cut), gray on the way out to the name.
          leaders += svg_string('polyline', {
            class: 'f3-svg-leader f3-svg-leader-cut',
            'data-enzyme': label.enzyme,
            points: `${point(ax, ay)} ${point(ex, ey)}`,
          });
          leaders += svg_string('polyline', {
            class: 'f3-svg-leader f3-svg-leader-site',
            'data-enzyme': label.enzyme,
            points: `${point(ex, ey)} ${point(lx, label.y)}`,
          });
        } else {
          leaders += svg_string('polyline', {
            class: `f3-svg-leader${this.highlighted_id === label.id ? ' f3-highlight' : ''}`,
            style: label.color ? `stroke:${label.color}` : undefined,
            points: `${point(ax, ay)} ${point(ex, ey)} ${point(lx, label.y)}`,
          });
        }
        const caption = svg_string(
          'text',
          {
            class: label.kind === 'site' ? 'f3-svg-site' : 'f3-svg-label',
            style: label.color ? `fill:${label.color}` : undefined,
            x: lx + sign * 5,
            y: label.y + 3.5,
            'text-anchor': sign === 1 ? 'start' : 'end',
          },
          mark_svg(text, this.store.state.search_name, {
            prefix: label.kind === 'site',
          }) +
            (label.kind !== 'site' || label.members || text === label.text + (label.tail ?? '')
              ? '' // a feature's name is in its hover tip; a folded label opens a list
              : `<title>${escape_html(label.text + (label.tail ?? ''))}</title>`),
        );
        const attrs =
          label.kind === 'site'
            ? {
                'data-site': label.site,
                'data-enzyme': label.enzyme,
                'data-cluster': label.members,
              }
            : {
                'data-fid': label.id,
              };
        captions += svg_string(
          'g',
          {
            class: `f3-label-hit${label.kind === 'feature' && this.highlighted_id === label.id ? ' f3-highlight' : ''}`,
            ...attrs,
          },
          caption,
        );
      }
    }
    return {
      leaders,
      captions,
    };
  }

  /** Standalone SVG of the map for export. */
  export_svg() {
    const box = this.$wrap[0].getBoundingClientRect();
    return {
      markup: this.last_markup,
      width: box.width,
      height: box.height,
    };
  }
}
