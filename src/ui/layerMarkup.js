/**
 * Layout and drawing of annotation layers in the Linear view (see core/layers.js). Each visible
 * layer is a band of its own: above the sequence (between the ruler and the sequence) or under the
 * features. Inside a band the marks are packed into lanes the same way features are, but only the
 * ones near the window are laid out, so a band is as tall as the window needs.
 *
 * Marks that follow a drawn feature are not a band: they are thin strips just under it, named
 * under them, so the feature bar keeps its height.
 * @module ui/layerMarkup
 */
import { resolve_layer } from '../core/layers.js';
import { hoist_window } from '../core/layout.js';
import { escape_html, svg_string } from './dom.js';
import { ink_for_color } from './theme.js';

/** Height of one lane of marks. */
export const LAYER_LANE = 22;
const BAR_H = 14;
/** Thickness of a strip under a feature, and the air above each strip (from the bar or the last). */
const EDGE_H = 3;
const EDGE_GAP = 1;
/** A bracket's or label's rule. A bracket's ticks rise from it the height of a strip. */
const RULE_H = 1.5;
/** One row of names under the strips of a feature. */
const EDGE_LABEL_ROW = 12;
const EDGE_CHAR_WIDTH = 6.1; // 10px type
const EDGE_LABEL_GAP = 8; // px between two names in one row
const MIN_SHORT_CHARS = 3;
const CHAR_WIDTH = 6.4;
const DEFAULT_COLOR = '#6f7fe0';
const HIT_WIDTH = 10; // px a junction can be hovered or clicked across
/** Packing priority within a layer: lower sits nearer the sequence (lane 0). */
const KIND_PRIORITY = { junction: 0, region: 1, label: 2, bracket: 2 };
/** Room around the window (px) in which marks are still laid out, so they do not pop in. */
const WINDOW_MARGIN = 300;

const label_width = (text) => (text ? text.length * CHAR_WIDTH + 10 : 0);

/** Extent in px of what an item draws, for lane packing. */
function spans_of(item, x_of) {
  const lw = label_width(item.text);
  if (item.kind === 'junction') {
    const x = x_of(item.at);
    return [[x - HIT_WIDTH / 2, x + HIT_WIDTH / 2 + (lw ? lw + 4 : 0)]];
  }
  return item.segments.map((seg, i) => {
    const left = x_of(seg.start);
    const right = Math.max(left + 1.5, x_of(seg.end));
    if (i > 0 || !lw) return [left, right];
    if (item.kind === 'region') return right - left >= lw ? [left, right] : [left, right + 4 + lw];
    const mid = (left + right) / 2; // text centered over a bracket or label
    return [Math.min(left, mid - lw / 2), Math.max(right, mid + lw / 2)];
  });
}

/** Characters of `text` that fit in `width` px, ending in an ellipsis; '' when too few would. */
export function shorten(text, width, char_width = CHAR_WIDTH) {
  const chars = Math.floor(width / char_width);
  if (chars >= text.length) return text;
  return chars - 1 >= MIN_SHORT_CHARS ? `${text.slice(0, chars - 1)}\u2026` : '';
}

/** The px a mark covers on its feature's edge, without its name. */
function edge_spans(item, x_of) {
  if (item.kind === 'junction') {
    const x = x_of(item.at);
    return [[x - HIT_WIDTH / 2, x + HIT_WIDTH / 2]];
  }
  return item.segments.map((seg) => [
    x_of(seg.start),
    Math.max(x_of(seg.start) + 1.5, x_of(seg.end)),
  ]);
}

/** Left and right px of a feature. */
function host_bounds(host, x_of) {
  let from = Infinity;
  let to = -Infinity;
  for (const seg of host?.segments ?? []) {
    from = Math.min(from, x_of(seg.start));
    to = Math.max(to, x_of(seg.end));
  }
  return [from, to];
}

/**
 * A mark's name: centered over its first span, slid (then shortened) to stay within the feature,
 * or null when too little of it would fit (the tooltip still has it).
 */
function edge_label(text, [left, right], [min_x, max_x]) {
  if (!text) return null;
  const shown = shorten(text, max_x - min_x, EDGE_CHAR_WIDTH);
  if (!shown) return null;
  const w = shown.length * EDGE_CHAR_WIDTH;
  const x = Math.max(min_x, Math.min(max_x - w, (left + right) / 2 - w / 2));
  return { text: shown, x, w };
}

