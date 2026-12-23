/**
 * Small popup menu anchored to a button. Items are computed each time it opens, so labels and
 * check marks always reflect the current state.
 * @module ui/menu
 */
import { $ } from './mini.js';
import { active_element, el, escape_html, event_in } from './dom.js';
import { place_above, place_below } from './popover.js';

/**
 * @typedef {Object} MenuItem
 * @property {string} [label]
 * @property {string} [icon]      icon class string
 * @property {string} [hint]      right-aligned text, e.g. a shortcut
 * @property {boolean} [checked]
 * @property {boolean} [disabled]
 * @property {boolean} [separator]
 * @property {() => void} [on_select]
 */

/**
 * @param {import('./mini.js').Dom} $root  viewer root; the menu is appended here so it inherits the theme
 * @param {import('./mini.js').Dom} $button
 * @param {() => MenuItem[]} get_items
 * @param {(name: string) => string} icon  icon-name -> class lookup
 * @param {{ placement?: 'below'|'above' }} [options]  where the menu opens (default: below)
 * @returns {{ close: () => void, destroy: () => void }}
 */
export function attach_menu($root, $button, get_items, icon, { placement = 'below' } = {}) {
  const ns = `.fivethree_menu${Math.random().toString(36).slice(2)}`;
  let $menu = null;
  const close = () => {
    $menu?.remove();
    $menu = null;
    $button.attr('aria-expanded', 'false');
    $(document).off(ns);
  };
  const open = () => {
    close();
    const items = get_items();
    $menu = el('div', 'f3-menu', {
      role: 'menu',
    });
    for (const item of items) {
      if (item.separator) {
        $menu.append(
          el('div', 'f3-menu-sep', {
            role: 'separator',
          }),
        );
        continue;
      }
      const $item = el('button', 'f3-menu-item', {
        type: 'button',
        role: 'menuitem',
      });
      if (item.disabled) $item.prop('disabled', true);
      const check =
        item.checked === undefined
          ? ''
          : `<i class="f3-menu-check ${item.checked ? icon('check') : ''}" aria-hidden="true"></i>`;
      const lead = item.icon ? `<i class="${item.icon}" aria-hidden="true"></i>` : '';
      $item.html(
        `${check}${lead}<span class="f3-menu-label">${escape_html(item.label)}</span>${item.hint ? `<kbd>${escape_html(item.hint)}</kbd>` : ''}`,
      );
      $item.on('click', () => {
        close();
        item.on_select?.();
      });
      $menu.append($item);
    }
    $root.append($menu);
    (placement === 'above' ? place_above : place_below)($root, $button, $menu);
    $button.attr('aria-expanded', 'true');
    $menu.find('button:not(:disabled)').first().trigger('focus');
    $(document).on(`pointerdown${ns}`, (e) => {
      if (!event_in(e, $menu, $button)) close();
    });
    $menu.on('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
        $button.trigger('focus');
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const $items = $menu.find('button:not(:disabled)');
        const index = $items.index(active_element($menu[0]));
        const next = (index + (e.key === 'ArrowDown' ? 1 : -1) + $items.length) % $items.length;
        $items.eq(next).trigger('focus');
      }
    });
  };
  $button.attr({
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
  });
  $button.on('click.fivethree_menu', () => ($menu ? close() : open()));
  return {
    close,
    destroy() {
      close();
      $button.off('click.fivethree_menu');
    },
  };
}
