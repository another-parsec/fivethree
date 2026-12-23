/**
 * Pointer-driven range selection shared by all views.
 * @module ui/selection
 */
import { $ } from './mini.js';
const DRAG_THRESHOLD_PX = 3;

/**
 * Wire click and drag on `$target` into selection callbacks.
 *
 * @param {import('./mini.js').Dom} $target
 * @param {Object} handlers
 * @param {(event: PointerEvent) => number|null} handlers.index_at  base index under the pointer
 * @param {(index: number, event: PointerEvent) => void} handlers.on_start  pointer went down
 * @param {(anchor: number, index: number) => void} handlers.on_drag  pointer moved far enough
 * @param {() => void} [handlers.on_end]
 * @returns {() => void} unbind function
 */
export function bind_drag_select($target, { index_at, on_start, on_drag, on_end, on_miss }) {
  const ns = `.fivethree_drag${Math.random().toString(36).slice(2)}`;
  let anchor = null;
  let origin = null;
  let dragging = false;
  const move = (e) => {
    const event = e.originalEvent ?? e;
    if (!dragging) {
      if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < DRAG_THRESHOLD_PX)
        return;
      dragging = true;
    }
    const index = index_at(event, true);
    if (index !== null) on_drag(anchor, index);
  };
  const up = () => {
    $(document).off(ns);
    if (anchor !== null) on_end?.();
    anchor = null;
  };
  $target.on(`pointerdown${ns}`, (e) => {
    const event = e.originalEvent ?? e;
    if (event.button !== 0) return;
    const index = index_at(event);
    if (index === null) {
      on_miss?.(event);
      return;
    }
    anchor = index;
    origin = {
      x: event.clientX,
      y: event.clientY,
    };
    dragging = false;
    on_start(index, event);
    $(document).on(`pointermove${ns}`, move).on(`pointerup${ns} pointercancel${ns}`, up);
  });
  return () => {
    $target.off(ns);
    up(); // a view torn down mid-drag still ends the selection
  };
}

/** Base range [start, end) of a node carrying `data-site="start,length"`. */
export function site_range(node) {
  const [start, length] = node.getAttribute('data-site').split(',').map(Number);
  return [start, start + length];
}

/**
 * Selection wiring every view shares: a click on a restriction site selects its range, and a
 * drag selects bases. `view` supplies `actions` and `base_at(event)`.
 * @param {import('./mini.js').Dom} $target
 * @param {{ actions: object, base_at: (event: PointerEvent) => number|null }} view
 * @param {string} [site_selector]
 * @returns {() => void} unbind function
 */
export function bind_view_selection($target, view, site_selector = '[data-site]') {
  const { actions } = view;
  $target.on('click.fivethree', site_selector, (e) => {
    const [start, end] = site_range(e.currentTarget);
    const enzyme = e.currentTarget.getAttribute('data-enzyme');
    if (enzyme && actions.select_site) actions.select_site(start, end, enzyme, e.shiftKey);
    else actions.select_range(start, end, null, e.shiftKey);
  });
  return bind_drag_select($target, {
    index_at: (event, dragging = false) => view.base_at(event, dragging),
    on_start: (index, event) => actions.begin_select(index, event.shiftKey),
    on_drag: (anchor, index) => actions.drag_select(anchor, index, view.wraps === true),
    on_end: () => actions.end_select(),
    // A press on empty space clears the selection (circular view), unless it hit something
    // interactive that handles its own click.
    on_miss: (event) => {
      if (view.wraps !== true || event.button !== 0) return;
      if (event.target.closest?.('[data-fid], [data-site], a, button, input, [data-flyout]'))
        return;
      actions.clear_selection();
    },
  });
}
