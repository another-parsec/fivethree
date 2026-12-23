import { split_wrapped_span } from '../core/utils.js';
import { format_number } from './format.js';

/**
 * Layout for restriction-enzyme names, shared by the Sequence and Linear views: names are stacked
 * in tiers so that none overlap, however crowded the site. When a spot is too crowded for the
 * tiers, the sites that do not fit are folded into one "+N" label (their thin lines stay).
 * @module ui/siteLabels
 */

/** Height of one tier (one line of enzyme names). */
export const SITE_LEVEL_HEIGHT = 13;
/** Tiers of names per crowded spot. The tier after them holds the "+N" labels. */
export const MAX_SITE_LEVELS = 8;
/** Lines of folded sites start this far down their "+N" tier, clear of the label text. */
export const MORE_LINE_OFFSET = 11;
const MORE_CHARS = 3; // width kept for "+N"
const TEXT_WIDTH = 6; // px per character of a name (10px type)
const LABEL_GAP = 12; // the label starts right of its line; plus some air after it

/** Key of a site in the `places` map. */
export const site_key = (site) => `${site.enzyme}:${site.start}`;

/**
 * @typedef {Object} SitePlace
 * @property {number} level    tier the line starts at
 * @property {boolean} label   whether the name is drawn
 * @property {boolean} [more]  folded into a "+N" label (no name; the line starts below the label)
 */

/**
 * @typedef {Object} MoreLabel
 * @property {number} level    tier of the label
 * @property {number} x        pixels from `from` (the first folded site's cut)
 * @property {{ enzyme: string, start: number, cut: number }[]} sites  the folded sites
 */

/**
 * Stack enzyme names left to right. A name takes the highest tier whose own label *and* every
 * deeper tier are already clear at its position, so the line dropping from a name never runs
 * through another name. A site that finds no tier is folded into a "+N" label.
 * @param {{ enzyme: string, start: number, cut: number }[]} sites
 * @param {number} from  base at x = 0 (only differences matter)
 * @param {number} char_width  pixels per base
 * @param {{ text_width?: number, gap?: number }} [type]  width per name character, space after a name
 * @returns {{ levels: number, height: number, places: Map<string, SitePlace>, more: MoreLabel[] }}
 */
export function pack_site_labels(
  sites,
  from,
  char_width,
  { text_width = TEXT_WIDTH, gap = LABEL_GAP } = {},
) {
  // free[level] = x from which that tier has room again; the last tier is for "+N" labels.
  const free = new Array(MAX_SITE_LEVELS + 1).fill(-Infinity);
  const places = new Map();
  const more = [];
  let used = 0;
  for (const site of [...sites].sort((a, b) => a.cut - b.cut)) {
    const x = (site.cut - from) * char_width;
    let level = free.length;
    while (level > 0 && free[level - 1] <= x) level--;
    if (level < MAX_SITE_LEVELS) {
      free[level] = x + site.enzyme.length * text_width + gap;
      used = Math.max(used, level + 1);
      places.set(site_key(site), {
        level,
        label: true,
      });
      continue;
    }
    // Too crowded for a name: fold into the "+N" label that covers this spot, or start one.
    const last = more[more.length - 1];
    if (last && x < free[MAX_SITE_LEVELS]) last.sites.push(site);
    else {
      more.push({
        level: MAX_SITE_LEVELS,
        x,
        sites: [site],
      });
      free[MAX_SITE_LEVELS] = x + MORE_CHARS * text_width + gap;
    }
    used = MAX_SITE_LEVELS + 1;
    places.set(site_key(site), {
      level: MAX_SITE_LEVELS,
      label: false,
      more: true,
    });
  }
  return {
    levels: used,
    height: used * SITE_LEVEL_HEIGHT + 2,
    places,
    more,
  };
}

/** Tooltip for a "+N" label: the names it stands for. */
export const more_title = (label) =>
  `${label.sites.map((s) => s.enzyme).join(', ')}: zoom in to see each name`;

/**
 * The stretches of the sequence an enzyme recognizes: one, or two when the site wraps past the end
 * of a circular sequence.
 * @param {{ start: number, length: number }} site
 * @param {number} n  sequence length
 * @returns {[number, number][]}  [start, end) pairs
 */
export function recognition_spans(site, n) {
  return split_wrapped_span(site.start, site.start + site.length, n);
}

/** Tooltip: where an enzyme cuts and what kind of end that leaves. */
export const cut_title = (site) => {
  const size = Math.abs(site.overhang);
  const end = size ? `${size}-base ${site.overhang > 0 ? "5'" : "3'"} overhang` : 'blunt';
  return `${site.enzyme}: cuts after base ${format_number(site.cut)} (${end})`;
};

/**
 * Horizontal offset (px) for the bottom-strand cut in a staggered cut, within a visible window.
 * @param {{ cut: number, overhang: number }} site
 * @param {number} from  first visible base (0-based)
 * @param {number} to    one past the last visible base
 * @param {number} scale  px per base
 */
export function cut_stagger_dx(site, from, to, scale) {
  const along = (to - from) * scale;
  const x = (site.cut - from) * scale;
  return Math.min(along, Math.max(0, x + site.overhang * scale)) - x;
}
