/**
 * The viewer's public events, in one place.
 *
 * Every event goes through `Viewer.emit(name, payload)`, which calls the `on_<name>` option
 * callback and fires a bubbling `fivethree:<name>` DOM event (payload in `detail`). `<fivethree-view>`
 * re-fires each one under its plain name (`feature.hover`; the option callback is `on_feature_hover`).
 * A range in a payload uses 1-based inclusive `start` and `end` (like GenBank). `end` before
 * `start` wraps the origin. The stored feature keeps 0-based half-open `start` / `end`.
 *
 * | Event               | Fires when                                          | Payload                         |
 * | ------------------- | --------------------------------------------------- | ------------------------------- |
 * | `ready`             | the viewer is built and its first file (if any) is shown | `{ record }` (`null` if none) |
 * | `load`              | a file has been parsed and shown                    | `{ record }`                    |
 * | `error`             | a file could not be loaded                          | `{ error, context? }`           |
 * | `view.change`        | the view switches                                   | `{ view }`                      |
 * | `selection.change`            | the selection changes (every step of a drag)        | range without `sequence`, or `null` |
 * | `selection.end`         | the selection settles (pointer up, key, API call)   | range detail or `null`          |
 * | `feature.select`     | a feature becomes the selection                     | `{ feature, selection }`        |
 * | `caret.change`             | the caret moves                                     | `{ position, base }` or `null`  |
 * | `feature.hover`      | the pointer enters or leaves a feature              | `{ feature, event }`            |
 * | `site.hover`         | the pointer enters or leaves a restriction site     | `{ site, event }`               |
 * | `feature.click`      | a feature is clicked                                | `{ feature, event }`            |
 * | `feature.dblclick`   | a feature is double-clicked                         | `{ feature, event }`            |
 * | `zoom.change`              | the Linear zoom changes (once per frame)            | `{ zoom }` px per base or null  |
 * | `rotation.change`          | the Circular rotation changes (once per frame)      | `{ rotation }` degrees, [0, 360) in tenths |
 * | `record.change`            | another record of a multi-record file is shown      | `{ index, record }`             |
 * | `annotate.done`            | auto-annotation has finished                         | `{ features }`                  |
 * | `feature.add`        | features were added through the API                 | `{ features }`                  |
 * | `feature.change`       | a feature was changed (`f.name = ...`, `update_feature`) | `{ feature, changes }`        |
 * | `feature.remove`     | a feature was removed through the API               | `{ feature }`                   |
 * | `layer.change`       | a layer or its annotations changed (API)            | `{ layer, change, annotations? }` |
 * | `annotation.click`   | an annotation of a layer is clicked                 | `{ annotation }`                |
 * | `track.change`       | a data track was added, updated or removed (API)    | `{ track, change }`             |
 * | `restriction.change`       | the restriction display settings change             | what `get_restriction()` returns |
 * | `orf.change`               | the ORF settings change                             | what `get_orf()` returns (the frames are `get_orfs()`) |
 * | `feature.color`      | per-residue colors were set or cleared on a feature  | `{ feature, color, codon_color }` |
 * | `feature.visibility` | the feature display settings change                 | what `get_feature_visibility()` returns |
 * | `copy.done`            | something was copied                                | `{ kind, text, ... }`           |
 * | `download.done`        | something was downloaded                            | `{ kind, file_name }`           |
 * | `settings.change`    | a display setting or visible control changes        | `{ changed, settings }`         |
 * | `load.before`        | something is about to be opened (cancelable)        | `{ source, input, file, url, ... }` |
 * | `load.error`         | a file could not be loaded                          | `{ error, source, url, file_name, format }` |
 * | `file.drop`          | a file is dropped on the viewer (cancelable)        | `{ file, files, event }`        |
 * @module ui/events
 */
