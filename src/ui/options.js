/**
 * Default options and merging.
 * @module ui/options
 */

/**
 * @typedef {Object} ViewerOptions
 * @property {'linear'|'sequence'|'circular'} view         initial view
 * @property {'light'|'dark'|'auto'|object} theme
 * @property {string|null} selection_color                   selection color (ends, cursor, tinted fill): any CSS color; `null` uses the theme
 * @property {string|null} background                       viewer background: any CSS color, or 'transparent' to show the page behind it; `null` uses the theme
 * @property {boolean} auto_annotate                          annotate common features automatically
 * @property {import('../core/detect.js').DetectOptions} annotate_options  settings for `el.annotate()` (also accepted as `annotate` in `options`)
 * @property {{ show: boolean, filter: 'unique'|'double'|'all'|'common', enzymes?: string[], within_selection: boolean, custom?: Array<{ name: string, site: string, cut?: [number, number] }> }} restriction
 *   `enzymes` shows exactly those enzymes; `within_selection` limits sites to the selection; `custom` is extra `{ name, site }` enzymes on top of the built-ins (`^` in site marks the cut)
 * @property {{ show: boolean, min_length: number, require_start: boolean, skip_contained: boolean, strands: 'both'|'forward'|'reverse' }} orf
 *   Open reading frames: `show` them initially; the shortest to report, in amino acids; whether they must open at ATG; which strands to read
 * @property {boolean} translations                        draw amino acids under coding features, selected or not
 * @property {string[]} hide_features                       feature kinds hidden on load (e.g. 'primer'); after load use `set_feature_visibility({ hide })`
 * @property {Record<string, string|string[]|false>|false} shortcuts
 * @property {Record<string, string>} icons                CSS class overrides for masked toolbar icons
 * @property {Partial<ViewerMessages>} messages            custom placeholder and empty-state copy throughout the viewer
 * @property {Record<string, string>} feature_colors        color overrides by category or type
 * @property {boolean} use_file_colors                       use a color stored on the feature (SnapGene, ApE) before the theme
 * @property {'auto'|number} bases_per_line                  Sequence view line length
 * @property {boolean} color_bases                          color A/C/G/T in every view
 * @property {boolean} complement                          Sequence view: also draw the complementary strand, with forward features above and reverse ones below
 * @property {boolean} selection_enabled                     visitors can select bases and features (drag, click, keys); `select()` and `select_feature()` still work
 * @property {boolean} rotation_enabled                      visitors can turn the Circular view (scroll wheel, slider); `false` hides the slider; `set_rotation()` still works
 * @property {boolean} zoom_enabled                          visitors can zoom the Linear view (wheel, pinch, buttons, keys, double-click); `false` hides the controls
 * @property {number} max_zoom                              Linear view: the most zoomed in, in pixels per base (default 10)
 * @property {number|null} min_zoom                         Linear view: the most zoomed out, in pixels per base; `null` lets the whole sequence fit, a number keeps at least that many pixels per base
 * @property {boolean} infinite                              Linear view: scrolling past either end loops around the plasmid (default `false`)
 * @property {number} feature_height                          thickness of a feature bar in px (8-40, default 18); Linear lanes and the Circular ring scale with it
 * @property {number} strand_gap                            Sequence view: extra pixels between rows, a strand and the same strand on the next line (0-60)
 * @property {number} rotation                           Circular view: degrees clockwise, normalized to [0, 360) in tenths of a degree
 * @property {boolean} toolbar
 * @property {Array<string>|null} toolbar_items   order of toolbar components, e.g. `['record_info', 'spacer', 'search']`; items left out are hidden, `null` keeps the default layout; use `ui` to show or hide parts
 * @property {boolean} panel                               show the info panel initially
 * @property {boolean} feature_list                        scrollable feature list side panel
 * @property {number|string|null} height                   CSS height of the viewer
 * @property {string|null} src                             file to fetch and open on start
 * @property {string|ArrayBuffer|null} data                file contents to open on start
 * @property {string} file_name                             hint for format detection and naming
 * @property {'auto'|string} format
 * @property {boolean} show_open_button                      show "Choose file" in the empty state
 * @property {boolean} readonly                              no way for visitors to open or drop files; only `data` / `src` / `load()` supply content
 * @property {boolean} drop_files                           visitors can drop a file on the viewer to open it (default on; `readonly` turns this and the open button off)
 * @property {boolean} downloads                             offer the Download button (FASTA, GenBank, SVG, PNG)
 * @property {'full'|'minimal'} preset                       `minimal` = no toolbar, info panel or feature list, read-only; explicit options still win
 * @property {Partial<UiVisibility>} ui                    show or hide single controls (all shown by default); changeable at runtime with `set_ui()`
 * @property {number} large_sequence                        skip auto-annotation above this length (bp); loading and drawing still run
 * @property {boolean} shadow                               render inside Shadow DOM to isolate styles from the host page (default `true`)
 */

