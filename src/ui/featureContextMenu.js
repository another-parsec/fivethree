/**
 * Right-click menu for features: focus (zoom to), select, and copy the DNA, reverse complement,
 * protein or FASTA. Works on every view and on the feature list.
 * @module ui/featureContextMenu
 */
import { $ } from './mini.js';
import { find_feature } from '../core/featureFilter.js';
import { active_element, el, escape_html, event_in } from './dom.js';

const TARGET = '[data-fid]:not(input)';

/**
 * @param {import('./viewer.js').Viewer} viewer
 * @returns {() => void} unbind
 */
export function bind_feature_context_menu(viewer) {
  const { $root, store, icon } = viewer;
  const ns = '.fivethree_feat_ctx';
  let $menu = null;

  const close = () => {
    $menu?.remove();
    $menu = null;
    $(document).off(ns);
  };

  function open(id, x, y) {
    close();
    const feature = find_feature(store.state, id);
    if (!feature) return;
    const a = viewer.actions;
    const coding =
      /^(CDS|gene|mat_peptide)$/i.test(feature.type) ||
      feature.source === 'orf' ||
      feature.qualifiers?.translation;
    const items = [
      { label: 'Focus (zoom to)', icon: icon('zoom_selection'), run: () => a.focus_feature(id) },
      { label: 'Select', icon: icon('features'), run: () => a.select_feature(id) },
      { separator: true },
      { label: 'Copy DNA', icon: icon('copy'), run: () => a.copy_feature(id, 'dna') },
      {
        label: 'Copy reverse complement',
        icon: icon('copy'),
        run: () => a.copy_feature(id, 'reverse_complement'),
      },
      ...(coding
        ? [{ label: 'Copy protein', icon: icon('copy'), run: () => a.copy_feature(id, 'protein') }]
        : []),
      { label: 'Copy as FASTA', icon: icon('copy'), run: () => a.copy_feature(id, 'fasta') },
      { separator: true },
      {
        // Hidden in every view; the feature list keeps it, to show it again.
        label: 'Hide feature',
        icon: icon('hide'),
        run: () => a.set_feature_visibility({ hide_ids: [...store.state.hidden_ids, id] }),
      },
    ];
    $menu = el('div', 'f3-menu f3-ctx-menu', {
      role: 'menu',
      'aria-label': feature.name,
    });
    $menu.append(`<div class="f3-menu-title">${escape_html(feature.name)}</div>`);
    for (const item of items) {
      if (item.separator) {
        $menu.append(el('div', 'f3-menu-sep', { role: 'separator' }));
        continue;
      }
      const $item = el('button', 'f3-menu-item', { type: 'button', role: 'menuitem' });
      $item.html(
        `<i class="${item.icon}" aria-hidden="true"></i><span class="f3-menu-label">${escape_html(item.label)}</span>`,
      );
      $item.on('click', () => {
        close();
        item.run();
      });
      $menu.append($item);
    }
    $root.append($menu);
    const box = $root[0].getBoundingClientRect();
    const w = $menu.outerWidth();
    const h = $menu.outerHeight();
    $menu.css({
      left: Math.max(4, Math.min(x - box.left, box.width - w - 4)),
      top: Math.max(4, Math.min(y - box.top, box.height - h - 4)),
    });
    $menu.find('button').first().trigger('focus');
    $(document).on(`pointerdown${ns}`, (e) => {
      if (!event_in(e, $menu)) close();
    });
    $(document).on(`keydown${ns}`, (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    });
    $menu.on('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const $items = $menu.find('button');
      const index = $items.index(active_element($menu[0]));
      $items
        .eq((index + (e.key === 'ArrowDown' ? 1 : -1) + $items.length) % $items.length)
        .trigger('focus');
    });
  }

  $root.on(`contextmenu${ns}`, TARGET, (e) => {
    const id = e.currentTarget.getAttribute('data-fid');
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    open(id, e.clientX, e.clientY);
  });
  $root.on(`scroll${ns} wheel${ns}`, close);

  return () => {
    close();
    $root.off(ns);
  };
}