import { site_range } from './selection.js';
import { to_one_based } from '../core/coords.js';
import { slice_circular } from '../core/dna.js';
import { find_feature } from '../core/featureFilter.js';
import { copy_sequences } from '../core/featureSequences.js';
import { feature_by_id } from '../core/featureIndex.js';
import { feature_length } from '../core/model.js';

export const EVENTS = Object.freeze([
  'ready',
  'load',
  'error',
  'view.change',
  'selection.change',
  'selection.end',
  'feature.select',
  'caret.change',
  'feature.hover',
  'site.hover',
  'feature.click',
  'feature.dblclick',
  'zoom.change',
  'rotation.change',
  'record.change',
  'annotate.done',
  'feature.add',
  'feature.remove',
  'feature.change',
  'layer.change',
  'annotation.click',
  'track.change',
  'restriction.change',
  'orf.change',
  'feature.visibility',
  'feature.color',
  'copy.done',
  'download.done',
  'settings.change',
  'load.before',
  'load.error',
  'file.drop',
]);

/** Events whose `detail` has `preventDefault()`: calling it stops what was about to happen. */
export const CANCELABLE = Object.freeze(['load.before', 'file.drop']);

/** Option keys that can hold the callback for an event. */
export const callback_keys = (name) => [`on_${name.replace(/\./g, '_')}`];

/** The bubbling DOM event for an event: `feature.hover` -> `fivethree:feature:hover` (a dot would be a namespace to the `$` helper). */
export const dom_event_name = (name) => `fivethree:${name.replace(/\./g, ':')}`;
/** The public name for a `fivethree:...` DOM event. */
export const public_event_name = (type) => type.slice('fivethree:'.length).replace(/:/g, '.');

// ---- payloads --------------------------------------------------------------------------------

/**
 * A selection in public coordinates: 1-based inclusive `start` / `end` (a selection across the
 * origin has `end < start`), the length and the bases.
 * @returns {object|null}
 */
export function range_detail(record, selection) {
  const summary = range_summary(record, selection);
  return (
    summary && { ...summary, sequence: slice_circular(record.seq, selection.start, selection.end) }
  );
}

/** `range_detail` without the bases: cheap enough to send at every step of a drag. */
export function range_summary(record, selection) {
  if (!record || !selection) return null;
  const span = to_one_based(selection, {
    length: record.seq.length,
    circular: true,
  });
  return {
    ...span,
    feature_id: selection.feature_id ?? null,
  };
}

/** A feature as it is stored, plus its total `length`. Position for callers is `feature.range`. */
export const feature_detail = (feature) =>
  feature &&
  copy_sequences(feature, {
    ...feature,
    length: feature_length(feature),
  });

/**
 * A restriction site for callers: `start` and `end` are 1-based inclusive (wrapping the circular
 * origin when `record_length` is given), `cut_after` is the 1-based base immediately before the
 * top-strand cut (matching `add_annotation({ kind: 'junction', after })`), and `cut` remains the
 * stored 0-based index for backward compatibility.
 */
export function site_detail(site, record_length = 0) {
  if (!site) return null;
  const raw_end = site.start + site.length;
  const wraps_origin = Boolean(record_length && raw_end > record_length);
  const end = wraps_origin ? ((raw_end - 1) % record_length) + 1 : raw_end;
  const cut_after =
    site.cut !== undefined
      ? site.cut === 0 && record_length
        ? record_length
        : site.cut
      : undefined;
  return {
    ...site,
    start: site.start + 1,
    end,
    wraps_origin,
    ...(cut_after !== undefined ? { cut_after } : {}),
  };
}

// ---- state-derived events ----------------------------------------------------------------------

