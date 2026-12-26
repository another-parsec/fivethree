/**
 * Public `<fivethree-view>` method table (`METHODS`) and return-value method names (`GETTERS`).
 * Full signatures and docs live in `types/index.d.ts` and `README.md`.
 * @module ui/plugin
 */
import { to_one_based, to_zero_based } from '../core/coords.js';
import { reverse_complement, slice_circular } from '../core/dna.js';
import { find as find_matches } from '../core/search.js';
import { translate } from '../core/translate.js';
import { find_feature, sequence_features, state_orfs } from '../core/featureFilter.js';
import { match_features } from '../core/featureQuery.js';
import {
  feature_visibility_of,
  orf_of,
  range_detail,
  restriction_of,
  site_detail,
} from './events.js';

export const METHODS = {
  load: (viewer, input, options) => viewer.load(input, options),
  load_url: (viewer, url) => viewer.load_url(url),
  set_view: (viewer, view) => viewer.set_view(view),
  get_view: (viewer) => viewer.store.state.view,

  // 1-based inclusive; end < start wraps a circular origin.
  select(viewer, start, end) {
    const length = viewer.store.state.record?.seq.length ?? 0;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < 1) {
      throw new TypeError('select(start, end) expects 1-based integer positions');
    }
    if (start > length || end > length) {
      throw new RangeError(`select: positions must be within 1..${length}`);
    }
    viewer.with_api_selection(() => viewer.actions.select_range(start - 1, end));
  },
  select_feature(viewer, id) {
    if (!METHODS.get_feature(viewer, id)) return false;
    viewer.with_api_selection(() => viewer.actions.select_feature(id));
    return true;
  },
  // 1-based inclusive; omits both args to use the current selection or full record.
  get_sequence(viewer, start, end) {
    const { record, selection } = viewer.store.state;
    if (!record) return null;
    const length = record.seq.length;
    let from;
    let to;
    if (start === undefined && end === undefined) {
      from = selection ? selection.start : 0;
      to = selection ? selection.end : length;
    } else {
      const bad = (n) => !Number.isInteger(n) || n < 1 || n > length;
      if (bad(start) || bad(end)) {
        throw new RangeError(`get_sequence(start, end): 1-based integers within 1..${length}`);
      }
      ({ start: from, end: to } = to_zero_based({ start, end }, length, true));
    }
    const span = to_one_based({ start: from, end: to }, { length, circular: true });
    const dna = slice_circular(record.seq, from, to);
    return {
      ...span,
      dna,
      reverse_complement: reverse_complement(dna),
      protein: translate(dna),
    };
  },
  find(viewer, query, options = {}) {
    const { record } = viewer.store.state;
    if (!record) return [];
    const n = record.seq.length;
    const circular = record.topology === 'circular';
    return find_matches(record.seq, query, {
      ...options,
      circular,
    }).map((h) => ({
      ...to_one_based(h, { length: n, circular }),
      strand: h.strand,
      identity: h.identity,
      coverage: h.coverage,
      ...(h.protein ? { protein: true } : {}),
    }));
  },

  get_feature: (viewer, id) => find_feature(viewer.store.state, id) ?? null,
  add_feature: (viewer, spec) => viewer.add_features([spec])[0],
  add_features: (viewer, specs) => viewer.add_features(specs),
  update_feature: (viewer, id, patch) => viewer.update_feature(id, patch),
  remove_feature: (viewer, id) => viewer.remove_feature(id),

  add_layer: (viewer, spec) => viewer.add_layer(spec),
  remove_layer: (viewer, id) => viewer.remove_layer(id),
  set_layer_visibility: (viewer, id, visible) => viewer.set_layer_visibility(id, visible),
  get_layers: (viewer) => viewer.get_layers(),
  add_annotation: (viewer, layer_id, spec) => viewer.add_annotations(layer_id, [spec])[0],
  add_annotations: (viewer, layer_id, specs) => viewer.add_annotations(layer_id, specs),
  update_annotation: (viewer, id, patch) => viewer.update_annotation(id, patch),
  remove_annotation: (viewer, id) => viewer.remove_annotation(id),

  add_track: (viewer, spec) => viewer.add_track(spec),
  update_track: (viewer, id, patch) => viewer.update_track(id, patch),
  remove_track: (viewer, id) => viewer.remove_track(id),
  set_track_visibility: (viewer, id, visible) => viewer.set_track_visibility(id, visible),
  get_tracks: (viewer) => viewer.get_tracks(),

  clear_selection: (viewer) => viewer.with_api_selection(() => viewer.actions.clear_selection()),
  set_selection_enabled: (viewer, enabled) => viewer.set_selection_enabled(enabled),
  get_selection_enabled: (viewer) => viewer.options.selection_enabled,
  get_selection: (viewer) => range_detail(viewer.store.state.record, viewer.store.state.selection),

  get_record: (viewer) => viewer.store.state.record,
  get_options: (viewer) => ({ ...viewer.options }),
  get_features(viewer, query) {
    const state = viewer.store.state;
    if (!state.record) return [];
    const pool = sequence_features(state);
    return match_features(pool, query ?? {}, {
      length: state.record.seq.length,
      circular: state.record.topology === 'circular',
      visible_ids: new Set(state.features.map((f) => f.id)),
    });
  },
  get_features_by_type: (viewer, type) => METHODS.get_features(viewer, { type }),
  get_features_by_name: (viewer, name) => METHODS.get_features(viewer, { name }),
  get_features_by_category: (viewer, category) => METHODS.get_features(viewer, { category }),

  get_sites(viewer) {
    const n = viewer.store.state.record?.seq.length ?? 0;
    return viewer.store.state.sites.map((s) => site_detail(s, n));
  },
  set_restriction: (viewer, options) => viewer.set_restriction(options),
  get_restriction: (viewer) => restriction_of(viewer.store.state),
  add_enzyme: (viewer, spec) => viewer.add_enzyme(spec),
  add_enzymes: (viewer, specs) => viewer.add_enzymes(specs),
  remove_enzyme: (viewer, name) => viewer.remove_enzyme(name),

  set_feature_visibility: (viewer, options) => viewer.set_feature_visibility(options),
  get_feature_visibility: (viewer) => feature_visibility_of(viewer.store.state),

  set_orf: (viewer, options) => viewer.set_orf(options),
  get_orf: (viewer) => orf_of(viewer.store.state),
  get_orfs(viewer) {
    viewer.set_orf({ compute: true });
    return state_orfs(viewer.store.state);
  },

  set_complement: (viewer, show) => viewer.set_complement(show),
  get_complement: (viewer) => viewer.store.state.show_complement,
  set_strand_gap: (viewer, gap) => viewer.set_strand_gap(gap),
  get_strand_gap: (viewer) => viewer.store.state.strand_gap,
  set_shortcuts: (viewer, overrides) => viewer.set_shortcuts(overrides),
  get_shortcuts: (viewer) => viewer.get_shortcuts(),
  set_messages: (viewer, overrides) => viewer.set_messages(overrides),
  get_messages: (viewer) => viewer.get_messages(),
  set_zoom: (viewer, zoom) => viewer.set_zoom(zoom, { force: true }),
  get_zoom: (viewer) => viewer.store.state.zoom,
  set_rotation_enabled: (viewer, enabled) => viewer.set_rotation_enabled(enabled),
  get_rotation_enabled: (viewer) => viewer.options.rotation_enabled,
  set_zoom_enabled: (viewer, enabled) => viewer.set_zoom_enabled(enabled),
  get_zoom_enabled: (viewer) => viewer.options.zoom_enabled,
  set_min_zoom: (viewer, min) => viewer.set_min_zoom(min),
  get_min_zoom: (viewer) => viewer.options.min_zoom,
  set_max_zoom: (viewer, max) => viewer.set_max_zoom(max),
  get_max_zoom: (viewer) => viewer.options.max_zoom,
  set_infinite: (viewer, enabled) => viewer.set_infinite(enabled),
  get_infinite: (viewer) => viewer.options.infinite,
  set_drop_files: (viewer, allow) => viewer.set_drop_files(allow),
  get_drop_files: (viewer) => viewer.options.drop_files,
  set_readonly: (viewer, flag) => viewer.set_readonly(flag),
  get_readonly: (viewer) => viewer.options.readonly,
  set_toolbar_items: (viewer, items) => viewer.set_toolbar_items(items),
  get_toolbar_items: (viewer) => viewer.options.toolbar_items,
  set_feature_height: (viewer, height) => viewer.set_feature_height(height),
  get_feature_height: (viewer) => viewer.options.feature_height,
  set_rotation: (viewer, degrees) => viewer.set_rotation(degrees),
  get_rotation: (viewer) => viewer.store.state.rotation,
  set_translations: (viewer, show) => viewer.set_translations(show),
  get_translations: (viewer) => viewer.store.state.show_translations,
  set_theme: (viewer, theme) => viewer.set_theme(theme),
  get_theme: (viewer) => viewer.snapshot_settings().theme,
  set_selection_color: (viewer, color) => viewer.set_selection_color(color),
  get_selection_color: (viewer) => viewer.options.selection_color ?? null,
  set_background: (viewer, background) => viewer.set_background(background),
  get_background: (viewer) => viewer.options.background ?? null,
  set_ui: (viewer, patch) => viewer.set_ui(patch),
  get_ui: (viewer) => ({ ...viewer.store.state.ui }),
  annotate: (viewer, options) => viewer.annotate(options),
  copy: (viewer, kind) => viewer.actions.copy(kind),
  focus: (viewer) => viewer.focus(),
  destroy: null, // handled by <fivethree-view> to release the instance
};

export const GETTERS = new Set([
  ...Object.keys(METHODS).filter((name) => name.startsWith('get_')),
  'add_feature',
  'add_features',
  'add_enzyme',
  'add_enzymes',
  'update_feature',
  'remove_feature',
  'remove_enzyme',
  'add_layer',
  'remove_layer',
  'set_layer_visibility',
  'add_annotation',
  'add_annotations',
  'update_annotation',
  'remove_annotation',
  'add_track',
  'update_track',
  'remove_track',
  'set_track_visibility',
  'select_feature',
  'find',
]);
