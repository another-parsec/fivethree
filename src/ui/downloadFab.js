/**
 * Download control floating in the lower left of the map, shared by every view.
 * @module ui/downloadFab
 */
import { el } from './dom.js';
import { attach_menu } from './menu.js';
import { download_items } from './downloadMenu.js';

/**
 * @param {Object} deps
 * @param {import('./mini.js').Dom} deps.$host  the map (`.f3-views`)
 * @param {import('./mini.js').Dom} deps.$root  viewer root (for the menu)
 * @param {(name: string) => string} deps.icon
 * @param {any} deps.actions
 * @param {import('./store.js').Store} deps.store
 */
export function create_download_fab({ $host, $root, icon, actions, store }) {
  const $fab = el('div', 'f3-float-btn f3-download f3-ui-download', {
    role: 'group',
    'aria-label': 'Download',
  });
  const $btn = el('button', 'f3-btn', {
    type: 'button',
    'aria-label': 'Download',
    title: 'Download',
  })
    .html(
      `<i class="${icon('download')}" aria-hidden="true"></i><span class="f3-btn-text">Download</span>`,
    )
    .appendTo($fab);
  $fab.appendTo($host);
  const menu = attach_menu(
    $root,
    $btn,
    download_items({
      icon,
      actions,
      store,
    }),
    icon,
    {
      placement: 'above',
    },
  );
  return {
    update(state) {
      $fab.toggle(!!state.record && state.downloads !== false);
    },
    destroy() {
      menu.destroy();
      $fab.remove();
    },
  };
}
