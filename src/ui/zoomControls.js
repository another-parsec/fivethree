/**
 * Zoom controls that float inside the Linear view: zoom out, a slider from "fit" to the maximum
 * zoom, zoom in, zoom to selection and fit to window.
 * @module ui/zoomControls
 */
import { el, escape_html } from './dom.js';
import { describe_combo } from './shortcuts.js';

/**
 * @param {Object} deps
 * @param {(name: string) => string} deps.icon
 * @param {Record<string, string|string[]>} deps.keymap
 * @param {any} deps.actions
 * @param {import('./store.js').Store} deps.store
 * @param {number} deps.step  multiplier for one zoom-in step
 * @param {() => boolean} [deps.infinite]  whether infinite (looping) scrolling is on
 * @param {(length: number, width: number) => { fit: number, max: number }} deps.limits
 */
export function create_zoom_controls({ icon, keymap, actions, store, step, limits, infinite }) {
  const $el = el('div', 'f3-zoom f3-ui-zoom', {
    role: 'group',
    'aria-label': 'Zoom',
  });
  const button = (icon_name, label, action, on_click) =>
    el('button', 'f3-btn', {
      type: 'button',
      'aria-label': label,
      'data-f3-title': label,
      'data-f3-action': action,
      title: keymap[action] ? `${label} (${describe_combo(keymap[action])})` : label,
    })
      .html(
        `<i class="${icon(icon_name)}" aria-hidden="true"></i><span class="f3-btn-text">${escape_html(label)}</span>`,
      )
      .on('click', on_click)
      .appendTo($el);
  // Pressing anywhere on the controls (or dragging off the slider) must never reach the track
  // underneath, where it would start a selection.
  $el.on('pointerdown mousedown touchstart', (e) => e.stopPropagation());
  $el.on('dragstart selectstart', (e) => e.preventDefault());
  button('zoom_out', 'Zoom out', 'zoom_out', () => actions.zoom_by(1 / step));
  // Logarithmic slider from "fit" to the maximum zoom.
  const $slider = el('input', 'f3-zoom-slider', {
    type: 'range',
    min: 0,
    max: 1000,
    step: 1,
    'aria-label': 'Zoom',
    title: 'Zoom',
  })
    .on('pointerdown', (e) => {
      // Keep the whole drag on the slider even when the pointer wanders off it.
      try {
        e.currentTarget.setPointerCapture?.(e.originalEvent?.pointerId ?? e.pointerId);
      } catch {
        /* not capturable: the native range drag still works */
      }
    })
    .on('input', () => {
      const { record, width } = store.state;
      if (!record) return;
      const { fit, max } = limits(record.seq.length, width);
      actions.zoom_to(fit * (max / fit) ** (Number($slider.val()) / 1000));
    })
    // Once the drag ends, give the keyboard back to the viewer: otherwise the arrow keys keep
    // nudging the slider (changing the zoom) instead of moving the cursor.
    .on('change', (e) => e.currentTarget.blur())
    .appendTo($el);
  button('zoom_in', 'Zoom in', 'zoom_in', () => actions.zoom_by(step));
  button('zoom_selection', 'Zoom to selection', 'zoom_selection', () => actions.zoom_selection());
  button('fit', 'Fit to window', 'zoom_fit', () => actions.zoom_fit());
  // Scrolling past either end loops around the plasmid.
  const $loop = button('loop', 'Loop around the ends', 'toggle_infinite', () =>
    actions.set_infinite(!infinite?.()),
  );
  const show_loop = () => {
    const on = infinite?.() === true;
    $loop.toggleClass('f3-active', on).attr('aria-pressed', String(on));
  };
  show_loop();
  return {
    $el,
    /** Move the slider to the current zoom (unless it is being dragged). */
    update(state) {
      show_loop();
      if (!state.record || $slider.is(':active')) return;
      const { fit, max } = limits(state.record.seq.length, state.width);
      const zoom = Math.min(max, Math.max(fit, state.zoom ?? fit));
      $slider.val(max > fit ? (Math.log(zoom / fit) / Math.log(max / fit)) * 1000 : 0);
    },
    destroy: () => $el.remove(),
  };
}
