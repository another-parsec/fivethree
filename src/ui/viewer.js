/**
 * The viewer: owns the state, composes the toolbar, views and panels, and wires events.
 * One instance is created per element by `<fivethree-view>`.
 * @module ui/viewer
 */
import { $ } from './mini.js';
import { dedupe_features, feature_content_key, without_duplicates } from '../core/dedupe.js';
import { parse } from '../core/parsers/index.js';
import { find_feature, sequence_features, visible_features } from '../core/featureFilter.js';
import {
  annotation_content_key,
  annotation_detail,
  create_annotation,
  create_layer,
  layer_detail,
} from '../core/layers.js';
import { create_track, track_detail, update_track_data } from '../core/tracks.js';
import { attach_sequences } from '../core/featureSequences.js';
import { feature_by_id, index_features } from '../core/featureIndex.js';
import { find_orfs } from '../core/orf.js';
import { find_protease_cuts } from '../core/protease.js';
import { infer_category } from '../core/category.js';
import { FEATURE_ID, create_feature } from '../core/model.js';
import { pieces_from } from '../core/positions.js';
import {
  check_color_source,
  compile_residue_colors,
  is_color_source,
  merge_residue_colors,
} from '../core/residueColors.js';
import {
  ENZYMES,
  MAX_SITE_SCOPE,
  SCOPED_SITE_SEQUENCE,
  as_custom_enzyme,
  extra_enzymes,
  find_sites,
  make_enzyme,
  select_sites,
} from '../core/restriction.js';
import { create_copy_actions } from './controller/copyActions.js';
import { create_search_actions } from './controller/searchActions.js';
import { derive_codons } from './controller/derive.js';
import { create_selection_actions } from './controller/selectionActions.js';
import { CircularView } from './circularView.js';
import { normalize_extra } from '../core/extraLibrary.js';
import { DetectClient } from './detectClient.js';
import { el, escape_html } from './dom.js';
import { bind_enzyme_focus } from './enzymeFocus.js';
import { bind_feature_context_menu } from './featureContextMenu.js';
import { bind_feature_tip } from './featureTip.js';
import { bind_record_tip } from './recordTip.js';
import { bind_site_tip } from './siteTip.js';
import { bind_tooltips } from './tooltip.js';
import { format_bp, format_range } from './format.js';
import { create_icons } from './icons.js';
import { LinearView, ZOOM_STEP, zoom_limits } from './linearView.js';
import {
  DEFAULT_MESSAGES,
  DEFAULT_OPTIONS,
  UI_PARTS,
  VIEWS,
  clamp_strand_gap,
  clamp_feature_height,
  merge_options,
  normalize_rotation,
  normalize_toolbar_items,
  resolve_ui,
} from './options.js';
import { create_overlays } from './overlays.js';
import { create_download_fab } from './downloadFab.js';
import { create_feature_list_fab, create_feature_list_panel } from './featureListPanel.js';
import { create_panel } from './panel.js';
import { create_search_bar } from './searchBar.js';
import { SequenceView } from './sequenceView.js';
import { action_for, build_keymap, refresh_hints } from './shortcuts.js';
import { Store } from './store.js';
import { Toast } from './toast.js';
import { CodonIndex } from '../core/codonIndex.js';
import { create_toolbar } from './toolbar.js';
import { apply_background, apply_selection_color, apply_theme } from './theme.js';
import { bind_events as bind_public_events, callback_keys, dom_event_name } from './events.js';

/** @type {Record<'linear'|'sequence'|'circular', new (deps: import('./viewContract.js').ViewDeps) => import('./viewContract.js').DnaView>} */
const VIEW_CLASSES = {
  linear: LinearView,
  sequence: SequenceView,
  circular: CircularView,
};
const JUMP_BASES = 10;
const COMPACT_WIDTH = 720;
// Below this `.f3-views` width the bottom-right navigator would collide with the Download button
// (or overhang the left panel), so it flips into a vertical column along the right edge.
const NAV_VERTICAL_WIDTH = 360;
const NAV_SHORT_HEIGHT = 320;

/** Parse `;base64` and optional `;name=` / `;filename=` parameters from a `data:` URI header. */
function parse_data_meta(header) {
  let base64 = false;
  let file_name = '';
  for (const raw of header.split(';').slice(1)) {
    const part = raw.trim();
    if (!part) continue;
    if (/^base64$/i.test(part)) {
      base64 = true;
      continue;
    }
    const match = /^(?:file)?name=(.+)$/i.exec(part);
    if (match) {
      const value = match[1].trim().replace(/^"(.*)"$/, '$1');
      try {
        file_name = decodeURIComponent(value);
      } catch {
        file_name = value;
      }
    }
  }
  return { base64, file_name };
}