/**
 * Places the marks of one feature under its bar: overlapping marks stack downward, one strip per
 * lane, and their names are packed into rows under the last strip.
 */
function plan_edges(marks, host, x_of, previous, rise) {
  const {
    tops: lanes,
    height: strips,
    placed,
  } = hoist_window(
    marks.map(({ item, spans }) => ({ id: item.id, spans })),
    previous,
    0, // marks that only abut share a strip
    { rise },
  );
  const bounds = host_bounds(host, x_of);
  const named = [];
  for (const { item, spans } of marks) {
    const label = edge_label(item.text, spans[0], bounds);
    if (label) named.push({ id: item.id, label });
  }
  const rows = hoist_window(
    named.map(({ id, label }) => ({ id: `${id}:label`, spans: [[label.x, label.x + label.w]] })),
    previous,
    EDGE_LABEL_GAP,
    { rise },
  );
  for (const [key, place] of rows.placed) placed.set(key, place);
  const labels = new Map(
    named.map(({ id, label }) => [id, { ...label, row: rows.tops.get(`${id}:label`) ?? 0 }]),
  );
  const reach = strips * (EDGE_H + EDGE_GAP);
  return {
    lanes,
    labels,
    placed,
    reach,
    below: reach + (rows.height ? rows.height * EDGE_LABEL_ROW + 1 : 0),
  };
}

/**
 * Resolve, window and pack every visible layer.
 * @param {object} state  viewer state (`layers`, `features`)
 * @param {(base: number) => number} x_of
 * @param {number} x0  window, content px
 * @param {number} x1
 * @param {Map<string, import('../core/layout.js').Placement>} previous  `placed` from the last draw
 *        (a mark keeps its lane while it stays in the window)
 * @param {(id: string) => object|undefined} feature
 * @param {Set<string>} [on_track]  features drawn as bars: their marks go under them
 * @param {boolean} [rise]  let marks move up into room that opened above them (see hoist_window)
 */
export function plan_layers(
  state,
  x_of,
  x0,
  x1,
  previous,
  feature,
  on_track = new Set(),
  rise = false,
  margin = WINDOW_MARGIN,
) {
  const out = { above: [], below: [], attached: new Map(), placed: new Map() };
  const layers = [...(state.layers ?? [])]
    .filter((l) => l.visible)
    .sort((a, b) => a.order - b.order);
  // Marks that follow a drawn feature go under it, gathered per feature.
  const by_feature = new Map();
  for (const layer of layers) {
    const items = [];
    const pack_items = [];
    for (const item of resolve_layer(layer, feature)) {
      const spans = spans_of(item, x_of);
      if (!spans.some(([a, b]) => b > x0 - margin && a < x1 + margin)) continue;
      const host = item.anchor?.feature;
      if (host && on_track.has(host)) {
        if (!by_feature.has(host)) by_feature.set(host, []);
        by_feature.get(host).push({ layer, item, spans });
        continue;
      }
      items.push(item);
      pack_items.push({ id: item.id, spans, priority: KIND_PRIORITY[item.kind] ?? 1 });
    }
    const {
      tops: lanes,
      height: lane_count,
      placed,
    } = hoist_window(pack_items, previous, 0, {
      rise,
    });
    for (const [id, place] of placed) out.placed.set(id, place);
    out[layer.placement === 'below' ? 'below' : 'above'].push({ layer, items, lanes, lane_count });
  }
  for (const [host, marks] of by_feature) {
    const edged = marks.map(({ layer, item }) => ({ layer, item, spans: edge_spans(item, x_of) }));
    const { placed, ...plan } = plan_edges(edged, feature(host), x_of, previous, rise);
    for (const [id, place] of placed) out.placed.set(id, place);
    out.attached.set(host, {
      layer: marks[0].layer,
      layer_of: new Map(marks.map(({ layer, item }) => [item.id, layer])),
      items: marks.map(({ item }) => item),
      ...plan,
    });
  }
  return out;
}

/** Tooltip text of an item. */
function title_of(item, layer) {
  let where = '';
  if (item.kind === 'junction') {
    where = item.at === 0 ? 'before base 1' : `between bases ${item.at} and ${item.at + 1}`;
  }
  return [item.text, item.detail, where, `(${layer.name})`].filter(Boolean).join(' - ');
}