/**
 * Which controls the viewer shows. `false` hides one; `view_switcher` may also be an array of the
 * view names to offer (`['linear', 'circular']`).
 * @typedef {Object} UiVisibility
 * @property {boolean} toolbar              the whole top bar at once (live, unlike the `toolbar` option)
 * @property {boolean} record_info          name and length in the toolbar
 * @property {boolean|Array<'linear'|'sequence'|'circular'>} view_switcher
 * @property {boolean} search               the Find button and the find bar
 * @property {boolean} download             the Download buttons
 * @property {boolean} panel_button         the info-panel toggle in the toolbar
 * @property {boolean} help                 the shortcuts button and cheat sheet
 * @property {boolean} settings             the gear
 * @property {boolean} feature_list_button  the floating button that opens the feature list
 * @property {boolean} status_bar           selection / position line at the bottom
 * @property {boolean} zoom                 Linear view zoom controls
 * @property {boolean} rotation             Circular view rotation slider
 * @property {boolean} strands              Sequence view strand controls
 * @property {boolean} feature_tips         the small tip that follows the pointer over a feature
 * @property {boolean} site_tips            the cut-preview tip that follows the pointer over a restriction site
 * @property {boolean} record_tip           the dropdown on the plasmid's name in the toolbar
 */
export const UI_PARTS = [
  'toolbar',
  'record_info',
  'view_switcher',
  'search',
  'download',
  'panel_button',
  'help',
  'settings',
  'feature_list_button',
  'status_bar',
  'zoom',
  'rotation',
  'strands',
  'feature_tips',
  'site_tips',
  'record_tip',
];

/** The toolbar's components, named like the `ui` parts. `spacer` is a flexible gap for `toolbar_items`. */
export const TOOLBAR_ITEMS = [
  'record_info',
  'view_switcher',
  'search',
  'download',
  'panel_button',
  'help',
  'settings',
];

/** Every part of `ui` as a definite value: `true`, `false`, or (for `view_switcher`) a list of views. */
export function resolve_ui(ui) {
  const resolved = {};
  for (const part of UI_PARTS) {
    const value = ui?.[part];
    if (part === 'view_switcher' && Array.isArray(value)) {
      const views = value.filter((view) => VIEWS.includes(view));
      resolved[part] = views.length > 0 && views;
    } else resolved[part] = value !== false;
  }
  return resolved;
}

/**
 * Customizable placeholder and empty-state messages throughout the viewer.
 * @typedef {Object} ViewerMessages
 * @property {string} empty_title              headline when nothing is loaded
 * @property {string} empty_readonly           headline when nothing is loaded and `readonly` is true
 * @property {string} empty_hint               subtext under the empty headline (set `''` to hide)
 * @property {string} open_button              label on the empty-state file-picker button
 * @property {string} loading                  fallback status text while a file is loading
 * @property {string} error_title              headline when a file fails to open
 * @property {string} retry_button             label on the error-state file-picker button
 * @property {string} search_dna               Find bar placeholder in DNA mode
 * @property {string} search_protein           Find bar placeholder in Protein mode
 * @property {string} search_features          Feature list search placeholder (Features tab)
 * @property {string} search_primers           Feature list search placeholder (Primers tab)
 * @property {string} search_orfs              Feature list search placeholder (ORFs tab)
 * @property {string} search_enzymes           Feature list search placeholder (Enzymes tab)
 * @property {string} no_features              empty note on the Features tab
 * @property {string} no_primers               empty note on the Primers tab
 * @property {string|null} no_orfs             empty note on the ORFs tab (`null` uses the dynamic min-length message)
 * @property {string} no_matches               empty note when a filter matches nothing
 * @property {string} no_selection_protein     Protein tab hint when nothing is selected
 * @property {string} dna_only_feature         Protein tab hint for DNA-only features (promoters, primers, ...)
 * @property {string} short_selection_protein  Protein tab hint when fewer than 3 bases are selected
 * @property {string} restriction_not_translated Protein tab hint for restriction sites
 */
export const DEFAULT_MESSAGES = Object.freeze({
  empty_title: 'Load a DNA file to view its features',
  empty_readonly: 'No sequence loaded',
  empty_hint: 'Drop a GenBank, FASTA, SnapGene (.dna), EMBL or GFF3 file here',
  open_button: 'Choose file',
  loading: 'Reading file…',
  error_title: 'Could not open this file',
  retry_button: 'Try another file',
  search_dna: 'Find DNA, feature or enzyme',
  search_protein: 'Find peptide, feature or enzyme',
  search_features: 'Search features',
  search_primers: 'Search primers',
  search_orfs: 'Search ORFs',
  search_enzymes: 'Search enzymes',
  no_features: 'No features in this record',
  no_primers: 'No primers in this record',
  no_orfs: null,
  no_matches: 'Nothing matches this filter',
  no_selection_protein: 'Select a coding feature or a region to translate',
  dna_only_feature: 'DNA-only feature: not translated',
  short_selection_protein: 'Select at least 3 bases to translate',
  restriction_not_translated: 'Not translated: a restriction site',
});

