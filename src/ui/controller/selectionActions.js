/**
 * Selection and caret behavior. The model is a text-editor-like caret: `anchor` stays put,
 * `caret` moves, and the selection is the range between them. Positions are between bases
 * (0..length).
 * @module ui/controller/selectionActions
 */
import { find_feature } from '../../core/featureFilter.js';
import { derive_selection } from './derive.js';
import { feature_detail, range_detail, range_summary } from '../events.js';
import { feature_by_id } from '../../core/featureIndex.js';
import { annotation_detail, resolve_layer } from '../../core/layers.js';
import { longest_open } from '../../core/selectionInfo.js';

/**
 * @param {import('../viewer.js').Viewer} viewer
 */
export function create_selection_actions(viewer) {
  const { store } = viewer;
  const length = () => store.state.record?.seq.length ?? 0;
  const clamp = (position) => Math.max(0, Math.min(length(), position));

  // While the pointer is down every step of a drag is a `select`; `selectend` waits for the release.
  let selecting = false;
  let drag_head = null; // last base under a circular drag
  let drag_total = 0; // signed bases travelled around the ring from the anchor
  const settle = () =>
    viewer.emit('selection.end', range_detail(store.state.record, store.state.selection));

  /** Commit a selection and everything derived from it. */
  function commit({
    anchor,
    caret,
    selection,
    read_strand = null,
    read_frame = null,
    reveal = true,
    extra = null,
  }) {
    const next = {
      ...store.state,
      anchor,
      caret,
      selection,
      read_strand,
      read_frame,
    };
    store.set({
      anchor,
      caret,
      selection,
      read_strand,
      read_frame,
      ...extra,
      ...derive_selection(next),
    });
    if (reveal && caret !== null) viewer.current_view?.reveal(Math.min(caret, length() - 1));
    viewer.emit('selection.change', range_summary(store.state.record, selection));
    if (!selecting) settle();
  }
  const range_selection = (anchor, caret) =>
    anchor === caret
      ? null
      : {
          start: Math.min(anchor, caret),
          end: Math.max(anchor, caret),
        };
  const actions = {
    /** Pointer went down on base `base`: place the caret, or extend with Shift. */
    begin_select(base, extend) {
      selecting = true;
      drag_head = null;
      drag_total = 0;
      const { anchor } = store.state;
      if (extend && anchor !== null) {
        const head = base >= anchor ? base + 1 : base;
        commit({
          anchor,
          caret: head,
          selection: range_selection(anchor, head),
        });
      } else {
        commit({
          anchor: base,
          caret: base,
          selection: null,
        });
      }
    },
    /** The pointer was released: the selection is final. */
    end_select() {
      if (!selecting) return;
      selecting = false;
      settle();
    },
    /** Dragging from base `anchor_base` to base `head_base`, both inclusive. */
    drag_select(anchor_base, head_base, wraps = false) {
      const n = length();
      if (wraps && n > 1) {
        // Follow the pointer around the ring: the side taken first is kept, even past the
        // origin or the opposite point, instead of flipping to the shorter arc.
        let step = head_base - (drag_head ?? anchor_base);
        if (step > n / 2) step -= n;
        else if (step < -n / 2) step += n;
        drag_head = head_base;
        drag_total = Math.max(1 - n, Math.min(n - 1, drag_total + step));
        const mod = (v) => ((v % n) + n) % n;
        const forward = drag_total >= 0;
        const anchor = forward ? anchor_base : anchor_base + 1;
        const caret = mod(forward ? anchor_base + drag_total + 1 : anchor_base + drag_total);
        const start = forward ? anchor : caret;
        const end = forward ? caret : mod(anchor);
        commit({
          anchor: mod(anchor),
          caret,
          selection: start === end ? null : { start: mod(start), end },
        });
        return;
      }
      const forward = head_base >= anchor_base;
      const anchor = forward ? anchor_base : anchor_base + 1;
      const caret = forward ? head_base + 1 : head_base;
      commit({
        anchor,
        caret,
        selection: range_selection(anchor, caret),
      });
    },
    /**
     * Select a range. An end at or before the start (or past the end of the sequence) wraps over
     * the origin of a circular sequence. `read_strand` reads it on that strand (default: forward).
     */
    select_range(start, end, read_strand = null, extend = false, extra = null) {
      if (extend && end > start && actions.extend_to(start, end)) return;
      const wrapped = end > length() ? end - length() : end;
      commit({
        anchor: start,
        caret: wrapped,
        selection:
          wrapped === start
            ? null
            : {
                start,
                end: wrapped,
              },
        read_strand,
        extra,
      });
    },
    /**
     * Select a restriction site: its recognition range, remembered as that enzyme's site so the
     * panel can show where it cuts. Shift-click just grows the selection.
     */
    select_site(start, end, enzyme, extend = false) {
      if (extend && end > start && actions.extend_to(start, end)) return;
      const { sites, all_sites } = store.state;
      const site = [...(sites ?? []), ...(all_sites ?? [])].find(
        (s) => s.start === start && s.start + s.length === end && (!enzyme || s.enzyme === enzyme),
      );
      if (!site) return actions.select_range(start, end);
      const wrapped = end > length() ? end - length() : end;
      commit({
        anchor: start,
        caret: wrapped,
        selection: {
          start,
          end: wrapped,
          site: {
            enzyme: site.enzyme,
            cut: site.cut,
            overhang: site.overhang,
            strand: site.strand,
          },
        },
      });
      if (!store.state.panel_open) store.set({ panel_open: true });
    },
    /** Shift-click: grow the current selection (or caret) to also cover [start, end). */
    extend_to(start, end) {
      const { selection, caret } = store.state;
      if (selection && selection.end <= selection.start) return false; // wraps the origin
      const from = selection ? selection.start : caret;
      const to = selection ? selection.end : caret;
      if (from === null || from === undefined) return false;
      actions.select_range(Math.min(from, start), Math.max(to, end));
      return true;
    },
    select_feature(id, extend = false, extra = null) {
      const feature = feature_by_id(store.state.features, id) ?? find_feature(store.state, id);
      if (!feature) return;
      if (extend && actions.extend_to(feature.start, feature.end)) return;
      commit({
        reveal: false, // selecting a feature never moves the view; double click frames it
        extra,
        anchor: feature.start,
        caret: feature.end,
        selection: {
          start: feature.start,
          end: feature.end,
          feature_id: id,
          strand: feature.strand,
        },
      });
      if (!store.state.panel_open)
        store.set({
          panel_open: true,
        });
      viewer.emit('feature.select', {
        feature: feature_detail(feature),
        selection: range_detail(store.state.record, store.state.selection),
      });
    },
    /**
     * Click on an annotation of a layer: a region becomes the selection, a junction puts the
     * caret on its boundary. Always reported through `annotation.click`.
     */
    select_annotation(id, extend = false, event = null) {
      const { layers } = store.state;
      const layer = layers?.find((l) => l.items.some((i) => i.id === id));
      if (!layer) return;
      const item = resolve_layer(layer, (fid) => find_feature(store.state, fid)).find(
        (i) => i.id === id,
      );
      if (!item) return;
      if (item.kind === 'junction') actions.move_to(item.at);
      else if (item.segments?.length) {
        const last = item.segments[item.segments.length - 1];
        actions.select_range(item.segments[0].start, last.end, null, extend);
      }
      viewer.emit('annotation.click', { annotation: annotation_detail(item, length()), event });
    },
    select_all() {
      if (length()) actions.select_range(0, length());
    },
    clear_selection() {
      const { caret } = store.state;
      commit({
        anchor: caret,
        caret,
        selection: null,
      });
    },
    /** Move the caret by `delta` bases; with `extend`, grow the selection instead. */
    move_caret(delta, extend = false) {
      if (!length()) return;
      const { caret, anchor } = store.state;
      const from = caret ?? 0;
      const head = clamp(from + delta);
      const fixed = extend ? (anchor ?? from) : head;
      commit({
        anchor: fixed,
        caret: head,
        selection: range_selection(fixed, head),
      });
    },
    move_to(position, extend = false) {
      actions.move_caret(clamp(position) - (store.state.caret ?? 0), extend);
    },
    /** Jump to the previous (-1) or next (+1) feature, wrapping around. */
    step_feature(direction) {
      const features = [...store.state.features].sort((a, b) => a.start - b.start);
      if (!features.length) return;
      const here = store.state.selection ? store.state.selection.start : (store.state.caret ?? -1);
      const next =
        direction > 0
          ? (features.find((f) => f.start > here) ?? features[0])
          : ([...features].reverse().find((f) => f.start < here) ?? features[features.length - 1]);
      actions.select_feature(next.id);
    },
    /**
     * Translate the selected DNA on `strand` (1 or -1) in frame 0, 1 or 2 (+1, +2, +3).
     * A new selection forgets this and a coding feature goes back to its own translation.
     */
    set_reading(strand, frame) {
      const { selection, anchor, caret, info, read_strand, read_frame } = store.state;
      if (!selection || !info) return;
      const next_strand = strand === -1 ? -1 : 1;
      const next_frame = frame === 1 || frame === 2 ? frame : 0;
      // Already this frame, including a coding feature still on its own translation.
      if (read_strand === next_strand && read_frame === next_frame) return;
      if (
        (read_strand === null || read_strand === undefined) &&
        (read_frame === null || read_frame === undefined) &&
        info.strand === next_strand &&
        info.frame === next_frame
      )
        return;
      commit({
        anchor,
        caret,
        selection,
        read_strand: next_strand,
        read_frame: next_frame,
      });
    },
    /** Narrow the current selection to the DNA span of the active frame's longest open stretch. */
    select_orf() {
      const { record, selection, info } = store.state;
      if (!record || !selection || !info?.protein) return false;
      const span = longest_open(info.protein);
      if (!span.length) return false;
      const strand = info.strand === -1 ? -1 : 1;
      const frame = info.frame === 1 || info.frame === 2 ? info.frame : 0;
      const dna_from = strand === 1 ? frame + span.start * 3 : info.length - (frame + span.end * 3);
      const dna_to = strand === 1 ? frame + span.end * 3 : info.length - (frame + span.start * 3);
      if (dna_from <= 0 && dna_to >= info.length) return false;
      const n = record.seq.length;
      const new_start = (selection.start + dna_from) % n;
      const new_end = new_start + (dna_to - dna_from);
      actions.select_range(new_start, new_end, strand);
      return true;
    },
  };
  // `selection_enabled: false` turns every visitor action into a no-op. The public `select()`,
  // `select_feature()` and `clear_selection()` still work: they run under `viewer.api_selecting`.
  for (const [name, action] of Object.entries(actions)) {
    actions[name] = (...args) =>
      viewer.options.selection_enabled === false && !viewer.api_selecting
        ? undefined
        : action(...args);
  }
  return actions;
}
