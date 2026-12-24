/**
 * Sequence view: the sequence wrapped into rows that scroll vertically. Only the rows in (or
 * near) the viewport are in the DOM, so very long sequences stay fast.
 * @module ui/sequenceView
 */
import { translation_owners } from '../core/codonIndex.js';
import { pack_lanes } from '../core/layout.js';
import { codon_at } from '../core/translate.js';
import { split_wrapped_span } from '../core/utils.js';
import { complement } from '../core/dna.js';
import { feature_by_id, features_in_range, lower_bound } from '../core/featureIndex.js';
import { base_at } from '../core/packed.js';
import { protease_cut_edges, protease_title } from '../core/protease.js';
import { codon_tip_html } from './codonTip.js';
import { el, escape_html, frame_throttle } from './dom.js';
import { mark_html } from './matchMark.js';
import { clamp_strand_gap } from './options.js';
import { create_strand_controls } from './strandControls.js';
import { feature_style, ink_for_color } from './theme.js';
import { bind_view_selection } from './selection.js';
import { is_primer, is_top_primer, three_prime_end, track_of } from '../core/primer.js';
import { aa_kind, feature_label, format_number } from './format.js';
import {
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
import { find_feature } from '../core/featureFilter.js';
import { track_value_at } from '../core/tracks.js';
import { LAYER_LANE, layer_markup, plan_layers } from './layerMarkup.js';
import {
  split_tracks,
  TRACK_BAND_GAP,
  track_markup,
  track_tip_html,
  tracks_band_height,
} from './trackMarkup.js';
const LINE_HEIGHT = 22;
/** State keys that a selection drag changes; a render touching only these can redraw rows lazily. */
const SELECTION_KEYS = new Set([
  'selection',
  'caret',
  'anchor',
  'read_strand',
  'read_frame',
  'info',
  'hits',
  'hit_index',
]);

const LANE_HEIGHT = 17;
const BAR_HEIGHT = 14; // .f3-bar
const TRANSLATION_HEIGHT = 16;
/** Top strip of a translation row left for the residue index; the chevrons are this much shorter. */
const AA_INDEX_BAND = 3;
/** Air between the bottom of the amino-acid chevrons and the feature bars hanging under them. */
const FEATURE_AA_GAP = 1;
/** The amino acids above one feature lane, plus the air under them. */
const AA_BLOCK = TRANSLATION_HEIGHT + FEATURE_AA_GAP;
/** Air under the DNA, and between the reverse primers and whatever is under them. */
const BAND_GAP = 3;
/** Space between the residue index and the chevron below it. */
const AA_INDEX_GAP = 2;
/** Half the 4px depth of a codon chevron's point and notch. */
const CODON_OVERHANG = 2;
/** The 1px of air between adjacent codons. */
const CODON_GAP = 1;
const ROW_PADDING = 12;
/** Room above the last row's bases for the circular "ORIGIN" pill when tracks/layers sit above it. */
const ORIGIN_BADGE_H = 14;
/** Extra separation (px) between wrapped rows when data tracks are shown, so each row reads as one unit. */
const ROW_TRACK_SEP = 14;
/** Air between the stacked bands of annotation marks and what they sit next to. */
const LAYER_BAND_GAP = 4;
const layer_band_h = (lane_count) => (lane_count ? lane_count * LAYER_LANE + LAYER_BAND_GAP : 0);
const BUFFER_ROWS = 8;
/** Rows beyond the view that are built right away when scrolling (the rest of the buffer follows). */
const SYNC_BUFFER_ROWS = 1;
/** How long one frame may spend filling the buffer rows. */
const BUFFER_BUDGET_MS = 6;
/** How long the view must stand still before its rows are colored. */
const SETTLE_MS = 120;
/** Room for the Features and Download controls that float over the Sequence view. */
const FLOAT_TOP_CLEARANCE = 52;
const FLOAT_BOTTOM_CLEARANCE = 52;

/**
 * Which track of a row a feature sits in, as in the linear view: primers hug the strand they
 * anneal to (forward ones above the sequence, reverse ones below it), and every other feature sits
 * under the DNA. A feature's amino acids are drawn in its own lane, directly above its bar, so a
 * bar that has to drop under an earlier feature keeps its translation with it.
 */
const track_for = (f) => track_of(f);
export class SequenceView {
  /** @param {import('./viewContract.js').ViewDeps} deps */
  constructor({ $root, store, actions, options, icon }) {
    this.$root = $root;
    this.store = store;
    this.icon = icon;
    this.actions = actions;
    this.options = options;
    this.layout = null;
    this.layout_shell = null;
    this.row_els = new Map();
    this.row_pool = [];
    this.schedule_draw = frame_throttle(() => this.draw());
  }
  mount($container) {
    this.$scroll = el('div', 'f3-seq', {
      tabindex: -1,
    });
    this.$content = el('div', 'f3-seq-content').appendTo(this.$scroll);
    this.$probe = el('span', 'f3-seq-probe').text('AAAAAAAAAA').appendTo(this.$scroll);
    $container.append(this.$scroll);
    this.strand_controls = create_strand_controls({
      icon: this.icon,
      actions: this.actions,
    });
    $container.append(this.strand_controls.$el);
    // Draw inside the scroll event itself (it fires once per frame, right before painting), so
    // new rows are in place for the frame being painted instead of a frame late.
    this.$scroll.on('scroll.fivethree', () => {
      this.note_scrolling();
      this.draw();
    });
    this.$scroll.on('click.fivethree', '[data-aid]', (e) => {
      this.actions.select_annotation?.(
        e.currentTarget.getAttribute('data-aid'),
        e.shiftKey,
        e.originalEvent ?? e,
      );
    });
    this.$scroll.on('click.fivethree', '.f3-bar, .f3-pcut', (e) => {
      const id = String(e.currentTarget.dataset.fid);
      this.actions.select_feature(id, e.shiftKey);
      if ((e.originalEvent ?? e).detail === 2) {
        this.framed_on_click = id;
        this.actions.frame_feature?.(id);
      } else {
        this.framed_on_click = null;
      }
    });
    this.$scroll.on('dblclick.fivethree', '.f3-bar, .f3-pcut', (e) => {
      const id = String(e.currentTarget.dataset.fid);
      if (this.framed_on_click === id) {
        this.framed_on_click = null;
        return;
      }
      this.actions.frame_feature?.(id);
    });
    this.$hover = el('div', 'f3-hover-layer').appendTo(this.$scroll);
    this.$tip = el('div', 'f3-base-tip').hide().appendTo(this.$scroll);
    this.$scroll.on('mousemove.fivethree', (e) => this.show_hover(e));
    this.$scroll.on('mouseleave.fivethree', () => this.clear_hover());
    // Scrolling moves the content under a still pointer without any mouseleave: drop the hover.
    this.$scroll.on('scroll.fivethree_hover', () => {
      if (this.$hover[0].firstChild) this.clear_hover();
      if (this.hover_site) this.clear_site();
    });
    // Hovering an enzyme lights up the bases it recognizes; clicking selects them.
    this.$scroll.on('mouseenter.fivethree', '.f3-site', (e) =>
      this.highlight_site(e.currentTarget, true),
    );
    this.$scroll.on('mouseleave.fivethree', '.f3-site', (e) =>
      this.highlight_site(e.currentTarget, false),
    );
    this.unbind_drag = bind_view_selection(this.$scroll, this, '.f3-site');
  }
  destroy() {
    clearTimeout(this.settle_timer);
    if (this.buffer_frame) cancelAnimationFrame(this.buffer_frame);
    this.buffer_frame = 0;
    this.unbind_drag?.();
    this.strand_controls?.destroy();
    this.$scroll?.remove();
  }

  /** Called by the viewer whenever the state changes. */
  render(state, changed) {
    const geometry_changed = touches(
      changed,
      'record',
      'features',
      'sites',
      'width',
      'show_sites',
      'show_complement',
      'strand_gap',
      'layers',
      'tracks',
    );
    const codons_changed = changed.has('codons');
    if (geometry_changed || !this.layout_shell) {
      const top_base = this.layout ? this.first_visible_base() : 0;
      this.layout_shell = this.compute_layout_shell(state);
      this.layout = this.apply_codon_rows(this.layout_shell, state.codons);
      this.$content.css('height', this.layout.total_height);
      if (this.layout.rows > 0 && top_base > 0) this.scroll_to_base(top_base);
    } else if (codons_changed) {
      this.layout = this.apply_codon_rows(this.layout_shell, state.codons);
      this.$content.css('height', this.layout.total_height);
    }
    this.strand_controls.update(state);
    // Dragging a selection only changes the selection keys: touch just the rows whose highlight
    // or caret actually changed instead of rebuilding every row in the window.
    if (
      !geometry_changed &&
      !codons_changed &&
      this.layout &&
      this.drawn_sel &&
      [...changed].every((key) => SELECTION_KEYS.has(key)) &&
      this.drawn_sel.selection?.feature_id === state.selection?.feature_id
    ) {
      this.redraw_selection_rows(state);
      return;
    }
    this.draw(true);
  }

  /** What a row shows of the selection and caret; equal signatures mean the row looks the same. */
  row_selection_signature(row, selection, caret, seq_length) {
    const { per_line } = this.layout;
    const from = row * per_line;
    const to = Math.min(seq_length, from + per_line);
    if (!selection) return caret !== null && caret >= from && caret < to ? `c${caret}` : '';
    let sig = '';
    for (const [a, b] of split_wrapped_span(selection.start, selection.end, seq_length)) {
      const lo = Math.max(a, from);
      const hi = Math.min(b, to);
      if (hi > lo) sig += `${lo}-${hi};`;
    }
    const { start, end } = selection;
    if (start >= from && start < to) sig += `s${start}`;
    if (end > from && end <= to) sig += `e${end}`;
    return sig;
  }

  redraw_selection_rows(state) {
    const { record } = state;
    const old = this.drawn_sel;
    const n = record.seq.length;
    const same_hits = old.hits === state.hits && old.hit_index === state.hit_index;
    for (const [r, node] of this.row_els) {
      if (
        same_hits &&
        this.row_selection_signature(r, old.selection, old.caret, n) ===
          this.row_selection_signature(r, state.selection, state.caret, n)
      )
        continue;
      this.paint_overlay(node, r, state);
    }
    this.drawn_sel = {
      selection: state.selection,
      caret: state.caret,
      hits: state.hits,
      hit_index: state.hit_index,
    };
  }

  // ---- layout ------------------------------------------------------------------------------

  compute_layout_shell(state) {
    const { record, features, sites } = state;
    const n = record ? record.seq.length : 0;
    const char_width = this.$probe.width() / 10 || 8;
    const digits = String(n).length;
    const gutter = Math.ceil(digits * char_width) + 28;
    const available = Math.max(0, (state.width || this.$scroll.width()) - gutter - 24);
    const fixed = this.options.bases_per_line;
    const per_line =
      fixed === 'auto' || !fixed
        ? Math.max(10, Math.floor(available / (10 * char_width)) * 10)
        : fixed;
    const rows = Math.max(1, Math.ceil(n / per_line));
    const both = state.show_complement !== false;
    const gap = clamp_strand_gap(state.strand_gap);

    // Primers get a track of their own: forward ones above the sequence, reverse ones right below
    // it. Every other feature is packed per row, so a bar drops only on the rows where an earlier
    // feature actually overlaps it and sits back up beside its translation on the rows that follow.
    const pack = (track) =>
      pack_lanes(
        features
          .filter((f) => track_for(f, both) === track)
          .map((f) => ({
            id: f.id,
            spans: f.segments.map((s) => [s.start, s.end]),
          })),
      ).lanes;
    const above_lanes = pack('above');
    const below_lanes = pack('below');
    const row_above = new Array(rows).fill(0);
    const row_below = new Array(rows).fill(0);
    for (const f of features) {
      const track = track_for(f, both);
      if (track === 'features') continue;
      const lane = (track === 'above' ? above_lanes : below_lanes).get(f.id) + 1;
      const counts = track === 'above' ? row_above : row_below;
      for (const s of f.segments) {
        const last = Math.floor((s.end - 1) / per_line);
        for (let r = Math.floor(s.start / per_line); r <= last; r++)
          counts[r] = Math.max(counts[r], lane);
      }
    }
    const { row_lanes, feature_row_lane, row_aa_lanes } = pack_feature_rows(
      features,
      rows,
      per_line,
      both,
      translation_owners(features),
    );
    // Annotation layers, packed per row: bands above the sequence (over the primers) and under
    // the features. Marks are laid out against the row's own columns; a mark running over a row
    // edge is cut off by the row's drawing area.
    const layer_rows = new Array(rows).fill(null);
    if ((state.layers ?? []).some((l) => l.visible)) {
      const lookup = (id) => find_feature(state, id);
      for (let r = 0; r < rows; r++) {
        const x_of = (base) => (base - r * per_line) * char_width;
        const plan = plan_layers(
          state,
          x_of,
          0,
          per_line * char_width,
          new Map(),
          lookup,
          new Set(),
          false,
          0,
        );
        if (!plan.above.length && !plan.below.length) continue;
        const above = plan.above.filter((p) => p.lane_count);
        const below = plan.below.filter((p) => p.lane_count);
        if (!above.length && !below.length) continue;
        layer_rows[r] = {
          above,
          below,
          above_h: above.reduce((sum, p) => sum + layer_band_h(p.lane_count), 0),
          below_h: below.reduce((sum, p) => sum + layer_band_h(p.lane_count), 0),
          x_of,
        };
      }
    }
    const last_count = n - (rows - 1) * per_line;
    const loop_count = record?.topology === 'circular' ? Math.min(n, per_line - last_count) : 0;
    const { above: tracks_above, below: tracks_below } = split_tracks(state.tracks);
    const tracks_above_h = tracks_band_height(tracks_above);
    const tracks_below_h = tracks_band_height(tracks_below);
    const has_tracks = tracks_above.length > 0 || tracks_below.length > 0;
    const above_heights = row_above.map((count, r) => {
      const base = count * LANE_HEIGHT + (layer_rows[r]?.above_h ?? 0) + tracks_above_h;
      const origin_pad = r === rows - 1 && loop_count > 0 && base > 0 ? ORIGIN_BADGE_H : 0;
      return base + origin_pad;
    });
    const below_heights = row_below.map((count) => count * LANE_HEIGHT);
    // Space for restriction labels / translation is only reserved on rows that need it.
    const sites_by_row = new Map();
    if (state.show_sites) {
      for (const site of sites) {
        const row = Math.floor(site.cut / per_line);
        const list = sites_by_row.get(row);
        if (list) list.push(site);
        else sites_by_row.set(row, [site]);
      }
    }
    const site_bands = new Map(
      [...sites_by_row].map(([row, list]) => [
        row,
        pack_site_labels(list, row * per_line, char_width),
      ]),
    );
    const row_base_height = (r) =>
      ROW_PADDING +
      LINE_HEIGHT +
      (site_bands.get(r)?.height ?? 0) +
      above_heights[r] +
      below_heights[r] +
      (both ? gap + LINE_HEIGHT : 0) +
      row_lanes[r] * LANE_HEIGHT +
      (layer_rows[r]?.below_h ? layer_rows[r].below_h + LAYER_BAND_GAP : 0) +
      (tracks_below_h ? tracks_below_h + TRACK_BAND_GAP : 0) +
      (has_tracks ? ROW_TRACK_SEP : 0);
    return {
      layer_rows,
      tracks_above,
      tracks_below,
      tracks_above_h,
      tracks_below_h,
      has_tracks,
      row_lane_counts: row_lanes,
      feature_row_lane,
      row_aa_lanes,
      n,
      char_width,
      gutter,
      per_line,
      rows,
      above_lanes,
      below_lanes,
      above_heights,
      below_heights,
      site_bands,
      both,
      gap,
      loop_count,
      row_base_height,
    };
  }

  /** Row heights and `tops` from the shell plus which rows show translation. */
  apply_codon_rows(shell, codons) {
    const codon_rows = codons.rows(shell.per_line);
    const has_translation = (r) => codon_rows.has(r);
    const row_height = (r) =>
      shell.row_base_height(r) +
      (has_translation(r) ? (shell.row_aa_lanes[r]?.size ?? 0) * AA_BLOCK : 0);
    const tops = new Array(shell.rows + 1);
    tops[0] = FLOAT_TOP_CLEARANCE;
    for (let r = 0; r < shell.rows; r++) tops[r + 1] = tops[r] + row_height(r);
    return {
      ...shell,
      tops,
      has_translation,
      total_height: tops[shell.rows] + FLOAT_BOTTOM_CLEARANCE,
    };
  }
  row_at_y(y) {
    const { tops, rows } = this.layout;
    let low = 0;
    let high = rows - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (tops[mid] <= y) low = mid;
      else high = mid - 1;
    }
    return low;
  }

  /**
   * The rest of a staggered cut: a step across the gap between the strands (just above the
   * complementary strand) and the line down through that strand, as children of the site's line.
   */
  cut_step(site, from, to, line_start, line_top, lower_top) {
    const { char_width } = this.layout;
    const dx = cut_stagger_dx(site, from, to, char_width);
    const y = lower_top - line_start;
    return (
      `<i class="f3-cut-step" style="left:${4 + Math.min(0, dx) - 1}px;width:${Math.abs(dx) + 2}px;top:${y - 3}px"></i>` +
      `<i class="f3-cut-low" style="left:${4 + dx - 1}px;top:${y - 3}px;height:${LINE_HEIGHT + 3}px"></i>`
    );
  }

  /**
   * Distance from a row's top strand down to its complementary strand: the two strands of a pair
   * sit right against each other. The `strand_gap` spacing goes between rows instead (see layout),
   * and the translation goes under the pair.
   */
  strand_offset() {
    return LINE_HEIGHT;
  }

  /**
   * The one place that says where each band under a row's DNA goes, top to bottom:
   *   DNA (one strand or the pair)
   *   reverse primers   `below_top`, hugging the DNA
   *   other features    `feature_top`; a lane that carries a translation has its amino acids
   *                     directly above the bars in that lane (see `feature_bar_dy`)
   * (Forward primers are above the DNA, measured up from `line_top`.) Every band's height comes
   * from the layout, so `row_base_height` and `apply_codon_rows` must stay in step with this.
   */
  row_stack(line_top, row) {
    const { both, below_heights } = this.layout;
    const dna_bottom = line_top + (both ? 2 * LINE_HEIGHT : LINE_HEIGHT);
    const below_top = dna_bottom + BAND_GAP;
    return {
      below_top,
      feature_top: below_top + (below_heights[row] ?? 0),
    };
  }

  /** Lane of a feature on one row. Only lanes above 0 are stored. */
  feature_lane(feature, row) {
    return this.layout.feature_row_lane.get(feature.id)?.get(row) ?? 0;
  }

  /** The translated feature in `lane` covering `base` on `row`, if there is one. */
  feature_on_lane(row, lane, base) {
    const { per_line, n } = this.layout;
    const from = row * per_line;
    const to = Math.min(n, from + per_line);
    const state = this.store.state;
    const features = state.feature_index
      ? features_in_range(state.feature_index, from, to)
      : state.features;
    for (const feature of features) {
      if (track_for(feature) !== 'features' || this.feature_lane(feature, row) !== lane) continue;
      if (feature.segments.some((seg) => base >= seg.start && base < seg.end)) return feature;
    }
    return null;
  }

  /** Pixels above a lane's bars for its amino acids; 0 when this row shows none there. */
  aa_block(row, lane) {
    return this.layout.has_translation(row) && this.layout.row_aa_lanes[row]?.has(lane)
      ? AA_BLOCK
      : 0;
  }

  /** Y of a features-track bar, measured down from `feature_top`. */
  feature_bar_dy(row, lane) {
    let y = 0;
    for (let i = 0; i < lane; i++) y += LANE_HEIGHT + this.aa_block(row, i);
    return y + this.aa_block(row, lane);
  }

  /** Y of a lane's amino acids, measured down from `feature_top`. */
  feature_aa_dy(row, lane) {
    return this.feature_bar_dy(row, lane) - AA_BLOCK;
  }

  /** Height of every feature lane on a row, including each lane's own translation. */
  features_span(row) {
    const count = this.layout.row_lane_counts[row];
    let y = 0;
    for (let i = 0; i < count; i++) y += LANE_HEIGHT + this.aa_block(row, i);
    return y;
  }
  first_visible_base() {
    return this.row_at_y(this.$scroll.scrollTop()) * this.layout.per_line;
  }
  /** The bases currently in view, as [start, end). */
  visible_range() {
    const { per_line, rows, n } = this.layout;
    const top = this.$scroll.scrollTop();
    const first = this.row_at_y(top);
    const last = Math.min(rows - 1, this.row_at_y(top + this.$scroll.height()));
    return [first * per_line, Math.min(n, (last + 1) * per_line)];
  }

  /** Scroll so the middle of bases [start, end) is in the middle of the view. */
  show_range(start, end) {
    if (!this.layout) return;
    const { tops, rows, per_line, n } = this.layout;
    const mid = Math.min(n - 1, Math.max(0, Math.floor((start + end) / 2)));
    const row = Math.min(rows - 1, Math.floor(mid / per_line));
    const middle = (tops[row] + tops[row + 1]) / 2;
    this.$scroll.scrollTop(Math.max(0, middle - this.$scroll.height() / 2));
    this.draw();
  }
  scroll_to_base(base) {
    const row = Math.floor(base / this.layout.per_line);
    this.$scroll.scrollTop(this.layout.tops[row] ?? 0);
  }

  /** Scroll to a feature: center it vertically if it fits, otherwise scroll to its start. */
  frame_feature(id) {
    if (!this.layout) return;
    const feature =
      feature_by_id(this.store.state.features, id) ?? find_feature(this.store.state, id);
    if (!feature) return;
    const { tops, rows, per_line } = this.layout;
    if (!rows) return;
    const r0 = Math.min(rows - 1, Math.max(0, Math.floor(feature.start / per_line)));
    const top = tops[r0] ?? 0;
    let target = top;
    if (feature.end > feature.start) {
      const r1 = Math.min(
        rows - 1,
        Math.max(r0, Math.floor(Math.max(feature.start, feature.end - 1) / per_line)),
      );
      const bottom = tops[r1 + 1] ?? top;
      const view_h = this.$scroll.height();
      if (view_h > 0 && bottom - top <= view_h) target = (top + bottom) / 2 - view_h / 2;
    }
    this.$scroll.scrollTop(Math.max(0, target));
    this.draw();
  }

  /** Horizontal pixel offset of a column inside a row: every base gets the same width. */
  column_x(col) {
    return col * this.layout.char_width;
  }

  // ---- pointer mapping -----------------------------------------------------------------------

  base_at(event, dragging = false) {
    if (!this.layout) return null;
    if (!dragging && event.target.closest?.('.f3-bar, .f3-site, .f3-pcut, [data-aid]')) return null;
    const bounds = this.$content[0].getBoundingClientRect();
    const y = event.clientY - bounds.top;
    const x = event.clientX - bounds.left - this.layout.gutter;
    const { per_line, char_width, n } = this.layout;
    const row = this.row_at_y(y);
    const col = Math.min(per_line - 1, Math.max(0, Math.floor(x / char_width)));
    return Math.max(0, Math.min(n - 1, row * per_line + col));
  }

  /** Show or hide the recognition-site highlight belonging to an enzyme label. */
  highlight_site(node, on) {
    const id = node.getAttribute('data-sid');
    this.hover_site = on ? id : null;
    this.$content
      .find('.f3-hl-recog')
      .filter((_, hl) => hl.getAttribute('data-sid') === id)
      .toggleClass('f3-on', on);
  }

  /**
   * What the pointer is over: a base in the sequence line, or the amino acid row beneath it.
   * @returns {{ base: number, col: number, line_top: number, zone: 'bases'|'aa' } | null}
   */
  cell_under(event) {
    if (!this.layout || event.target.closest?.('.f3-site, .f3-bar, .f3-pcut, [data-aid]'))
      return null;
    const { per_line, char_width, gutter, tops, site_bands, above_heights, has_translation, n } =
      this.layout;
    const bounds = this.$content[0].getBoundingClientRect();
    const y = event.clientY - bounds.top;
    const row = this.row_at_y(y);
    const line_top =
      tops[row] + ROW_PADDING / 2 + (site_bands.get(row)?.height ?? 0) + above_heights[row];
    let zone = null;
    const lower = line_top + this.strand_offset(row);
    if (y >= line_top && y < line_top + LINE_HEIGHT) zone = 'bases';
    else if (this.layout.both && y >= lower && y < lower + LINE_HEIGHT) zone = 'bases';
    let aa_lane = -1;
    if (!zone && has_translation(row)) {
      const { feature_top } = this.row_stack(line_top, row);
      const lanes = this.layout.row_aa_lanes[row];
      if (lanes) {
        for (const lane of lanes) {
          const top = feature_top + this.feature_aa_dy(row, lane);
          if (y >= top && y < top + TRANSLATION_HEIGHT) {
            zone = 'aa';
            aa_lane = lane;
            break;
          }
        }
      }
    }
    if (!zone) return null;
    const col = Math.floor((event.clientX - bounds.left - gutter) / char_width);
    const base = row * per_line + col;
    return col >= 0 && col < per_line && base < n
      ? {
          base,
          col,
          line_top,
          zone,
          row,
          aa_lane,
        }
      : null;
  }

  /** Pixel rectangles (one per row) covering bases [start, end). */
  cell_rects(start, end) {
    const { per_line, char_width, gutter, tops, site_bands, above_heights } = this.layout;
    const rects = [];
    for (let from = start; from < end;) {
      const row = Math.floor(from / per_line);
      const stop = Math.min(end, (row + 1) * per_line);
      rects.push({
        row,
        left: gutter + (from - row * per_line) * char_width,
        width: (stop - from) * char_width,
        top: tops[row] + ROW_PADDING / 2 + (site_bands.get(row)?.height ?? 0) + above_heights[row],
      });
      from = stop;
    }
    return rects;
  }

  /**
   * Hovering a base gives it a background and shows its position above it; hovering an amino acid
   * highlights its three bases and shows the codon that encodes it.
   */
  show_hover(event) {
    const bar = event.target.closest?.('.f3-bar, .f3-pcut');
    if (bar) return this.show_feature_hover(bar.getAttribute('data-fid'));
    const track_hit = event.target.closest?.('.f3-track-hit');
    if (track_hit) return this.show_track_hover(event, track_hit);
    const hit = this.cell_under(event);
    if (!hit) return this.clear_hover();
    const state = this.store.state;
    let start = hit.base;
    let end = hit.base + 1;
    let tip;
    if (hit.zone === 'bases') {
      tip = format_number(hit.base + 1);
    } else {
      const feature = this.feature_on_lane(hit.row, hit.aa_lane, hit.base);
      const codon = feature ? codon_at(state.codons.codons_for(feature.id), hit.base) : null;
      if (!codon) return this.clear_hover();
      ({ start, end } = codon);
      tip = codon_tip_html(state.record.seq, codon);
    }
    // A base is lit on both strands; a codon only where its amino acid is (the top strand).
    const both = this.layout.both && hit.zone === 'bases';
    const cell = (r, top) =>
      `<div class="f3-hover-cell" style="left:${r.left}px;top:${top}px;width:${r.width}px;height:${LINE_HEIGHT}px"></div>`;
    this.$hover.html(
      this.cell_rects(start, end)
        .map((r) => cell(r, r.top) + (both ? cell(r, r.top + this.strand_offset(r.row)) : ''))
        .join(''),
    );
    const [first] = this.cell_rects(start, end);
    this.$tip
      .html(tip)
      .css({
        left: first.left + first.width / 2,
        top: first.top - 22,
      })
      .show();
  }
  /** Hovering a data track band shows a crosshair and base/value readout. */
  show_track_hover(event, hit_el) {
    const state = this.store.state;
    const tid = hit_el.getAttribute('data-tid');
    const track = state.tracks?.find((t) => t.id === tid);
    if (!track || !this.layout) return this.clear_hover();
    const { per_line, char_width, gutter, n, both } = this.layout;
    const bounds = this.$content[0].getBoundingClientRect();
    const y = event.clientY - bounds.top;
    const row = this.row_at_y(y);
    const col = Math.floor((event.clientX - bounds.left - gutter) / char_width);
    const base = row * per_line + col;
    if (col < 0 || col >= per_line || base >= n) return this.clear_hover();
    const hit = track_value_at(track, base);
    const hit_box = hit_el.getBoundingClientRect();
    const band_top = hit_box.top - bounds.top;
    const band_h = hit_box.height || track.height;
    const left = gutter + col * char_width;
    let html = `<div class="f3-hover-cell f3-track-hover" style="left:${left}px;top:${band_top}px;width:${char_width}px;height:${band_h}px"></div>`;
    for (const r of this.cell_rects(base, base + 1)) {
      html += `<div class="f3-hover-cell" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${LINE_HEIGHT}px"></div>`;
      if (both) {
        html += `<div class="f3-hover-cell" style="left:${r.left}px;top:${r.top + this.strand_offset(r.row)}px;width:${r.width}px;height:${LINE_HEIGHT}px"></div>`;
      }
    }
    this.$hover.html(html);
    this.$tip
      .html(track_tip_html(track, base, hit))
      .css({
        left: left + char_width / 2,
        top: Math.max(4, band_top - 22),
      })
      .show();
  }
  /** Hovering a feature bar or its title lights the bases (and amino acids) it covers. */
  show_feature_hover(id) {
    const state = this.store.state;
    const feature = state.features?.find((f) => String(f.id) === String(id)) ?? null;
    if (!feature || !this.layout) return this.clear_hover();
    const view_top = this.$scroll.scrollTop() - 200;
    const view_bottom = view_top + this.$scroll[0].clientHeight + 400;
    let out = '';
    const box = (r, top, height) =>
      `<div class="f3-hover-cell" style="left:${r.left}px;top:${top}px;width:${r.width}px;height:${height}px"></div>`;
    for (const seg of feature.segments) {
      for (const r of this.cell_rects(seg.start, seg.end)) {
        if (r.top < view_top || r.top > view_bottom) continue;
        out += box(r, r.top, LINE_HEIGHT);
        if (this.layout.both) out += box(r, r.top + this.strand_offset(r.row), LINE_HEIGHT);
        const owner_id = state.codons.owner_of(feature.id);
        const owner = owner_id ? (feature_by_id(state.features, owner_id) ?? feature) : feature;
        const lane = this.feature_lane(owner, r.row);
        if (this.aa_block(r.row, lane)) {
          const y = this.row_stack(r.top, r.row).feature_top + this.feature_aa_dy(r.row, lane);
          out += box(r, y, TRANSLATION_HEIGHT);
        }
      }
    }
    this.$tip.hide();
    this.$hover.html(out);
  }
  clear_hover() {
    this.$hover?.empty();
    this.$tip?.hide();
  }

  /** Unlight the recognition site of the enzyme label that was being hovered. */
  clear_site() {
    this.hover_site = null;
    this.$content?.find('.f3-hl-recog.f3-on').removeClass('f3-on');
  }

  /** Scroll so that the given base is visible, centered when it is out of view. */
  reveal(base) {
    if (!this.layout) return;
    const row = Math.floor(base / this.layout.per_line);
    const top = this.layout.tops[row];
    const bottom = this.layout.tops[row + 1];
    const view_top = this.$scroll.scrollTop();
    const height = this.$scroll.height();
    if (top < view_top || bottom > view_top + height)
      this.$scroll.scrollTop(top - height / 2 + (bottom - top) / 2);
  }

  // ---- drawing -------------------------------------------------------------------------------

  /**
   * Row elements are recycled: a row that stays in view is left alone, one that scrolls out of
   * view goes into a pool, and a row that scrolls in takes an element from the pool (or a new one)
   * and is filled once. `full` re-fills every row in view (the state or layout changed).
   */
  draw(full = false) {
    if (!this.layout) return;
    const state = this.store.state;
    const { rows } = this.layout;
    const scroll_top = this.$scroll.scrollTop();
    const first = Math.max(0, this.row_at_y(scroll_top) - BUFFER_ROWS);
    const last = Math.min(
      rows - 1,
      this.row_at_y(scroll_top + this.$scroll.height()) + BUFFER_ROWS,
    );
    this.row_els ??= new Map();
    this.row_pool ??= [];
    const content = this.$content[0];
    if (!full && this.first_row === first && this.last_row === last) return;

    // Rows that left the window (or no longer exist) go back to the pool.
    for (const [r, node] of this.row_els) {
      if (r >= first && r <= last) continue;
      node.remove();
      this.row_pool.push(node);
      this.row_els.delete(r);
    }
    this.first_row = first;
    this.last_row = last;
    this.drawn_sel = {
      selection: state.selection,
      caret: state.caret,
      hits: state.hits,
      hit_index: state.hit_index,
    };
    if (full) {
      // The state or layout changed: nothing cached or queued is valid any more.
      this.style_cache = null;
      this.pending_rows = [];
      this.recolor_rows = [];
    }
    // While scrolling only the rows in or next to the view are built right now; the rest of the
    // buffer is filled in over the next frames, so a long fast scroll never builds a whole
    // window of rows inside one scroll event.
    const view_first = this.row_at_y(scroll_top);
    const view_last = this.row_at_y(scroll_top + this.$scroll.height());
    const urgent = (r) =>
      full || (r >= view_first - SYNC_BUFFER_ROWS && r <= view_last + SYNC_BUFFER_ROWS);
    const fresh = document.createDocumentFragment();
    const later = [];
    for (let r = first; r <= last; r++) {
      const node = this.row_els.get(r);
      if (node && !full) continue;
      if (!urgent(r)) {
        later.push(r);
        continue;
      }
      this.fill_row(r, state, fresh);
    }
    content.append(fresh);
    // Nearest to the view first.
    const middle = (view_first + view_last) / 2;
    this.pending_rows = later.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    this.schedule_buffer();
    this.actions.on_viewport_change?.();
  }

  /** A feature's bar colors, worked out once per draw pass instead of once per row it crosses. */
  style_of(f) {
    this.style_cache ??= new Map();
    let style = this.style_cache.get(f);
    if (!style) {
      style = feature_style(f, this.options.feature_colors, this.$root?.[0]);
      this.style_cache.set(f, style);
    }
    return style;
  }

  /** The protease cut edges, rebuilt only when the cuts themselves change. */
  cut_edges_of(cuts) {
    if (this.cut_edges?.cuts !== cuts) this.cut_edges = { cuts, edges: protease_cut_edges(cuts) };
    return this.cut_edges.edges;
  }

  /** Whether bases are drawn in color at all (the colors are the costly part of a row). */
  colors_on(state) {
    return Boolean(this.options.color_bases || state.residue_colors?.bases);
  }

  /**
   * While the view is moving, rows are built with plain bases (a text run, not an element per
   * color change); once it has been still for a moment the rows built that way are colored.
   */
  note_scrolling() {
    if (!this.colors_on(this.store.state)) return;
    this.scrolling = true;
    clearTimeout(this.settle_timer);
    this.settle_timer = setTimeout(() => this.settle(), SETTLE_MS);
  }

  settle() {
    this.scrolling = false;
    if (!this.layout) return;
    const top = this.$scroll.scrollTop();
    const middle = (this.row_at_y(top) + this.row_at_y(top + this.$scroll.height())) / 2;
    this.recolor_rows = [...(this.row_els ?? [])]
      .filter(([, node]) => node.plain)
      .map(([r]) => r)
      .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    this.schedule_buffer();
  }

  /** Build one row's element (taking a pooled one when it is new) and fill it. */
  fill_row(r, state, fresh) {
    const { tops } = this.layout;
    let node = this.row_els.get(r);
    const added = !node;
    if (added) {
      node = this.row_pool.pop() ?? document.createElement('div');
      node.className = 'f3-row';
      this.row_els.set(r, node);
    }
    node.style.top = `${tops[r]}px`;
    node.style.height = `${tops[r + 1] - tops[r]}px`;
    // A row whose markup came out the same as what is on the page is left as it is.
    const html = this.row_html(r, state, tops[r + 1] - tops[r]);
    if (node.row_markup !== html) {
      node.innerHTML = html;
      node.row_markup = html;
      node.overlay_html = null;
    }
    node.plain = Boolean(this.scrolling);
    this.paint_overlay(node, r, state);
    if (added) fresh.append(node);
  }

  /** Fill the buffer rows queued by `draw`, a few milliseconds' worth per frame. */
  schedule_buffer() {
    if (this.buffer_frame || !(this.pending_rows?.length || this.recolor_rows?.length)) return;
    this.buffer_frame = requestAnimationFrame(() => {
      this.buffer_frame = 0;
      if (!this.layout) return;
      const state = this.store.state;
      const fresh = document.createDocumentFragment();
      const started = performance.now();
      while (this.pending_rows.length && performance.now() - started < BUFFER_BUDGET_MS) {
        const r = this.pending_rows.shift();
        if (r < this.first_row || r > this.last_row || this.row_els.has(r)) continue;
        this.fill_row(r, state, fresh);
      }
      // Then the rows that were drawn plain while scrolling get their colors.
      while (
        !this.scrolling &&
        this.recolor_rows?.length &&
        performance.now() - started < BUFFER_BUDGET_MS
      ) {
        const r = this.recolor_rows.shift();
        const node = this.row_els.get(r);
        if (node?.plain) this.fill_row(r, state, fresh);
      }
      this.$content[0].append(fresh);
      this.schedule_buffer();
    });
  }

  /**
   * The start of a circular sequence again, faded, in the free columns after its last base, with
   * a loop icon on the seam: reading continues from the end of the plasmid back to its origin.
   */
  loop_html(seq, count, line_top, lower_top) {
    const { char_width, loop_count } = this.layout;
    const left = count * char_width;
    const label = 'Circular: the sequence loops back to its start';
    // The seam runs down through both strands when the complement is shown.
    const seam = lower_top === undefined ? LINE_HEIGHT : lower_top + LINE_HEIGHT - line_top;
    return (
      `<div class="f3-loop" style="left:${left}px;top:${line_top}px;height:${seam}px"><i class="f3-loop-mark" role="img" title="Origin" aria-label="${label}">origin</i></div>` +
      `<div class="f3-bases f3-bases-loop" style="left:${left}px;top:${line_top}px;height:${LINE_HEIGHT}px">${this.bases_html(seq, 0, loop_count)}</div>` +
      (lower_top === undefined
        ? ''
        : `<div class="f3-bases f3-bases-loop f3-bases-comp" style="left:${left}px;top:${lower_top}px;height:${LINE_HEIGHT}px">${this.bases_html(complement(seq.slice(0, loop_count)), 0, loop_count)}</div>`)
    );
  }
  /** Where a row's bases are, and a helper to light up a span of them on each strand shown. */
  row_frame(row, state) {
    const { per_line, char_width, site_bands, above_heights, both } = this.layout;
    const from = row * per_line;
    const to = Math.min(state.record.seq.length, from + per_line);
    const line_top = ROW_PADDING / 2 + (site_bands.get(row)?.height ?? 0) + above_heights[row];
    const lower_top = line_top + this.strand_offset(row); // the complementary strand, when drawn
    // Things that cross the sequence (selection ends, cut lines) span both strands.
    const span = both ? lower_top + LINE_HEIGHT - line_top : LINE_HEIGHT;
    const edge = (base) => (base - from) * char_width;
    const highlight = (start, end, cls) => {
      const a = Math.max(start, from);
      const b = Math.min(end, to);
      if (b <= a) return '';
      const left = edge(a);
      const width = edge(b - 1) + char_width - left;
      return (both ? [line_top, lower_top] : [line_top])
        .map(
          (y) =>
            `<div class="f3-hl ${cls}" style="left:${left}px;width:${width}px;top:${y}px;height:${LINE_HEIGHT}px"></div>`,
        )
        .join('');
    };
    return { from, to, line_top, lower_top, span, edge, highlight };
  }

  /** What changes as the selection, caret or search hits do: their highlights and end marks. */
  overlay_html(row, state) {
    const { record, selection, hits, hit_index, caret } = state;
    const { from, to, line_top, span, edge, highlight } = this.row_frame(row, state);
    const { char_width } = this.layout;
    let html = '';
    for (const [i, hit] of hits.entries()) {
      const cls = i === hit_index ? 'f3-hl-hit-current' : 'f3-hl-hit';
      for (const [a, b] of split_wrapped_span(hit.start, hit.end, record.seq.length))
        html += highlight(a, b, cls);
    }
    if (selection) {
      const { start, end } = selection;
      for (const [a, b] of split_wrapped_span(start, end, record.seq.length))
        html += highlight(a, b, 'f3-hl-sel');
      // A thick black line at the very start and end of the selection.
      const edge_at = (pos) => (pos < to ? edge(pos) : edge(to - 1) + char_width);
      const mark = (pos) =>
        `<div class="f3-sel-edge" style="left:${edge_at(pos)}px;top:${line_top}px;height:${span}px"></div>`;
      if (start >= from && start < to) html += mark(start);
      if (end > from && end <= to) html += mark(end);
    } else if (caret !== null && caret >= from && caret < to) {
      html += `<div class="f3-caret" style="left:${edge(caret)}px;top:${line_top}px;height:${span}px"></div>`;
    }
    return html;
  }

  /** Bring a row's selection layer up to date, touching the page only if it really differs. */
  paint_overlay(node, row, state) {
    const html = this.overlay_html(row, state);
    if (node.overlay_html === html) return;
    node.overlay_html = html;
    node.firstElementChild.innerHTML = html;
  }

  /** The inside of a row's element (the element itself is positioned by `draw`). */
  row_html(row, state, height) {
    const {
      per_line,
      gutter,
      char_width,
      site_bands,
      has_translation,
      layer_rows,
      above_lanes,
      below_lanes,
      rows,
      both,
      loop_count,
      has_tracks,
    } = this.layout;
    const band = site_bands.get(row);
    const row_translated = has_translation(row);
    const { record, features, selection, sites, show_sites, search_name } = state;
    const { from, to, line_top, lower_top, span, edge, highlight } = this.row_frame(row, state);
    let html = '';
    // The selection layer comes first (so it sits behind the bases) and starts empty: what it
    // shows changes while dragging, and `paint_overlay` fills it without touching the rest.
    html += `<div class="f3-line f3-line-sel" style="left:${gutter}px"></div>`;
    if (has_tracks) {
      const rail_top = ROW_PADDING / 2;
      const rail_h = Math.max(LINE_HEIGHT, height - ROW_PADDING - ROW_TRACK_SEP);
      html += `<div class="f3-row-rail" style="left:${gutter - 8}px;top:${rail_top}px;height:${rail_h}px"></div>`;
      if (row < rows - 1) {
        html += `<div class="f3-row-sep" style="left:${gutter}px;top:${height - Math.round(ROW_TRACK_SEP / 2)}px"></div>`;
      }
    }
    html += `<div class="f3-gutter" style="width:${gutter - 14}px;top:${line_top}px">${(from + 1).toLocaleString('en-US')}</div>`;
    html += `<div class="f3-line" style="left:${gutter}px">`;
    const site_lo = lower_bound(sites, from - 40, (site) => site.start);
    if (show_sites) {
      // Recognition sites: lit up while their enzyme label is hovered.
      for (let s = site_lo; s < sites.length && sites[s].start < to + 40; s++) {
        const site = sites[s];
        const id = site_key(site);
        for (const [a, b] of recognition_spans(site, record.seq.length)) {
          const part = highlight(a, b, `f3-hl-recog${this.hover_site === id ? ' f3-on' : ''}`);
          html += part.replaceAll('<div ', `<div data-sid="${escape_html(id)}" `);
        }
      }
    }
    if (band && show_sites) {
      for (let s = site_lo; s < sites.length && sites[s].start < to + 40; s++) {
        const site = sites[s];
        if (site.cut < from || site.cut >= to) continue;
        // The line runs from its name down through the sequence at the cut, between two bases.
        const id = site_key(site);
        const { level, label, more } = band.places.get(id);
        // A site folded into a "+N" label starts its line below that label.
        const line_start = 2 + level * SITE_LEVEL_HEIGHT + (more ? MORE_LINE_OFFSET : 0);
        // With both strands the cut is drawn as it happens: down through the top strand, across to
        // where the bottom strand is cut, and down through that (a step for a sticky end).
        const stagger =
          both && site.overhang
            ? this.cut_step(site, from, to, line_start, line_top, lower_top)
            : null;
        const line_bottom = stagger ? lower_top : line_top + span;
        html += `<div class="f3-site${more ? ' f3-site-folded' : ''}" data-sid="${escape_html(id)}" data-enzyme="${escape_html(site.enzyme)}" data-site="${site.start},${site.length}" style="left:${edge(site.cut)}px;top:${line_start}px;height:${line_bottom - line_start}px" title="${escape_html(cut_title(site))}">${
          label
            ? `<span>${mark_html(site.enzyme, search_name, {
                prefix: true,
              })}</span>`
            : ''
        }${stagger ?? ''}</div>`;
      }
      for (const group of band.more) {
        html += `<div class="f3-site-more" style="left:${edge(group.sites[0].cut) + 7}px;top:${2 + group.level * SITE_LEVEL_HEIGHT - 1}px" title="${escape_html(more_title(group))}">+${format_number(group.sites.length)}</div>`;
      }
    }
    html += `<div class="f3-bases" style="top:${line_top}px;height:${LINE_HEIGHT}px">${this.bases_html(record.seq, from, to)}</div>`;
    if (both)
      html += `<div class="f3-bases f3-bases-comp" style="top:${lower_top}px;height:${LINE_HEIGHT}px">${this.bases_html(complement(record.seq.slice(from, to)), 0, to - from, from)}</div>`;
    if (row === rows - 1 && loop_count)
      html += this.loop_html(record.seq, to - from, line_top, both ? lower_top : undefined);
    const { below_top, feature_top } = this.row_stack(line_top, row);
    const row_features = state.feature_index
      ? features_in_range(state.feature_index, from, to)
      : features;
    if (row_translated) {
      const cut_edges = this.cut_edges_of(state.protease_cuts);
      for (const f of row_features) {
        if (track_for(f, both) !== 'features') continue;
        const lane = this.feature_lane(f, row);
        if (!this.aa_block(row, lane)) continue;
        const y = feature_top + this.feature_aa_dy(row, lane);
        const codons = state.codons.codons_for(f.id);
        const lo = lower_bound(codons, from - 3, (codon) => codon.start);
        for (let c = lo; c < codons.length && codons[c].start < to; c++) {
          const codon = codons[c];
          if (codon.end <= from) continue;
          const center = codon.start + 1;
          const owns_center = center >= from && center < to;
          const kind = aa_kind(codon.aa, codon.n);
          const dir = codon.strand === -1 ? 'f3-aa-rev' : 'f3-aa-fwd';
          const alt = c % 2 ? ' f3-aa-alt' : '';
          // The first and last codon of a run end in a clean vertical edge, not a notch or point,
          // and so do the two residues a protease cuts between, and any codon flush with a row
          // edge. Inside a row each box reaches CODON_OVERHANG past its bases so a point shares
          // its edge with the next codon's notch.
          const prev = codons[c - 1];
          const next = codons[c + 1];
          const strand = codon.strand === -1 ? -1 : 1;
          const at_left = codon.start <= from;
          const at_right = codon.end >= to;
          const joined_left =
            !at_left &&
            prev &&
            prev.strand === codon.strand &&
            prev.end === codon.start &&
            !cut_edges.has(`${strand}:${codon.start}`);
          const joined_right =
            !at_right &&
            next &&
            next.strand === codon.strand &&
            next.start === codon.end &&
            !cut_edges.has(`${strand}:${codon.end}`);
          const rev = codon.strand === -1;
          const left_pts = at_left
            ? '0 0, 0 100%'
            : !joined_left
              ? `${CODON_OVERHANG}px 0, ${CODON_OVERHANG}px 100%`
              : rev
                ? '4px 0, 0 50%, 4px 100%'
                : '0 0, 4px 50%, 0 100%';
          const right_pts = at_right
            ? '100% 0, 100% 100%'
            : !joined_right
              ? `calc(100% - ${CODON_OVERHANG}px) 0, calc(100% - ${CODON_OVERHANG}px) 100%`
              : rev
                ? '100% 0, calc(100% - 4px) 50%, 100% 100%'
                : 'calc(100% - 4px) 0, 100% 50%, calc(100% - 4px) 100%';
          const [lt, ...lrest] = left_pts.split(', ');
          const clip = `polygon(${[lt, ...right_pts.split(', '), ...lrest.reverse()].join(', ')})`;
          const own = state.residue_colors
            ? (state.residue_colors.codons.get(codon.start + 1) ??
              state.residue_colors.bases.get(codon.start + 1))
            : undefined;
          const paint = own
            ? `;background:${escape_html(own)};color:${ink_for_color(own, this.$root?.[0]) ?? 'inherit'}`
            : '';
          // Each interior chevron edge is pulled in by half a pixel, leaving a 1px gap between
          // adjacent codons; edges flush with a row boundary stop right on the row's edge.
          const box_left = at_left ? 0 : edge(codon.start) - CODON_OVERHANG + CODON_GAP / 2;
          const box_right = at_right ? edge(to) : edge(codon.end) + CODON_OVERHANG - CODON_GAP / 2;
          const box_width = box_right - box_left;
          const shape = `left:${box_left}px;top:${y + AA_INDEX_BAND}px;height:${TRANSLATION_HEIGHT - AA_INDEX_BAND}px;width:${box_width}px`;
          // One element per codon: the chevron is the letter's own background, centered on the same
          // spot the letter would be. A 1-base stub split onto an adjacent row carries the chevron's
          // color without repeating the letter (the 2-base half owns the center and the letter).
          html += `<div class="f3-aa f3-aa-codon ${dir}${alt}${kind && ` f3-aa-${kind}`}" style="${shape};line-height:${TRANSLATION_HEIGHT - AA_INDEX_BAND}px;clip-path:${clip}${paint}">${owns_center ? codon.aa : ''}</div>`;
          // A tiny residue index over every tenth amino acid, in the strand's space: no layout change.
          if (owns_center && codon.n % 10 === 0)
            html += `<span class="f3-aa-index" style="left:${box_left}px;width:${box_width}px;top:${y - 2 - AA_INDEX_GAP}px;height:${AA_INDEX_BAND + 2}px;line-height:${AA_INDEX_BAND + 2}px">${codon.n}</span>`;
        }
      }
    }

    // Under the sequence, in the order `row_stack` lays out.
    for (const f of row_features) {
      const { color, ink, light } = this.style_of(f);
      const light_bar = light ? ' f3-bar-light' : '';
      const primer = is_primer(f);
      const top_primer = is_top_primer(f);
      const track = track_for(f, both);
      for (const [index, seg] of f.segments.entries()) {
        const a = Math.max(seg.start, from);
        const b = Math.min(seg.end, to);
        if (b <= a) continue;
        const left = edge(a);
        const width = edge(b - 1) + char_width - left;
        const lane =
          track === 'features'
            ? this.feature_lane(f, row)
            : (track === 'above' ? above_lanes : below_lanes).get(f.id);
        // Bars above the sequence sit on its top edge, the others hang from the track's top.
        // A 14px primer in a 16px lane: nudge it so its line sits on the strand.
        const hug = primer ? (track === 'above' ? 2 : -2) : 0;
        const bar_top =
          (track === 'above'
            ? line_top - 16 - lane * LANE_HEIGHT
            : track === 'below'
              ? below_top + lane * LANE_HEIGHT
              : feature_top + this.feature_bar_dy(row, lane)) + hug;
        const show_label = width >= 28 && (a === seg.start || a === from);
        const selected = selection?.feature_id === f.id ? ' f3-selected' : '';
        const arrow =
          f.strand === 1 && b === seg.end
            ? ' f3-bar-fwd'
            : f.strand === -1 && a === seg.start
              ? ' f3-bar-rev'
              : '';
        const auto =
          (f.source === 'auto' ? ' f3-auto' : '') + (f.source === 'orf' ? ' f3-orf' : '');
        if (primer) {
          // A thin line with a tick away from the sequence at the 3' end; only the piece holding the 3' end has it.
          const three = three_prime_end(f);
          const has_tick =
            index === three.segment && (f.strand === -1 ? a === seg.start : b === seg.end);
          const has_head = has_tick;
          const side = f.strand === -1 ? 'rev' : 'fwd';
          // The line is the edge nearest the sequence: the bottom of a primer above it, the top of one below.
          const text = feature_label(record, f);
          const show_text = width >= 28;
          html += `<div class="f3-bar f3-primer f3-primer-${side} f3-primer-${top_primer ? 'over' : 'under'}${has_tick ? ' f3-primer-tick' : ''}${has_head ? ' f3-primer-head' : ''}${selected}${auto}" data-fid="${f.id}" data-seg="${index}" style="left:${left}px;width:${width}px;top:${bar_top}px;--fivethree-bar-color:${color}" aria-label="${escape_html(text)} (${f.type})">${show_text ? `<span>${mark_html(text, search_name)}</span>` : ''}</div>`;
          continue;
        }
        html += `<div class="f3-bar${light_bar}${arrow}${selected}${auto}" data-fid="${f.id}" data-seg="${index}" style="left:${left}px;width:${width}px;top:${bar_top}px;--fivethree-bar-color:${color}${ink ? `;color:${ink}` : ''}" aria-label="${escape_html(f.name)} (${f.type})">${show_label ? `<span>${mark_html(f.name, search_name)}</span>` : ''}</div>`;
        const protease = state.protease_cuts?.get(f.id);
        if (protease && protease.cut >= a && protease.cut <= b)
          html += `<div class="f3-pcut f3-pcut-notch${selected}" data-fid="${f.id}" style="left:${edge(protease.cut)}px;top:${bar_top - 2}px;height:${BAR_HEIGHT + 4}px" title="${escape_html(protease_title(protease))}"></div>`;
      }
    }
    // Where a protease cuts the protein: a line through the amino acids, between two residues.
    if (row_translated) {
      for (const protease of state.protease_cuts?.values() ?? []) {
        const { cut } = protease;
        if (cut < from || cut > to || (cut === to && to < record.seq.length)) continue;
        const owner_id = state.codons.owner_of(protease.feature_id) ?? protease.feature_id;
        const host = feature_by_id(features, owner_id);
        if (!host) continue;
        const lane = this.feature_lane(host, row);
        if (!this.aa_block(row, lane)) continue;
        const y = feature_top + this.feature_aa_dy(row, lane) + AA_INDEX_BAND - 1;
        const selected = selection?.feature_id === protease.feature_id ? ' f3-selected' : '';
        html += `<div class="f3-pcut f3-pcut-aa${selected}" data-fid="${protease.feature_id}" style="left:${edge(cut)}px;top:${y}px;height:${TRANSLATION_HEIGHT - AA_INDEX_BAND + 2}px" title="${escape_html(protease_title(protease))}"></div>`;
      }
    }
    const band_top = ROW_PADDING / 2 + (band?.height ?? 0);
    const feature_bottom = feature_top + this.features_span(row);
    const { tracks_above_h } = this.layout;
    html += this.layers_html(layer_rows[row], {
      width: per_line * char_width,
      height,
      band_top: band_top + tracks_above_h,
      feature_bottom,
      line_top,
      both,
    });
    html += this.tracks_html({
      from,
      to,
      width: per_line * char_width,
      height,
      band_top,
      below_top:
        feature_bottom +
        (layer_rows[row]?.below_h ? LAYER_BAND_GAP + layer_rows[row].below_h : TRACK_BAND_GAP),
    });
    return `${html}</div>`;
  }

  /**
   * Numeric data tracks for one wrapped row, drawn as SVG above the annotation layers and/or
   * under the features.
   */
  tracks_html({ from, to, width, height, band_top, below_top }) {
    const { tracks_above, tracks_below, tracks_above_h, char_width } = this.layout;
    if (!tracks_above.length && !tracks_below.length) return '';
    const x_of = (base) => (base - from) * char_width;
    const ctx = { x_of, b0: from, b1: to, x0: 0, x1: Math.max(1, (to - from) * char_width) };
    let body = '';
    let cursor = band_top + tracks_above_h;
    for (const tr of tracks_above) {
      cursor -= tr.height + TRACK_BAND_GAP;
      body += track_markup(tr, cursor, ctx);
    }
    cursor = below_top;
    for (const tr of tracks_below) {
      body += track_markup(tr, cursor, ctx);
      cursor += tr.height + TRACK_BAND_GAP;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" class="f3-seq-tracks" width="${width}" height="${height}">${body}</svg>`;
  }

  /**
   * The annotation marks of one row, drawn as SVG: bands above the sequence (the one nearest the
   * sequence at the bottom) and bands under the features. The SVG lets clicks through except on
   * the marks themselves.
   */
  layers_html(plan, { width, height, band_top, feature_bottom, line_top, both }) {
    if (!plan) return '';
    const ctx = {
      x_of: plan.x_of,
      x0: 0,
      x1: width,
      root: this.$root?.[0],
      seq: { top: line_top, strand_h: LINE_HEIGHT, height: both ? 2 * LINE_HEIGHT : LINE_HEIGHT },
    };
    let body = '';
    let cursor = band_top + plan.above_h;
    for (const p of plan.above) {
      cursor -= layer_band_h(p.lane_count);
      body += layer_markup(p, cursor, { ...ctx, over: true, count: p.lane_count });
    }
    cursor = feature_bottom + LAYER_BAND_GAP;
    for (const p of plan.below) {
      body += layer_markup(p, cursor, { ...ctx, over: false, count: p.lane_count });
      cursor += layer_band_h(p.lane_count);
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" class="f3-seq-layers" width="${width}" height="${height}">${body}</svg>`;
  }
  /** `offset`: the position in the record of the first base of `seq` (the complement row is a slice). */
  bases_html(seq, from, to, offset = 0) {
    const colors = this.store.state.residue_colors?.bases;
    if ((!this.options.color_bases && !colors) || this.scrolling) {
      return seq.slice(from, to);
    }
    // A run of the same base in the same color is one element, not one per base.
    let html = '';
    for (let i = from; i < to;) {
      const base = base_at(seq, i);
      const own = colors?.get(offset + i);
      let end = i + 1;
      while (end < to && base_at(seq, end) === base && colors?.get(offset + end) === own) end++;
      const style = own ? ` style="color:${escape_html(own)}"` : '';
      const text = base.repeat(end - i);
      html += this.options.color_bases
        ? `<i class="f3-n-${base}"${style}>${text}</i>`
        : `<i${style}>${text}</i>`;
      i = end;
    }
    return html;
  }
}

/**
 * One lane per feature per row. A feature that overlaps an earlier one drops on that row only;
 * on every other row it takes the highest free lane, so it stays against its translation.
 * `row_aa_lanes[row]` is the set of lanes on that row that carry a translation.
 */
function pack_feature_rows(features, rows, per_line, both, owners) {
  const feature_row_lane = new Map();
  const row_lanes = new Array(rows).fill(0);
  const row_aa_lanes = new Array(rows).fill(null);
  const buckets = new Array(rows);
  for (const feature of features) {
    if (track_for(feature, both) !== 'features') continue;
    const translated = owners.get(feature.id) === feature.id;
    for (const seg of feature.segments) {
      if (seg.end <= seg.start) continue;
      const first = Math.max(0, Math.floor(seg.start / per_line));
      const last = Math.min(rows - 1, Math.floor((seg.end - 1) / per_line));
      for (let row = first; row <= last; row++) {
        const row_start = row * per_line;
        const from = Math.max(seg.start, row_start);
        const to = Math.min(seg.end, row_start + per_line);
        if (to <= from) continue;
        let bucket = buckets[row];
        if (!bucket) {
          bucket = new Map();
          buckets[row] = bucket;
        }
        let item = bucket.get(feature.id);
        if (!item) {
          item = {
            id: feature.id,
            spans: [],
            translated,
            priority: feature.source === 'orf' ? 1 : 0,
          };
          bucket.set(feature.id, item);
        }
        item.spans.push([from, to]);
      }
    }
  }
  for (let row = 0; row < rows; row++) {
    const bucket = buckets[row];
    if (!bucket) continue;
    const items = [...bucket.values()];
    const lanes = items.length === 1 ? new Map([[items[0].id, 0]]) : pack_lanes(items).lanes;
    let max = 0;
    let aa = null;
    for (const item of items) {
      const lane = lanes.get(item.id);
      if (lane > max) max = lane;
      if (lane > 0) {
        let by_row = feature_row_lane.get(item.id);
        if (!by_row) {
          by_row = new Map();
          feature_row_lane.set(item.id, by_row);
        }
        by_row.set(row, lane);
      }
      if (item.translated) {
        if (!aa) aa = new Set();
        aa.add(lane);
      }
    }
    row_lanes[row] = max + 1;
    row_aa_lanes[row] = aa;
  }
  return { row_lanes, feature_row_lane, row_aa_lanes };
}