/** Decode a `data:` URI into `{ input, file_name }` (Uint8Array for base64, string otherwise). */
function decode_data_url(url) {
  const comma = url.indexOf(',');
  if (comma === -1) throw new Error('Invalid data URL: missing comma separator');
  const { base64, file_name } = parse_data_meta(url.slice(5, comma));
  const payload = url.slice(comma + 1);
  if (base64) {
    let binary;
    try {
      binary = atob(payload.replace(/\s+/g, ''));
    } catch {
      throw new Error('Invalid data URL: malformed base64 data');
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { input: bytes, file_name };
  }
  let text;
  try {
    text = decodeURIComponent(payload);
  } catch {
    throw new Error('Invalid data URL: malformed percent-encoding');
  }
  return { input: text, file_name };
}

export class Viewer {
  /**
   * @param {import('./mini.js').Dom} $element  host element
   * @param {Partial<import('./options.js').ViewerOptions>} [options]
   */
  constructor($element, options = {}) {
    this.$element = $element;
    this.options = merge_options(options);
    this.icon = create_icons(this.options.icons);
    this.messages = { ...DEFAULT_MESSAGES, ...this.options.messages };
    this.msg = (key, fallback) => {
      const value = this.messages[key];
      return value !== undefined && value !== null
        ? value
        : (fallback ?? DEFAULT_MESSAGES[key] ?? '');
    };
    this.keymap = build_keymap(this.options.shortcuts);
    /** Lets `feature.name = ...` on a handed-out feature reach `update_feature`. */
    this.feature_hooks = {
      edit: (id, patch) => this.update_feature(id, patch),
      visible: (id) => this.store.state.features.some((f) => f.id === id),
      show: (id, show) => {
        const hidden = new Set(this.store.state.hidden_ids);
        if (show) hidden.delete(id);
        else hidden.add(id);
        this.set_feature_visibility({ hide_ids: [...hidden] });
      },
    };
    /** Per-residue color sources by feature id: `{ color, codon_color }` (functions or arrays). */
    this.residue_specs = new Map();
    this.residue_cache = new Map();
    this.detector = new DetectClient();
    this.load_token = 0;
    this.orfs_for = null; // { record, min_length } the stored ORFs were found for
    this.syncing_sites = false;
    this.current_view = null;
    this.cleanups = [];
    try {
      if (this.options.annotate_options?.extra)
        normalize_extra(this.options.annotate_options.extra);
    } catch (error) {
      console.warn(`fivethree: annotate_options.extra ignored: ${error.message}`);
      this.options.annotate_options = { ...this.options.annotate_options, extra: undefined };
    }
    /** Built-in enzymes plus the extra `{ name, site }` ones in `restriction.custom`. */
    let enzymes = ENZYMES;
    let custom_enzymes = [];
    try {
      const extra = extra_enzymes(this.options.restriction.custom ?? [], 'restriction.custom');
      enzymes = extra.enzymes;
      custom_enzymes = extra.specs;
      this.options.restriction = { ...this.options.restriction, custom: custom_enzymes };
    } catch (error) {
      console.warn(`fivethree: restriction.custom ignored: ${error.message}`);
      this.options.restriction = { ...this.options.restriction, custom: [] };
    }
    this.store = new Store({
      enzymes,
      custom_enzymes,
      status: 'empty',
      error: null,
      warnings: [],
      warnings_dismissed: false,
      records: [],
      record_index: 0,
      record: null,
      file_features: [],
      auto_features: [],
      orf_features: [],
      features: [],
      layers: [], // annotation layers, see core/layers.js
      tracks: [], // numeric data tracks, see core/tracks.js
      residue_colors: null, // { bases, codons } lookup tables, see core/residueColors.js
      protease_cuts: new Map(), // feature id -> where its protease cuts, see core/protease.js
      auto_count: 0,
      detecting: false,
      all_sites: null,
      sites: [],
      site_scope: null,
      show_sites: this.options.restriction.show,
      site_filter: this.options.restriction.enzymes ? 'custom' : this.options.restriction.filter,
      site_enzymes: new Set(this.options.restriction.enzymes ?? []),
      hidden_enzymes: new Set(),
      sites_in_selection: this.options.restriction.within_selection,
      show_file: true,
      show_auto: true,
      show_orfs: this.options.orf.show,
      orf_min_length: this.options.orf.min_length,
      orf_require_start: this.options.orf.require_start,
      orf_strands: this.options.orf.strands,
      orf_skip_contained: this.options.orf.skip_contained,
      show_translations: this.options.translations,
      show_complement: this.options.complement !== false,
      strand_gap: clamp_strand_gap(this.options.strand_gap),
      rotation: normalize_rotation(this.options.rotation),
      hidden_kinds: new Set(this.options.hide_features),
      hidden_ids: new Set(),
      settings: this.snapshot_settings(),
      view: VIEWS.includes(this.options.view) ? this.options.view : 'circular',
      zoom: null,
      selection: null,
      anchor: null,
      caret: null,
      read_strand: null,
      read_frame: null,
      info: null,
      codons: new CodonIndex(null),
      query: '',
      hits: [],
      hit_index: -1,
      search_open: false,
      search_mode: 'dna',
      search_name: null,
      match_ids: null,
      list_filter: '',
      list_count: 0,
      list_filter_clear: 0,
      panel_open: this.options.panel,
      feature_list_open: this.options.feature_list !== false,
      help_open: false,
      loading_message: '',
      show_open_button: this.options.show_open_button && !this.options.readonly,
      readonly: this.options.readonly,
      drop_files: this.options.drop_files !== false && !this.options.readonly,
      downloads: this.options.downloads,
      ui: resolve_ui(this.options.ui),
      width: 0,
      height: 0,
    });
    this.build();
    this.bind_events();
    this.store.subscribe((state, changed) => this.on_change(state, changed));
    this.cleanups.push(bind_public_events(this));
    this.set_view(this.store.state.view);
    this.update(this.store.state, new Set(['status']));
    this.observe_size();
    this.open_initial_source();
  }

  // ---- construction ------------------------------------------------------------------------

  build() {
    this.$root = el('div', 'f3', {
      tabindex: 0,
      role: 'application',
      'aria-label': 'DNA sequence viewer',
    });
    if (this.options.height !== null) this.$root.css('height', this.options.height);
    apply_theme(this.$root, this.options.theme);
    apply_background(this.$root, this.options.background);
    apply_selection_color(this.$root, this.options.selection_color);
    this.$root.toggleClass('f3-plain-bases', this.options.color_bases === false);
    this.$main = el('div', 'f3-main');
    this.$stage = el('div', 'f3-stage').appendTo(this.$main);
    this.$views = el('div', 'f3-views').appendTo(this.$stage);
    this.$banner = el('div', 'f3-banner', {
      role: 'status',
    }).hide();
    this.$status = el('div', 'f3-statusbar f3-ui-status-bar');
    this.$root.append(this.$banner, this.$main, this.$status);
    this.$element.empty().append(this.$root);
    const in_shadow =
      typeof ShadowRoot !== 'undefined' && this.$root[0].getRootNode?.() instanceof ShadowRoot;
    this.$root.toggleClass('f3-light', !in_shadow);
    this.toast = new Toast(this.$stage);
    this.actions = this.create_actions();
    const common = {
      $root: this.$root,
      icon: this.icon,
      msg: this.msg,
      keymap: this.keymap,
      actions: this.actions,
      store: this.store,
    };
    this.toolbar = this.options.toolbar
      ? create_toolbar({
          ...common,
          feature_colors: this.options.feature_colors,
          items: this.options.toolbar_items,
        })
      : null;
    this.search_bar = create_search_bar({
      ...common,
      $host: this.$stage,
    });
    this.panel = create_panel({
      $parent: this.$main,
      icon: this.icon,
      msg: this.msg,
      actions: this.actions,
      feature_colors: this.options.feature_colors,
    });
    this.attach_panel_resize(this.panel.$el, 'right');
    if (this.options.feature_list !== false) {
      this.feature_list = create_feature_list_panel({
        $parent: this.$main,
        icon: this.icon,
        msg: this.msg,
        actions: this.actions,
        feature_colors: this.options.feature_colors,
      });
      this.attach_panel_resize(this.feature_list.$el, 'left');
      this.feature_list_fab = create_feature_list_fab({
        $host: this.$views,
        icon: this.icon,
        keymap: this.keymap,
        actions: this.actions,
      });
    }
    this.download_fab = create_download_fab({
      $host: this.$views,
      $root: this.$root,
      icon: this.icon,
      actions: this.actions,
      store: this.store,
    });
    this.overlays = create_overlays({
      ...common,
      $stage: this.$stage,
    });
    this.$banner.on('click', '[data-dismiss]', () =>
      this.store.set({
        warnings_dismissed: true,
      }),
    );
  }

  /** Add a subtle drag handle to resize a side panel horizontally (220px–440px). */
  attach_panel_resize($panel, side) {
    const $handle = el('div', `f3-resize-handle f3-resize-handle-${side}`, {
      'aria-hidden': 'true',
      title: 'Drag to resize · Double-click to reset',
    }).appendTo($panel);
    $handle.on('dblclick', () => $panel.css('width', ''));
    $handle.on('pointerdown', (e) => {
      if (e.button !== 0 || this.$root.hasClass('f3-compact')) return;
      e.preventDefault();
      const start_x = e.clientX;
      const start_w = $panel[0].getBoundingClientRect().width;
      const dir = side === 'left' ? 1 : -1;
      this.$root.addClass('f3-resizing');
      $handle.addClass('f3-resizing');
      const on_move = (ev) => {
        const next = Math.max(
          220,
          Math.min(440, Math.round(start_w + (ev.clientX - start_x) * dir)),
        );
        $panel.css('width', `${next}px`);
      };
      const on_up = () => {
        this.$root.removeClass('f3-resizing');
        $handle.removeClass('f3-resizing');
        window.removeEventListener('pointermove', on_move);
        window.removeEventListener('pointerup', on_up);
        window.removeEventListener('pointercancel', on_up);
      };
      window.addEventListener('pointermove', on_move);
      window.addEventListener('pointerup', on_up);
      window.addEventListener('pointercancel', on_up);
    });
  }

  create_actions() {
    const selection = create_selection_actions(this);
    const search = create_search_actions(this, selection);
    const copy = create_copy_actions(this);
    this.copy_actions = copy;
    return {
      ...selection,
      ...search,
      copy: copy.copy,
      copy_feature: copy.copy_feature,
      download: copy.download,
      set_view: (view) => this.set_view(view),
      set_ui: (patch) => this.set_ui(patch),
      change_settings: (patch) => this.change_settings(patch),
      set_record: (index) => this.use_record(index),
      load_file: (file) =>
        this.load(file, {
          file_name: file.name,
          source: 'open',
        }),
      set_zoom: (zoom) => this.set_zoom(zoom),
      zoom_by: (factor) => this.current_view?.zoom_at?.(factor),
      /** Zoom to an absolute pixels-per-base value, keeping the view centered. */
      zoom_to: (zoom) => {
        const view = this.current_view;
        if (view?.zoom_at) view.zoom_at(zoom / view.zoom());
      },
      frame_feature: (id) => {
        const feature =
          feature_by_id(this.store.state.features, id) ?? find_feature(this.store.state, id);
        if (!feature) return;
        if (this.store.state.selection?.feature_id !== id) selection.select_feature(id);
        if (
          this.store.state.view === 'circular' &&
          (feature.source === 'orf' || !feature_by_id(this.store.state.features, id))
        ) {
          this.set_view('linear');
        }
        this.current_view?.frame_feature?.(id);
      },
      /** Select a feature and zoom the linear view to it, switching to that view if needed. */
      focus_feature: (id) => {
        const feature =
          feature_by_id(this.store.state.features, id) ?? find_feature(this.store.state, id);
        if (!feature) return;
        selection.select_feature(id);
        if (this.store.state.view !== 'linear') this.set_view('linear');
        this.current_view?.frame_feature?.(id);
      },
      zoom_selection: () => {
        const { selection, record } = this.store.state;
        if (!selection) return this.toast.show('Select a region to zoom to', 'warn');
        const wraps_origin = selection.end <= selection.start;
        if (wraps_origin)
          return this.toast.show('Cannot zoom to a selection that crosses the origin', 'warn');
        if (this.store.state.view !== 'linear') this.set_view('linear');
        this.current_view.zoom_to_range(
          selection.start,
          Math.min(selection.end, record.seq.length),
        );
      },
      zoom_fit: () => this.zoom_fit(),
      on_viewport_change: () => this.sync_scoped_sites(),
      set_restriction: (options, flags) => this.set_restriction(options, flags),
      toggle_sites: () =>
        this.set_restriction({
          show: !this.store.state.show_sites,
        }),
      set_feature_visibility: (options) => this.set_feature_visibility(options),
      set_infinite: (enabled) => this.set_infinite(enabled),
      set_orf: (options) => this.set_orf(options),
      set_translations: (show) => this.set_translations(show),
      set_complement: (show) => this.set_complement(show),
      set_strand_gap: (gap) => this.set_strand_gap(gap),
      set_rotation: (degrees) => this.set_rotation(degrees),
      rotate_by: (degrees) => this.set_rotation(this.store.state.rotation + degrees),
      toggle_auto_features: () =>
        this.set_feature_visibility({
          auto: !this.store.state.show_auto,
        }),
      toggle_auto: () => this.actions.toggle_auto_features(),
      toggle_features: () => {
        const { show_file, show_auto } = this.store.state;
        const show = !(show_file || show_auto);
        this.set_feature_visibility({
          file: show,
          auto: show,
        });
      },
      toggle_panel: (open) => {
        const next = open ?? !this.store.state.panel_open;
        this.store.set({
          panel_open: next,
          ...(next && this.$root.hasClass('f3-compact') ? { feature_list_open: false } : {}),
        });
      },
      toggle_feature_list: (open) => {
        const next = open ?? !this.store.state.feature_list_open;
        this.store.set({
          feature_list_open: next,
          ...(next && this.$root.hasClass('f3-compact') ? { panel_open: false } : {}),
        });
      },
      browse_feature_kind: (kind) => {
        if (!this.feature_list) return;
        this.actions.toggle_feature_list(true);
        this.feature_list.filter_by_kind(kind);
      },
      toggle_help: (open) => {
        const help_open = open ?? !this.store.state.help_open;
        if (help_open && this.store.state.ui.help === false) return;
        this.store.set({ help_open });
      },
    };
  }
  bind_events() {
    const $root = this.$root;
    bind_enzyme_focus($root, () => this.store.state.features.length);
    this.cleanups.push(bind_feature_context_menu(this));
    bind_feature_tip({
      $root,
      store: this.store,
      feature_colors: this.options.feature_colors,
    });
    bind_site_tip({
      $root,
      store: this.store,
    });
    bind_record_tip({
      $root,
      store: this.store,
      feature_colors: this.options.feature_colors,
    });
    this.cleanups.push(
      bind_tooltips({
        $root,
      }),
    );
    $root.on('keydown.fivethree', (e) => this.on_key_down(e));
    $root.on('copy.fivethree', (e) => this.copy_actions.on_copy_event(e));
    $root.on('pointerdown.fivethree', (e) => {
      // Clicking blank space should give the viewer keyboard focus without stealing it from inputs.
      if (!$(e.target).closest('input, select, textarea, button').length) $root.trigger('focus');
    });
    $root.on('dragover.fivethree', (e) => {
      const transfer = e.originalEvent.dataTransfer;
      if (!transfer?.types?.includes('Files')) return;
      e.preventDefault();
      if (!this.accepts_drops()) {
        // Refused, but never handed to the browser, which would navigate away to the file.
        transfer.dropEffect = 'none';
        return;
      }
      $root.addClass('f3-dragover');
    });
    $root.on('dragleave.fivethree drop.fivethree', () => $root.removeClass('f3-dragover'));
    $root.on('drop.fivethree', (e) => {
      const file = e.originalEvent.dataTransfer?.files?.[0];
      if (!file) return;
      e.preventDefault(); // the browser must not open the file, whoever ends up handling it
      if (!this.accepts_drops()) return;
      const files = [...e.originalEvent.dataTransfer.files];
      if (!this.emit_cancelable('file.drop', { file, files, event: e.originalEvent })) return;
      this.load(file, {
        file_name: file.name,
        source: 'drop',
      });
    });
  }
  observe_size() {
    const measure = () => {
      // The views' own box: it shrinks when the find bar opens above it.
      const width = Math.round(this.$views[0].clientWidth);
      const height = Math.round(this.$views[0].clientHeight);
      this.$root.toggleClass('f3-compact', this.$root[0].clientWidth < COMPACT_WIDTH);
      this.$views.toggleClass('f3-nav-vertical', width > 0 && width < NAV_VERTICAL_WIDTH);
      this.$views.toggleClass('f3-nav-short', height > 0 && height < NAV_SHORT_HEIGHT);
      this.store.set({
        width,
        height,
      });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      $(window).on('resize.fivethree', measure);
      this.cleanups.push(() => $(window).off('resize.fivethree', measure));
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(this.$root[0]);
    observer.observe(this.$views[0]);
    this.cleanups.push(() => observer.disconnect());
  }
  open_initial_source() {
    const { data, src, file_name, format } = this.options;
    const opening = data
      ? this.load(data, { file_name, format })
      : src
        ? this.load_url(src)
        : Promise.resolve();
    // `ready`: the viewer is built and whatever it was asked to open is open (or failed to), and
    // painted. Auto-annotation may still be running; its own `annotate.done` event follows.
    opening.then(() => {
      const frame =
        typeof requestAnimationFrame === 'function' ? requestAnimationFrame : setTimeout;
      this.ready_frame = frame(() => this.emit('ready', { record: this.store.state.record }));
    });
  }

  // ---- loading -------------------------------------------------------------------------------

  /**
   * Open a file's contents.
   * @param {string|ArrayBuffer|Uint8Array|Blob} input
   * @param {{ format?: string, file_name?: string }} [options]
   */
  async load(
    input,
    {
      format = this.options.format,
      file_name = this.options.file_name,
      token,
      source = 'api',
    } = {},
  ) {
    if (token === undefined) {
      // `restore` is the element rebuilding itself, not a new request to open something.
      const blob = typeof Blob !== 'undefined' && input instanceof Blob;
      const request = { source, input, file: blob ? input : null, url: null, file_name, format };
      if (source !== 'restore' && !this.emit_cancelable('load.before', request)) return;
      token = ++this.load_token;
    }
    this.last_source = { input, options: { format, file_name } };
    try {
      if (!(await this.loading_step(token, 'Reading file…'))) return;
      const { records, warnings } = await parse(input, {
        format,
        file_name,
        on_progress: (loading_message) => {
          if (token === this.load_token)
            this.store.set({
              status: 'loading',
              error: null,
              loading_message,
            });
        },
      });
      if (token !== this.load_token) return;
      this.store.set({
        records,
        warnings,
        warnings_dismissed: false,
      });
      await this.present_record(0, token);
      if (token !== this.load_token) return;
      this.emit('load', { record: this.store.state.record });
    } catch (error) {
      if (token !== this.load_token) return;
      this.store.set({
        status: 'error',
        error: error.message,
        record: null,
        loading_message: '',
      });
      this.report_load_error(error, { source, url: null, file_name, format });
    }
  }

  /** A file failed to load: fire `load.error`, then the general `error`. */
  report_load_error(error, { source, url, file_name, format }) {
    this.emit('load.error', { error, source, url, file_name, format });
    this.emit('error', { error, context: 'load' });
  }

  async load_url(url) {
    const is_data = /^data:/i.test(url);
    const comma = is_data ? url.indexOf(',') : -1;
    const file_name = is_data
      ? comma === -1
        ? ''
        : parse_data_meta(url.slice(5, comma)).file_name
      : url.split(/[?#]/)[0].split('/').pop();
    const request = {
      source: 'url',
      input: null,
      file: null,
      url,
      file_name,
      format: this.options.format,
    };
    if (!this.emit_cancelable('load.before', request)) return;
    const token = ++this.load_token;
    try {
      let input;
      if (is_data) {
        ({ input } = decode_data_url(url));
      } else {
        if (!(await this.loading_step(token, 'Downloading file…'))) return;
        const response = await fetch(url);
        if (token !== this.load_token) return;
        if (!response.ok) throw new Error(`Could not download ${url} (HTTP ${response.status})`);
        input = await response.arrayBuffer();
        if (token !== this.load_token) return;
      }
      await this.load(input, { file_name, token, source: 'url' });
    } catch (error) {
      if (token !== this.load_token) return;
      this.store.set({
        status: 'error',
        error: error.message,
        loading_message: '',
      });
      this.report_load_error(error, {
        source: 'url',
        url,
        file_name: request.file_name,
        format: request.format,
      });
    }
  }

  /** Show a loading line and let the browser paint it before the next step. */
  async loading_step(token, loading_message) {
    if (token !== this.load_token) return false;
    this.store.set({
      status: 'loading',
      error: null,
      loading_message,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    return token === this.load_token;
  }

  /**
   * Put one parsed record on screen, telling the user about each slow step. The map stays
   * covered until auto-annotation (when it runs) has finished.
   */
  async present_record(index, token) {
    if (token !== this.load_token) return;
    // These updates share the turn after the sequence has been read, so a short file opens
    // without an extra pause. A long restriction scan yields first, so its message can paint.
    this.store.set({
      status: 'loading',
      loading_message: 'Preparing features…',
    });
    const record = this.place_record(index, 'loading');
    if (!record || token !== this.load_token) return;
    if (this.store.state.show_orfs) {
      this.store.set({
        loading_message: 'Finding open reading frames…',
      });
      this.set_orf();
    }
    if (this.store.state.show_sites) {
      if (record.seq.length > 50000 && record.seq.length <= SCOPED_SITE_SEQUENCE) {
        if (!(await this.loading_step(token, 'Finding restriction sites…'))) return;
      } else if (record.seq.length <= SCOPED_SITE_SEQUENCE) {
        this.store.set({
          loading_message: 'Finding restriction sites…',
        });
      }
      this.set_restriction({});
    }
    if (this.options.auto_annotate && record.seq.length <= this.options.large_sequence) {
      this.store.set({
        status: 'loading',
        loading_message: 'Annotating features…',
      });
      await this.annotate();
    } else if (this.options.auto_annotate) {
      this.toast.show('Annotation skipped: very large sequence', 'warn');
    }
    if (token !== this.load_token) return;
    this.store.set({
      status: 'ready',
      loading_message: '',
    });
  }

  /** A record's file features, with their stored colors dropped unless `use_file_colors` is on. */
  file_features_for(record) {
    return dedupe_features(record.features).map((f) =>
      this.options.use_file_colors || !f.color
        ? f
        : { ...f, color: undefined, file_color: f.color },
    );
  }

  /** The settings the gear popover shows, as a fresh object so the store notices a change. */
  snapshot_settings() {
    const { theme, color_bases, use_file_colors, feature_colors } = this.options;
    return {
      theme: typeof theme === 'string' ? theme : (theme?.mode ?? 'auto'),
      color_bases: color_bases !== false,
      use_file_colors: use_file_colors !== false,
      feature_colors: { ...feature_colors },
    };
  }

  /**
   * Change display settings at runtime and redraw: `theme`, `color_bases`, `use_file_colors`,
   * and `feature_colors` (replaces the overrides; `{}` goes back to the default colors).
   */
  change_settings(patch = {}) {
    const o = this.options;
    if ('theme' in patch) {
      this.set_theme(typeof o.theme === 'object' ? { ...o.theme, mode: patch.theme } : patch.theme);
    }
    if ('color_bases' in patch) {
      o.color_bases = Boolean(patch.color_bases);
      this.$root.toggleClass('f3-plain-bases', !o.color_bases);
    }
    if ('feature_colors' in patch) {
      // Edited in place: the views and panels all hold this same object.
      for (const key of Object.keys(o.feature_colors)) delete o.feature_colors[key];
      Object.assign(o.feature_colors, patch.feature_colors);
    }
    if ('use_file_colors' in patch) {
      o.use_file_colors = Boolean(patch.use_file_colors);
      this.apply_features({
        file_features: this.store.state.file_features.map((f) =>
          o.use_file_colors
            ? { ...f, color: f.color ?? f.file_color }
            : f.color
              ? { ...f, color: undefined, file_color: f.color }
              : f,
        ),
      });
    }
    this.store.set({ settings: this.snapshot_settings() });
    this.redraw();
  }

  /** Draw everything again, for a change the store cannot see (colors, theme). */
  redraw() {
    const state = this.store.state;
    if (state.status !== 'ready' || !state.record) return;
    const all = new Set(Object.keys(state));
    this.current_view?.render(state, all);
    this.update(state, all);
  }

  /** Install a record's file features. `status` stays `loading` until {@link present_record} finishes. */
  place_record(index, status) {
    const record = this.store.state.records[index];
    if (!record) return null;
    this.detector.cancel_pending();
    // A color from the file is kept unless `use_file_colors` is turned off.
    const file_features = this.file_features_for(record);
    this.orfs_for = null;
    this.apply_features({
      record,
      record_index: index,
      status,
      file_features,
      auto_features: [],
      orf_features: [],
      layers: [], // positions belong to the record that was replaced
      tracks: [], // positions belong to the record that was replaced
      auto_count: 0,
      hidden_ids: new Set(),
      selection: null,
      anchor: null,
      caret: null,
      read_strand: null,
      read_frame: null,
      info: null,
      query: '',
      hits: [],
      hit_index: -1,
      rotation: normalize_rotation(this.options.rotation),
      zoom: null,
      all_sites: null,
      sites: [],
      site_scope: null,
      hidden_enzymes: new Set(),
      detecting: false,
    });
    return record;
  }

  use_record(index) {
    const record = this.place_record(index, 'ready');
    if (!record) return;
    this.emit('record.change', { index, record });
    if (this.store.state.show_orfs) this.set_orf();
    if (this.store.state.show_sites) this.set_restriction({});
    if (this.options.auto_annotate && record.seq.length <= this.options.large_sequence)
      this.annotate();
    else if (this.options.auto_annotate)
      this.toast.show('Annotation skipped: very large sequence', 'warn');
  }

  /**
   * Run auto-annotation again. With options (`{ extra, mode, ... }`, as the `annotate` option) they
   * replace those keys first, so `annotate({ extra: { dna: [...] } })` searches for your own
   * features too. Throws on a bad entry before anything runs.
   * @param {object} [options]
   */
  async annotate(options) {
    const { record } = this.store.state;
    if (options !== undefined) {
      if (options?.extra !== undefined) normalize_extra(options.extra);
      this.options.annotate_options = { ...this.options.annotate_options, ...options };
    }
    if (!record) return;
    this.store.set({
      detecting: true,
    });
    try {
      const found = await this.detector.run(record, this.options.annotate_options);
      if (found === null || this.store.state.record !== record) return;
      const auto_features = without_duplicates(this.store.state.file_features, found);
      this.apply_features({
        auto_features,
        auto_count: auto_features.length,
        detecting: false,
      });
      this.emit('annotate.done', { features: auto_features });
    } catch (error) {
      this.store.set({
        detecting: false,
      });
      this.toast.show(`Annotation failed: ${error.message}`, 'warn');
    }
  }

  /**
   * Show or hide features by source, kind or id. Every field is optional:
   * `file` / `auto` toggle the sources, `hide` replaces the set of hidden kinds (e.g.
   * `['primer']`) and `hide_ids` the set of individually hidden feature ids.
   * @param {{ file?: boolean, auto?: boolean, hide?: Iterable<string>, hide_ids?: Iterable<string> }} options
   */
  set_feature_visibility({ file, auto, hide, hide_ids } = {}) {
    const patch = {};
    if (file !== undefined) patch.show_file = file;
    if (auto !== undefined) patch.show_auto = auto;
    if (hide !== undefined) patch.hidden_kinds = new Set(hide);
    if (hide_ids !== undefined) patch.hidden_ids = new Set(hide_ids);
    this.apply_features(patch);
  }

  /**
   * Find open reading frames. Every field is optional: `show` draws them, `min_length` is the
   * shortest ORF to report, in amino acids, `require_start` / `skip_contained` / `strands` narrow
   * the search (the `orf` option). `compute` finds them without drawing.
   * @param {{ show?: boolean, min_length?: number, require_start?: boolean, strands?: 'both' | 'forward' | 'reverse', skip_contained?: boolean, compute?: boolean }} [options]
   */
  set_orf({ show, min_length, compute, require_start, strands, skip_contained } = {}) {
    const patch = {};
    if (show !== undefined) patch.show_orfs = Boolean(show);
    if (min_length !== undefined) {
      const aa = Math.round(Number(min_length));
      patch.orf_min_length = Number.isFinite(aa) ? Math.min(5000, Math.max(10, aa)) : 100;
    }
    if (require_start !== undefined) patch.orf_require_start = Boolean(require_start);
    if (strands !== undefined)
      patch.orf_strands = ['forward', 'reverse'].includes(strands) ? strands : 'both';
    if (skip_contained !== undefined) patch.orf_skip_contained = Boolean(skip_contained);
    const next = {
      ...this.store.state,
      ...patch,
    };
    const found = this.orfs_for;
    if (
      next.record &&
      (next.show_orfs || compute) &&
      (found?.record !== next.record ||
        found.min_length !== next.orf_min_length ||
        found.require_start !== next.orf_require_start ||
        found.strands !== next.orf_strands)
    ) {
      patch.orf_features = find_orfs(next.record, {
        min_length: next.orf_min_length,
        require_start: next.orf_require_start,
        strands: { forward: [1], reverse: [-1], both: [1, -1] }[next.orf_strands],
      });
      this.orfs_for = {
        record: next.record,
        min_length: next.orf_min_length,
        require_start: next.orf_require_start,
        strands: next.orf_strands,
      };
    }
    this.apply_features(patch);
  }

  /**
   * Add features to the record (they join the sequence, so they list, download, and draw unless
   * hidden). Each is
   * `{ start, end, strand?, type?, name?, color?, qualifiers? }` or `{ segments: [{ start, end }], ... }`
   * with 1-based inclusive positions like `select()`; on a circular record `end < start` wraps the
   * origin. An optional `id` is kept. Returns the created features.
   * @param {object[]} specs
   */
  add_features(specs) {
    const { record, file_features } = this.store.state;
    if (!record) throw new Error('add_feature: load a record first');
    const length = record.seq.length;
    const circular = record.topology === 'circular';
    const taken = new Set([...record.features, ...this.store.state.auto_features].map((f) => f.id));
    const by_key = new Map();
    for (const existing of file_features) {
      if (this.residue_specs.has(existing.id)) continue;
      const key = feature_content_key(existing);
      if (!by_key.has(key)) by_key.set(key, existing);
    }
    const sources = new Map();
    const created = [];
    const results = (Array.isArray(specs) ? specs : [specs]).map((spec) => {
      const {
        start,
        end,
        segments,
        first,
        last,
        strand = 1,
        type = 'misc_feature',
        color,
        codon_color,
        ...rest
      } = spec ?? {};
      delete rest.length;
      delete rest.wraps_origin;
      delete rest.protein;
      check_color_source(codon_color, 'add_feature: codon_color');
      if (
        color !== undefined &&
        color !== null &&
        typeof color !== 'string' &&
        !is_color_source(color)
      ) {
        throw new TypeError('add_feature: color is a CSS color, a function, an array or null');
      }
      if (![1, -1, 0].includes(strand)) throw new RangeError('add_feature: strand is 1, -1 or 0');
      const pieces = pieces_from(
        { start, end, segments, first, last },
        length,
        circular,
        'add_feature',
      );
      if (rest.id !== undefined && !FEATURE_ID.test(rest.id)) {
        throw new TypeError(
          'add_feature: id is nine characters from a-z and 0-9 (or leave it out)',
        );
      }
      if (rest.id !== undefined && taken.has(rest.id)) {
        throw new Error(`add_feature: id "${rest.id}" is already used`);
      }
      const feature = create_feature({
        ...rest,
        ...(typeof color === 'string' && { color }),
        type,
        strand,
        segments: pieces,
        circular,
      });
      const has_residue_color = is_color_source(color) || is_color_source(codon_color);
      const key = !has_residue_color && rest.id === undefined ? feature_content_key(feature) : null;
      if (key && by_key.has(key)) return by_key.get(key);
      taken.add(feature.id);
      if (key) by_key.set(key, feature);
      if (is_color_source(color)) sources.set(feature.id, { color });
      if (is_color_source(codon_color)) {
        sources.set(feature.id, { ...sources.get(feature.id), codon_color });
      }
      created.push(feature);
      return feature;
    });
    if (created.length) {
      const next_record = { ...record, features: [...record.features, ...created] };
      if (this.orfs_for) this.orfs_for = { ...this.orfs_for, record: next_record };
      for (const [id, source] of sources) this.residue_specs.set(id, source);
      this.apply_features({ record: next_record, file_features: [...file_features, ...created] });
      const added = created.map(
        (f) => this.store.state.file_features.find((x) => x.id === f.id) ?? f,
      );
      this.emit('feature.add', { features: added });
    }
    // Return the objects the viewer now holds, so they carry range, sequences and meta.
    return results.map((f) => this.store.state.file_features.find((x) => x.id === f.id) ?? f);
  }

  /**
   * Change a feature on the sequence in place (drawn or not). `patch` may hold `name`, `type`,
   * `color`, `strand`, `qualifiers` (replaces them) and a new position as `{ start, end }` or
   * `{ segments }` (1-based inclusive). Returns the updated feature, or `null` when the id is
   * unknown. Throws on a bad value, changing nothing.
   * @param {string} id
   * @param {object} patch
   */
  update_feature(id, patch) {
    const state = this.store.state;
    const { record } = state;
    const known = record && sequence_features(state).some((f) => f.id === id);
    if (!known) return null;
    const { name, start, end, segments, first, last, ...rest } = patch ?? {};
    const allowed = ['type', 'color', 'codon_color', 'strand', 'qualifiers'];
    for (const key of Object.keys(rest)) {
      if (!allowed.includes(key)) throw new TypeError(`update_feature: "${key}" cannot be changed`);
    }
    const changes = {};
    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim())
        throw new TypeError('update_feature: name is a non-empty string');
      changes.name = name;
    }
    if (rest.type !== undefined) {
      if (typeof rest.type !== 'string' || !rest.type.trim())
        throw new TypeError('update_feature: type is a non-empty string');
      changes.type = rest.type;
    }
    // A function or array in `color` / `codon_color` colors each residue; it is kept by the viewer.
    const residue = {};
    if ('color' in rest) {
      if (is_color_source(rest.color)) {
        residue.color = rest.color;
        changes.color = undefined;
      } else {
        if (rest.color !== null && rest.color !== undefined && typeof rest.color !== 'string')
          throw new TypeError(
            'update_feature: color is a CSS color string, a function, an array or null',
          );
        residue.color = null; // one plain color replaces any per-base colors
        changes.color = rest.color ?? undefined;
      }
    }
    if ('codon_color' in rest) {
      check_color_source(rest.codon_color, 'update_feature: codon_color');
      residue.codon_color = rest.codon_color ?? null;
    }
    if (rest.strand !== undefined) {
      if (![1, -1, 0].includes(rest.strand))
        throw new RangeError('update_feature: strand is 1, -1 or 0');
      changes.strand = rest.strand;
    }
    if (rest.qualifiers !== undefined) {
      const q = rest.qualifiers;
      if (!q || typeof q !== 'object' || Object.values(q).some((v) => typeof v !== 'string'))
        throw new TypeError('update_feature: qualifiers is an object of strings');
      changes.qualifiers = { ...q };
    }
    if ([start, end, segments, first, last].some((x) => x !== undefined)) {
      const circular = record.topology === 'circular';
      let spec = { start, end, segments, first, last };
      // Moving just one end of a single-piece feature keeps the other where it is.
      // `start`/`end` here are 1-based inclusive; the stored feature is 0-based half-open.
      const current = sequence_features(state).find((f) => f.id === id);
      if (
        first === undefined &&
        last === undefined &&
        segments === undefined &&
        current.segments.length === 1
      ) {
        const one_of = (a, b) => (a === undefined) !== (b === undefined);
        if (one_of(start, end)) {
          spec = { start: start ?? current.start + 1, end: end ?? current.end };
        }
      }
      const pieces = pieces_from(spec, record.seq.length, circular, 'update_feature');
      const wraps_origin =
        circular && pieces.some((s, i) => i > 0 && s.start < pieces[i - 1].start);
      Object.assign(changes, {
        segments: pieces,
        wraps_origin,
        start: wraps_origin ? pieces[0].start : Math.min(...pieces.map((s) => s.start)),
        end: wraps_origin ? pieces[pieces.length - 1].end : Math.max(...pieces.map((s) => s.end)),
      });
    }
    const residue_changed = Object.keys(residue).length > 0;
    if (!Object.keys(changes).length && !residue_changed)
      return sequence_features(this.store.state).find((f) => f.id === id) ?? null;
    const colors_changed = residue_changed && this.store_residue_sources(id, residue);
    const swap = (f) => {
      if (f.id !== id) return f;
      const next = { ...f, ...changes };
      if (next.color === undefined) delete next.color;
      if (f.source !== 'auto' && (changes.type || changes.name || changes.qualifiers)) {
        const category = infer_category({
          type: next.type,
          name: next.name,
          qualifiers: next.qualifiers,
        });
        if (category) next.category = category;
        else delete next.category;
      }
      return next;
    };
    const next_record = { ...record, features: record.features.map(swap) };
    if (this.orfs_for) this.orfs_for = { ...this.orfs_for, record: next_record };
    this.apply_features({
      record: next_record,
      file_features: state.file_features.map(swap),
      auto_features: state.auto_features.map(swap),
    });
    const after = this.store.state;
    const feature = sequence_features(after).find((f) => f.id === id);
    if (Object.keys(changes).length) {
      this.emit('feature.change', { feature, changes: Object.keys(changes) });
    }
    if (colors_changed) {
      const spec = this.residue_specs.get(id);
      this.emit('feature.color', {
        feature,
        color: Boolean(spec?.color),
        codon_color: Boolean(spec?.codon_color),
      });
    }
    return feature;
  }

  /**
   * Remember (or, with `null`, forget) the per-residue color sources of a feature. The sources are
   * run once here so a function that throws fails the call before anything changes.
   * @returns {boolean} whether anything changed
   */
  store_residue_sources(id, patch) {
    const before = this.residue_specs.get(id);
    const entry = { ...before };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === undefined) delete entry[key];
      else entry[key] = value;
    }
    const { record, file_features, auto_features } = this.store.state;
    if (entry.color || entry.codon_color) {
      const feature = sequence_features({ file_features, auto_features }).find((f) => f.id === id);
      if (feature) compile_residue_colors(record, feature, entry);
      this.residue_specs.set(id, entry);
    } else this.residue_specs.delete(id);
    this.residue_cache.delete(id);
    return before?.color !== entry.color || before?.codon_color !== entry.codon_color;
  }

  /** The lookup tables for every feature that has per-residue colors and is drawn, or `null`. */
  residue_colors_for(state, features) {
    const { record } = state;
    if (!this.residue_specs.size || !record) return null;
    const by_id = new Map(
      [
        ...(state.file_features ?? []),
        ...(state.auto_features ?? []),
        ...(state.orf_features ?? []),
      ].map((f) => [f.id, f]),
    );
    const drawn = new Set(features.map((f) => f.id));
    const tables = [];
    for (const [id, spec] of [...this.residue_specs]) {
      const feature = by_id.get(id);
      if (!feature) {
        this.residue_specs.delete(id);
        this.residue_cache.delete(id);
        continue;
      }
      if (!drawn.has(id)) continue;
      const key = `${feature.strand}|${feature.segments.map((s) => `${s.start}:${s.end}`)}`;
      let cached = this.residue_cache.get(id);
      if (!cached || cached.key !== key || cached.seq !== record.seq) {
        try {
          cached = { key, seq: record.seq, table: compile_residue_colors(record, feature, spec) };
        } catch (error) {
          this.residue_specs.delete(id);
          this.emit('error', { error, context: 'residue_colors' });
          continue;
        }
        this.residue_cache.set(id, cached);
      }
      if (cached.table) tables.push([id, cached.table]);
    }
    const merged = merge_residue_colors(tables.map(([, table]) => table));
    if (merged) merged.by_feature = new Map(tables);
    return merged;
  }

  /** Remove a feature (from the file or auto-annotated) from the record. Returns whether one was removed. */
  remove_feature(id) {
    const state = this.store.state;
    const feature = state.record && sequence_features(state).find((f) => f.id === id);
    if (!feature) return false;
    const next_record = {
      ...state.record,
      features: state.record.features.filter((f) => f.id !== id),
    };
    if (this.orfs_for) this.orfs_for = { ...this.orfs_for, record: next_record };
    this.apply_features({
      record: next_record,
      file_features: state.file_features.filter((f) => f.id !== id),
      auto_features: state.auto_features.filter((f) => f.id !== id),
    });
    this.emit('feature.remove', { feature });
    return true;
  }

  // ---- annotation layers (see core/layers.js) ----------------------------------------------------

  /** Add (or, with the same id, replace the settings of) a layer. Returns it in public form. */
  add_layer(spec) {
    const { layers, record } = this.store.state;
    const layer = create_layer(spec, 'add_layer');
    const old = layers.find((l) => l.id === layer.id);
    if (old) layer.items = old.items;
    this.store.set({ layers: [...layers.filter((l) => l.id !== layer.id), layer] });
    const detail = layer_detail(layer, record?.seq.length ?? 0);
    this.emit('layer.change', { layer: detail, change: old ? 'update' : 'add' });
    return detail;
  }

  remove_layer(id) {
    const { layers, record } = this.store.state;
    const layer = layers.find((l) => l.id === id);
    if (!layer) return false;
    this.store.set({ layers: layers.filter((l) => l.id !== id) });
    this.emit('layer.change', {
      layer: layer_detail(layer, record?.seq.length ?? 0),
      change: 'remove',
    });
    return true;
  }

  set_layer_visibility(id, visible) {
    const { layers, record } = this.store.state;
    if (!layers.some((l) => l.id === id)) return false;
    const next = layers.map((l) => (l.id === id ? { ...l, visible: Boolean(visible) } : l));
    this.store.set({ layers: next });
    const layer = next.find((l) => l.id === id);
    this.emit('layer.change', {
      layer: layer_detail(layer, record?.seq.length ?? 0),
      change: 'update',
    });
    return true;
  }

  get_layers() {
    const { layers, record } = this.store.state;
    return [...layers]
      .sort((a, b) => a.order - b.order)
      .map((layer) => layer_detail(layer, record?.seq.length ?? 0));
  }

  /** Add annotations to a layer (created on the fly when it does not exist). Returns them. */
  add_annotations(layer_id, specs) {
    const { record, layers } = this.store.state;
    if (!record) throw new Error('add_annotation: load a record first');
    const existed = layers.find((l) => l.id === layer_id);
    const layer = existed ?? create_layer({ id: layer_id }, 'add_annotation');
    const taken = new Set(layers.flatMap((l) => l.items.map((i) => i.id)));
    const by_key = new Map();
    for (const existing of layer.items) {
      const key = annotation_content_key(existing);
      if (!by_key.has(key)) by_key.set(key, existing);
    }
    const context = {
      length: record.seq.length,
      circular: record.topology === 'circular',
      feature: (id) => find_feature(this.store.state, id),
    };
    const created = [];
    const results = (Array.isArray(specs) ? specs : [specs]).map((spec) => {
      const item = create_annotation(spec, context, layer.id, taken, 'add_annotation');
      const key = spec?.id === undefined ? annotation_content_key(item) : null;
      if (key && by_key.has(key)) return by_key.get(key);
      taken.add(item.id);
      if (key) by_key.set(key, item);
      created.push(item);
      return item;
    });
    if (created.length || !existed) {
      const next = { ...layer, items: [...layer.items, ...created] };
      this.store.set({ layers: [...layers.filter((l) => l.id !== layer.id), next] });
      if (created.length) {
        this.emit('layer.change', {
          layer: layer_detail(next, record.seq.length),
          change: 'add',
          annotations: created.map((item) => annotation_detail(item, record.seq.length)),
        });
      }
    }
    return results.map((item) => annotation_detail(item, record.seq.length));
  }

  /** Change an annotation: `text`, `color`, `detail`, `glyph`, `strand`, or a new position. */
  update_annotation(id, patch) {
    const { record, layers } = this.store.state;
    const layer = layers.find((l) => l.items.some((i) => i.id === id));
    if (!record || !layer) return null;
    const old = layer.items.find((i) => i.id === id);
    const length = record.seq.length;
    const moved = ['start', 'end', 'segments', 'after', 'between', 'feature', 'from', 'to', 'edge'];
    const position = Object.keys(patch ?? {}).some((key) => moved.includes(key));
    // The old position, in the form `create_annotation` reads, unless the patch gives a new one.
    let where = {};
    if (!position) {
      const now = annotation_detail(old, length);
      if (old.anchor) where = { ...old.anchor };
      else if (old.kind === 'junction') where = { after: now.after };
      else where = { segments: now.segments };
    }
    const taken = new Set(layers.flatMap((l) => l.items.map((i) => i.id)));
    taken.delete(id);
    const spec = {
      text: old.text,
      color: old.color,
      detail: old.detail,
      strand: old.strand,
      glyph: old.glyph,
      ...where,
      ...patch,
      id,
      kind: old.kind,
    };
    const item = create_annotation(
      spec,
      {
        length,
        circular: record.topology === 'circular',
        feature: (fid) => find_feature(this.store.state, fid),
      },
      layer.id,
      taken,
      'update_annotation',
    );
    const next = { ...layer, items: layer.items.map((i) => (i.id === id ? item : i)) };
    this.store.set({ layers: layers.map((l) => (l.id === layer.id ? next : l)) });
    const detail = annotation_detail(item, length);
    this.emit('layer.change', {
      layer: layer_detail(next, length),
      change: 'update',
      annotations: [detail],
    });
    return detail;
  }

  remove_annotation(id) {
    const { record, layers } = this.store.state;
    const layer = layers.find((l) => l.items.some((i) => i.id === id));
    if (!layer) return false;
    const next = { ...layer, items: layer.items.filter((i) => i.id !== id) };
    this.store.set({ layers: layers.map((l) => (l.id === layer.id ? next : l)) });
    this.emit('layer.change', {
      layer: layer_detail(next, record?.seq.length ?? 0),
      change: 'remove',
    });
    return true;
  }

  // ---- data tracks (see core/tracks.js) --------------------------------------------------------

  /** Add (or, with the same id, replace) a numeric data track. Returns its public detail. */
  add_track(spec) {
    const { record, tracks } = this.store.state;
    if (!record) throw new Error('add_track: load a record first');
    const context = {
      length: record.seq.length,
      circular: record.topology === 'circular',
    };
    const track = create_track(spec, context, 'add_track');
    const existed = tracks.some((t) => t.id === track.id);
    this.store.set({ tracks: [...tracks.filter((t) => t.id !== track.id), track] });
    const detail = track_detail(track);
    this.emit('track.change', { track: detail, change: existed ? 'update' : 'add' });
    return detail;
  }

  /** Update a track's settings and/or values; returns its public detail, or null if unknown. */
  update_track(id, patch) {
    const { record, tracks } = this.store.state;
    const old = tracks.find((t) => t.id === id);
    if (!record || !old) return null;
    const context = {
      length: record.seq.length,
      circular: record.topology === 'circular',
    };
    const next = update_track_data(old, patch, context, 'update_track');
    this.store.set({ tracks: tracks.map((t) => (t.id === id ? next : t)) });
    const detail = track_detail(next);
    this.emit('track.change', { track: detail, change: 'update' });
    return detail;
  }

  remove_track(id) {
    const { tracks } = this.store.state;
    const track = tracks.find((t) => t.id === id);
    if (!track) return false;
    this.store.set({ tracks: tracks.filter((t) => t.id !== id) });
    this.emit('track.change', { track: track_detail(track), change: 'remove' });
    return true;
  }

  set_track_visibility(id, visible) {
    const { tracks } = this.store.state;
    if (!tracks.some((t) => t.id === id)) return false;
    const next = tracks.map((t) => (t.id === id ? { ...t, visible: Boolean(visible) } : t));
    this.store.set({ tracks: next });
    const track = next.find((t) => t.id === id);
    this.emit('track.change', { track: track_detail(track), change: 'update' });
    return true;
  }

  get_tracks() {
    return [...this.store.state.tracks].sort((a, b) => a.order - b.order).map(track_detail);
  }

  /** Draw amino acids under protein-coding features (or stop doing so). */
  set_translations(show) {
    this.apply_features({
      show_translations: Boolean(show),
    });
  }

  /** Sequence view: show or hide the complementary strand. */
  set_complement(show) {
    this.store.set({ show_complement: Boolean(show) });
  }

  /** Sequence view: the space between the strands, in px (0-60). */
  set_strand_gap(gap) {
    this.store.set({ strand_gap: clamp_strand_gap(gap) });
  }

  /** Whether a file dropped on the viewer is opened: `drop_files` on and not `readonly`. */
  accepts_drops() {
    return this.options.drop_files !== false && !this.options.readonly;
  }

  /** Allow or refuse dropped files (the open button is unaffected). Live. */
  set_drop_files(allow) {
    this.options.drop_files = Boolean(allow);
    this.store.set({ drop_files: this.accepts_drops() });
  }

  /** Turn `readonly` on or off live: no opening or dropping files, no "Choose file". */
  set_readonly(readonly) {
    this.options.readonly = Boolean(readonly);
    this.store.set({
      readonly: this.options.readonly,
      show_open_button: this.options.show_open_button && !this.options.readonly,
      drop_files: this.accepts_drops(),
    });
  }

  /** Replace placeholder and empty-state copy live. Passing `null`/`undefined` resets a key. */
  set_messages(overrides) {
    const next = { ...DEFAULT_MESSAGES };
    if (overrides && typeof overrides === 'object') {
      for (const [key, value] of Object.entries(overrides)) {
        if (value === undefined || value === null) next[key] = DEFAULT_MESSAGES[key];
        else next[key] = String(value);
      }
    }
    this.options.messages = overrides && typeof overrides === 'object' ? { ...overrides } : {};
    this.messages = next;
    const state = this.store.state;
    this.overlays?.update(state);
    this.search_bar?.update(state);
    this.panel?.refresh();
    this.feature_list?.refresh();
  }

  /** Current resolved placeholder and empty-state messages. */
  get_messages() {
    return { ...this.messages };
  }

  /** Arrange the toolbar live: see `toolbar_items`. `null` restores the default layout. */
  set_toolbar_items(items) {
    this.options.toolbar_items = normalize_toolbar_items(items ?? null);
    this.toolbar?.set_layout(this.options.toolbar_items);
  }

  /** Change the thickness of feature bars (px, 8-40) and draw again; no reload, no re-annotation. */
  set_feature_height(height) {
    this.options.feature_height = clamp_feature_height(height);
    this.redraw();
  }

  /** Circular view: turn the plasmid to this many degrees (clockwise from base 1 at the top). */
  set_rotation(degrees) {
    this.store.set({
      rotation: normalize_rotation(degrees),
    });
  }

  /** Merge a state patch and recompute the drawn features and their codons in the same update. */
  apply_features(patch) {
    const next = {
      ...this.store.state,
      ...patch,
    };
    for (const list of [
      next.file_features,
      next.auto_features,
      next.orf_features,
      next.record?.features,
    ]) {
      if (list) attach_sequences(next.record, list, this.feature_hooks);
    }
    const features = attach_sequences(next.record, visible_features(next), this.feature_hooks);
    const still_there =
      !next.selection?.feature_id || features.some((f) => f.id === next.selection.feature_id);
    const cleared = still_there
      ? {}
      : {
          selection: null,
          info: null,
        };
    this.store.set({
      ...patch,
      residue_colors: this.residue_colors_for(next, features),
      features,
      // Segments sorted by start, so a view can fetch only the window it is drawing.
      feature_index: index_features(features),
      protease_cuts: find_protease_cuts(next.record, features),
      ...cleared,
      codons: derive_codons({
        ...next,
        features,
        ...cleared,
      }),
    });
  }

  // ---- view / zoom / sites -------------------------------------------------------------------

  set_view(view) {
    if (!VIEWS.includes(view)) return;
    const changed = this.current_view && this.store.state.view !== view;
    // The region on screen, so the next view can show roughly the same one.
    let range = null;
    if (changed && this.store.state.record) {
      try {
        range = this.current_view.visible_range?.() ?? null;
      } catch {
        range = null;
      }
    }
    this.current_view?.destroy();
    const ViewClass = VIEW_CLASSES[view];
    this.current_view = new ViewClass({
      $root: this.$root,
      store: this.store,
      actions: this.actions,
      options: this.options,
      icon: this.icon,
      keymap: this.keymap,
    });
    this.current_view.mount(this.$views);
    this.store.set({
      view,
    });
    if (this.store.state.record) {
      this.current_view.render(this.store.state, new Set(Object.keys(this.store.state)));
      if (range) this.current_view.show_range?.(range[0], range[1]);
      // Opening the Linear view fitted to the window: zoom in so features are readable.
      else if (view === 'linear' && this.store.state.zoom === null)
        this.current_view.zoom_features_in?.();
      this.sync_scoped_sites();
    }
    if (changed) this.emit('view.change', { view });
  }
  /**
   * Zoom the Linear view (pixels per base, clamped to the zoom limits; `null` fits it). Ignored
   * while `zoom_enabled` is off unless `force` is set, which is what the public method passes.
   */
  set_zoom(zoom, { force = false } = {}) {
    const { record, width } = this.store.state;
    if (!record) return;
    if (this.options.zoom_enabled === false && !force) return;
    if (zoom === null) return this.store.set({ zoom: null });
    const { fit, max } = zoom_limits(record.seq.length, width, this.options);
    this.store.set({
      zoom: Math.min(max, Math.max(fit, zoom)),
    });
  }

  /**
   * Replace the shortcut overrides live (`false` disables every shortcut, `{}` restores the
   * defaults). Tooltips and the cheat sheet follow; nothing is rebuilt.
   */
  set_shortcuts(overrides) {
    this.options.shortcuts = overrides ?? {};
    const next = build_keymap(this.options.shortcuts);
    // Mutate in place: the toolbar, zoom controls and cheat sheet hold this same object.
    for (const key of Object.keys(this.keymap)) delete this.keymap[key];
    Object.assign(this.keymap, next);
    refresh_hints(this.$root[0], this.keymap);
  }

  /** The shortcuts in effect now: action -> combo(s). Disabled ones are absent. */
  get_shortcuts() {
    return structuredClone(this.keymap);
  }

  /** Allow or refuse selecting by the visitor (drag, click, keys). Turning it off clears the selection. Live. */
  set_selection_enabled(enabled) {
    this.options.selection_enabled = Boolean(enabled);
    this.$root.toggleClass('f3-selection-disabled', !this.options.selection_enabled);
    if (!this.options.selection_enabled)
      this.with_api_selection(() => this.actions.clear_selection());
  }

  /** Run a selection change on behalf of the API, which works even while visitors cannot select. */
  with_api_selection(fn) {
    this.api_selecting = true;
    try {
      return fn();
    } finally {
      this.api_selecting = false;
    }
  }

  /** Allow or refuse turning the Circular view by the visitor (wheel, slider); the slider hides. Live. */
  set_rotation_enabled(enabled) {
    this.options.rotation_enabled = Boolean(enabled);
    this.$root.toggleClass('f3-rotation-disabled', !this.options.rotation_enabled);
  }

  /** Allow or refuse zooming by the visitor (wheel, pinch, buttons, keys); the controls hide. Live. */
  set_zoom_enabled(enabled) {
    this.options.zoom_enabled = Boolean(enabled);
    this.$root.toggleClass('f3-zoom-disabled', !this.options.zoom_enabled);
  }

  /** Linear view: loop past either end of the sequence instead of stopping there. Live. */
  set_infinite(enabled) {
    this.options.infinite = Boolean(enabled);
    this.apply_zoom_limits(); // the widest zoom differs: the track is drawn three times as wide
  }

  /** The most zoomed out, in pixels per base, live; `null` lets the whole sequence fit. */
  set_min_zoom(min) {
    this.options.min_zoom = min ?? null;
    this.apply_zoom_limits();
  }

  /** The most zoomed in, in pixels per base, live; `null` restores the default (10). */
  set_max_zoom(max) {
    this.options.max_zoom = max ?? 10;
    this.apply_zoom_limits();
  }

  apply_zoom_limits() {
    const { zoom } = this.store.state;
    if (zoom !== null) this.set_zoom(zoom, { force: true });
    this.redraw();
  }
  zoom_fit() {
    if (this.options.zoom_enabled === false) return;
    this.store.set({
      zoom: null,
    });
    this.current_view?.$scroll?.scrollLeft(0);
  }

  /**
   * For sequences longer than {@link SCOPED_SITE_SEQUENCE}, pick the region to scan for
   * restriction sites: the current selection (when small enough), else the visible window of the
   * Linear/Sequence view, else `{ kind: 'too_wide' }` until the user selects or zooms in.
   */
  resolve_site_scope(state) {
    const { record, selection, sites_in_selection, view, site_scope: prev } = state;
    if (!record || record.seq.length <= SCOPED_SITE_SEQUENCE) return null;
    const n = record.seq.length;
    // Clicking a restriction site selects those few bases to inspect it; keep the surrounding
    // scope so the rest of the region's sites do not disappear.
    if (selection?.site && prev && prev.kind !== 'too_wide') return prev;
    if (selection && !selection.site) {
      const span =
        selection.end > selection.start
          ? selection.end - selection.start
          : n - selection.start + selection.end;
      if (span <= MAX_SITE_SCOPE) {
        return { kind: 'selection', start: selection.start, end: selection.end };
      }
      if (sites_in_selection) {
        return { kind: 'too_wide', reason: 'selection', span };
      }
    }
    if (view === 'circular') return { kind: 'too_wide', reason: 'circular', span: n };
    let range = null;
    try {
      range = this.current_view?.visible_range?.() ?? null;
    } catch {
      range = null;
    }
    if (!range) return { kind: 'too_wide', reason: 'view', span: n };
    const [start, end] = range;
    const span = end - start;
    if (span > MAX_SITE_SCOPE) return { kind: 'too_wide', reason: 'view', span };
    // Pad the scanned buffer so scrolling within a few pages reuses the same sites.
    const max_margin = Math.floor((MAX_SITE_SCOPE - span) / 2);
    const margin = Math.min(max_margin, Math.max(2000, Math.round(span / 2)));
    const scan_start = Math.max(0, start - margin);
    const scan_end = Math.min(n, end + margin);
    return { kind: 'window', start, end, scan_start, scan_end };
  }

  /** True when `prev`'s scanned sites already cover `next` without needing a fresh scan. */
  same_site_scan(prev, next) {
    if (!prev || !next || prev.kind !== next.kind) return false;
    if (prev.kind === 'selection') return prev.start === next.start && prev.end === next.end;
    if (prev.kind === 'window') {
      return (
        next.start >= prev.scan_start &&
        next.end <= prev.scan_end &&
        (next.end - next.start) * 4 >= prev.scan_end - prev.scan_start
      );
    }
    if (prev.kind === 'too_wide') return prev.reason === next.reason && prev.span === next.span;
    return false;
  }

  /** Re-scan scoped restriction sites when the visible window moves outside the cached buffer. */
  sync_scoped_sites() {
    if (this.syncing_sites) return;
    const state = this.store.state;
    const { record } = state;
    if (!record || record.seq.length <= SCOPED_SITE_SEQUENCE) return;
    if (!state.show_sites && state.site_scope === null) return;
    const scope = this.resolve_site_scope(state);
    if (state.all_sites !== null && this.same_site_scan(state.site_scope, scope)) return;
    this.set_restriction({}, { compute: true });
  }

  /**
   * Configure restriction sites. Every field is optional:
   * `show`, `filter` ('unique' | 'double' | 'all' | 'common'), `enzymes` (an explicit list, which switches
   * the filter to 'custom'), `hidden_enzymes` (names kept in the list but not drawn),
   * `within_selection` (only cuts inside the current selection) and `custom` (extra `{ name, site }`
   * enzymes on top of the built-in set; replaces that extra list). Prefer `add_enzyme` to add one.
   * @param {{ show?: boolean, filter?: string, enzymes?: Iterable<string>, hidden_enzymes?: Iterable<string>, within_selection?: boolean, custom?: object[] }} options
   * @param {{ compute?: boolean }} [flags]  compute site counts even while sites are hidden
   */
  set_restriction(
    { show, filter, enzymes, hidden_enzymes, within_selection, custom } = {},
    { compute = false } = {},
  ) {
    const patch = {};
    if (show !== undefined) patch.show_sites = show;
    if (filter !== undefined) patch.site_filter = filter;
    if (enzymes !== undefined) {
      // A list shows exactly those enzymes; `null` (the default) drops the list again, going
      // back to the usual filter unless one is given.
      patch.site_enzymes = new Set(enzymes ?? []);
      if (enzymes) patch.site_filter = filter ?? 'custom';
      else if (filter === undefined && this.store.state.site_filter === 'custom') {
        patch.site_filter = DEFAULT_OPTIONS.restriction.filter;
      }
    }
    if (hidden_enzymes !== undefined) patch.hidden_enzymes = new Set(hidden_enzymes);
    if (within_selection !== undefined) patch.sites_in_selection = within_selection;
    if (custom !== undefined) {
      // Throws on a bad definition before anything changes. The sites are searched again.
      const extra = extra_enzymes(custom, 'set_restriction');
      patch.enzymes = extra.enzymes;
      patch.custom_enzymes = extra.specs;
      patch.all_sites = null;
      this.options.restriction = { ...this.options.restriction, custom: extra.specs };
    }
    const next = {
      ...this.store.state,
      ...patch,
    };
    const { record } = next;
    let all_sites = next.all_sites;
    let site_scope = null;
    const scoped = Boolean(record && record.seq.length > SCOPED_SITE_SEQUENCE);
    if (scoped && (next.show_sites || compute || next.site_scope !== null)) {
      const resolved = this.resolve_site_scope(next);
      if (all_sites !== null && this.same_site_scan(next.site_scope, resolved)) {
        site_scope = next.site_scope;
      } else {
        site_scope = resolved;
        if (!resolved || resolved.kind === 'too_wide') {
          all_sites = [];
        } else {
          const range =
            resolved.kind === 'selection'
              ? { start: resolved.start, end: resolved.end }
              : { start: resolved.scan_start, end: resolved.scan_end };
          all_sites = find_sites(record.seq, {
            circular: record.topology === 'circular',
            enzymes: next.enzymes,
            range,
          });
        }
      }
    } else if (record && !all_sites && (next.show_sites || compute)) {
      all_sites = find_sites(record.seq, {
        circular: record.topology === 'circular',
        enzymes: next.enzymes,
      });
    }
    // In scoped mode `all_sites` is already scanned for the active region or selection.
    const within = scoped ? null : next.sites_in_selection ? next.selection : null;
    const hidden = next.hidden_enzymes ?? new Set();
    const chosen = all_sites
      ? select_sites(all_sites, {
          filter: next.site_filter,
          enzymes: next.site_enzymes,
          within,
        })
      : [];
    this.syncing_sites = true;
    try {
      this.store.set({
        ...patch,
        all_sites,
        site_scope,
        sites: chosen.filter((site) => !hidden.has(site.enzyme)),
      });
    } finally {
      this.syncing_sites = false;
    }
  }

  /**
   * Add extra restriction enzymes (`{ name, site }`) on top of the built-in set. A `^` in `site`
   * marks the cut; Type IIS enzymes that cut outside the site pass `cut: [top, bottom]`. The same
   * name replaces that extra (or the built-in). Returns the added enzymes.
   * @param {object|object[]} specs
   */
  add_enzymes(specs) {
    const list = Array.isArray(specs) ? specs : [specs];
    const by_name = new Map(
      (this.store.state.custom_enzymes ?? []).map((spec) => [spec.name, spec]),
    );
    const added = [];
    for (const spec of list) {
      const clean = as_custom_enzyme(spec, 'add_enzyme');
      by_name.set(clean.name, clean);
      added.push(make_enzyme(clean));
    }
    this.set_restriction({ custom: [...by_name.values()] });
    return added;
  }

  /** Add one extra enzyme; see {@link Viewer#add_enzymes}. */
  add_enzyme(spec) {
    return this.add_enzymes([spec])[0];
  }

  /** Drop an extra enzyme by name (a built-in of that name comes back). `true` when one was removed. */
  remove_enzyme(name) {
    if (typeof name !== 'string' || !name) throw new TypeError('remove_enzyme: a name');
    const current = this.store.state.custom_enzymes ?? [];
    const next = current.filter((spec) => spec.name !== name);
    if (next.length === current.length) return false;
    this.set_restriction({ custom: next });
    return true;
  }

  // ---- keyboard ------------------------------------------------------------------------------

  on_key_down(e) {
    if ($(e.target).is('input, textarea, select')) return;
    const event = e.originalEvent;
    const action = action_for(event, this.keymap);
    if (!action || !this.store.state.record) {
      if (action === 'help') this.actions.toggle_help();
      return;
    }
    const handled = this.run_shortcut(action, event);
    if (handled) e.preventDefault();
  }

  /** @returns {boolean} whether the key was consumed */
  run_shortcut(action, event) {
    const a = this.actions;
    const step = () => this.current_view?.caret_step?.() ?? 1;
    const has_native_selection = Boolean(String(window.get_selection?.() ?? ''));
    const table = {
      copy: () => {
        if (!has_native_selection) this.copy_actions.copy_via_native_event();
        return false; // leave the key to the browser so its copy event fires
      },
      copy_reverse: () => (a.copy('reverse_complement'), true),
      copy_protein: () => (a.copy('protein'), true),
      copy_fasta: () => (a.copy('fasta'), true),
      select_all: () => (a.select_all(), true),
      clear: () => this.escape(),
      find: () => (a.toggle_search(true), true),
      view_linear: () => (a.set_view('linear'), true),
      view_sequence: () => (a.set_view('sequence'), true),
      view_circular: () => (a.set_view('circular'), true),
      zoom_in: () => (a.zoom_by(ZOOM_STEP), true),
      zoom_out: () => (a.zoom_by(1 / ZOOM_STEP), true),
      zoom_selection: () => (a.zoom_selection(), true),
      zoom_fit: () => (a.zoom_fit(), true),
      toggle_restriction: () => (a.toggle_sites(), true),
      toggle_auto_features: () => (a.toggle_auto_features(), true),
      toggle_auto: () => (a.toggle_auto_features(), true),
      toggle_features: () => (a.toggle_features(), true),
      toggle_feature_list: () => (a.toggle_feature_list(), true),
      toggle_panel: () => (a.toggle_panel(), true),
      help: () => (a.toggle_help(), true),
      prev_feature: () => (a.step_feature(-1), true),
      next_feature: () => (a.step_feature(1), true),
      move_left: () => (a.move_caret(-step()), true),
      move_right: () => (a.move_caret(step()), true),
      extend_left: () => (a.move_caret(-step(), true), true),
      extend_right: () => (a.move_caret(step(), true), true),
      jump_left: () => (a.move_caret(-step() * JUMP_BASES, event.shiftKey), true),
      jump_right: () => (a.move_caret(step() * JUMP_BASES, event.shiftKey), true),
      go_start: () => (a.move_to(0, event.shiftKey), true),
      go_end: () => (a.move_to(this.store.state.record.seq.length, event.shiftKey), true),
    };
    return table[action]?.() ?? false;
  }

  /** Escape closes the topmost thing: help, search, then the selection. */
  escape() {
    const { help_open, search_open, selection } = this.store.state;
    if (help_open) this.actions.toggle_help(false);
    else if (search_open) this.actions.toggle_search(false);
    else if (selection) this.actions.clear_selection();
    else return false;
    return true;
  }

  // ---- rendering -----------------------------------------------------------------------------

  on_change(state, changed) {
    // "Only within selection" follows the selection around, and on large sequences the selection
    // defines the active restriction-site scope.
    const scoped = Boolean(state.record && state.record.seq.length > SCOPED_SITE_SEQUENCE);
    if (
      changed.has('selection') &&
      !this.syncing_sites &&
      ((state.sites_in_selection && state.all_sites) ||
        (scoped && (state.show_sites || state.site_scope !== null)))
    ) {
      this.set_restriction({}, { compute: state.site_scope !== null });
    }
    this.update(state, changed);
    // The map stays hidden while a file is loading, so draw it once, when it is actually shown.
    if (state.status !== 'ready' || !state.record) return;
    const draw = changed.has('status')
      ? new Set([...changed, 'record', 'features', 'sites', 'codons', 'zoom', 'width'])
      : changed;
    this.current_view?.render(state, draw);
  }
  update(state, changed = new Set()) {
    this.apply_ui(state.ui);
    // A file load only needs its status line redrawn. Rebuilding the map on every message
    // would freeze the spinner on the plasmid that is about to be replaced.
    if (state.status === 'loading') {
      this.overlays.update(state);
      this.$views.hide();
      return;
    }
    this.toolbar?.update(state);
    this.sync_match_dim(state.match_ids);
    this.search_bar.update(state);
    this.panel.update(state);
    this.feature_list?.update(state, changed);
    this.feature_list_fab?.update(state);
    this.download_fab?.update(state);
    this.overlays.update(state);
    this.$views.toggle(state.status === 'ready');
    this.render_banner(state);
    this.render_status(state);
  }
  /**
   * Dim every feature but the ones a search or the list filter matched, in all views at once:
   * one stylesheet keyed on `data-fid` (the views draw lazily, so styling the drawn parts won't do).
   * @param {Set<string>|null} ids
   */
  sync_match_dim(ids) {
    if (ids === this.match_dim_ids) return;
    this.match_dim_ids = ids;
    if (!this.$match_style) {
      this.match_scope = `f3-scope-${Math.random().toString(36).slice(2, 8)}`;
      this.$root.addClass(this.match_scope);
      this.$match_style = el('style').appendTo(this.$root);
    }
    this.$root.toggleClass('f3-matching', Boolean(ids));
    if (!ids) {
      this.$match_style[0].textContent = '';
      return;
    }
    const quote = (id) => `"${String(id).replace(/["\\]/g, '\\$&')}"`;
    const keep = [...ids].map((id) => `[data-fid=${quote(id)}]`).join(',');
    const root = `.${this.match_scope}.f3-matching`;
    this.$match_style[0].textContent =
      `${root} [data-fid]{opacity:.18}` + `${root} :is(${keep}){opacity:1}`;
  }
  render_banner({ warnings, warnings_dismissed }) {
    const show = warnings.length > 0 && !warnings_dismissed;
    this.$banner.toggle(show);
    if (!show) return;
    const more = warnings.length > 1 ? ` (+${warnings.length - 1} more)` : '';
    this.$banner.html(
      `<i class="${this.icon('warning')}" aria-hidden="true"></i><span>${escape_html(warnings[0])}${more}</span><button type="button" class="f3-btn f3-btn-small" data-dismiss aria-label="Dismiss"><i class="${this.icon('close')}" aria-hidden="true"></i></button>`,
    );
  }
  render_status({ record, selection, caret, detecting, auto_count, show_auto }) {
    if (!record) return this.$status.empty();
    let left = '';
    if (selection) {
      const wraps_origin = selection.end <= selection.start;
      const length = wraps_origin
        ? record.seq.length - selection.start + selection.end
        : selection.end - selection.start;
      left = `<b>${format_bp(length)}</b> selected${wraps_origin ? '' : ` · <span class="f3-num">${format_range(selection.start, selection.end)}</span>`}`;
    } else if (caret !== null) {
      left = `Position <b>${(caret + 1).toLocaleString('en-US')}</b>`;
    }
    const right = detecting
      ? `<i class="${this.icon('loading')}" aria-hidden="true"></i> Annotating features…`
      : auto_count
        ? `<i class="${this.icon('auto')} f3-auto-wand" aria-hidden="true"></i> <span class="f3-num">${auto_count}</span> auto-annotated${show_auto ? '' : ' (hidden)'}`
        : '';
    this.$status.html(`<span>${left}</span><span>${right}</span>`);
  }

  // ---- misc ----------------------------------------------------------------------------------

  focus() {
    this.$root.trigger('focus');
  }
  /** Viewer background: a CSS color, 'transparent', or null to follow the theme. */
  set_background(background) {
    this.options.background = background || null;
    apply_background(this.$root, this.options.background);
  }
  /** Selection color: any CSS color, or null to follow the theme. Live. */
  set_selection_color(color) {
    this.options.selection_color = color || null;
    apply_selection_color(this.$root, this.options.selection_color);
  }
  set_theme(theme) {
    this.options.theme = theme;
    apply_theme(this.$root, theme);
    apply_selection_color(this.$root, this.options.selection_color);
    this.store.set({ settings: this.snapshot_settings() });
  }

  /**
   * Show or hide single controls at runtime: `set_ui({ search: false, view_switcher: ['linear'] })`.
   * Parts left out keep their current value; read the result with `get_ui()`.
   */
  set_ui(patch = {}) {
    this.options.ui = { ...this.options.ui, ...patch };
    this.store.set({ ui: resolve_ui(this.options.ui) });
    if (this.store.state.ui.search === false) this.actions.toggle_search(false);
    if (this.store.state.ui.help === false) this.actions.toggle_help(false);
  }

  /** Reflect `state.ui` as classes on the root; the stylesheet hides what is switched off. */
  apply_ui(ui) {
    this.$root.toggleClass('f3-zoom-disabled', this.options.zoom_enabled === false);
    this.$root.toggleClass('f3-rotation-disabled', this.options.rotation_enabled === false);
    this.$root.toggleClass('f3-selection-disabled', this.options.selection_enabled === false);
    if (this.ui_applied === ui) return;
    this.ui_applied = ui;
    for (const part of UI_PARTS) {
      this.$root.toggleClass(`f3-ui-off-${part.replace(/_/g, '-')}`, !ui[part]);
    }
    // With every toolbar component switched off, the empty bar goes too.
    const bar_parts = [
      'record_info',
      'view_switcher',
      'search',
      'download',
      'panel_button',
      'help',
      'settings',
    ];
    this.$root.toggleClass(
      'f3-ui-no-toolbar',
      bar_parts.every((part) => !ui[part]),
    );
  }

  /** Fire a DOM event (`fivethree:<name>` with `:` for the dots, bubbling, payload in `detail`) and the matching option callback. */
  emit(name, payload) {
    for (const key of callback_keys(name)) {
      const callback = this.options[key];
      if (typeof callback === 'function') {
        // A callback may also veto a cancelable event by returning `false`.
        if (callback.call(this.$element[0], payload) === false) payload?.preventDefault?.();
        break;
      }
    }
    this.$element.trigger(dom_event_name(name), [payload]);
  }

  /**
   * Fire an event the listener can cancel: `detail.preventDefault()` (or `return false` from the
   * `on_<name>` callback). Returns `false` if somebody did.
   */
  emit_cancelable(name, payload) {
    let prevented = false;
    const detail = {
      ...payload,
      preventDefault() {
        prevented = true;
      },
      get defaultPrevented() {
        return prevented;
      },
    };
    this.emit(name, detail);
    return !prevented;
  }
  destroy() {
    this.load_token++;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.ready_frame);
    else clearTimeout(this.ready_frame);
    this.detector.terminate();
    this.cleanups.forEach((fn) => fn());
    this.current_view?.destroy();
    this.toolbar?.destroy();
    this.search_bar.destroy();
    this.panel.destroy();
    this.feature_list?.destroy();
    this.feature_list_fab?.destroy();
    this.download_fab?.destroy();
    this.overlays.destroy();
    this.toast.destroy();
    this.$root.off('.fivethree').remove();
  }
}
