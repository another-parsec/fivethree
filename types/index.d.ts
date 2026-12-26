import type {
  DnaRecord,
  Strand,
  Feature,
  Format,
  RestrictionSite,
  DetectOptions,
  Enzyme,
  CustomEnzyme,
  FindOptions,
} from './core.js';

export * from './core.js';

export type ViewName = 'linear' | 'sequence' | 'circular';
export type ThemeMode = 'light' | 'dark' | 'auto';
export type Input = string | ArrayBuffer | Uint8Array | File;

export interface RestrictionOptions {
  show?: boolean;
  /** `common` = the usual cloning enzymes. */
  filter?: 'unique' | 'double' | 'all' | 'common';
  /** Show exactly these enzymes. */
  enzymes?: string[] | null;
  within_selection?: boolean;
  /** Names kept in the list but not drawn. */
  hidden_enzymes?: string[];
  /** Extra `{ name, site }` enzymes on top of the built-ins (`^` in `site` marks the cut). */
  custom?: CustomEnzyme[];
}

export interface OrfOptions {
  show?: boolean;
  /** Shortest ORF to report, in amino acids. */
  min_length?: number;
  require_start?: boolean;
  skip_contained?: boolean;
  strands?: 'both' | 'forward' | 'reverse';
}

/** Customizable placeholder and empty-state copy throughout the viewer. */
export interface ViewerMessages {
  empty_title: string;
  empty_readonly: string;
  empty_hint: string;
  open_button: string;
  loading: string;
  error_title: string;
  retry_button: string;
  search_dna: string;
  search_protein: string;
  search_features: string;
  search_primers: string;
  search_orfs: string;
  search_enzymes: string;
  no_features: string;
  no_primers: string;
  no_orfs: string | null;
  no_matches: string;
  no_selection_protein: string;
  dna_only_feature: string;
  short_selection_protein: string;
  restriction_not_translated: string;
}

/** Every `<fivethree-view>` option; the same names work as attributes (kebab-case) and properties. */
export interface ViewerOptions {
  view: ViewName;
  theme: ThemeMode | { mode?: ThemeMode; [token: string]: unknown };
  /** Viewer background: any CSS color, or `'transparent'` to show the page behind it. `null` uses the theme. */
  background: string | null;
  /** Selection color (ends, cursor, tinted fill): any CSS color. `null` uses the theme. */
  selection_color: string | null;
  /** `minimal`: no toolbar, info panel or feature list, read-only. Explicit options win. */
  preset: 'full' | 'minimal';
  auto_annotate: boolean;
  /** Settings for `el.annotate()` (`annotate-options` attribute; also accepted as `annotate` in `options`). */
  annotate_options: DetectOptions;
  restriction: RestrictionOptions;
  orf: OrfOptions;
  translations: boolean;
  /** Feature kinds hidden on load, e.g. `['primer', 'tag']`. After load use `set_feature_visibility({ hide })`. */
  hide_features: string[];
  shortcuts: Record<string, string | string[] | false> | false;
  /** CSS class overrides for toolbar icons (defaults use inline SVG masks). */
  icons: Record<string, string>;
  /** Custom placeholder and empty-state copy throughout the viewer. */
  messages: Partial<ViewerMessages>;
  use_file_colors: boolean;
  feature_colors: Record<string, string>;
  bases_per_line: 'auto' | number;
  complement: boolean;
  strand_gap: number;
  /** Thickness of a feature bar in px (8-40, default 18). */
  feature_height: number;
  /** Visitors can select bases and features (drag, click, keys); `select()` still works. */
  selection_enabled: boolean;
  /** Visitors can turn the Circular view (scroll wheel, slider). `false` hides the slider; `set_rotation()` still works. */
  rotation_enabled: boolean;
  /** Visitors can zoom the Linear view (wheel, pinch, buttons, keys). */
  zoom_enabled: boolean;
  /** Linear view: the most zoomed in, in pixels per base (default 10). */
  max_zoom: number;
  /** Linear view: the most zoomed out, in pixels per base; `null` lets the whole sequence fit. */
  min_zoom: number | null;
  /** Linear view: scrolling past either end loops around the plasmid (default false). */
  infinite: boolean;
  /** Circular view: degrees clockwise, normalized to [0, 360) in tenths of a degree. */
  rotation: number;
  color_bases: boolean;
  toolbar: boolean;
  /** Visitors can drop a file on the viewer to open it (default true). `readonly` turns this off too. */
  drop_files: boolean;
  /** Order of toolbar components; items left out are hidden, `null` is the default layout; use `ui` for visibility. */
  toolbar_items: ToolbarItem[] | null;
  panel: boolean;
  feature_list: boolean;
  height: number | string | null;
  /** URL to fetch, or a `data:` URI (plain or `;base64`, text or binary/gzip). */
  src: string | null;
  data: Input | null;
  file_name: string;
  format: 'auto' | Format;
  show_open_button: boolean;
  /** Visitors cannot open or drop files. */
  readonly: boolean;
  /** Offer the Download button. */
  downloads: boolean;
  /** Show or hide single controls; every part is shown unless set to `false`. */
  ui: Partial<UiVisibility>;
  /** Skip auto-annotation above this many bases. Loading and drawing still run; `ready` still fires. */
  large_sequence: number;
  /** Render inside Shadow DOM to isolate styles from the host page (default `true`). */
  shadow: boolean;
  on_ready?: (this: HTMLElement, detail: { record: DnaRecord | null }) => void;
  on_load?: (this: HTMLElement, detail: { record: DnaRecord }) => void;
  on_error?: (this: HTMLElement, detail: { error: Error; context?: string }) => void;
  on_load_error?: (
    this: HTMLElement,
    detail: {
      error: Error;
      source: 'api' | 'open' | 'drop' | 'url' | 'restore';
      url: string | null;
      file_name: string;
      format: string;
    },
  ) => void;
  on_selection_change?: (this: HTMLElement, detail: Omit<Selection, 'sequence'> | null) => void;
  on_view_change?: (this: HTMLElement, detail: { view: ViewName }) => void;
  [callback: `on_${string}`]: ((this: HTMLElement, detail: any) => void) | undefined;
}