// The grouped settings, in the shape `set_restriction()` / `set_orf()` / `set_feature_visibility()`
// take; `get_restriction()` etc. and the events of the same name hand out exactly this.
const RESTRICTION_KEYS = [
  'show_sites',
  'site_filter',
  'site_enzymes',
  'hidden_enzymes',
  'sites_in_selection',
  'custom_enzymes',
];
export const restriction_of = (state) => ({
  show: state.show_sites,
  filter: state.site_filter,
  enzymes: [...state.site_enzymes],
  hidden_enzymes: [...state.hidden_enzymes],
  within_selection: state.sites_in_selection,
  custom: [...(state.custom_enzymes ?? [])],
});
const ORF_KEYS = [
  'show_orfs',
  'orf_min_length',
  'orf_require_start',
  'orf_strands',
  'orf_skip_contained',
];
export const orf_of = (state) => ({
  show: state.show_orfs,
  min_length: state.orf_min_length,
  require_start: state.orf_require_start,
  strands: state.orf_strands,
  skip_contained: state.orf_skip_contained,
});
const FEATURE_VISIBILITY_KEYS = ['show_file', 'show_auto', 'hidden_kinds', 'hidden_ids'];
export const feature_visibility_of = (state) => ({
  file: state.show_file,
  auto: state.show_auto,
  hide: [...state.hidden_kinds],
  hide_ids: [...state.hidden_ids],
});

/**
 * Events that simply mirror part of the state. Each fires when one of `keys` changes.
 * `coalesce` sends at most one per animation frame (the latest value), for things a wheel or a
 * slider can change hundreds of times a second; `unique` skips a change whose payload is the same
 * as the one sent last (a file load resets these settings without the user changing anything).
 */
const DERIVED = [
  {
    name: 'caret.change',
    keys: ['caret'],
    payload: ({ caret }) => (caret === null ? null : { position: caret, base: caret + 1 }),
  },
  { name: 'zoom.change', keys: ['zoom'], coalesce: true, payload: ({ zoom }) => ({ zoom }) },
  {
    name: 'rotation.change',
    keys: ['rotation'],
    coalesce: true,
    payload: ({ rotation }) => ({ rotation }),
  },
  { name: 'restriction.change', keys: RESTRICTION_KEYS, unique: true, payload: restriction_of },
  { name: 'orf.change', keys: ORF_KEYS, unique: true, payload: orf_of },
  {
    name: 'feature.visibility',
    keys: FEATURE_VISIBILITY_KEYS,
    unique: true,
    payload: feature_visibility_of,
  },
];

/** Every display setting in one flat object, for `settings.change`. */
const settings_of = (state) => ({
  view: state.view,
  theme: state.settings.theme,
  color_bases: state.settings.color_bases,
  use_file_colors: state.settings.use_file_colors,
  feature_colors: { ...state.settings.feature_colors },
  translations: state.show_translations,
  complement: state.show_complement,
  strand_gap: state.strand_gap,
  rotation: state.rotation,
  panel: state.panel_open,
  feature_list: state.feature_list_open,
  ui: { ...state.ui },
});
const SETTINGS_KEYS = [
  'view',
  'settings',
  'show_translations',
  'show_complement',
  'strand_gap',
  'rotation',
  'panel_open',
  'feature_list_open',
  'ui',
];

const next_frame = (fn) =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16);
const cancel_frame = (id) =>
  typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id);