function glyph_markup(kind, x, y, size, over, color) {
  const tip = over ? y + size : y; // the point faces the sequence
  const base = over ? y : y + size;
  const style = `fill:${color}`;
  const attrs = { class: 'f3-layer-glyph', style };
  switch (kind) {
    case 'line':
      return svg_string('line', {
        class: 'f3-layer-line',
        x1: x,
        x2: x,
        y1: y,
        y2: y + size,
        style: `stroke:${color}`,
      });
    case 'diamond':
      return svg_string('polygon', {
        ...attrs,
        points: `${x},${y} ${x + size / 2},${y + size / 2} ${x},${y + size} ${x - size / 2},${y + size / 2}`,
      });
    case 'dot':
      return svg_string('circle', { ...attrs, cx: x, cy: y + size / 2, r: size / 3 });
    case 'nick':
      return svg_string('path', {
        class: 'f3-layer-line',
        d: `M${x - size / 2},${base}L${x},${tip}L${x + size / 2},${base}`,
        style: `stroke:${color}`,
      });
    case 'triangle':
    case 'caret':
    default:
      return svg_string('polygon', {
        ...attrs,
        points: `${x - size / 2},${base} ${x + size / 2},${base} ${x},${tip}`,
      });
  }
}

/**
 * SVG of one planned layer.
 * @param {{ layer: object, items: object[], lanes: Map<string, number>, lane_count: number }} plan
 * @param {number} top  y of the band
 * @param {{ x_of: Function, x0: number, x1: number, over: boolean, root?: Element,
 *           seq: { top: number, strand_h: number, height: number }, count?: number }} ctx
 *        `count` is the lane count the band is drawn with (it may be taller than the plan needs)
 */