export interface UiVisibility {
  /** Hides the whole top bar at once (live, unlike the `toolbar` option). */
  toolbar: boolean;
  record_info: boolean;
  /** `false` hides it; an array limits the views offered. */
  view_switcher: boolean | ViewName[];
  search: boolean;
  download: boolean;
  panel_button: boolean;
  help: boolean;
  settings: boolean;
  feature_list_button: boolean;
  status_bar: boolean;
  zoom: boolean;
  rotation: boolean;
  strands: boolean;
  feature_tips: boolean;
  site_tips: boolean;
  record_tip: boolean;
}

/** Components of the toolbar; `spacer` is a flexible gap. */
export type ToolbarItem =
  | 'record_info'
  | 'view_switcher'
  | 'search'
  | 'download'
  | 'panel_button'
  | 'help'
  | 'settings'
  | 'spacer';

/** Detail of the cancelable events: call `preventDefault()` (or return `false` from `on_<event>`). */
export interface Cancelable {
  preventDefault(): void;
  readonly defaultPrevented: boolean;
}

/**
 * Where something sits. `start` and `end` are 1-based and inclusive (like GenBank, what
 * `select()` takes). A range that crosses the origin of a circular record has `end < start`
 * and `wraps_origin: true`.
 */
export interface Range {
  start: number;
  end: number;
  length: number;
  wraps_origin: boolean;
}
/** What `get_selection()` / `el.selection` return, and the detail of the selection events. */
export interface Selection extends Range {
  sequence: string;
  feature_id: string | null;
}

/** What `get_sequence()` returns: the range, plus its sequences. */
export interface SequenceInfo extends Range {
  dna: string;
  reverse_complement: string;
  protein: string;
}
/** What `el.find()` returns: a range plus strand and how close the copy is (1 = exact). */
export interface ViewerFindHit extends Range {
  strand: Strand;
  identity: number;
  coverage: number;
  protein?: boolean;
}
/**
 * A position for `add_feature` / `update_feature` / feature queries: `start` and `end` are
 * 1-based inclusive. `end` before `start` wraps a circular origin.
 */
export type PositionSpec = { start: number; end: number };
/** Which features are drawn: by source, by kind (`hide`) and one by one (`hide_ids`). */
export interface FeatureVisibility {
  file: boolean;
  auto: boolean;
  hide: string[];
  hide_ids: string[];
}

export interface LayerSpec {
  /** 1-40 letters, digits, `-` or `_`. */
  id: string;
  name?: string;
  /** Lower is drawn nearer the sequence. Default 0. */
  order?: number;
  /** `above` (between the ruler and the sequence) or `below` (under the features). Default `above`. */
  placement?: 'above' | 'below';
  /** Default color of the layer's annotations. */
  color?: string;
  visible?: boolean;
}

