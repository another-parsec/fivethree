/**
 * Theme handling. All colors are CSS variables on the viewer root, so hosts can restyle by
 * overriding variables in their own stylesheet or through the `theme` option.
 * @module ui/theme
 */

/** Feature category/type -> CSS variable name. Categories win over types. */
const FEATURE_VARS = {
  resistance: '--fivethree-f-resistance',
  fluorescent: '--fivethree-f-fluorescent',
  origin: '--fivethree-f-origin',
  promoter: '--fivethree-f-promoter',
  terminator: '--fivethree-f-terminator',
  tag: '--fivethree-f-tag',
  primer: '--fivethree-f-primer',
  gene: '--fivethree-f-gene',
  orf: '--fivethree-f-orf',
  rep_origin: '--fivethree-f-origin',
  polyA_signal: '--fivethree-f-terminator',
  primer_bind: '--fivethree-f-primer',
  regulatory: '--fivethree-f-promoter',
  protein_bind: '--fivethree-f-tag',
  mcs: '--fivethree-f-mcs',
};

const PALETTE = 8;

/** Label text on feature bars. */
const INK_ON_DARK = '#fff';
const INK_ON_LIGHT = '#181818';

/** Theme colors that are light enough to need dark text (each has a matching `-ink` variable). */
const LIGHT_BARS = new Set(['--fivethree-f-origin']);

/** Bars lighter than this disappear on the map background; they are tinted or outlined. */
const BAR_MAX_L = 0.94;
const BAR_TINT = 0x9aa3b2;
/** Near-neutral bars (chroma below this) lighter than this luminance are darkened to it. */
const GRAY_CHROMA = 0.13;
const GRAY_MAX_L = 0.2;

