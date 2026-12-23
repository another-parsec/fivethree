/**
 * Controls that float inside the Sequence view: show or hide the complementary strand, and a
 * slider for the space between rows.
 * @module ui/strandControls
 */
import { el } from './dom.js';
import { MAX_STRAND_GAP } from './options.js';

/**
 * @param {Object} deps
 * @param {(name: string) => string} deps.icon
 * @param {any} deps.actions
 */
export function create_strand_controls({ icon, actions }) {
  const $el = el('div', 'f3-zoom f3-strands f3-ui-strands', {
    role: 'group',
    'aria-label': 'Strands',
  });
  const $toggle = el('button', 'f3-btn', {
    type: 'button',
    'aria-label': 'Complementary strand',
    title: 'Show the complementary strand',
  })
    .html(`<i class="${icon('strands')}" aria-hidden="true"></i>`)
    .appendTo($el);
  const $slider = el('input', 'f3-zoom-slider', {
    type: 'range',
    min: 0,
    max: MAX_STRAND_GAP,
    step: 2,
    'aria-label': 'Space between rows',
    title: 'Space between rows',
  }).appendTo($el);
  let shown = true;
  $toggle.on('click', () => actions.set_complement(!shown));
  $slider.on('input', () => actions.set_strand_gap(Number($slider.val())));
  return {
    $el,
    update(state) {
      shown = state.show_complement !== false;
      $toggle.attr('aria-pressed', String(shown));
      $slider.prop('disabled', !shown);
      if (!$slider.is(':active')) $slider.val(state.strand_gap);
    },
    destroy: () => $el.remove(),
  };
}