/**
 * What `add_annotation` takes. Regions (`region` bar, `bracket`, `label`) use `{ start, end }`
 * (1-based inclusive, `end < start` wraps a circular origin), `{ segments }`, or
 * `{ feature, from?, to? }` for a sub-range of a feature (1-based offsets inside it, along its
 * strand; it follows the feature). A `junction` marks the place between two bases:
 * `{ after }`, `{ between: [a, a + 1] }` or `{ feature, edge }`.
 */
export type NewAnnotation = {
  kind?: 'region' | 'bracket' | 'label' | 'junction';
  id?: string;
  text?: string;
  color?: string;
  /** Longer text, shown as the tooltip. */
  detail?: string;
  /** Junction: which strand it touches. Default `both`. */
  strand?: 'top' | 'bottom' | 'both';
  glyph?: 'line' | 'caret' | 'triangle' | 'diamond' | 'nick' | 'dot';
  start?: number;
  end?: number;
  segments?: PositionSpec[];
  feature?: string;
  from?: number;
  to?: number;
  edge?: 'start' | 'end';
  after?: number;
  between?: [number, number];
};

export interface ViewerAnnotation extends Omit<NewAnnotation, 'feature' | 'from' | 'to' | 'edge'> {
  id: string;
  layer: string;
  kind: 'region' | 'bracket' | 'label' | 'junction';
  anchor?: { feature: string; from?: number; to?: number; edge?: 'start' | 'end' };
}

export interface ViewerLayer {
  id: string;
  name: string;
  order: number;
  visible: boolean;
  placement: 'above' | 'below';
  color?: string;
  items: ViewerAnnotation[];
}

export type TrackType = 'line' | 'area' | 'bar' | 'heatmap';
export type TrackColor = string | ((value: number, norm: number) => string);
export interface TrackIntervalSpec {
  /** 1-based inclusive start. */
  start: number;
  /** 1-based inclusive end (`end < start` wraps a circular origin). */
  end: number;
  value: number;
}
export type TrackValues = ArrayLike<number | null | undefined> | TrackIntervalSpec[];

export interface TrackSpec {
  /** 1-40 letters, digits, `-` or `_`. */
  id: string;
  name?: string;
  /** Default `'line'`. */
  type?: TrackType;
  /** `above` (between the ruler and annotation layers) or `below` (under the features). Default `'above'`. */
  placement?: 'above' | 'below';
  /** Lower is drawn nearer the sequence. Default 0. */
  order?: number;
  visible?: boolean;
  /** Height in px (10..200). Defaults to 44 (`16` for `'heatmap'`). */
  height?: number;
  /** CSS color string, or `(value, norm) => color` callback for `'bar'` / `'heatmap'`. */
  color?: TrackColor;
  /** Track background: any CSS color, `false` / `'none'` / `'transparent'` for no background or border, or `null` for the theme default. */
  background?: string | false | null;
  /** Explicit y-axis minimum (`null` auto-scales from data). */
  min?: number | null;
  /** Explicit y-axis maximum (`null` auto-scales from data). */
  max?: number | null;
  /** Optional horizontal reference line and area/bar origin. */
  baseline?: number | null;
  /** Optional unit suffix shown on axis labels and hover tooltips (e.g. `'%'`, `'x'`). */
  unit?: string;
  /** Dense per-base array / TypedArray (length === record.seq.length) or 1-based `{ start, end, value }` intervals. */
  values: TrackValues;
}

export type TrackPatch = Partial<Omit<TrackSpec, 'id'>>;

export interface ViewerTrack {
  id: string;
  name: string;
  type: TrackType;
  placement: 'above' | 'below';
  order: number;
  visible: boolean;
  height: number;
  color?: string;
  background: string | false | null;
  min: number | null;
  max: number | null;
  baseline: number | null;
  unit?: string;
  kind: 'dense' | 'sparse';
  /** Effective y-axis range in use. */
  range: { min: number; max: number };
}

