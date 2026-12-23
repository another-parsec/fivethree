/**
 * Controls that float in the lower right of the Circular view: a slider for how far the plasmid is
 * turned (0–359° on the slider), its value, and a button that turns it back to the start. Values
 * pass through `set_rotation`, which normalizes to [0, 360) in tenths. Scrolling over the map turns
 * it too (see CircularView).
 * @module ui/rotationControls
 */
import { el } from './dom.js';

/**
 * @param {Object} deps
 * @param {(name: string) => string} deps.icon
 * @param {any} deps.actions
 */
export function create_rotation_controls({ icon, actions }) {
  const $el = el('div', 'f3-zoom f3-rotate f3-ui-rotation', {
    role: 'group',
    'aria-label': 'Rotation',
  });
  const $reset = el('button', 'f3-btn', {
    type: 'button',
    'aria-label': 'Reset rotation',
    title: 'Reset rotation',
  })
    .html(`<i class="${icon('rotate')}" aria-hidden="true"></i>`)
    .on('click', () => actions.set_rotation(0))
    .appendTo($el);
  const $slider = el('input', 'f3-zoom-slider', {
    type: 'range',
    min: 0,
    max: 359,
    step: 1,
    'aria-label': 'Rotation',
    title: 'Rotate the plasmid (or scroll over it)',
  })
    .on('input', () => actions.set_rotation(Number($slider.val())))
    .appendTo($el);
  const $value = el('span', 'f3-rotate-value').appendTo($el);
  return {
    $el,
    update(state) {
      const degrees = Math.round(state.rotation ?? 0) % 360;
      $value.text(`${degrees}\u00b0`);
      $reset.prop('disabled', degrees === 0);
      if (!$slider.is(':active')) $slider.val(degrees);
    },
    destroy: () => $el.remove(),
  };
}
