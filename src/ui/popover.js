/**
 * Anchored popover for richer controls than a menu (switches, search, checklists). The content
 * is built once per opening and is told about every state change while it is open, so it can
 * update in place without losing scroll position or input focus.
 * @module ui/popover
 */
import { $ } from './mini.js';
import { el, event_in } from './dom.js';

/**
 * The panel's `left` so that one of its edges lines up with the button's: the left edges for a
 * button in the left half of the viewer, the right edges for one in the right half (so a panel
 * opened from the toolbar's right-hand buttons grows leftward and stays inside). Kept clear of
 * the viewer's edges.
 */
function aligned_left(root_box, button_box, panel_width) {
  const button_left = button_box.left - root_box.left;
  const on_right = button_left + button_box.width / 2 > root_box.width / 2;
  const left = on_right ? button_left + button_box.width - panel_width : button_left;
  return Math.max(4, Math.min(left, root_box.width - panel_width - 4));
}

/**
 * Top for a panel `height` tall, wanted `below` the button or above it: it flips to the other
 * side when there is no room on the wanted one and more on the other, and in the end is clamped
 * inside the viewer so no part of it is cut off.
 */
function fitted_top(root_box, button_box, height, below) {
  const edge = 4;
  const under = button_box.bottom - root_box.top + edge;
  const over = button_box.top - root_box.top - height - edge;
  const room_under = root_box.height - under - edge;
  const room_over = button_box.top - root_box.top - edge * 2;
  let top = below ? under : over;
  if (below && height > room_under && room_over > room_under) top = over;
  else if (!below && over < edge && room_under > room_over) top = under;
  return Math.max(edge, Math.min(top, root_box.height - height - edge));
}

/** Keep a panel taller than the viewer inside it: it scrolls instead of running off the edge. */
function fit_height($panel, root_box) {
  $panel.css({ maxHeight: Math.max(80, root_box.height - 8), overflowY: 'auto' });
}

function place($root, $button, $panel, below) {
  const root_box = $root[0].getBoundingClientRect();
  const button_box = $button[0].getBoundingClientRect();
  fit_height($panel, root_box);
  $panel.css({
    top: fitted_top(root_box, button_box, $panel.outerHeight(), below),
    left: aligned_left(root_box, button_box, $panel.outerWidth()),
  });
}

/**
 * Position `$panel` just below `$button` (above it when there is no room), with its left or right
 * edge aligned with the button's, and always inside the viewer.
 * @param {import('./mini.js').Dom} $root
 * @param {import('./mini.js').Dom} $button
 * @param {import('./mini.js').Dom} $panel  already appended to `$root`
 */
export function place_below($root, $button, $panel) {
  place($root, $button, $panel, true);
}

/** Like place_below, but preferring to open upward: for a button near the bottom of the viewer. */
export function place_above($root, $button, $panel) {
  place($root, $button, $panel, false);
}

/**
 * @typedef {Object} PopoverContent
 * @property {(state: Record<string, any>, changed?: Set<string>) => void} update
 *   called on open and on each state change
 * @property {() => void} [focus]                           element to focus when opened
 */

/**
 * @param {Object} options
 * @param {import('./mini.js').Dom} options.$root     viewer root; the popover lives here so it inherits the theme
 * @param {import('./mini.js').Dom} options.$button
 * @param {import('./store.js').Store} options.store
 * @param {string} [options.className]
 * @param {(ctx: { $panel: import('./mini.js').Dom, close: () => void }) => PopoverContent} options.build
 * @param {() => void} [options.on_open]
 * @param {(state: Record<string, unknown>, ctx: { is_open: boolean }) => boolean} [options.on_primary_click]
 *   return true to skip the default open/close toggle (e.g. hide sites instead of opening)
 */
export function attach_popover({
  $root,
  $button,
  store,
  class_name = '',
  build,
  on_open,
  on_primary_click,
}) {
  const ns = `.fivethree_pop${Math.random().toString(36).slice(2)}`;
  let $panel = null;
  let unsubscribe = null;
  const close = () => {
    if (!$panel) return;
    unsubscribe?.();
    unsubscribe = null;
    $panel.remove();
    $panel = null;
    $button.attr('aria-expanded', 'false');
    $(document).off(ns);
    $root.off(ns);
  };
  const open = () => {
    on_open?.();
    $panel = el('div', `f3-popover ${class_name}`, {
      role: 'dialog',
    });
    const content = build({
      $panel,
      close,
    });
    $root.append($panel);
    content.update(store.state);
    place_below($root, $button, $panel);
    $button.attr('aria-expanded', 'true');
    content.focus?.();
    unsubscribe = store.subscribe((state, changed) => {
      content.update(state, changed);
      place_below($root, $button, $panel);
    });
    $(document).on(`pointerdown${ns}`, (e) => {
      if (!event_in(e, $panel, $button)) close();
    });
    // Escape closes the popover wherever focus is inside the viewer.
    $root.on(`keydown${ns}`, (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
      $button.trigger('focus');
    });
  };
  $button.attr({
    'aria-haspopup': 'dialog',
    'aria-expanded': 'false',
  });
  $button.on('click.fivethree_popover', () => {
    if ($panel) {
      close();
      return;
    }
    if (on_primary_click?.(store.state, { is_open: false }) === true) return;
    open();
  });
  return {
    close,
    destroy() {
      close();
      $button.off('click.fivethree_popover');
    },
  };
}