/** What `add_feature` takes: a position (`start`/`end`, or `segments` of them) and the details. A `find` hit or `f.range` can be spread in. */
export type NewFeature = (PositionSpec | { segments: PositionSpec[] }) & {
  strand?: 1 | -1 | 0;
  /** GenBank key, default `misc_feature`. */
  type?: string;
  name?: string;
  /** A CSS color, or a function / array that colors every base of the feature. */
  color?: string | BaseColors;
  /** A function / array that colors every codon of the feature. */
  codon_color?: CodonColors;
  qualifiers?: Record<string, string>;
  /** Kept as given; must not already be in use. */
  id?: string;
};
/** One sequence of a feature. `name` is `dna`, `reverse_complement` or `protein`. */
export interface FeatureSequence {
  type: 'dna' | 'protein';
  name: 'dna' | 'reverse_complement' | 'protein';
  sequence: string;
  length: number;
}
/** A feature as the viewer hands it out: the core fields plus lazy sequence access (not enumerable, computed on first read). */
export interface FeatureRange extends Range {
  segments: { start: number; end: number }[];
}
/** Facts worked out from a feature's sequence. Keys beyond the first three depend on `kind`. */
export interface FeatureMeta {
  kind: 'primer' | 'protein' | 'dna';
  /** Bases. */
  length: number;
  /** G+C as a fraction, 0..1. */
  gc: number;
  /** Primers: predicted melting temperature in °C (nearest-neighbor), `null` when too short or long. */
  tm?: number | null;
  /** Primers: G or C among the last five bases at the 3' end. */
  gc_clamp?: number;
  /** Primers: 1-based base of the 3' end. */
  three_prime?: number;
  /** Coding features: residues, molecular weight (Da), isoelectric point, extinction coefficient, GRAVY. */
  aa_length?: number;
  weight?: number;
  p_i?: number;
  extinction?: { reduced: number; oxidized: number };
  gravy?: number;
}
/** What `update_feature` takes; every field is optional. */
export type FeaturePatch = {
  /** New position: `start` and `end` are 1-based inclusive. One end keeps the other. */
  start?: number;
  end?: number;
  name?: string;
  type?: string;
  /** A CSS color, `null` to remove it, or a function / array that colors every base. */
  color?: string | null | BaseColors;
  /** A function / array that colors every codon; `null` clears it. */
  codon_color?: CodonColors | null;
  strand?: 1 | -1 | 0;
  /** Replaces the qualifiers. */
  qualifiers?: Record<string, string>;
  segments?: PositionSpec[];
};
/** What `get_features(query)` takes: every key is optional and all must match. A string matches whole, ignoring case; a RegExp is tested; a list means any of. */
export interface FeatureQuery {
  id?: string | string[];
  type?: string | RegExp | (string | RegExp)[];
  name?: string | RegExp | (string | RegExp)[];
  category?: string | RegExp | (string | RegExp)[];
  strand?: 1 | -1 | 0 | (1 | -1 | 0)[];
  source?: 'file' | 'auto' | ('file' | 'auto')[];
  /** Found in the name, the type or any qualifier value. */
  text?: string | RegExp;
  /** Touches this position (`{ start, end }`, 1-based inclusive). */
  overlaps?: PositionSpec;
  /** Lies entirely inside this position. */
  within?: PositionSpec;
  /** Drawn (`true`) or hidden (`false`). Omit for both. */
  visible?: boolean;
}
/** What a color function is told about a base: `start` is the 1-based position in the record. */
export interface BaseColorInfo {
  start: number;
  base: string;
  strand: Strand;
  feature: Feature;
}
/** What a codon color function is told about a codon: its letters, amino acid and 1-based extent. */
export interface CodonColorInfo {
  codon: string;
  aa: string;
  start: number;
  end: number;
  strand: Strand;
  feature: Feature;
}
/** A CSS color, or `null` / `undefined` to leave that residue in its normal color. */
export type ResidueColor = string | null | undefined;
/**
 * Colors by position along a feature, counted in its reading direction (a reverse-strand feature
 * starts at its far end): a function of the index, a generator function (called once with the
 * feature and the number of residues, yielding one color per residue), or any list of colors.
 */
export type ResidueColors<Info> =
  | ((index: number, info: Info) => ResidueColor)
  | ((context: { feature: Feature; count: number }) => Iterable<ResidueColor>)
  | Iterable<ResidueColor>;
export type BaseColors = ResidueColors<BaseColorInfo>;
export type CodonColors = ResidueColors<CodonColorInfo>;

/**
 * A feature as the viewer hands it out. `start`, `end` and `segments` are the stored
 * 0-based half-open indexes (the same as `get_record()`). The public position is `range`.
 */
