/**
 * Top toolbar: record info, view switcher and icon buttons with menus.
 * @module ui/toolbar
 */
import { el, escape_html } from './dom.js';
import { capitalize, format_bp } from './format.js';
import { download_items } from './downloadMenu.js';
import { attach_menu } from './menu.js';
import { attach_popover } from './popover.js';
import { create_settings_panel } from './settingsPanel.js';
import { describe_combo } from './shortcuts.js';
import { TOOLBAR_ITEMS } from './options.js';

/** The "View as" choices: the map, the whole sequence on one track, and the scrolling sequence. */
const VIEWS = [
  ['circular', 'Circular'],
  ['linear', 'Linear'],
  ['sequence', 'Sequence'],
];

/**
 * @param {Object} deps
 * @param {import('./mini.js').Dom} deps.$root
 * @param {(name: string) => string} deps.icon
 * @param {Record<string, string|string[]>} deps.keymap
 * @param {any} deps.actions
 * @param {import('./store.js').Store} deps.store
 * @param {Record<string, string>} [deps.feature_colors]
 */
export function create_toolbar({ $root, icon, keymap, actions, store, items }) {
  const $bar = el('div', 'f3-toolbar', {
    role: 'toolbar',
    'aria-label': 'Fivethree tools',
  });
  const menus = [];
  const hint = (action) => (keymap[action] ? ` (${describe_combo(keymap[action])})` : '');

  /** Icon button; the label text is mainly for screen readers (the mask draws the glyph). */
  const button = (icon_name, label, { action, extra_class = '' } = {}) => {
    const $button = el('button', `f3-btn ${extra_class}`, {
      type: 'button',
      'aria-label': label,
      title: `${label}${action ? hint(action) : ''}`,
      ...(action ? { 'data-f3-title': label, 'data-f3-action': action } : {}),
    });
    $button.html(
      `<i class="${icon(icon_name)}" aria-hidden="true"></i><span class="f3-btn-text">${escape_html(label)}</span>`,
    );
    return $button;
  };

  // --- left: record info ---
  const $info = el('div', 'f3-record f3-ui-record-info').appendTo($bar);
  el('i', `f3-record-icon ${icon('dna')}`, {
    'aria-hidden': 'true',
  }).appendTo($info);
  const $name = el('span', 'f3-record-name').appendTo($info);
  const $meta = el('span', 'f3-record-meta').appendTo($info);
  const $picker = el('select', 'f3-record-picker', {
    'aria-label': 'Choose record',
  }).appendTo($info);
  $picker.on('change', () => actions.set_record(Number($picker.val())));

  // --- center: "View as" dropdown ---
  const $views = el('label', 'f3-field f3-view-field f3-ui-view-switcher').appendTo($bar);
  $views.append(el('span', '', {}).text('View as'));
  const $view_select = el('select', 'f3-field-select', {
    'aria-label': 'View as',
  })
    .append(
      VIEWS.map(([id, label]) => {
        const action = `view${id[0].toUpperCase()}${id.slice(1)}`;
        return el('option', '', {
          value: id,
          title: `${label} view${hint(action)}`,
          'data-f3-title': `${label} view`,
          'data-f3-action': action,
        }).text(label);
      }),
    )
    .on('change', () => actions.set_view($view_select.val()))
    .appendTo($views);

  // --- right: tools ---
  const $tools = el('div', 'f3-tools').appendTo($bar);
  const group = () => el('div', 'f3-group').appendTo($tools);
  const $group_find = group();
  const $find = button('search', 'Find sequence', {
    action: 'find',
    extra_class: 'f3-ui-search',
  })
    .on('click', () => actions.toggle_search())
    .appendTo($group_find);
  // A chip while a search or the list filter is marking the map, with an x to drop it.
  const $chip = el('span', 'f3-search-chip').hide();
  el('i', `f3-search-chip-icon ${icon('search')}`, { 'aria-hidden': 'true' }).appendTo($chip);
  const $chip_text = el('span', 'f3-search-chip-text').appendTo($chip);
  el('button', 'f3-search-chip-x', {
    type: 'button',
    'aria-label': 'Clear search',
    title: 'Clear search',
  })
    .html(`<i class="${icon('clear')}" aria-hidden="true"></i>`)
    .on('click', () => actions.clear_search_marks())
    .appendTo($chip);
  const $output = group();
  const $download = button('download', 'Download', {
    extra_class: 'f3-ui-download',
  }).appendTo($output);
  const $panel = button('panel', 'Info panel', {
    action: 'toggle_panel',
    extra_class: 'f3-ui-panel-button',
  })
    .on('click', () => actions.toggle_panel())
    .appendTo($output);
  const $help = button('help', 'Keyboard shortcuts', {
    action: 'help',
    extra_class: 'f3-ui-help',
  })
    .on('click', () => actions.toggle_help())
    .appendTo($output);
  // The gear at the far right opens the settings popover.
  const $group_settings = group();
  const $settings = button('settings', 'Settings', {
    extra_class: 'f3-settings-btn f3-ui-settings',
  }).appendTo($group_settings);
  menus.push(
    attach_popover({
      $root,
      $button: $settings,
      store,
      class_name: 'f3-pop-settings',
      build: create_settings_panel({ $root, icon, actions }),
    }),
    attach_menu(
      $root,
      $download,
      download_items({
        icon,
        actions,
        store,
      }),
      icon,
    ),
  );

  // --- layout: the order of the components and which are shown ---
  const parts = {
    record_info: $info[0],
    view_switcher: $views[0],
    search: $find[0],
    download: $download[0],
    panel_button: $panel[0],
    help: $help[0],
    settings: $settings[0],
  };
  const default_homes = [
    [$info[0], $bar[0]],
    [$views[0], $bar[0]],
    [$tools[0], $bar[0]],
    [parts.search, $group_find[0]],
    [parts.download, $output[0]],
    [parts.panel_button, $output[0]],
    [parts.help, $output[0]],
    [parts.settings, $group_settings[0]],
  ];
  const spacers = [];

  /**
   * Arrange the toolbar from a list of component ids: `['record_info', 'spacer', 'search']`. The
   * array is the order, left to right; components left out are hidden; `'spacer'` is a flexible gap
   * that pushes the rest to the right. Visibility is controlled with `ui`, not here. `null` restores
   * the default layout.
   */
  function set_layout(list) {
    spacers.splice(0).forEach((node) => node.remove());
    for (const node of Object.values(parts)) node.classList.remove('f3-tb-hidden');
    for (const [node, home] of default_homes) home.append(node);
    $bar.toggleClass('f3-toolbar-custom', Array.isArray(list));
    if (!Array.isArray(list)) return;
    const placed = new Set();
    const order = [];
    for (const entry of list) {
      if (typeof entry !== 'string') {
        console.warn('toolbar_items: expected string id');
        continue;
      }
      const id = entry;
      if (id === 'spacer') {
        order.push(null);
        continue;
      }
      if (!TOOLBAR_ITEMS.includes(id)) {
        console.warn(
          `toolbar_items: unknown component "${id}" (known: ${TOOLBAR_ITEMS.join(', ')}, spacer)`,
        );
        continue;
      }
      if (placed.has(id)) continue;
      placed.add(id);
      order.push(parts[id]);
    }
    $tools[0].remove();
    for (const item of order) {
      if (item) $bar[0].append(item);
      else {
        const gap = el('div', 'f3-tb-spacer')[0];
        spacers.push(gap);
        $bar[0].append(gap);
      }
    }
    // Everything not listed (or switched off) stays in the DOM, out of sight and out of the way.
    for (const node of Object.values(parts)) {
      const shown = order.includes(node);
      node.classList.toggle('f3-tb-hidden', !shown);
      if (!shown) $bar[0].append(node);
    }
  }
  set_layout(items);

  /** Reflect the current state in the toolbar. */
  function update(state) {
    const { record, records, record_index } = state;
    $name.text(record ? record.name : '');
    $meta.text(record ? `${format_bp(record.seq.length)} · ${capitalize(record.topology)}` : '');
    $picker.toggle(records.length > 1);
    if (records.length > 1) {
      $picker.empty().append(
        records.map((r, i) =>
          el('option', '', {
            value: i,
          }).text(`${r.name} (${format_bp(r.seq.length)})`),
        ),
      );
      $picker.val(record_index);
    }
    // `ui.view_switcher` can limit the choices (an array of view names) or hide the dropdown.
    const allowed = Array.isArray(state.ui?.view_switcher) ? state.ui.view_switcher : null;
    $view_select.find('option').each((_, option) => {
      option.hidden = option.disabled = !!allowed && !allowed.includes(option.value);
    });
    $view_select.val(state.view);
    $find.attr('aria-pressed', String(state.search_open));
    // It floats at the top centre of the map, so it goes into the view area once that exists.
    if (!$chip[0].parentNode) $root.find('.f3-views').first().append($chip);
    const active = state.query.trim() || state.list_filter;
    $chip.toggle(Boolean(active && record));
    const found = state.query.trim() ? state.hits.length : state.list_count;
    const matches = `${found.toLocaleString('en-US')} ${found === 1 ? 'match' : 'matches'}`;
    $chip_text.text(`\u201c${active}\u201d \u00b7 ${found.toLocaleString('en-US')}`);
    $chip.attr('title', `${matches} for \u201c${active}\u201d`);
    $panel.attr('aria-pressed', String(state.panel_open));
    // With a record loaded, Download floats in the lower left of the map in every view.
    $download.toggle(!state.record && state.downloads !== false);
    $bar.toggleClass('f3-toolbar-empty', !record);
  }
  $root.prepend($bar);
  return {
    $el: $bar,
    update,
    set_layout,
    destroy() {
      menus.forEach((menu) => menu.destroy());
      $chip.remove();
      $bar.remove();
    },
  };
}