/** @param {number} r @param {number} g @param {number} b  sRGB 0–255 */
function relative_luminance(r, g, b) {
  const channel = (c) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [rs, gs, bs] = [r, g, b].map(channel);
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

/** @returns {{ r: number, g: number, b: number } | null} */
function parse_css_color(color) {
  const s = String(color ?? '').trim();
  let m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    let hex = m[1];
    if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
    return {
      r: Number.parseInt(hex.slice(0, 2), 16),
      g: Number.parseInt(hex.slice(2, 4), 16),
      b: Number.parseInt(hex.slice(4, 6), 16),
    };
  }
  m = s.match(/^rgba?\(\s*([\d.]+%?)\s*,\s*([\d.]+%?)\s*,\s*([\d.]+%?)/i);
  if (m) {
    const part = (v, max) =>
      String(v).endsWith('%') ? (Number(v.slice(0, -1)) / 100) * max : Number(v);
    return {
      r: Math.round(part(m[1], 255)),
      g: Math.round(part(m[2], 255)),
      b: Math.round(part(m[3], 255)),
    };
  }
  // Browsers report a computed color-mix() in srgb this way, with channels from 0 to 1.
  m = s.match(/^color\(\s*srgb\s+([\d.e+-]+%?)\s+([\d.e+-]+%?)\s+([\d.e+-]+%?)/i);
  if (m) {
    const part = (v) => (String(v).endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v));
    return {
      r: Math.round(part(m[1]) * 255),
      g: Math.round(part(m[2]) * 255),
      b: Math.round(part(m[3]) * 255),
    };
  }
  return null;
}

/** White or dark ink, whichever contrasts more with the bar (WCAG relative luminance). */
function contrasting_ink_from_rgb({ r, g, b }) {
  const L = relative_luminance(r, g, b);
  const contrast_with_white = 1.05 / (L + 0.05);
  const contrast_with_black = (L + 0.05) / 0.05;
  return contrast_with_white >= contrast_with_black ? INK_ON_DARK : INK_ON_LIGHT;
}

/**
 * Resolved `var()` / `color-mix()` colors per viewer root. Resolving one means a probe element and
 * `getComputedStyle`, which forces a style recalculation; doing that for every feature on every
 * redraw is what made selecting in a large genome slow. A theme change empties the cache.
 */
let resolved_colors = new WeakMap();
const clear_resolved_colors = () => {
  resolved_colors = new WeakMap();
};
if (typeof matchMedia === 'function') {
  // The "auto" theme follows the operating system.
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', clear_resolved_colors);
}

/** @returns {{ r: number, g: number, b: number } | null} */
function resolve_bar_rgb(color, root) {
  const direct = parse_css_color(color);
  if (direct) return direct;
  if (!root || typeof document === 'undefined') return null;
  let cache = resolved_colors.get(root);
  if (!cache) resolved_colors.set(root, (cache = new Map()));
  if (cache.has(color)) return cache.get(color);
  const resolved = resolve_with_probe(color, root);
  // Remembered once the viewer is in the document (before that nothing can resolve).
  if (root.isConnected) cache.set(color, resolved);
  return resolved;
}

function resolve_with_probe(color, root) {
  const probe = root.ownerDocument.createElement('span');
  probe.style.position = 'absolute';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  probe.style.backgroundColor = color;
  root.appendChild(probe);
  const resolved = parse_css_color(getComputedStyle(probe).backgroundColor);
  root.removeChild(probe);
  return resolved;
}

function ink_for_bar_color(color, root) {
  const rgb = resolve_bar_rgb(color, root);
  return rgb ? contrasting_ink_from_rgb(rgb) : null;
}

function rgb_to_hex({ r, g, b }) {
  const clamp = (c) => Math.max(0, Math.min(255, Math.round(c)));
  return `#${[r, g, b].map((c) => clamp(c).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Keep feature bars visible on a light map: near-white fills become off-white; unresolved
 * light colors get a `light` flag so views can draw a hairline edge.
 */
function visible_bar_color(color, root) {
  const rgb = resolve_bar_rgb(color, root);
  if (!rgb) {
    return {
      color,
      light: true,
    };
  }
  // Grays and other near-neutral colors have no hue to stand out by: a light one fades into the
  // white map. Darken them to a slate that reads clearly, with white text on it.
  const chroma = (Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b)) / 255;
  if (chroma < GRAY_CHROMA && relative_luminance(rgb.r, rgb.g, rgb.b) > GRAY_MAX_L) {
    let { r, g, b } = rgb;
    for (let i = 0; i < 40 && relative_luminance(r, g, b) > GRAY_MAX_L; i++) {
      r *= 0.94;
      g *= 0.94;
      b *= 0.94;
    }
    return {
      color: rgb_to_hex({ r, g, b }),
      light: false,
    };
  }
  if (relative_luminance(rgb.r, rgb.g, rgb.b) < BAR_MAX_L) {
    return {
      color,
      light: false,
    };
  }
  const mix = 0.28;
  const er = (BAR_TINT >> 16) & 255;
  const eg = (BAR_TINT >> 8) & 255;
  const eb = BAR_TINT & 255;
  return {
    color: rgb_to_hex({
      r: rgb.r * (1 - mix) + er * mix,
      g: rgb.g * (1 - mix) + eg * mix,
      b: rgb.b * (1 - mix) + eb * mix,
    }),
    light: false,
  };
}

function finish_bar_style(style, root) {
  const vis = visible_bar_color(style.color, root);
  let ink = style.ink;
  if (vis.color !== style.color) {
    ink = ink_for_bar_color(vis.color, root) ?? ink;
  }
  return {
    color: vis.color,
    ink,
    light: vis.light,
  };
}

/** FNV-1a. The same name always lands on the same color, whatever else was loaded first. */
function hash_name(name = '') {
  let hash = 2166136261;
  for (let i = 0, n = name.length; i < n; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * A standard color, nudged a little lighter or darker from the name so two features that share a
 * base are not identical, while one name always produces the same nudge.
 * @param {string} variable  a `--fivethree-*` custom property
 * @param {string} name
 */
function shade(variable, name) {
  // High bits, so the nudge is independent of the palette slot (the low bits).
  const step = (hash_name(name) >>> 3) % 7;
  if (step === 0) return `var(${variable})`;
  const lighten = step % 2 === 1;
  const amount = 6 + (step % 3) * 4;
  return `color-mix(in srgb, var(${variable}) ${100 - amount}%, ${lighten ? '#fff' : '#000'})`;
}

/**
 * Colors for a feature. A user override (`feature_colors`) wins, then a color stored in the file,
 * then the theme color of its kind, then a palette color chosen by hashing the name.
 * @param {import('../core/model.js').Feature} feature
 * @param {Record<string,string>} [feature_colors]  user overrides keyed by category or type
 * @param {Element} [root]  viewer root; used to resolve `var()` / `color-mix()` bar colors for contrast
 * @returns {{ color: string, ink: string|null, light: boolean }}  `ink` is label fill on the bar;
 *   `light` means draw a hairline edge (unresolved near-white color).
 */
export function feature_style(feature, feature_colors = {}, root = null) {
  const key = feature.category ?? feature.type;
  const override = feature_colors[key] ?? feature_colors[feature.type];
  if (override) {
    return finish_bar_style(
      {
        color: override,
        ink: ink_for_bar_color(override, root),
      },
      root,
    );
  }
  if (feature.color) {
    return finish_bar_style(
      {
        color: feature.color,
        ink: ink_for_bar_color(feature.color, root),
      },
      root,
    );
  }
  if (feature.source === 'orf') {
    return {
      color: 'var(--fivethree-f-orf)',
      ink: 'var(--fivethree-f-orf-ink)',
      light: false,
    };
  }
  const name = feature.name ?? '';
  const themed = FEATURE_VARS[feature.category] ?? FEATURE_VARS[feature.type];
  const variable = themed ?? `--fivethree-p-${hash_name(name) % PALETTE}`;
  const color = shade(variable, name);
  let ink = themed && LIGHT_BARS.has(themed) ? `var(${themed}-ink)` : null;
  if (!ink) ink = ink_for_bar_color(color, root);
  return finish_bar_style(
    {
      color,
      ink,
    },
    root,
  );
}

/** Text color that reads on `color`, or null when it cannot be worked out. */
export const ink_for_color = (color, root = null) => ink_for_bar_color(color, root);

/** CSS color for a feature (see feature_style). */
export const feature_color = (feature, feature_colors = {}, root = null) =>
  feature_style(feature, feature_colors, root).color;

/** Text color for a label on the feature's bar, or null to use the default white. */
export const feature_ink = (feature, feature_colors = {}, root = null) =>
  feature_style(feature, feature_colors, root).ink;

/**
 * Apply the `theme` option to the root element.
 * @param {import('./mini.js').Dom} $root
 * @param {'light'|'dark'|'auto'|{ mode?: string, colors?: Record<string,string>, fonts?: {ui?: string, mono?: string} }} theme
 */
export function apply_theme($root, theme = 'auto') {
  clear_resolved_colors();
  const config =
    typeof theme === 'string'
      ? {
          mode: theme,
        }
      : theme;
  $root.attr('data-theme', config.mode ?? 'auto');
  for (const [name, value] of Object.entries(config.colors ?? {})) {
    $root[0].style.setProperty(name.startsWith('--') ? name : `--fivethree-${name}`, value);
  }
  if (config.fonts?.ui) $root[0].style.setProperty('--fivethree-font', config.fonts.ui);
  if (config.fonts?.mono) $root[0].style.setProperty('--fivethree-mono', config.fonts.mono);
}

/**
 * Apply the `selection_color` option: one CSS color for the selection. The ends and cursor use it
 * as is, the fill is a see-through tint of it. Null goes back to the theme's own colors.
 * @param {import('./mini.js').Dom} $root
 * @param {string|null|undefined} color
 */
export function apply_selection_color($root, color) {
  const style = $root[0].style;
  if (color) {
    style.setProperty('--fivethree-sel-edge', String(color));
    style.setProperty('--fivethree-sel', `color-mix(in srgb, ${color} 22%, transparent)`);
  } else {
    style.removeProperty('--fivethree-sel-edge');
    style.removeProperty('--fivethree-sel');
  }
}

/**
 * Apply the `background` option: a CSS color, `'transparent'`, or null for the theme's own.
 * @param {import('./mini.js').Dom} $root
 * @param {string|null|undefined} background
 */
export function apply_background($root, background) {
  const value = background === true ? 'transparent' : background;
  if (value) $root[0].style.setProperty('--fivethree-canvas', String(value));
  else $root[0].style.removeProperty('--fivethree-canvas');
}

/**
 * Replace `var(--x)` references in SVG markup with their computed values, so exported files look
 * the same outside the page.
 * @param {string} markup
 * @param {Element} root  element whose computed style supplies the variables
 */
export function resolve_css_variables(markup, root) {
  const style = getComputedStyle(root);
  return markup.replace(
    /var\((--[\w-]+)\)/g,
    (_, name) => style.getPropertyValue(name).trim() || '#888',
  );
}