export type ViewerFeature = Omit<Feature, 'color'> & {
  /** One CSS color. Assign a function or array to color every base instead (it is not read back). */
  color?: string | BaseColors | null;
  /** Assign a function or array to color every codon (it is not read back); `null` clears it. */
  codon_color?: CodonColors | null;
  /** Is it drawn? Assign `false` to hide just this feature, `true` to show it again. */
  visible: boolean;
  /** Predicted facts from the sequence (Tm and GC clamp for primers, weight and pI for proteins). Computed on first read. */
  readonly meta: FeatureMeta;
  /** Length in bases. The 1-based position is `range`. */
  readonly length: number;
  /** Where it sits: 1-based inclusive `start` / `end`. Computed on first read. */
  readonly range: FeatureRange;
  /** Its DNA, read on its own strand. */
  readonly sequence: string;
  /** DNA and reverse complement for every feature, plus protein for coding ones. Also `.dna`, `.reverse_complement`, `.protein`. */
  readonly sequences: FeatureSequence[] & {
    dna: string;
    reverse_complement: string;
    protein?: string;
  };
};
/**
 * A restriction site as the viewer hands it out. `start` and `end` are 1-based inclusive
 * (they replace the core site's 0-based `start`). `cut` stays 0-based.
 */
export type ViewerSite = Omit<RestrictionSite, 'start'> & {
  /** 1-based inclusive start of the recognition site. */
  start: number;
  /** 1-based inclusive end of the recognition site (wraps circular origin when `wraps_origin` is true). */
  end: number;
  wraps_origin: boolean;
  /** 1-based base immediately before the top-strand cut (matches `add_annotation({ kind: 'junction', after })`). */
  cut_after?: number;
};

/** Payloads of the events fired on the element (and as bubbling `fivethree:<name>`). */
export interface FivethreeEventMap {
  /** Once, when the viewer is built and the file from `src` / `data` (if any) is shown or failed. `record` is `null` when nothing was opened. */
  ready: CustomEvent<{ record: DnaRecord | null }>;
  load: CustomEvent<{ record: DnaRecord }>;
  /** Any error: every `load.error`, plus other failures (see `context`). */
  error: CustomEvent<{ error: Error; context?: string }>;
  'view.change': CustomEvent<{ view: ViewName }>;
  'selection.change': CustomEvent<Omit<Selection, 'sequence'> | null>;
  'selection.end': CustomEvent<Selection | null>;
  'feature.select': CustomEvent<{ feature: ViewerFeature; selection: Selection }>;
  'caret.change': CustomEvent<{ position: number; base: number } | null>;
  'feature.hover': CustomEvent<{ feature: ViewerFeature | null; event: Event }>;
  'site.hover': CustomEvent<{ site: ViewerSite | null; event: Event }>;
  'feature.click': CustomEvent<{ feature: ViewerFeature; event: Event }>;
  'feature.dblclick': CustomEvent<{ feature: ViewerFeature; event: Event }>;
  'zoom.change': CustomEvent<{ zoom: number | null }>;
  /** Circular rotation in degrees, normalized to [0, 360) in tenths. */
  'rotation.change': CustomEvent<{ rotation: number }>;
  'record.change': CustomEvent<{ index: number; record: DnaRecord }>;
  'annotate.done': CustomEvent<{ features: ViewerFeature[] }>;
  'feature.add': CustomEvent<{ features: ViewerFeature[] }>;
  'feature.remove': CustomEvent<{ feature: ViewerFeature }>;
  'feature.change': CustomEvent<{ feature: ViewerFeature; changes: string[] }>;
  'layer.change': CustomEvent<{
    layer: ViewerLayer;
    change: 'add' | 'update' | 'remove';
    annotations?: ViewerAnnotation[];
  }>;
  'annotation.click': CustomEvent<{ annotation: ViewerAnnotation; event: Event | null }>;
  'track.change': CustomEvent<{ track: ViewerTrack; change: 'add' | 'update' | 'remove' }>;
  'restriction.change': CustomEvent<
    Required<Omit<RestrictionOptions, 'filter' | 'enzymes' | 'custom'>> & {
      filter: NonNullable<RestrictionOptions['filter']> | 'custom';
      enzymes: string[];
      custom: CustomEnzyme[];
    }
  >;
  'orf.change': CustomEvent<Required<OrfOptions>>;
  'feature.visibility': CustomEvent<FeatureVisibility>;
  /** Per-residue colors (a function or array in `color` / `codon_color`) were set or cleared. */
  'feature.color': CustomEvent<{ feature: ViewerFeature; color: boolean; codon_color: boolean }>;
  'copy.done': CustomEvent<{ kind: string; text: string; length: number; feature_id?: string }>;
  'download.done': CustomEvent<{ kind: string; file_name: string }>;
  /** Any display setting or control visibility changed; `changed` holds only what differs. */
  'settings.change': CustomEvent<{
    changed: Record<string, unknown>;
    settings: {
      view: ViewName;
      theme: ThemeMode;
      color_bases: boolean;
      use_file_colors: boolean;
      feature_colors: Record<string, string>;
      translations: boolean;
      complement: boolean;
      strand_gap: number;
      rotation: number;
      panel: boolean;
      feature_list: boolean;
      ui: UiVisibility;
    };
  }>;
  /** Something is about to be opened (cancelable). `source`: `'api' | 'open' | 'drop' | 'url'`. Remount restore uses `'restore'` and skips this event. */
  'load.before': CustomEvent<
    {
      source: 'api' | 'open' | 'drop' | 'url';
      input: unknown;
      file: Blob | null;
      url: string | null;
      file_name: string;
      format: string;
    } & Cancelable
  >;
  /** A file was dropped on the viewer (cancelable; the browser's own handling is always blocked). */
  'file.drop': CustomEvent<{ file: File; files: File[]; event: DragEvent } & Cancelable>;
  /** A file could not be loaded. `error` fires right after with the same error. */
  'load.error': CustomEvent<{
    error: Error;
    source: 'api' | 'open' | 'drop' | 'url' | 'restore';
    url: string | null;
    file_name: string;
    format: string;
  }>;
}