export function layer_markup(plan, top, ctx) {
  const { items, lanes } = plan;
  const { x_of, x0, x1, over, seq, root } = ctx;
  const has_window = Number.isFinite(x0) && Number.isFinite(x1);
  const lane_h = LAYER_LANE;
  const count = Math.max(plan.lane_count, ctx.count ?? 0);
  let out = '';
  for (const item of items) {
    const { layer } = plan;
    const lane = lanes.get(item.id) ?? 0;
    // Above the sequence lane 0 touches it (the bottom of the band); under, lane 0 is the top.
    const y = over ? top + (count - 1 - lane) * lane_h : top + lane * lane_h;
    const color = item.color ?? layer.color ?? DEFAULT_COLOR;
    const lw = label_width(item.text);
    let parts = '';
    if (item.kind === 'junction') {
      const x = x_of(item.at);
      if (has_window && (x < x0 - 1 || x > x1 + 1)) continue;
      const glyph = item.glyph ?? 'caret';
      const flip =
        has_window &&
        Boolean(item.text) &&
        x + HIT_WIDTH / 2 + 2 + lw > x1 &&
        x - HIT_WIDTH / 2 - 2 - lw >= x0;
      parts += svg_string('rect', {
        class: 'f3-layer-hit',
        x: flip ? x - HIT_WIDTH / 2 - lw - 4 : x - HIT_WIDTH / 2,
        y,
        width: HIT_WIDTH + (lw ? lw + 4 : 0),
        height: lane_h,
      });
      parts += glyph_markup(glyph, x, y + (over ? 8 : 4), 9, over, color);
      if (item.text) {
        parts += svg_string(
          'text',
          {
            class: flip ? 'f3-layer-text f3-layer-text-end' : 'f3-layer-text',
            x: flip ? x - HIT_WIDTH / 2 - 2 : x + HIT_WIDTH / 2 + 2,
            y: y + 14,
          },
          escape_html(item.text),
        );
      }
      // Leader down to the sequence (always shown for `above` marks, even when zoomed out past
      // base/strip zoom so the junction stays anchored to its coordinate on the track).
      if (over) {
        const from = y + 17;
        if (seq.top > from) {
          parts += svg_string('line', {
            class: 'f3-layer-leader',
            x1: x,
            x2: x,
            y1: from,
            y2: seq.top,
            style: `stroke:${color}`,
          });
        }
        // Through the sequence: between the two letters, on the strand(s) it touches.
        if (seq.height > 0) {
          const strand = item.strand ?? 'both';
          const [a, b] = {
            top: [seq.top, seq.top + seq.strand_h],
            bottom: [seq.top + seq.strand_h, seq.top + 2 * seq.strand_h],
            both: [seq.top, seq.top + 2 * seq.strand_h],
          }[strand];
          parts += svg_string('line', {
            class: 'f3-layer-through',
            x1: x,
            x2: x,
            y1: a,
            y2: b,
            style: `stroke:${color}`,
          });
        }
      }
    } else {
      let labeled = false;
      item.segments.forEach((seg, i) => {
        const raw_left = x_of(seg.start);
        const raw_right = Math.max(raw_left + 1.5, x_of(seg.end));
        if (i > 0) {
          const previous = item.segments[i - 1];
          if (seg.start > previous.end) {
            const j_left = has_window ? Math.max(x_of(previous.end), x0) : x_of(previous.end);
            const j_right = has_window ? Math.min(raw_left, x1) : raw_left;
            if (j_right > j_left) {
              parts += svg_string('line', {
                class: 'f3-layer-line',
                x1: j_left,
                x2: j_right,
                y1: y + lane_h / 2,
                y2: y + lane_h / 2,
                style: `stroke:${color};opacity:.6`,
              });
            }
          }
        }
        const left = has_window ? Math.max(raw_left, x0) : raw_left;
        const right = has_window ? Math.min(raw_right, x1) : raw_right;
        const w = right - left;
        if (w <= 0) return;
        parts += svg_string('rect', {
          class: 'f3-layer-hit',
          x: left,
          y,
          width: w,
          height: lane_h,
        });
        const mid = left + w / 2;
        if (item.kind === 'region') {
          parts += svg_string('rect', {
            class: 'f3-layer-bar',
            x: left,
            y: y + (lane_h - BAR_H) / 2,
            width: w,
            height: BAR_H,
            rx: 3,
            style: `fill:${color}`,
          });
          if (item.text && (!labeled || w >= lw)) {
            const ink = ink_for_color(color, root) ?? '#fff';
            const clipped = has_window && (left > raw_left || right < raw_right);
            if (w >= lw) {
              parts += svg_string(
                'text',
                {
                  class: 'f3-layer-bar-text',
                  x: mid,
                  y: y + lane_h / 2 + 4,
                  style: `fill:${ink}`,
                },
                escape_html(item.text),
              );
              labeled = true;
            } else {
              const short = shorten(item.text, w - 6);
              if (clipped && short) {
                parts += svg_string(
                  'text',
                  {
                    class: 'f3-layer-bar-text',
                    x: mid,
                    y: y + lane_h / 2 + 4,
                    style: `fill:${ink}`,
                  },
                  escape_html(short),
                );
                labeled = true;
              } else if (!has_window || right + 4 + lw <= x1) {
                parts += svg_string(
                  'text',
                  { class: 'f3-layer-text', x: right + 4, y: y + lane_h / 2 + 4 },
                  escape_html(item.text),
                );
                labeled = true;
              } else if (left - 4 - lw >= x0) {
                parts += svg_string(
                  'text',
                  {
                    class: 'f3-layer-text f3-layer-text-end',
                    x: left - 4,
                    y: y + lane_h / 2 + 4,
                  },
                  escape_html(item.text),
                );
                labeled = true;
              } else if (short) {
                parts += svg_string(
                  'text',
                  {
                    class: 'f3-layer-bar-text',
                    x: mid,
                    y: y + lane_h / 2 + 4,
                    style: `fill:${ink}`,
                  },
                  escape_html(short),
                );
                labeled = true;
              }
            }
          }
        } else {
          // bracket: a line with ticks pointing toward the sequence; label: rule facing the
          // sequence with the text on the outer side. Only draw end ticks on real segment ends.
          const line_y = over ? y + lane_h - 6 : y + 6;
          const ticks = item.kind === 'bracket' ? 4 : 0;
          const tick_y = over ? line_y + ticks : line_y - ticks;
          const left_tick = ticks && (!has_window || raw_left >= x0);
          const right_tick = ticks && (!has_window || raw_right <= x1);
          parts += svg_string('path', {
            class: 'f3-layer-line',
            d: `${left_tick ? `M${left},${tick_y}V${line_y}` : `M${left},${line_y}`}H${right}${right_tick ? `V${tick_y}` : ''}`,
            style: `stroke:${color}`,
          });
          if (item.text && (!labeled || w >= lw)) {
            const shown = has_window ? shorten(item.text, x1 - x0 - 4) : item.text;
            if (shown) {
              const half = (shown.length * CHAR_WIDTH) / 2;
              const tx = has_window ? Math.max(x0 + half + 2, Math.min(x1 - half - 2, mid)) : mid;
              parts += svg_string(
                'text',
                {
                  class: 'f3-layer-text f3-layer-text-mid',
                  x: tx,
                  y: over ? y + 11 : y + lane_h - 4,
                },
                escape_html(shown),
              );
              labeled = true;
            }
          }
        }
      });
      if (!parts) continue;
    }
    out += item_group(item, layer, parts);
  }
  return out;
}