function bind_state_events(viewer) {
  const { store } = viewer;
  const sent = new Map(); // name -> JSON of the last payload, for `unique` events
  const frames = new Map(); // name -> pending frame id
  const latest = new Map(); // name -> payload waiting for that frame
  for (const spec of DERIVED) {
    if (spec.unique) sent.set(spec.name, JSON.stringify(spec.payload(store.state)));
  }
  const send = (name, payload) => viewer.emit(name, payload);
  const queue = (name, payload) => {
    latest.set(name, payload);
    if (frames.has(name)) return;
    frames.set(
      name,
      next_frame(() => {
        frames.delete(name);
        send(name, latest.get(name));
      }),
    );
  };
  // `settings.change`: one event for any display setting, with just what differs from the last one.
  let last_settings = settings_of(store.state);
  const send_settings = () => {
    const now = settings_of(store.state);
    const diff = {};
    for (const key of Object.keys(now)) {
      if (JSON.stringify(now[key]) !== JSON.stringify(last_settings[key])) diff[key] = now[key];
    }
    last_settings = now;
    if (Object.keys(diff).length) send('settings.change', { changed: diff, settings: now });
  };
  const unsubscribe = store.subscribe((state, changed) => {
    if (SETTINGS_KEYS.some((key) => changed.has(key))) {
      if (!frames.has('settingschange')) {
        frames.set(
          'settingschange',
          next_frame(() => {
            frames.delete('settingschange');
            send_settings();
          }),
        );
      }
    }
    for (const spec of DERIVED) {
      if (!spec.keys.some((key) => changed.has(key))) continue;
      const payload = spec.payload(state);
      if (spec.unique) {
        const json = JSON.stringify(payload);
        if (sent.get(spec.name) === json) continue;
        sent.set(spec.name, json);
      }
      (spec.coalesce ? queue : send)(spec.name, payload);
    }
  });
  return () => {
    unsubscribe();
    for (const id of frames.values()) cancel_frame(id);
    frames.clear();
  };
}

// ---- pointer events ------------------------------------------------------------------------------

/** What counts as "a feature" under the pointer: bars and labels in every view and the list rows. */
const FEATURE = '[data-fid]:not(input):not([data-action])';
const SITE = '[data-site]';

function bind_pointer_events(viewer) {
  const root = viewer.$root[0];
  const { store } = viewer;
  const feature_at = (target) => {
    const id = target?.closest?.(FEATURE)?.getAttribute('data-fid');
    if (!id) return null;
    return feature_by_id(store.state.features, id) ?? find_feature(store.state, id) ?? null;
  };
  const site_at = (target) => {
    const node = target?.closest?.(SITE);
    if (!node) return null;
    const [start, end] = site_range(node);
    const enzyme = node.getAttribute('data-enzyme');
    return (
      store.state.sites.find(
        (s) => s.start === start && s.start + s.length === end && (!enzyme || s.enzyme === enzyme),
      ) ?? null
    );
  };

  // Hover reports changes only: moving over the pieces of one feature is a single "enter", and
  // leaving the viewer (`target` null) is a "leave" for whatever was hovered.
  const hovered = { feature: null, site: null };
  const hover = (target, event) => {
    const feature = feature_at(target);
    if (feature !== hovered.feature) {
      hovered.feature = feature;
      viewer.emit('feature.hover', { feature: feature_detail(feature), event });
    }
    const site = site_at(target);
    if (site !== hovered.site) {
      hovered.site = site;
      viewer.emit('site.hover', {
        site: site_detail(site, store.state.record?.seq.length ?? 0),
        event,
      });
    }
  };
  const press = (name) => (event) => {
    const feature = feature_at(event.target);
    if (feature) viewer.emit(name, { feature: feature_detail(feature), event });
  };
  const on_over = (event) => hover(event.target, event);
  const on_leave = (event) => hover(null, event);
  const on_click = press('feature.click');
  const on_dblclick = press('feature.dblclick');
  root.addEventListener('mouseover', on_over);
  root.addEventListener('mouseleave', on_leave);
  root.addEventListener('click', on_click);
  root.addEventListener('dblclick', on_dblclick);
  return () => {
    root.removeEventListener('mouseover', on_over);
    root.removeEventListener('mouseleave', on_leave);
    root.removeEventListener('click', on_click);
    root.removeEventListener('dblclick', on_dblclick);
  };
}

/**
 * Start the events that are derived from the state or from the pointer. (The ones tied to one
 * action, like `select` or `load`, are emitted where that action happens.)
 * @param {import('./viewer.js').Viewer} viewer
 * @returns {() => void} stop
 */
export function bind_events(viewer) {
  const stops = [bind_state_events(viewer), bind_pointer_events(viewer)];
  return () => stops.forEach((stop) => stop());
}