/**
 * Instance type: every `ViewerOptions` key is also `el.<option>` (`data` is a property only, not a
 * reflected attribute). Methods use `set_x(...)` / `get_x()` pairs where noted in the README.
 */
export interface FivethreeView extends ViewerOptions {
  /** Merged options from attributes and properties (a copy of what the viewer uses when connected). */
  options: Partial<ViewerOptions>;
  /** File contents to open; not reflected as an attribute (use `src` or `load()`). */
  data: Input | null;
  /** The parsed record. `.features` is the file's raw list (no auto, no `visible`). */
  readonly record: DnaRecord | null;
  /** Features on the sequence (file and auto), whether drawn or not. Same as `get_features()`. */
  readonly features: ViewerFeature[];
  /** Restriction sites currently drawn. Same as `get_sites()`. */
  readonly sites: ViewerSite[];
  /** Computed open reading frames. Same as `get_orfs()`. */
  readonly orfs: ViewerFeature[];
  /** Annotation layers currently on the viewer. Same as `get_layers()`. */
  readonly layers: ViewerLayer[];
  /** Numeric data tracks currently on the viewer. Same as `get_tracks()`. */
  readonly tracks: ViewerTrack[];
  /** Current Linear view zoom in px/base (`null` when fitted). Same as `get_zoom()` / `set_zoom()`. */
  zoom: number | null;
  /** 1-based inclusive `start` / `end`. */
  readonly selection: Selection | null;

  load(input: Input, options?: { format?: 'auto' | Format; file_name?: string }): Promise<void>;
  /** Fetch and load a URL, or decode a `data:` URI (plain or `;base64`). */
  load_url(url: string): Promise<void>;
  get_options(): ViewerOptions;
  /** The parsed record. `.features` is the file's raw list (no auto, no `visible`). */
  get_record(): DnaRecord | null;
  /** Restriction sites currently drawn (computed; not on the sequence). `get_restriction()` is the settings. */
  get_sites(): ViewerSite[];
  /** DNA, reverse complement and protein for a 1-based inclusive range; no arguments = the selection, else the whole record. */
  get_sequence(start?: number, end?: number): SequenceInfo | null;
  /**
   * Copies of a sequence on the current record. Exact unless `min_identity` / `min_coverage` /
   * `mode: 'homology'`. Does not annotate; `add_feature({ ...hit, name })` puts a hit on the sequence. The toolbar
   * Find box also matches feature and enzyme names; this only searches the sequence.
   * Empty when nothing is loaded.
   */
  find(query: string, options?: Omit<FindOptions, 'circular'>): ViewerFindHit[];

