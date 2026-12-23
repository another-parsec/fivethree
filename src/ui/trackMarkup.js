/**
 * SVG rendering and hover formatting for numeric data tracks (see core/tracks.js).
 * Used by both LinearView and SequenceView so all four track types (line, area, bar, heatmap)
 * look identical across views and in SVG exports.
 * @module ui/trackMarkup
 */
import { format_track_value, resolved_range, sample_track_window } from '../core/tracks.js';
import { escape_html, svg_string } from './dom.js';
import { format_number } from './format.js';

/** Air between adjacent data track bands (px). */
export const TRACK_BAND_GAP = 6;
const DEFAULT_COLOR = '#3b82f6';
const PLOT_PAD = 2; // vertical inset inside a track band so strokes never clip
const MAX_BINS_PER_PX = 1.5;

const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const round2 = (n) => Math.round(n * 100) / 100;

function color_for(track, value, norm) {
  if (typeof track.color === 'function') {
    const out = track.color(value, norm);
    return typeof out === 'string' && out ? out : DEFAULT_COLOR;
  }
  return track.color ?? DEFAULT_COLOR;
}

/**
 * Visible tracks split into `above` and `below` bands, ordered by `order` (lower is nearer the
 * sequence, matching annotation layers).
 * @param {import('../core/tracks.js').Track[]} tracks
 */
export function split_tracks(tracks) {
  const visible = [...(tracks ?? [])].filter((t) => t.visible).sort((a, b) => a.order - b.order);
  return {
    above: visible.filter((t) => t.placement !== 'below'),
    below: visible.filter((t) => t.placement === 'below'),
  };
}

/** Total height (px) occupied by a list of tracks, including gaps. */
export function tracks_band_height(list) {
  if (!list.length) return 0;
  return list.reduce((sum, t) => sum + t.height + TRACK_BAND_GAP, 0);
}

/**
 * SVG markup for one data track band.
 * @param {import('../core/tracks.js').Track} track
 * @param {number} top  y of the band (px)
 * @param {{ x_of: (base: number) => number, b0: number, b1: number, x0: number, x1: number,
 *           show_axis?: boolean, show_name?: boolean }} ctx
 */