function item_group(item, layer, parts, extra = '') {
  return svg_string(
    'g',
    {
      class: `f3-layer-item f3-layer-${item.kind}${extra}`,
      'data-aid': item.id,
      'data-layer': layer.id,
      'aria-label': title_of(item, layer),
    },
    `${parts}<title>${escape_html(title_of(item, layer))}</title>`,
  );
}

/**
 * SVG of the marks that follow one feature (a plan from `plan_layers(...).attached`): each a thin
 * strip just under the bar (filled for a region, a rule for a label, a rule with ticks for a
 * bracket, a line down through the bar for a junction), its name in its color under the strips.
 * @param {number} bar_top  y of the feature bar
 * @param {number} bar_h  its height
 */
export function edge_markup(plan, bar_top, bar_h, { x_of }) {
  const bar_bottom = bar_top + bar_h;
  let out = '';
  for (const item of plan.items) {
    const layer = plan.layer_of.get(item.id) ?? plan.layer;
    const color = item.color ?? layer.color ?? DEFAULT_COLOR;
    const y = bar_bottom + EDGE_GAP + (plan.lanes.get(item.id) ?? 0) * (EDGE_H + EDGE_GAP);
    const fill = `fill:${color}`;
    let parts = '';
    if (item.kind === 'junction') {
      const x = x_of(item.at);
      parts += svg_string('rect', {
        class: 'f3-layer-hit',
        x: x - HIT_WIDTH / 2,
        y: bar_top - 2,
        width: HIT_WIDTH,
        height: y + EDGE_H - bar_top + 4,
      });
      const line = (cls, style) =>
        svg_string('line', { class: cls, x1: x, x2: x, y1: bar_top, y2: y + EDGE_H, style });
      parts += line('f3-layer-edge-halo');
      parts += line('f3-layer-through', `stroke:${color}`);
    } else {
      item.segments.forEach((seg, i) => {
        const left = x_of(seg.start);
        const w = Math.max(1.5, x_of(seg.end) - left);
        if (i > 0 && seg.start > item.segments[i - 1].end) {
          parts += svg_string('line', {
            class: 'f3-layer-line',
            x1: x_of(item.segments[i - 1].end),
            x2: left,
            y1: y + EDGE_H / 2,
            y2: y + EDGE_H / 2,
            style: `stroke:${color};opacity:.5;stroke-dasharray:2 2`,
          });
        }
        parts += svg_string('rect', {
          class: 'f3-layer-hit',
          x: left,
          y: y - 2,
          width: w,
          height: EDGE_H + 4,
        });
        // A region fills the strip; a label is a rule along its top, a bracket a rule along its
        // bottom with ticks up to the top.
        const h = item.kind === 'region' ? EDGE_H : RULE_H;
        parts += svg_string('rect', {
          class: 'f3-layer-bar f3-layer-edge',
          x: left,
          y: item.kind === 'bracket' ? y + EDGE_H - h : y,
          width: w,
          height: h,
          style: fill,
        });
        if (item.kind === 'bracket') {
          for (const x of [left, left + w - RULE_H]) {
            parts += svg_string('rect', {
              class: 'f3-layer-edge',
              x,
              y,
              width: RULE_H,
              height: EDGE_H,
              style: fill,
            });
          }
        }
      });
    }
    const label = plan.labels.get(item.id);
    if (label) {
      const baseline = bar_bottom + plan.reach + 10 + label.row * EDGE_LABEL_ROW;
      parts += svg_string('rect', {
        class: 'f3-layer-hit',
        x: label.x,
        y: baseline - 9,
        width: label.w,
        height: EDGE_LABEL_ROW,
      });
      parts += svg_string(
        'text',
        {
          class: 'f3-layer-text f3-layer-edge-text',
          x: label.x,
          y: baseline,
          style: `fill:${color}`,
        },
        escape_html(label.text),
      );
    }
    out += item_group(item, layer, parts, ' f3-layer-attached');
  }
  return out;
}