  // Selection
  /** 1-based inclusive; `end < start` wraps the origin. Throws on invalid input. */
  select(start: number, end: number): void;
  /** Select a feature by id (drawn or not). `false` for an unknown id. */
  select_feature(id: string): boolean;
  clear_selection(): void;
  get_selection(): Selection | null;

  // Features
  /** A feature on the sequence (or a computed ORF) by id, whether drawn or not. */
  get_feature(id: string): ViewerFeature | null;
  /**
   * Features on the sequence (file and auto), whether drawn or not. Each has `visible`.
   * `{ visible: true }` is what is drawn. Open reading frames are `get_orfs()`.
   */
  get_features(query?: FeatureQuery): ViewerFeature[];
  get_features_by_type(type: string | RegExp | (string | RegExp)[]): ViewerFeature[];
  get_features_by_name(name: string | RegExp | (string | RegExp)[]): ViewerFeature[];
  get_features_by_category(category: string | RegExp | (string | RegExp)[]): ViewerFeature[];
  /** Add a feature to the sequence (lists, downloads, and draws unless hidden). On a circular record `end < start` wraps the origin. A `find` hit or `f.range` may be spread in. Idempotent for exact duplicates when `id` (and per-residue color sources) are omitted. */
  add_feature(spec: NewFeature): ViewerFeature;
  add_features(specs: NewFeature[]): ViewerFeature[];
  /** Change a feature on the sequence (drawn or not); returns it, or `null` for an unknown id. */
  update_feature(id: string, patch: FeaturePatch): ViewerFeature | null;
  /** Remove a feature by id; `true` when one was removed. */
  remove_feature(id: string): boolean;
  /** Add a layer of annotations (not features: not in the file, list or downloads). The same id updates its settings. */
  add_layer(spec: LayerSpec): ViewerLayer;
  /** Remove a layer and its annotations; `true` when there was one. */
  remove_layer(id: string): boolean;
  set_layer_visibility(id: string, visible: boolean): boolean;
  /** Every layer in drawing order, with its annotations in 1-based terms. */
  get_layers(): ViewerLayer[];
  /** Add a mark to a layer (created if needed). 1-based like `add_feature`. Idempotent for exact duplicates within the layer when `id` is omitted. */
  add_annotation(layer_id: string, spec: NewAnnotation): ViewerAnnotation;
  add_annotations(layer_id: string, specs: NewAnnotation[]): ViewerAnnotation[];
  /** Change an annotation (text, color, detail, glyph, strand, or a new position); `null` for an unknown id. */
  update_annotation(id: string, patch: Partial<NewAnnotation>): ViewerAnnotation | null;
  remove_annotation(id: string): boolean;
  /** Add (or replace by id) a numeric data track drawn over/under the sequence. */
  add_track(spec: TrackSpec): ViewerTrack;
  /** Update a data track's settings and/or values; `null` for an unknown id. */
  update_track(id: string, patch: TrackPatch): ViewerTrack | null;
  /** Remove a data track; `true` when one was removed. */
  remove_track(id: string): boolean;
  set_track_visibility(id: string, visible: boolean): boolean;
  /** Every data track in drawing order. */
  get_tracks(): ViewerTrack[];
  set_feature_visibility(options: Partial<FeatureVisibility>): void;
  get_feature_visibility(): FeatureVisibility;
  /** Run auto-annotation again. Options (such as `{ extra }`) replace `annotate_options` first. Settings live on `el.annotate_options` (also accepted as `annotate` in `el.options`), not on this method. */
  annotate(options?: DetectOptions): Promise<void>;