export function track_markup(track, top, ctx) {
  const { x_of, b0, b1, x0, x1, show_axis = true, show_name = true } = ctx;
  const h = track.height;
  const width = Math.max(1, x1 - x0);
  const plot_top = track.type === 'heatmap' ? top : top + PLOT_PAD;
  const plot_h = Math.max(2, track.type === 'heatmap' ? h : h - PLOT_PAD * 2);
  const plot_bottom = plot_top + plot_h;
  const { min, max } = resolved_range(track);
  const span = max - min;
  const norm_of = (v) => clamp01((v - min) / span);
  const y_of = (v) => round2(plot_bottom - norm_of(v) * plot_h);

  // Baseline y for area fill and bar origin: explicit baseline, else 0 if inside range, else min.
  const base_val = track.baseline !== null ? track.baseline : min <= 0 && max >= 0 ? 0 : min;
  const base_y = y_of(base_val);

  const max_bins = Math.max(32, Math.min(1200, Math.ceil(width * MAX_BINS_PER_PX)));
  const bins = sample_track_window(track, b0, b1, max_bins);
  const base_color = typeof track.color === 'string' ? track.color : DEFAULT_COLOR;

  let parts = '';
  // Subtle frame / background (omit when background is false, 'none', or 'transparent')
  const no_bg =
    track.background === false || track.background === 'none' || track.background === 'transparent';
  if (!no_bg) {
    parts += svg_string('rect', {
      class: 'f3-track-bg',
      x: round2(x0),
      y: round2(top),
      width: round2(width),
      height: h,
      rx: 2,
      ...(typeof track.background === 'string' && { style: `fill:${track.background}` }),
    });
  }

  // Optional baseline guide (when explicitly configured or when signed data crosses 0)
  if (
    track.type !== 'heatmap' &&
    ((track.baseline !== null && track.baseline >= min && track.baseline <= max) ||
      (track.baseline === null && min < 0 && max > 0))
  ) {
    parts += svg_string('line', {
      class: 'f3-track-baseline',
      x1: round2(x0),
      x2: round2(x1),
      y1: base_y,
      y2: base_y,
    });
  }

  if (bins.length) {
    if (track.type === 'heatmap') {
      const has_fn = typeof track.color === 'function';
      for (const bin of bins) {
        const left = x_of(bin.start);
        const right = x_of(bin.end);
        const w = Math.max(0.75, right - left);
        const norm = norm_of(bin.value);
        const fill = color_for(track, bin.value, norm);
        const style = has_fn
          ? `fill:${fill}`
          : `fill:${fill};fill-opacity:${(0.08 + norm * 0.92).toFixed(3)}`;
        parts += svg_string('rect', {
          class: 'f3-track-heat',
          x: round2(left),
          y: round2(plot_top),
          width: round2(w),
          height: round2(plot_h),
          style,
        });
      }
    } else if (track.type === 'bar') {
      for (const bin of bins) {
        const left = x_of(bin.start);
        const right = x_of(bin.end);
        const gap = right - left > 3 ? 0.5 : 0;
        const w = Math.max(0.75, right - left - gap);
        const vy = y_of(bin.value);
        const y = Math.min(vy, base_y);
        const bh = Math.max(1, Math.abs(vy - base_y));
        const fill = color_for(track, bin.value, norm_of(bin.value));
        parts += svg_string('rect', {
          class: 'f3-track-bar',
          x: round2(left),
          y: round2(y),
          width: round2(w),
          height: round2(bh),
          style: `fill:${fill}`,
        });
      }
    } else {
      // 'line' or 'area': split into contiguous runs whenever bins have a gap.
      const runs = [];
      let current = [];
      for (const bin of bins) {
        if (current.length && bin.start > current[current.length - 1].end) {
          runs.push(current);
          current = [];
        }
        current.push(bin);
      }
      if (current.length) runs.push(current);

      let line_d = '';
      let area_d = '';
      let env_d = '';
      for (const run of runs) {
        if (run.length === 1) {
          const [b] = run;
          const lx = round2(x_of(b.start));
          const rx = round2(Math.max(lx + 1, x_of(b.end)));
          const y = y_of(b.value);
          line_d += `M${lx},${y}L${rx},${y}`;
          if (track.type === 'area') {
            area_d += `M${lx},${base_y}L${lx},${y}L${rx},${y}L${rx},${base_y}Z`;
          }
          continue;
        }
        const pts = run.map((b) => [round2((x_of(b.start) + x_of(b.end)) / 2), y_of(b.value), b]);
        const first_x = round2(x_of(run[0].start));
        const last_x = round2(x_of(run[run.length - 1].end));
        line_d += `M${pts[0][0]},${pts[0][1]}`;
        for (let i = 1; i < pts.length; i++) line_d += `L${pts[i][0]},${pts[i][1]}`;
        if (track.type === 'area') {
          area_d += `M${first_x},${base_y}L${pts[0][0]},${pts[0][1]}`;
          for (let i = 1; i < pts.length; i++) area_d += `L${pts[i][0]},${pts[i][1]}`;
          area_d += `L${last_x},${pts[pts.length - 1][1]}L${last_x},${base_y}Z`;
        }
        // Subtle min-max envelope when bins summarize multiple bases with variance.
        if (track.type === 'line' && run.some((b) => b.max > b.min)) {
          env_d += `M${pts[0][0]},${y_of(run[0].max)}`;
          for (let i = 1; i < pts.length; i++) env_d += `L${pts[i][0]},${y_of(run[i].max)}`;
          for (let i = pts.length - 1; i >= 0; i--) env_d += `L${pts[i][0]},${y_of(run[i].min)}`;
          env_d += 'Z';
        }
      }
      if (env_d) {
        parts += svg_string('path', {
          class: 'f3-track-envelope',
          d: env_d,
          style: `fill:${base_color}`,
        });
      }
      if (area_d) {
        parts += svg_string('path', {
          class: 'f3-track-area',
          d: area_d,
          style: `fill:${base_color}`,
        });
      }
      if (line_d) {
        parts += svg_string('path', {
          class: 'f3-track-line',
          d: line_d,
          style: `stroke:${base_color}`,
        });
      }
    }
  }

  // Track name + y-axis min/max labels pinned to the visible window edges.
  if (show_name && track.name) {
    parts += svg_string(
      'text',
      {
        class: 'f3-track-label',
        x: round2(x0 + 5),
        y: round2(top + Math.min(11, h - 3)),
      },
      escape_html(track.name),
    );
  }
  if (show_axis) {
    const max_str = format_track_value(max, track.unit);
    const min_str = format_track_value(min, track.unit);
    if (track.type === 'heatmap' || h < 24) {
      parts += svg_string(
        'text',
        {
          class: 'f3-track-axis f3-track-axis-end',
          x: round2(x1 - 5),
          y: round2(top + Math.min(11, h - 3)),
        },
        escape_html(`${min_str}–${max_str}`),
      );
    } else {
      parts += svg_string(
        'text',
        {
          class: 'f3-track-axis f3-track-axis-end',
          x: round2(x1 - 5),
          y: round2(top + 11),
        },
        escape_html(max_str),
      );
      parts += svg_string(
        'text',
        {
          class: 'f3-track-axis f3-track-axis-end',
          x: round2(x1 - 5),
          y: round2(top + h - 3),
        },
        escape_html(min_str),
      );
    }
  }

  // Hit area for pointer hover readout.
  parts += svg_string('rect', {
    class: 'f3-track-hit',
    'data-tid': track.id,
    x: round2(x0),
    y: round2(top),
    width: round2(width),
    height: h,
  });

  return svg_string(
    'g',
    {
      class: `f3-track f3-track-type-${track.type}`,
      'data-tid': track.id,
      'aria-label': `${track.name} (${track.type} track)`,
    },
    parts,
  );
}

/** Hover readout HTML for `f3-base-tip`. */
export function track_tip_html(track, base, hit) {
  const pos = format_number(base + 1);
  const val = hit ? escape_html(format_track_value(hit.value, track.unit)) : '—';
  return `<strong>${escape_html(track.name)}</strong> · ${pos}: ${val}`;
}