/** @type {ViewerOptions} */
export const DEFAULT_OPTIONS = {
  view: 'circular',
  theme: 'auto',
  background: null,
  selection_color: null,
  auto_annotate: true,
  annotate_options: {},
  restriction: {
    show: false,
    filter: 'unique',
    enzymes: null,
    within_selection: false,
    custom: [],
  },
  orf: {
    show: false,
    min_length: 100,
    require_start: true,
    skip_contained: false,
    strands: 'both',
  },
  translations: true,
  hide_features: [],
  shortcuts: {},
  icons: {},
  messages: {},
  feature_colors: {},
  use_file_colors: true,
  bases_per_line: 'auto',
  color_bases: true,
  complement: true,
  strand_gap: 6,
  feature_height: 18,
  selection_enabled: true,
  rotation_enabled: true,
  zoom_enabled: true,
  max_zoom: 10,
  min_zoom: null,
  infinite: false,
  rotation: 0,
  toolbar: true,
  toolbar_items: null,
  panel: true,
  feature_list: true,
  height: null,
  src: null,
  data: null,
  file_name: '',
  format: 'auto',
  show_open_button: true,
  readonly: false,
  drop_files: true,
  downloads: true,
  preset: 'full',
  ui: {},
  large_sequence: 1_500_000,
  shadow: true,
};
export const MAX_STRAND_GAP = 60;
export const DEFAULT_FEATURE_HEIGHT = 18;

/** A usable `feature_height`: pixels from 8 to 40. */
export function clamp_feature_height(height) {
  const value = Math.round(Number(height));
  return Number.isFinite(value) ? Math.min(40, Math.max(8, value)) : DEFAULT_FEATURE_HEIGHT;
}

/** A usable `strand_gap`: a whole number of pixels from 0 to MAX_STRAND_GAP. */
export function clamp_strand_gap(gap) {
  const value = Math.round(Number(gap));
  return Number.isFinite(value) ? Math.min(MAX_STRAND_GAP, Math.max(0, value)) : 6;
}

/** A usable `rotation`: degrees clockwise, normalized to [0, 360) in tenths of a degree. */
export function normalize_rotation(degrees) {
  const value = Number(degrees);
  if (!Number.isFinite(value)) return 0;
  return (Math.round((((value % 360) + 360) % 360) * 10) / 10) % 360;
}
/** Bundles of options chosen with `preset`; anything set explicitly wins. */
const PRESETS = {
  full: {},
  minimal: { toolbar: false, panel: false, feature_list: false, readonly: true },
};
export const VIEWS = ['linear', 'sequence', 'circular'];

/** Toolbar layout ids: known components plus `spacer`; drops non-string entries. */
export function normalize_toolbar_items(items) {
  if (items === null || items === undefined) return null;
  if (!Array.isArray(items)) return null;
  const out = [];
  for (const entry of items) {
    if (typeof entry === 'string') out.push(entry);
    else console.warn('toolbar_items: expected string id');
  }
  return out;
}

/**
 * @param {Partial<ViewerOptions>} [overrides]
 * @returns {ViewerOptions}
 */
export function merge_options(overrides = {}) {
  const preset = PRESETS[overrides.preset ?? DEFAULT_OPTIONS.preset] ?? {};
  overrides = { ...preset, ...overrides };
  return {
    ...DEFAULT_OPTIONS,
    ...overrides,
    annotate_options: {
      ...DEFAULT_OPTIONS.annotate_options,
      ...overrides.annotate,
      ...overrides.annotate_options,
    },
    restriction: {
      ...DEFAULT_OPTIONS.restriction,
      ...overrides.restriction,
    },
    orf: {
      ...DEFAULT_OPTIONS.orf,
      ...overrides.orf,
    },
    feature_colors: {
      ...DEFAULT_OPTIONS.feature_colors,
      ...overrides.feature_colors,
    },
    icons: {
      ...DEFAULT_OPTIONS.icons,
      ...overrides.icons,
    },
    messages: {
      ...DEFAULT_OPTIONS.messages,
      ...overrides.messages,
    },
    ui: { ...DEFAULT_OPTIONS.ui, ...overrides.ui },
    toolbar_items: normalize_toolbar_items(
      overrides.toolbar_items ?? DEFAULT_OPTIONS.toolbar_items,
    ),
  };
}