  // Display
  set_view(view: ViewName): void;
  get_view(): ViewName;
  set_theme(theme: ThemeMode | { mode?: ThemeMode; [token: string]: unknown }): void;
  get_theme(): ThemeMode;
  /** Set the viewer background (CSS color or `'transparent'`); `null` goes back to the theme. */
  set_background(background: string | null): void;
  get_background(): string | null;
  /** Set the selection color (ends, cursor, tinted fill) as any CSS color; `null` goes back to the theme. */
  set_selection_color(color: string | null): void;
  get_selection_color(): string | null;
  /** Show or hide single controls at runtime; parts left out keep their value. */
  set_ui(patch: Partial<UiVisibility>): void;
  get_ui(): UiVisibility;
  /** Arrange the toolbar live; see the `toolbar_items` option. */
  set_toolbar_items(items: ViewerOptions['toolbar_items']): void;
  get_toolbar_items(): ViewerOptions['toolbar_items'];
  /** Thickness of feature bars in px (8-40), applied live: no reload, no re-annotation. */
  set_feature_height(height: number): void;
  get_feature_height(): number;
  /** Linear view zoom in pixels per base (`null` fits the sequence); works while zooming is disabled. */
  set_zoom(pixels_per_base: number | null): void;
  /** Pixels per base, or `null` when the sequence is fitted. */
  get_zoom(): number | null;
  set_selection_enabled(enabled: boolean): void;
  get_selection_enabled(): boolean;
  set_rotation_enabled(enabled: boolean): void;
  get_rotation_enabled(): boolean;
  set_zoom_enabled(enabled: boolean): void;
  get_zoom_enabled(): boolean;
  /** The most zoomed out, in pixels per base; `null` lets the whole sequence fit. */
  set_min_zoom(min: number | null): void;
  get_min_zoom(): number | null;
  /** The most zoomed in, in pixels per base; `null` restores the default. */
  set_max_zoom(max: number | null): void;
  get_max_zoom(): number;
  /** Linear view: loop endlessly past either end of the sequence. */
  set_infinite(enabled: boolean): void;
  get_infinite(): boolean;
  /** Circular view: degrees clockwise, normalized to [0, 360) in tenths of a degree. */
  set_rotation(degrees: number): void;
  get_rotation(): number;
  set_translations(show: boolean): void;
  get_translations(): boolean;
  set_restriction(options: RestrictionOptions): void;
  /** `filter` reads `'custom'` while an `enzymes` list is in effect. `custom` is the extra enzymes. */
  get_restriction(): Required<Omit<RestrictionOptions, 'filter' | 'enzymes'>> & {
    filter: NonNullable<RestrictionOptions['filter']> | 'custom';
    enzymes: string[];
  };
  /** Extra enzyme on top of the built-ins. `{ name, site }`; `^` in `site` marks the cut. Same name replaces that extra. */
  add_enzyme(spec: CustomEnzyme): Enzyme;
  add_enzymes(specs: CustomEnzyme[]): Enzyme[];
  /** Drop an extra enzyme; a built-in of that name comes back. `true` when one was removed. */
  remove_enzyme(name: string): boolean;
  set_orf(options: Partial<OrfOptions>): void;
  /** ORF display settings; the frames themselves are `get_orfs()`. */
  get_orf(): Required<OrfOptions>;
  /** Computed open reading frames (not on the sequence until added). Each has `visible`. */
  get_orfs(): ViewerFeature[];
  /** Sequence view: the complementary strand. */
  set_complement(show: boolean): void;
  get_complement(): boolean;
  /** Sequence view: the space between the strands in px (0-60). */
  set_strand_gap(gap: number): void;
  get_strand_gap(): number;

  // Behavior
  /** Override or disable shortcuts live; `false` disables all, `{}` restores the defaults. */
  set_shortcuts(overrides: Record<string, string | string[] | false> | false): void;
  /** The keymap in effect (action -> combo or combos); disabled actions are absent. */
  get_shortcuts(): Record<string, string | string[]>;
  /** Override placeholder and empty-state messages live; `{}` restores defaults, and `null`/`undefined` resets individual keys. */
  set_messages(overrides: Partial<{ [K in keyof ViewerMessages]: string | null }>): void;
  /** Resolved placeholder and empty-state messages currently in effect. */
  get_messages(): ViewerMessages;
  /** Turn `readonly` on or off, live. */
  set_readonly(readonly: boolean): void;
  get_readonly(): boolean;
  /** Allow or refuse dropped files, live. */
  set_drop_files(allow: boolean): void;
  get_drop_files(): boolean;

  // Other
  copy(kind: 'dna' | 'reverse_complement' | 'protein' | 'fasta'): void;
  focus(): void;
  destroy(): void;

  addEventListener<K extends keyof FivethreeEventMap>(
    type: K,
    listener: (this: FivethreeView, ev: FivethreeEventMap[K]) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
}

export class FivethreeView extends HTMLElement {
  options: Partial<ViewerOptions>;
  data: Input | null;
  readonly record: DnaRecord | null;
  readonly features: ViewerFeature[];
  readonly sites: ViewerSite[];
  readonly selection: Selection | null;
}

declare global {
  interface HTMLElementTagNameMap {
    'fivethree-view': FivethreeView;
  }
}

export function define(tag?: string): void;
