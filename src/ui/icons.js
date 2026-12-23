/**
 * Every icon in the UI comes from this map (inline SVG masks, see scripts/icons.js). Hosts can override any
 * entry with the `icons` option, e.g. `icons: { copy: 'my-icon-class' }`.
 * @module ui/icons
 */

const DEFAULT_ICONS = {
  copy: 'f3-i f3-i-copy',
  download: 'f3-i f3-i-download',
  search: 'f3-i f3-i-search',
  filter: 'f3-i f3-i-filter',
  sort: 'f3-i f3-i-sort',
  zoom_in: 'f3-i f3-i-zoom_in',
  zoom_out: 'f3-i f3-i-zoom_out',
  fit: 'f3-i f3-i-fit',
  zoom_selection: 'f3-i f3-i-zoom_selection',
  auto: 'f3-i f3-i-auto',
  features: 'f3-i f3-i-features',
  feature_list: 'f3-i f3-i-feature_list',
  panel: 'f3-i f3-i-panel',
  help: 'f3-i f3-i-help',
  prev: 'f3-i f3-i-prev',
  next: 'f3-i f3-i-next',
  expand: 'f3-i f3-i-expand',
  close: 'f3-i f3-i-close',
  clear: 'f3-i f3-i-clear',
  file: 'f3-i f3-i-file',
  upload: 'f3-i f3-i-upload',
  warning: 'f3-i f3-i-warning',
  error: 'f3-i f3-i-error',
  check: 'f3-i f3-i-check',
  show: 'f3-i f3-i-show',
  hide: 'f3-i f3-i-hide',
  loading: 'f3-i f3-i-loading f3-i-spin',
  dna: 'f3-i f3-i-dna',
  protein: 'f3-i f3-i-protein',
  reverse_complement: 'f3-i f3-i-reverse_complement',
  indices: 'f3-i f3-i-indices',
  loop: 'f3-i f3-i-loop',
  strands: 'f3-i f3-i-strands',
  rotate: 'f3-i f3-i-rotate',
  settings: 'f3-i f3-i-settings',
};

/**
 * Build an icon lookup merged with user overrides.
 * @param {Partial<typeof DEFAULT_ICONS>} [overrides]
 * @returns {(name: keyof typeof DEFAULT_ICONS) => string}  icon name -> class string
 */
export function create_icons(overrides = {}) {
  const map = {
    ...DEFAULT_ICONS,
    ...overrides,
  };
  return (name) => map[name] ?? '';
}
