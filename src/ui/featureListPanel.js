/**
 * Side panel: features in a scrollable list, with a filter box and highlighted matches.
 * Rows are virtualized: only the ones in (or just outside) the viewport are in the DOM.
 * @module ui/featureListPanel
 */
import {
  feature_class,
  feature_kind,
  feature_pool,
  find_feature,
  is_feature_shown,
  kind_label,
  kind_state,
  state_orfs,
  set_feature_visible,
  set_kind_visible,
} from '../core/featureFilter.js';
import { annotations_for_segments } from '../core/layers.js';
import { feature_length } from '../core/model.js';
import { is_primer, primer_tm } from '../core/primer.js';
import { enzyme_detail, heat_label } from '../core/enzymeMeta.js';
import { ENZYMES, MAX_SITE_SCOPE, cut_counts, select_sites } from '../core/restriction.js';
import { active_element, el, escape_html } from './dom.js';
import { $ } from './mini.js';
import { site_range } from './selection.js';
import { format_bp, format_number, format_range, format_tm } from './format.js';
import { highlight_html } from './matchMark.js';
import { describe_combo } from './shortcuts.js';
import { touches } from './store.js';
import { feature_color } from './theme.js';

/** Fixed row height. The window math and the CSS height have to stay the same. */
const ROW_HEIGHT = 48;
/** Extra rows drawn above and below the viewport so a fast scroll does not flash empty space. */
const OVERSCAN = 8;
/** Rows to draw before the panel has been laid out (jsdom, or the first frame it opens). */
const FALLBACK_ROWS = 24;
/** Recognition sequence and NEB conditions for each enzyme name. */
const DEFAULT_ENZYME_BY_NAME = new Map(ENZYMES.map((enzyme) => [enzyme.name, enzyme]));
const COPY_ICONS = {
  dna: 'dna',
  reverse: 'reverse_complement',
  protein: 'protein',
  fasta: 'file',
};
const SORTS = {
  features: [
    ['position', 'Position'],
    ['name', 'Name'],
    ['type', 'Type'],
  ],
  primers: [
    ['position', 'Position'],
    ['name', 'Name'],
  ],
  orfs: [
    ['position', 'Position'],
    ['length', 'Length'],
  ],
  enzymes: [
    ['position', 'Position'],
    ['name', 'Name'],
    ['cuts', 'Cut count'],
  ],
};
const CUTTER_FILTERS = [
  ['unique', 'Single cutters'],
  ['double', 'Double cutters'],
  ['common', 'Common'],
  ['all', 'All cutters'],
];

/**
 * Inclusive-exclusive indexes of the rows to mount.
 * @param {{ scroll: number, height: number, count: number, row?: number, overscan?: number }} options
 * @returns {{ start: number, end: number }}
 */
export function visible_range({ scroll, height, count, row = ROW_HEIGHT, overscan = OVERSCAN }) {
  if (count <= 0) return { start: 0, end: 0 };
  const view = height > 0 ? height : row * Math.min(count, FALLBACK_ROWS);
  const start = Math.max(0, Math.floor(Math.max(0, scroll) / row) - overscan);
  const end = Math.min(count, Math.ceil((Math.max(0, scroll) + view) / row) + overscan);
  return { start, end: Math.max(start, end) };
}

/** Refresh the list on these store changes even while the search box is focused. */
const LIST_STALE_KEYS = [
  'record',
  'record_index',
  'file_features',
  'auto_features',
  'orf_features',
  'orf_min_length',
  'orf_require_start',
  'orf_strands',
  'orf_skip_contained',
  'features',
  'selection',
  'show_file',
  'show_auto',
  'show_orfs',
  'hidden_kinds',
  'hidden_ids',
  'feature_list_open',
  'sites',
  'all_sites',
  'site_scope',
  'show_sites',
  'hidden_enzymes',
  'site_filter',
  'layers',
];

/**
 * @param {import('../core/model.js').Feature} feature
 * @param {string} query  lower-case filter text
 */
function feature_matches(feature, query) {
  if (!query) return true;
  // Only what the feature is called and says about itself: its name and description.
  const q = feature.qualifiers ?? {};
  return [feature.name, q.label, q.gene, q.product, q.note, q.description].some(
    (text) => text && String(text).toLowerCase().includes(query),
  );
}

/**
 * When the name itself does not match, the description field that does, as a short excerpt
 * around the first hit. Null when the name matches or nothing matches.
 * @param {import('../core/model.js').Feature} feature
 * @param {string} query  lower-case filter text
 * @returns {{ key: string, text: string }|null}
 */
function description_hit(feature, query) {
  if (
    !query ||
    String(feature.name ?? '')
      .toLowerCase()
      .includes(query)
  )
    return null;
  const q = feature.qualifiers ?? {};
  for (const key of ['label', 'gene', 'product', 'note', 'description']) {
    const value =
      q[key] === null || q[key] === undefined ? '' : String(q[key]).replace(/\s+/g, ' ').trim();
    const at = value.toLowerCase().indexOf(query);
    if (at === -1) continue;
    const lead = Math.max(0, at - 24);
    const text = (lead > 0 ? '\u2026' : '') + value.slice(lead);
    return { key, text };
  }
  return null;
}

/**
 * @param {Object} deps
 * @param {import('./mini.js').Dom} deps.$parent
 * @param {(name: string) => string} deps.icon
 * @param {any} deps.actions
 * @param {Record<string, string>} deps.feature_colors
 */
export function create_feature_list_panel({ $parent, icon, actions, feature_colors, msg }) {
  const text = (key, fallback) => (msg ? msg(key, fallback) : fallback);
  // The viewer's enzymes (built-in plus its custom ones), looked up by name for each site's facts.
  let ENZYME_BY_NAME = DEFAULT_ENZYME_BY_NAME;
  let enzyme_source = ENZYMES;
  const sync_enzymes = (state) => {
    if (!state?.enzymes || state.enzymes === enzyme_source) return;
    enzyme_source = state.enzymes;
    ENZYME_BY_NAME = new Map(state.enzymes.map((enzyme) => [enzyme.name, enzyme]));
  };
  const $panel = el('aside', 'f3-feature-list', {
    'aria-label': 'Feature list',
  }).prependTo($parent);
  $panel.html(`
    <header class="f3-feature-list-head">
      <h3>Features</h3>
      <span class="f3-feature-list-count" data-role="count"></span>
      <label class="f3-feature-list-map" title="Show these on the map">
        <input type="checkbox" data-role="show-map" checked />
        <span class="f3-feature-list-switch" aria-hidden="true"></span>
        <span>Map</span>
      </label>
      <button type="button" class="f3-btn f3-btn-small f3-orf-gear" data-action="orf-settings" aria-haspopup="true" aria-expanded="false" aria-label="ORF settings" title="ORF settings" hidden>
        <i class="${icon('settings')}" aria-hidden="true"></i>
      </button>
      <button type="button" class="f3-btn f3-btn-small f3-feature-list-close" data-action="close" aria-label="Close feature list">
        <i class="${icon('close')}" aria-hidden="true"></i>
      </button>
    </header>
    <div class="f3-orf-anchor"><div class="f3-feature-list-orf-settings" data-role="orf-settings" role="dialog" aria-label="ORF settings">
      <div class="f3-orf-heading"><p class="f3-feature-list-menu-title">ORF settings</p><p class="f3-orf-sub">Choose which reading frames are detected</p></div>
      <div class="f3-orf-row"><span class="f3-orf-label"><b>Shortest ORF</b><small>Minimum length</small></span><span class="f3-orf-stepper"><button type="button" data-orf-step="-1" aria-label="Decrease">&minus;</button><span class="f3-orf-field"><input type="number" data-orf="min_length" min="10" max="5000" step="10" inputmode="numeric" aria-label="Shortest ORF in amino acids" /><span>aa</span></span><button type="button" data-orf-step="1" aria-label="Increase">+</button></span></div>
      <div class="f3-orf-row"><span class="f3-orf-label"><b>Start codon</b></span><select class="f3-field-select" data-orf="require_start" aria-label="Start codon"><option value="1">ATG only</option><option value="0">Any codon</option></select></div>
      <div class="f3-orf-row"><span class="f3-orf-label"><b>Strands</b></span><span class="f3-orf-segment" role="group" aria-label="Strands"><button type="button" data-orf-strand="both">Both</button><button type="button" data-orf-strand="forward">+ Forward</button><button type="button" data-orf-strand="reverse">&minus; Reverse</button></span><select data-orf="strands" hidden><option value="both">Both</option><option value="forward">Forward</option><option value="reverse">Reverse</option></select></div>
      <label class="f3-orf-row f3-orf-check"><span class="f3-orf-label" title="Skip ORFs whose start or end is inside another protein"><b>Skip ORFs in proteins</b><small>Ignore regions already annotated</small></span><input type="checkbox" data-orf="skip_contained" /><span class="f3-orf-switch" aria-hidden="true"></span></label>
    </div></div>
    <div class="f3-feature-list-tabs" role="tablist" aria-label="What to list">
      <button type="button" role="tab" data-tab="features" aria-selected="true">Features</button>
      <button type="button" role="tab" data-tab="primers" aria-selected="false">Primers</button>
      <button type="button" role="tab" data-tab="orfs" aria-selected="false">ORFs</button>
      <button type="button" role="tab" data-tab="enzymes" aria-selected="false">Enzymes</button>
    </div>
    <div class="f3-feature-list-controls">
    <div class="f3-feature-list-filter" data-role="filter">
      <button type="button" class="f3-feature-list-filter-btn" aria-haspopup="true" aria-expanded="false" aria-label="Filter" title="Filter">
        <i class="${icon('filter')}" aria-hidden="true"></i><span class="f3-feature-list-filter-dot" hidden></span>
      </button>
      <div class="f3-feature-list-menu" role="menu"></div>
    </div>
    <div class="f3-feature-list-filter f3-feature-list-sort" data-role="sort">
      <button type="button" class="f3-feature-list-filter-btn" aria-haspopup="true" aria-expanded="false" aria-label="Sort" title="Sort">
        <i class="${icon('sort')}" aria-hidden="true"></i>
      </button>
      <div class="f3-feature-list-menu" role="menu"></div>
    </div>
    <label class="f3-feature-list-kind" hidden>
      <select data-role="kind" aria-label="Feature type">
        <option value="">All types</option>
      </select>
    </label>
    <label class="f3-feature-list-kind f3-feature-list-cutters" hidden>
      <select data-role="cutters" aria-label="Which cutters to list">
        ${CUTTER_FILTERS.map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}
      </select>
    </label>
    <div class="f3-feature-list-search">
      <i class="${icon('search')}" aria-hidden="true"></i>
      <input type="text" data-role="query" placeholder="${escape_html(text('search_features', 'Search features'))}" aria-label="${escape_html(text('search_features', 'Search features'))}" autocomplete="off" spellcheck="false" />
      <span class="f3-feature-list-matches" data-role="matches" aria-live="polite" hidden></span>
      <button type="button" class="f3-feature-list-clear" data-action="clear-query" aria-label="Clear search" title="Clear" hidden>
        <i class="${icon('clear')}" aria-hidden="true"></i>
      </button>
    </div>
    </div>
    <div class="f3-feature-list-bar" data-role="status-bar" hidden></div>
    <div class="f3-feature-list-body" data-role="list" role="group" aria-label="Features">
      <div class="f3-feature-list-spacer"><div class="f3-feature-list-window"></div></div>
    </div>`);
  const $search = $panel.find('.f3-feature-list-search');
  const $query = $panel.find('[data-role="query"]');
  const $kind = $panel.find('[data-role="kind"]');
  const $filter_wrap = $panel.find('[data-role="filter"]');
  const $sort_wrap = $panel.find('[data-role="sort"]');
  const $menu = $filter_wrap.find('.f3-feature-list-menu');
  const $sort_menu = $sort_wrap.find('.f3-feature-list-menu');
  const $dot = $panel.find('.f3-feature-list-filter-dot');
  /** A dot on the filter button while the list is narrowed: some type, or fewer than all cutters. */
  function sync_filter_dot() {
    const narrowed =
      tab === 'features'
        ? Boolean(kind_filter)
        : tab === 'enzymes'
          ? latest?.site_filter !== 'all'
          : false;
    $dot.prop('hidden', !narrowed);
    $filter_wrap
      .find('.f3-feature-list-filter-btn')
      .attr('title', narrowed ? 'Filter (active)' : 'Filter');
  }
  const sorts = {
    features: 'position',
    primers: 'position',
    orfs: 'position',
    enzymes: 'position',
  };
  /** A button that opens a menu on hover, click or focus, and closes when the pointer leaves. */
  function popover($wrap, build) {
    const $btn = $wrap.find('button').first();
    let timer = 0;
    const api = {
      open() {
        clearTimeout(timer);
        pops.forEach((other) => other !== api && other.close());
        build();
        $wrap.addClass('f3-open');
        $btn.attr('aria-expanded', 'true');
      },
      close() {
        clearTimeout(timer);
        $wrap.removeClass('f3-open');
        $btn.attr('aria-expanded', 'false');
      },
      is_open: () => $wrap.hasClass('f3-open'),
    };
    const close_soon = () => {
      clearTimeout(timer);
      timer = setTimeout(api.close, 180);
    };
    $wrap.on('mouseenter', api.open).on('mouseleave', close_soon);
    $wrap.on('focusout', (e) => {
      if (!$wrap[0].contains(e.relatedTarget)) close_soon();
    });
    $btn.on('click', () => (api.is_open() ? api.close() : api.open()));
    return api;
  }
  const item = (attr, value, label, on) =>
    `<button type="button" role="menuitemradio" aria-checked="${on}" class="f3-feature-list-menu-item${on ? ' f3-on' : ''}" ${attr}="${escape_html(value)}"><i class="${icon('check')}" aria-hidden="true"></i><span>${escape_html(label)}</span></button>`;
  /** The filter menu mirrors the hidden select of the current tab, so choosing drives the same logic. */
  function build_filter_menu() {
    const $select = tab === 'enzymes' ? $cutters : $kind;
    const current = tab === 'features' ? kind_filter : String($select.val() ?? '');
    if (tab === 'features') return build_feature_menu(current);
    const heading = tab === 'enzymes' ? 'Show cutters' : 'Show type';
    const count_for = (value) => {
      if (tab !== 'enzymes' || !latest?.all_sites) return '';
      if (latest.site_scope?.kind === 'too_wide') return '';
      const n = select_sites(latest.all_sites, {
        filter: value,
        enzymes: latest.site_enzymes,
        within: latest.site_scope ? null : latest.sites_in_selection ? latest.selection : null,
      }).length;
      return ` (${format_number(n)})`;
    };
    $menu.html(
      `<p class="f3-feature-list-menu-title">${heading}</p>` +
        $select
          .find('option')
          .map((_, o) =>
            item('data-value', o.value, o.textContent + count_for(o.value), o.value === current),
          )
          .get()
          .join(''),
    );
  }
  /** Top level: everything, DNA, protein. Under each class, its types with their colors. */
  function build_feature_menu(current) {
    const g = kind_groups;
    const row = (value, label, n, level, lead) => {
      const on = value === current;
      return `<button type="button" role="menuitemradio" aria-checked="${on}" class="f3-feature-list-menu-item f3-fm-${level}${on ? ' f3-on' : ''}" data-value="${escape_html(value)}"><i class="${icon('check')} f3-fm-check" aria-hidden="true"></i>${lead}<span class="f3-fm-label">${escape_html(label)}</span><span class="f3-fm-count">${format_number(n)}</span></button>`;
    };
    const group = (cls, label, glyph) => {
      if (!g[cls]) return '';
      const kinds = g.kinds
        .filter((k) => k.cls === cls)
        .map(({ kind, n, sample }) =>
          row(
            kind,
            kind_label(kind),
            n,
            'sub',
            `<span class="f3-fm-dot" style="background:${feature_color(sample, feature_colors)}"></span>`,
          ),
        )
        .join('');
      return (
        row(
          `class:${cls}`,
          label,
          g[cls],
          'class',
          `<i class="${icon(glyph)} f3-fm-glyph" aria-hidden="true"></i>`,
        ) + `<div class="f3-fm-children">${kinds}</div>`
      );
    };
    $menu.html(
      row(
        '',
        'All features',
        g.all,
        'all',
        `<i class="${icon('features')} f3-fm-glyph" aria-hidden="true"></i>`,
      ) +
        group('dna', 'DNA features', 'dna') +
        group('protein', 'Protein features', 'protein'),
    );
  }
  function build_sort_menu() {
    $sort_menu.html(
      `<p class="f3-feature-list-menu-title">Sort by</p>` +
        SORTS[tab]
          .map(([key, label]) => item('data-sort', key, label, sorts[tab] === key))
          .join(''),
    );
  }
  const filter_pop = popover($filter_wrap, build_filter_menu);
  const sort_pop = popover($sort_wrap, build_sort_menu);
  const pops = [filter_pop, sort_pop];
  const close_menu = () => pops.forEach((pop) => pop.close());
  $sort_menu.on('click', '[data-sort]', (e) => {
    sorts[tab] = e.currentTarget.getAttribute('data-sort');
    sort_pop.close();
    if (latest) render(latest);
  });
  $menu.on('click', '[data-value]', (e) => {
    if (tab === 'features') {
      kind_filter = e.currentTarget.getAttribute('data-value');
      sync_filter_dot();
      filter_pop.close();
      if (latest) render(latest);
      return;
    }
    const $select = tab === 'enzymes' ? $cutters : $kind;
    $select.val(e.currentTarget.getAttribute('data-value')).trigger('change');
    filter_pop.close();
  });
  $panel.on('keydown', (e) => {
    if (e.key === 'Escape' && pops.some((pop) => pop.is_open())) {
      e.stopPropagation();
      close_menu();
    }
  });
  const $cutters = $panel.find('[data-role="cutters"]');
  let cutter_options_key = CUTTER_FILTERS.map(([key]) => key).join('|');
  const $show_map = $panel.find('[data-role="show-map"]');
  /** @type {'features'|'primers'|'enzymes'} */
  let tab = 'features';
  let kind_filter = '';
  /** Search text remembered for each tab while another tab is showing. */
  const queries = { features: '', primers: '', orfs: '', enzymes: '' };
  /** Counts for the features filter menu: everything, per class, and per type. */
  let kind_groups = { all: 0, dna: 0, protein: 0, kinds: [] };
  /** Does a feature pass the features filter ('', 'class:dna', 'class:protein' or a type)? */
  const passes_kind = (feature) =>
    !kind_filter ||
    (kind_filter.startsWith('class:')
      ? feature_class(feature) === kind_filter.slice(6)
      : feature_kind(feature) === kind_filter);
  let kind_options_key = '';
  const $clear = $panel.find('[data-action="clear-query"]');
  const $status_bar = $panel.find('[data-role="status-bar"]');
  const $list = $panel.find('[data-role="list"]');
  const $spacer = $panel.find('.f3-feature-list-spacer');
  const $window = $panel.find('.f3-feature-list-window');
  const $count = $panel.find('[data-role="count"]');
  const $matches = $panel.find('[data-role="matches"]');
  /** The header shows the total; while narrowed, how many rows match sits inside the search box. */
  function show_count(shown, total, narrowed) {
    $count.text(format_number(total));
    $matches
      .text(narrowed ? format_number(shown) : '')
      .attr('title', narrowed ? `${format_number(shown)} of ${format_number(total)}` : null)
      .prop('hidden', !narrowed);
  }
  let last_record = null;
  let list_key = '';
  let pinned_selection = undefined;
  /** @type {import('../core/model.js').Feature[]} */
  let rows = [];
  let row_query = '';
  let row_selected = null;
  let row_hidden = { hidden_kinds: new Set(), hidden_ids: new Set() };
  let sites_on_map = true;
  let orfs_on = false;
  let orf_requested = null;
  let hidden_enzymes = new Set();
  /** Enzyme name -> how many times it cuts this sequence. */
  let enzyme_cuts = new Map();
  /** @type {import('./store.js').Store['state']|null} */
  let latest = null;

  const search_text = () =>
    String($query.val() ?? '')
      .trim()
      .toLowerCase();
  const sync_clear = () => $clear.prop('hidden', String($query.val() ?? '') === '');
  const search_focused = () => {
    const input = $query[0];
    return Boolean(input && (active_element(input) === input || $query.is(':focus')));
  };

  const titles = {
    features: 'Features',
    primers: 'Primers',
    orfs: 'ORFs',
    enzymes: 'Enzymes',
  };
  const placeholder_for = (t) =>
    t === 'primers'
      ? text('search_primers', 'Search primers')
      : t === 'orfs'
        ? text('search_orfs', 'Search ORFs')
        : t === 'enzymes'
          ? text('search_enzymes', 'Search enzymes')
          : text('search_features', 'Search features');
  const sync_placeholder = () => {
    const label = placeholder_for(tab);
    $query.attr('placeholder', label);
    $query.attr('aria-label', label);
  };
  const $title = $panel.find('.f3-feature-list-head h3');
  const $orf_settings = $panel.find('[data-role="orf-settings"]');
  const $orf_gear = $panel.find('.f3-orf-gear');
  function close_orf_settings() {
    $orf_settings.removeClass('f3-open');
    $orf_gear.attr('aria-expanded', 'false');
  }
  $orf_gear.on('click', (e) => {
    e.stopPropagation();
    const open = !$orf_settings.hasClass('f3-open');
    if (!open) return close_orf_settings();
    if (tab !== 'orfs') $panel.find('[data-tab="orfs"]').trigger('click');
    close_menu();
    $orf_settings.addClass('f3-open');
    // Fixed to the viewport so it floats above everything; sits under the gear, kept on screen.
    const gear_box = $orf_gear[0].getBoundingClientRect();
    const width = $orf_settings.outerWidth() || 280;
    const left = Math.min(gear_box.left, window.innerWidth - width - 8);
    $orf_settings.css({
      position: 'fixed',
      top: gear_box.bottom + 6,
      left: Math.max(8, left),
      right: 'auto',
    });
    $orf_gear.attr('aria-expanded', 'true');
  });
  $(document).on('click.fivethree_orf_settings', (e) => {
    if (!e.target.closest?.('[data-role="orf-settings"], .f3-orf-gear')) close_orf_settings();
  });
  $panel.on('keydown', (e) => {
    if (e.key === 'Escape' && $orf_settings.hasClass('f3-open')) {
      e.stopPropagation();
      close_orf_settings();
    }
  });
  $panel.on('change', '[data-orf]', (e) => {
    const key = e.target.getAttribute('data-orf');
    const value =
      key === 'require_start'
        ? e.target.value === '1'
        : key === 'skip_contained'
          ? e.target.checked
          : e.target.value;
    actions.set_orf({ [key]: value, compute: true });
  });
  $orf_settings.on('click', '[data-orf-step]', (e) => {
    const $input = $orf_settings.find('[data-orf="min_length"]');
    const step = Number($input.attr('step')) || 10;
    const next = (Number($input.val()) || 0) + step * Number(e.currentTarget.dataset.orfStep);
    $input
      .val(Math.min(Number($input.attr('max')), Math.max(Number($input.attr('min')), next)))
      .trigger('change');
  });
  $orf_settings.on('click', '[data-orf-strand]', (e) => {
    $orf_settings
      .find('select[data-orf="strands"]')
      .val(e.currentTarget.dataset.orfStrand)
      .trigger('change');
  });
  $orf_settings.on('keydown', (e) => e.stopPropagation());
  $panel.on('click', '[data-tab]', (e) => {
    queries[tab] = String($query.val() ?? '');
    tab = e.currentTarget.getAttribute('data-tab');
    $query.val(queries[tab]);
    sync_clear();
    $panel.find('[data-tab]').attr('aria-selected', 'false');
    e.currentTarget.setAttribute('aria-selected', 'true');
    close_orf_settings();
    $title.text(titles[tab]);
    $orf_gear.prop('hidden', tab !== 'orfs');
    $filter_wrap.prop('hidden', tab === 'primers' || tab === 'orfs');
    sync_filter_dot();
    close_menu();
    sync_placeholder();
    $list.attr('aria-label', titles[tab]);
    if (latest) render(latest);
  });
  $panel.on('change', '[data-role="kind"]', () => {
    kind_filter = String($kind.val() ?? '');
    sync_filter_dot();
    if (latest) render(latest);
  });
  $panel.on('change', '[data-role="cutters"]', () => {
    const filter = String($cutters.val() ?? '');
    if (!filter || filter === 'custom') return;
    actions.set_restriction({
      filter,
      show: true,
    });
  });
  $panel.on('change', '[data-role="show-map"]', (e) => {
    if (!latest) return;
    const on = e.target.checked;
    if (tab === 'enzymes') {
      if (!on) {
        actions.set_restriction({ show: false });
        return;
      }
      const hidden = new Set(latest.hidden_enzymes ?? []);
      for (const name of enzyme_names(latest)) hidden.delete(name);
      actions.set_restriction({
        show: true,
        hidden_enzymes: hidden,
      });
      return;
    }
    if (tab === 'orfs') {
      if (on) {
        set_members_visible(latest, orf_pool(latest), true);
        actions.set_orf({ show: true });
      } else actions.set_orf({ show: false });
      return;
    }
    set_members_visible(latest, members_for_tab(latest), on);
  });
  $panel.on('click', '[data-action="close"]', () => actions.toggle_feature_list(false));
  $search.on('click', (e) => {
    if (e.target === $query[0] || e.target.closest?.('[data-action="clear-query"]')) return;
    e.preventDefault();
    $query.trigger('focus');
  });
  $search.on('pointerdown', (e) => e.stopPropagation());
  const on_search = () => {
    sync_clear();
    // Filtering starts: close the search bar (and its highlighting) first.
    if (search_text() && latest?.search_open) actions.toggle_search(false, { focus: false });
    if (latest) render(latest);
  };
  $panel.on('input', '[data-role="query"]', on_search);
  $panel.on('click', '[data-action="clear-query"]', (e) => {
    e.preventDefault();
    e.stopPropagation();
    $query.val('').trigger('focus');
    on_search();
  });
  $status_bar.on('click', '[data-clear-filter]', () => {
    if (tab === 'features') {
      kind_filter = '';
      $kind.val('');
      sync_filter_dot();
      if (latest) render(latest);
    } else if (tab === 'enzymes') {
      actions.set_restriction({ filter: 'unique', show: true });
    }
  });
  $status_bar.on('click', '[data-show-all]', () => {
    if (!latest) return;
    if (tab === 'enzymes') {
      const hidden = new Set(latest.hidden_enzymes ?? []);
      for (const name of enzyme_names(latest)) hidden.delete(name);
      actions.set_restriction({ show: true, hidden_enzymes: hidden });
      return;
    }
    if (tab === 'orfs') {
      set_members_visible(latest, orf_pool(latest), true);
      actions.set_orf({ show: true });
      return;
    }
    set_members_visible(latest, members_for_tab(latest), true);
  });
  $query.on('keydown', (e) => {
    if (e.key === 'Escape' && $query.val()) {
      e.preventDefault();
      e.stopPropagation();
      $query.val('');
      on_search();
      return;
    }
    if (e.key === 'ArrowDown' && rows.length) {
      e.preventDefault();
      e.stopPropagation();
      const first = $window[0]?.querySelector('.f3-feature-list-item');
      first?.focus();
      return;
    }
    // Enter steps to the next match (Shift+Enter the previous), showing it in the open view.
    if (e.key === 'Enter' && rows.length) {
      e.preventDefault();
      actions.step_rows(
        rows.map((r) =>
          r.enzyme
            ? { start: r.start, end: r.start + r.length }
            : { id: r.id, start: r.start, end: r.end },
        ),
        e.shiftKey ? -1 : 1,
      );
    }
    e.stopPropagation();
  });
  $list.on('keydown', '.f3-feature-list-item', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      const items = [...$window[0].querySelectorAll('.f3-feature-list-item')];
      const idx = items.indexOf(e.currentTarget);
      if (idx === -1) return;
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const target = items[idx + delta];
      if (target) {
        target.focus();
        return;
      }
      // Virtualized boundary: scroll one row and focus the newly mounted item.
      const scroller = $list[0];
      if (scroller) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop + delta * ROW_HEIGHT);
        paint();
        const next_items = [...$window[0].querySelectorAll('.f3-feature-list-item')];
        (delta > 0 ? next_items[next_items.length - 1] : next_items[0])?.focus();
      }
    } else if (e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      const eye = e.currentTarget
        .closest('.f3-feature-list-row')
        ?.querySelector('.f3-feature-list-eye');
      eye?.click();
    }
  });
  $list.on('click', '[data-action="toggle-show"]', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!latest || tab === 'enzymes') return;
    const id = e.currentTarget.getAttribute('data-fid');
    if (tab === 'orfs') {
      const members = orf_pool(latest);
      const feature = members.find((item) => item.id === id);
      if (!feature) return;
      const hidden = visibility_of(latest);
      if (!latest.show_orfs) {
        // ORFs are off: turn them on with only this one drawn.
        const next = set_feature_visible(
          set_kind_visible(hidden, 'orf', members, false),
          feature,
          members,
          true,
        );
        actions.set_feature_visibility({ hide: next.hidden_kinds, hide_ids: next.hidden_ids });
        actions.set_orf({ show: true });
        return;
      }
      const next = set_feature_visible(
        hidden,
        feature,
        members,
        !is_feature_shown(feature, hidden),
      );
      actions.set_feature_visibility({ hide: next.hidden_kinds, hide_ids: next.hidden_ids });
      return;
    }
    const feature = feature_pool(latest).find((item) => item.id === id);
    if (!feature) return;
    const kind = feature_kind(feature);
    const members = feature_pool(latest).filter((item) => feature_kind(item) === kind);
    const next = set_feature_visible(
      visibility_of(latest),
      feature,
      members,
      !is_feature_shown(feature, visibility_of(latest)),
    );
    actions.set_feature_visibility({
      hide: next.hidden_kinds,
      hide_ids: next.hidden_ids,
    });
  });
  // One shared copy menu, outside the scrolling list: the list's rows sit in a transformed,
  // clipped box, which would trap a menu drawn inside a row.
  const $copy_menu = el('div', 'f3-feature-list-menu f3-feature-list-copy-menu', {
    role: 'menu',
  }).appendTo($panel);
  let copy_timer = 0;
  let copy_anchor = null;
  function close_copy_menu() {
    clearTimeout(copy_timer);
    $copy_menu.removeClass('f3-open');
    copy_anchor?.setAttribute('aria-expanded', 'false');
    $list[0]
      ?.querySelectorAll('.f3-copy-active')
      .forEach((row) => row.classList.remove('f3-copy-active'));
    copy_anchor = null;
  }
  const close_copy_soon = () => {
    clearTimeout(copy_timer);
    copy_timer = setTimeout(close_copy_menu, 180);
  };
  function open_copy_menu(button) {
    clearTimeout(copy_timer);
    if (copy_anchor === button) return;
    copy_anchor?.setAttribute('aria-expanded', 'false');
    $list[0]
      ?.querySelectorAll('.f3-copy-active')
      .forEach((row) => row.classList.remove('f3-copy-active'));
    copy_anchor = button;
    button.setAttribute('aria-expanded', 'true');
    // The row stays highlighted (and its buttons visible) while the menu is open.
    button.closest('.f3-feature-list-row')?.classList.add('f3-copy-active');
    const id = button.getAttribute('data-copy-fid');
    const items = copy_items(button.getAttribute('data-protein') === '1');
    $copy_menu
      .html(
        items
          .map(
            ([kind, label]) =>
              `<button type="button" role="menuitem" class="f3-feature-list-menu-item" data-action="copy-feature" data-kind="${kind}" data-copy-fid="${escape_html(id)}"><i class="${icon(COPY_ICONS[kind])}" aria-hidden="true"></i><span>${label}</span></button>`,
          )
          .join(''),
      )
      .addClass('f3-open');
    const box = button.getBoundingClientRect();
    const width = $copy_menu.outerWidth() || 190;
    const height = $copy_menu.outerHeight() || 0;
    const gap = 6;
    const fits_right = box.right + gap + width <= window.innerWidth - 8;
    $copy_menu.css({
      left: fits_right ? box.right + gap : Math.max(8, box.left - width - gap),
      top: Math.max(8, Math.min(box.top, window.innerHeight - height - 8)),
    });
  }
  $list.on('mouseenter', '.f3-feature-list-copy-btn', (e) => open_copy_menu(e.currentTarget));
  $list.on('mouseleave', '.f3-feature-list-copy-btn', close_copy_soon);
  $copy_menu.on('mouseenter', () => clearTimeout(copy_timer)).on('mouseleave', close_copy_soon);
  $list.on('click', '.f3-feature-list-copy-btn', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (copy_anchor === e.currentTarget) close_copy_menu();
    else open_copy_menu(e.currentTarget);
  });
  $list.on('scroll', close_copy_menu);
  $panel.on('keydown', (e) => {
    if (e.key === 'Escape' && copy_anchor) {
      e.stopPropagation();
      close_copy_menu();
    }
  });
  $copy_menu.on('click', '[data-action="copy-feature"]', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget;
    close_copy_menu();
    actions.copy_feature?.(target.getAttribute('data-copy-fid'), target.getAttribute('data-kind'));
  });
  let framed_on_click = null;
  $list.on('click', '[data-fid]', (e) => {
    if (e.target.closest?.('[data-action="toggle-show"], .f3-feature-list-copy-btn')) return;
    const id = e.currentTarget.getAttribute('data-fid');
    actions.select_feature(id, e.shiftKey);
    if ((e.originalEvent ?? e).detail === 2) {
      framed_on_click = id;
      actions.frame_feature?.(id);
    } else {
      framed_on_click = null;
    }
  });
  $list.on('dblclick', '[data-fid]', (e) => {
    if (e.target.closest?.('[data-action="toggle-show"], .f3-feature-list-copy-btn')) return;
    const id = e.currentTarget.getAttribute('data-fid');
    if (framed_on_click === id) {
      framed_on_click = null;
      return;
    }
    actions.frame_feature?.(id);
  });
  $list.on('click', '[data-action="toggle-enzyme"]', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!latest) return;
    toggle_enzyme(latest, e.currentTarget.getAttribute('data-enzyme-name'));
  });
  $list.on('click', '[data-site]', (e) => {
    if (e.target.closest?.('[data-action="toggle-enzyme"]')) return;
    const [start, end] = site_range(e.currentTarget);
    const enzyme = e.currentTarget.getAttribute('data-enzyme');
    if (enzyme && actions.select_site) actions.select_site(start, end, enzyme, e.shiftKey);
    else actions.select_range(start, end, null, e.shiftKey);
  });
  $list.on('scroll', () => paint());
  let resize_observer = null;
  if (typeof ResizeObserver !== 'undefined' && $list[0]) {
    resize_observer = new ResizeObserver(() => paint());
    resize_observer.observe($list[0]);
  }

  function site_html(site) {
    const end = site.start + site.length;
    const known = ENZYME_BY_NAME.get(site.enzyme);
    const sequence = known?.site ?? '';
    const cuts = enzyme_cuts.get(site.enzyme) ?? 1;
    const heat = heat_label(known);
    const detail = enzyme_detail(known);
    const facts = [heat, detail].filter(Boolean).join('. ');
    const meta = [
      format_range(site.start, end),
      site.overhang ? `${Math.abs(site.overhang)}-base overhang` : 'blunt',
    ]
      .filter(Boolean)
      .join(' · ');
    const selected =
      latest?.selection &&
      latest.selection.start === site.start &&
      latest.selection.end === end &&
      !latest.selection.feature_id;
    const shown = sites_on_map && !hidden_enzymes.has(site.enzyme);
    const eye = shown ? 'Hide on the map' : 'Show on the map';
    return `<div class="f3-feature-list-row">
      <button type="button" class="f3-feature-list-eye" data-action="toggle-enzyme" data-enzyme-name="${escape_html(site.enzyme)}" aria-pressed="${shown}" aria-label="${escape_html(`${eye}: ${site.enzyme}`)}" title="${eye}">
        <i class="${icon(shown ? 'show' : 'hide')}" aria-hidden="true"></i>
      </button>
      <button type="button" class="f3-feature-list-item${selected ? ' f3-feature-list-item-selected' : ''}${shown ? '' : ' f3-feature-list-item-hidden'}" data-site="${site.start},${site.length}" data-enzyme="${escape_html(site.enzyme)}" title="${escape_html(facts)}">
      <span class="f3-feature-list-text">
        <span class="f3-feature-list-name f3-feature-list-name-enzyme"><span class="f3-feature-list-enzyme">${highlight_html(site.enzyme, row_query)}</span><code class="f3-feature-list-site">${highlight_html(sequence, row_query)}</code>${known?.temp && known.temp !== 37 ? `<span class="f3-feature-list-temp${known.temp > 37 ? ' f3-temp-hot' : ' f3-temp-cold'}" title="Incubation temperature (${known.temp}\u00b0C)">${known.temp}\u00b0C</span>` : ''}<span class="f3-feature-list-cuts${cuts === 1 ? ' f3-cuts-one' : ''}" title="${cuts === 1 ? '1 cut site' : `${format_number(cuts)} cut sites`}">${format_number(cuts)}\u00d7</span></span>
        <span class="f3-feature-list-meta">${escape_html(meta)}</span>
      </span>
    </button></div>`;
  }

  /** Sites in the current cutter group, including ones hidden from the map. */
  function catalog_sites(state) {
    if (!state.all_sites) return [];
    return select_sites(state.all_sites, {
      filter: state.site_filter,
      enzymes: state.site_enzymes,
      within: state.site_scope ? null : state.sites_in_selection ? state.selection : null,
    });
  }

  function enzyme_names(state) {
    return new Set(catalog_sites(state).map((site) => site.enzyme));
  }

  function toggle_enzyme(state, name) {
    if (!name) return;
    const hidden = new Set(state.hidden_enzymes ?? []);
    const shown = state.show_sites && !hidden.has(name);
    if (shown) {
      hidden.add(name);
      actions.set_restriction({ hidden_enzymes: hidden });
      return;
    }
    hidden.delete(name);
    if (!state.show_sites) {
      for (const enzyme of enzyme_names(state)) if (enzyme !== name) hidden.add(enzyme);
      actions.set_restriction({
        show: true,
        hidden_enzymes: hidden,
      });
      return;
    }
    actions.set_restriction({ hidden_enzymes: hidden });
  }

  function sync_cutter_select(state) {
    const custom = state.site_filter === 'custom';
    const filters = custom ? [...CUTTER_FILTERS, ['custom', 'Custom']] : CUTTER_FILTERS;
    const key = filters.map(([name]) => name).join('|');
    if (key !== cutter_options_key && active_element($cutters[0]) !== $cutters[0]) {
      cutter_options_key = key;
      $cutters.html(
        filters
          .map(
            ([name, label]) =>
              `<option value="${escape_html(name)}">${escape_html(label)}</option>`,
          )
          .join(''),
      );
    }
    if (active_element($cutters[0]) !== $cutters[0]) $cutters.val(state.site_filter);
  }

  function row_meta(feature) {
    const place = format_range(feature.start, feature.end);
    if (feature.source === 'orf') {
      const { length, frame } = feature.qualifiers ?? {};
      return [
        length,
        frame && `frame ${frame}`,
        `${feature.strand === -1 ? '\u2212' : '+'} strand`,
        place,
      ]
        .filter(Boolean)
        .join(' \u00b7 ');
    }
    const ann_count = latest?.layers?.length
      ? annotations_for_segments(
          latest.layers,
          feature.segments,
          (id) => find_feature(latest, id),
          feature.id,
        ).length
      : 0;
    const ann_tag = ann_count
      ? ` \u00b7 ${ann_count} ${ann_count === 1 ? 'annotation' : 'annotations'}`
      : '';
    if (!is_primer(feature) || !latest?.record) {
      const strand = feature.strand === -1 ? '\u2212' : '+';
      return `${kind_label(feature_kind(feature))} \u00b7 ${format_bp(feature_length(feature))} \u00b7 ${place} \u00b7 ${strand}${ann_tag}`;
    }
    const tm = primer_tm(latest.record, feature);
    return (
      [`${format_number(feature_length(feature))} nt`, tm === null ? '' : format_tm(tm), place]
        .filter(Boolean)
        .join(' · ') + ann_tag
    );
  }

  function row_html(feature) {
    const meta = row_meta(feature);
    const hit = description_hit(feature, row_query);
    const cls = feature_class(feature);
    const shown = is_feature_shown(feature, row_hidden) && (feature.source !== 'orf' || orfs_on);
    const selected = row_selected === feature.id;
    const eye = shown ? 'Hide on the map' : 'Show on the map';
    const copying = copy_anchor?.getAttribute('data-copy-fid') === feature.id;
    return `<div class="f3-feature-list-row${copying ? ' f3-copy-active' : ''}">
      <button type="button" class="f3-feature-list-eye" data-action="toggle-show" data-fid="${escape_html(feature.id)}" aria-pressed="${shown}" aria-label="${escape_html(`${eye}: ${feature.name}`)}" title="${eye}">
        <i class="${icon(shown ? 'show' : 'hide')}" aria-hidden="true"></i>
      </button>
      <button type="button" class="f3-feature-list-item${selected ? ' f3-feature-list-item-selected' : ''}${shown ? '' : ' f3-feature-list-item-hidden'}" data-fid="${escape_html(feature.id)}">
      <span class="f3-feature-list-class" style="color:${feature_color(feature, feature_colors)}" title="${cls === 'protein' ? 'Protein' : 'DNA'}"><i class="${icon(cls)}" aria-label="${cls === 'protein' ? 'Protein feature' : 'DNA feature'}"></i></span>
      <span class="f3-feature-list-text">
        <span class="f3-feature-list-name">${highlight_html(feature.name, row_query)}${feature.source === 'auto' ? ` <i class="${icon('auto')} f3-feature-list-auto" aria-label="auto-annotated"></i>` : ''}</span>
        ${
          hit
            ? `<span class="f3-feature-list-meta f3-feature-list-hit" title="${escape_html(`${hit.key}: ${hit.text}\n${meta}`)}">${highlight_html(hit.text, row_query)}</span>`
            : `<span class="f3-feature-list-meta">${escape_html(meta)}</span>`
        }
      </span>
    </button>
      <span class="f3-feature-list-copy">
        <button type="button" class="f3-feature-list-copy-btn" data-copy-fid="${escape_html(feature.id)}" data-protein="${cls === 'protein' && !is_primer(feature) ? 1 : 0}" aria-haspopup="true" aria-expanded="false" aria-label="${escape_html(`Copy ${feature.name}`)}"><i class="${icon('copy')}" aria-hidden="true"></i><i class="${icon('expand')} f3-feature-list-copy-caret" aria-hidden="true"></i></button>
      </span></div>`;
  }

  /** What the copy menu offers for a feature. */
  function copy_items(protein) {
    return [
      ['dna', 'Copy DNA'],
      ['reverse', 'Copy reverse complement'],
      ...(protein ? [['protein', 'Copy protein']] : []),
      ['fasta', 'Copy as FASTA'],
    ];
  }

  function visibility_of(state) {
    return {
      hidden_kinds: state.hidden_kinds,
      hidden_ids: state.hidden_ids,
    };
  }

  /** ORFs that are not already annotated, whether or not they are drawn. */
  function orf_pool(state) {
    return state_orfs(state);
  }

  /** Features or primers the current tab can show or hide on the map. */
  function members_for_tab(state) {
    const pool = feature_pool(state).filter((feature) =>
      tab === 'primers' ? is_primer(feature) : !is_primer(feature) && feature.source !== 'orf',
    );
    if (tab === 'features' && kind_filter) return pool.filter(passes_kind);
    return pool;
  }

  function set_members_visible(state, members, visible) {
    const by_kind = new Map();
    for (const feature of members) {
      const kind = feature_kind(feature);
      if (!by_kind.has(kind)) by_kind.set(kind, []);
      by_kind.get(kind).push(feature);
    }
    let hidden = visibility_of(state);
    for (const [kind, group] of by_kind) hidden = set_kind_visible(hidden, kind, group, visible);
    actions.set_feature_visibility({
      hide: hidden.hidden_kinds,
      hide_ids: hidden.hidden_ids,
    });
  }

  function sync_status_bar(state, members) {
    const parts = [];
    if (tab === 'features' && kind_filter) {
      const label = kind_filter.startsWith('class:')
        ? kind_filter === 'class:protein'
          ? 'Protein features'
          : 'DNA features'
        : kind_label(kind_filter);
      parts.push(
        `<button type="button" class="f3-feature-list-chip" data-clear-filter title="Clear filter"><span>${escape_html(label)}</span><i class="${icon('close')}" aria-hidden="true"></i></button>`,
      );
    } else if (tab === 'enzymes' && state.site_filter && state.site_filter !== 'unique') {
      const match = CUTTER_FILTERS.find(([key]) => key === state.site_filter);
      const label = match ? match[1] : 'Custom enzymes';
      parts.push(
        `<button type="button" class="f3-feature-list-chip" data-clear-filter title="Reset to single cutters"><span>${escape_html(label)}</span><i class="${icon('close')}" aria-hidden="true"></i></button>`,
      );
    }
    if (tab === 'enzymes' && state.site_scope && state.site_scope.kind !== 'too_wide') {
      const { kind, start, end } = state.site_scope;
      const where = kind === 'selection' ? 'In selection' : 'In view';
      parts.push(
        `<span class="f3-feature-list-hidden-note">${where} · ${escape_html(format_range(start, end))}</span>`,
      );
    }
    let hidden_count = 0;
    const input = $show_map[0];
    const map_off = Boolean(input && !input.checked && !input.indeterminate);
    $panel.toggleClass('f3-feature-list-map-off', map_off);
    if (!map_off) {
      if (tab === 'enzymes') {
        const names = enzyme_names(state);
        const hidden = state.hidden_enzymes ?? new Set();
        hidden_count = [...names].filter((name) => hidden.has(name)).length;
      } else {
        const hidden = visibility_of(state);
        hidden_count = members.filter((f) => !is_feature_shown(f, hidden)).length;
      }
    }
    if (hidden_count > 0) {
      parts.push(
        `<span class="f3-feature-list-hidden-note">${format_number(hidden_count)} hidden · <button type="button" class="f3-link" data-show-all>Show all</button></span>`,
      );
    }
    $status_bar.html(parts.join('')).prop('hidden', parts.length === 0);
  }

  function sync_map_switch(state, members) {
    const input = $show_map[0];
    if (!input) return;
    if (tab === 'enzymes') {
      if (state.site_scope?.kind === 'too_wide') {
        input.disabled = false;
        input.checked = Boolean(state.show_sites);
        input.indeterminate = false;
        sync_status_bar(state, members);
        return;
      }
      const names = enzyme_names(state);
      const hidden = state.hidden_enzymes ?? new Set();
      const shown = state.show_sites ? [...names].filter((name) => !hidden.has(name)).length : 0;
      input.disabled = !state.all_sites || names.size === 0;
      input.checked = names.size > 0 && shown === names.size;
      input.indeterminate = shown > 0 && shown < names.size;
      sync_status_bar(state, members);
      return;
    }
    input.disabled = members.length === 0;
    if (!members.length || (tab === 'orfs' && !state.show_orfs)) {
      input.checked = false;
      input.indeterminate = false;
      sync_status_bar(state, members);
      return;
    }
    const off = tab === 'orfs' && !state.show_orfs;
    const mode = off ? 'none' : kind_state(members, visibility_of(state));
    input.checked = mode === 'all';
    input.indeterminate = mode === 'some';
    sync_status_bar(state, members);
  }

  /** Mount just the rows that overlap the scroll window. */
  function paint() {
    const count = rows.length;
    if (!count) return;
    const { start, end } = visible_range({
      scroll: $list[0].scrollTop || 0,
      height: $list[0].clientHeight || 0,
      count,
    });
    $spacer.css('height', count * ROW_HEIGHT);
    $window.css({ position: 'absolute', transform: `translateY(${start * ROW_HEIGHT}px)` }).html(
      rows
        .slice(start, end)
        .map(tab === 'enzymes' ? site_html : row_html)
        .join(''),
    );
  }

  function reveal_selected() {
    let index = -1;
    if (tab === 'enzymes') {
      const sel = latest?.selection;
      if (sel && !sel.feature_id) {
        index = rows.findIndex(
          (site) => site.start === sel.start && (!sel.site || site.enzyme === sel.site.enzyme),
        );
      }
    } else {
      index = rows.findIndex((feature) => feature.id === row_selected);
    }
    if (index < 0 || !$list[0]) return;
    const top = index * ROW_HEIGHT;
    const bottom = top + ROW_HEIGHT;
    const scroll = $list[0].scrollTop || 0;
    const height = $list[0].clientHeight || ROW_HEIGHT * FALLBACK_ROWS;
    if (top < scroll) $list[0].scrollTop = top;
    else if (bottom > scroll + height) $list[0].scrollTop = Math.max(0, bottom - height);
  }

  /** The raw text the user typed, escaped, so it can sit inside a note. */
  function no_match() {
    const typed = escape_html(String($query.val() ?? '').trim());
    return `Nothing matches<br><strong>\u201c${typed}\u201d</strong>`;
  }

  function show_note(text) {
    rows = [];
    $spacer.css('height', 'auto');
    $window
      .css({ transform: '', position: 'static' })
      .html(`<p class="f3-feature-list-empty">${text}</p>`);
  }

  function sync_kind_options(features) {
    const counts = new Map();
    const classes = new Map();
    const samples = new Map();
    const totals = { dna: 0, protein: 0 };
    for (const feature of features) {
      const kind = feature_kind(feature);
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      const cls = feature_class(feature);
      classes.set(kind, cls);
      if (!samples.has(kind)) samples.set(kind, feature);
      totals[cls]++;
    }
    kind_groups = {
      all: features.length,
      ...totals,
      kinds: [...counts.entries()]
        .map(([kind, n]) => ({ kind, n, cls: classes.get(kind), sample: samples.get(kind) }))
        .sort((a, b) => kind_label(a.kind).localeCompare(kind_label(b.kind))),
    };
    // A class filter that has nothing left in it falls back to everything.
    if (kind_filter.startsWith('class:') && !totals[kind_filter.slice(6)]) kind_filter = '';
    const key = [...counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([kind, n]) => `${kind}:${n}`)
      .join('|');
    if (key === kind_options_key) return;
    kind_options_key = key;
    const options = [...counts.entries()].sort((a, b) =>
      kind_label(a[0]).localeCompare(kind_label(b[0])),
    );
    $kind.html(
      `<option value="">All types (${format_number(features.length)})</option>${options
        .map(
          ([kind, n]) =>
            `<option value="${escape_html(kind)}">${escape_html(kind_label(kind))} (${n})</option>`,
        )
        .join('')}`,
    );
    if (kind_filter && !kind_filter.startsWith('class:') && !counts.has(kind_filter))
      kind_filter = '';
  }

  /** Ranges currently marked on the map for the filter, as a key (to skip identical updates). */
  let marks_key = '';
  /** Mark the filtered rows on the map, the way search hits are; an empty list clears them. */
  function mark_map(ranges, ids = [], needle = '', count = ranges.length) {
    if (latest?.search_open && latest.query?.trim()) return;
    const key =
      ranges.map((r) => `${r.start}-${r.end}`).join(',') + `|${ids.join(',')}|${needle}|${count}`;
    if (key === marks_key) return;
    marks_key = key;
    actions.set_list_hits(ranges, ids, needle, count);
  }
  let search_was_open = false;
  let seen_clear = 0;

  /** @param {import('./store.js').Store['state']} state */
  function render(state) {
    sync_enzymes(state);
    if (!state?.record) {
      mark_map([]);
      show_note('Open a sequence to browse its features');
      show_count(0, 0, false);
      $count.text('');
      $show_map.prop({ checked: false, disabled: true, indeterminate: false });
      return;
    }
    const q = search_text();
    row_query = q;
    row_selected = state.selection?.feature_id ?? null;
    row_hidden = {
      hidden_kinds: state.hidden_kinds,
      hidden_ids: state.hidden_ids,
    };
    if (tab === 'enzymes') {
      sites_on_map = !!state.show_sites;
      hidden_enzymes = state.hidden_enzymes ?? new Set();
      sync_map_switch(state, []);
      if (!state.all_sites) {
        // Synchronous: populates state.all_sites immediately.
        actions.set_restriction({}, { compute: true });
        state = latest ?? state;
      }
      if (!state.all_sites) {
        show_note('Finding enzymes…');
        show_count(0, 0, false);
        $count.text('');
        return;
      }
      if (state.site_scope?.kind === 'too_wide') {
        const limit = `${Math.round(MAX_SITE_SCOPE / 1000)} kb`;
        const msg =
          state.site_scope.reason === 'circular'
            ? `Select a region (≤ ${limit}) or switch to Linear or Sequence view and zoom in to inspect restriction sites`
            : state.site_scope.reason === 'selection'
              ? `Selection is larger than ${limit}. Select a smaller region to inspect restriction sites`
              : `Zoom in to ${limit} or less, or select a region, to inspect restriction sites`;
        sync_cutter_select(state);
        mark_map([]);
        show_note(msg);
        show_count(0, 0, false);
        list_key = `enzymes\0too_wide\0${state.site_scope.reason}`;
        return;
      }
      enzyme_cuts = cut_counts(state.all_sites ?? []);
      const by_position = (a, b) => a.start - b.start || a.enzyme.localeCompare(b.enzyme);
      const order = {
        position: by_position,
        name: (a, b) => a.enzyme.localeCompare(b.enzyme) || a.start - b.start,
        cuts: (a, b) =>
          (enzyme_cuts.get(a.enzyme) ?? 0) - (enzyme_cuts.get(b.enzyme) ?? 0) ||
          a.enzyme.localeCompare(b.enzyme) ||
          a.start - b.start,
      }[sorts.enzymes];
      const sites = [...catalog_sites(state)].sort(order);
      sync_cutter_select(state);
      const filtered = sites.filter((site) => {
        if (!q) return true;
        const known = ENZYME_BY_NAME.get(site.enzyme);
        const sequence = known?.site ?? '';
        return `${site.enzyme}\n${sequence}\n${format_range(site.start, site.start + site.length)}\n${heat_label(known)}\n${enzyme_detail(known)}`
          .toLowerCase()
          .includes(q);
      });
      const seq_length = state.record.seq.length;
      mark_map(
        q
          ? filtered.map((s) => ({
              start: s.start,
              end: (s.start + s.length) % seq_length || seq_length,
              strand: s.strand,
            }))
          : [],
        [],
        q,
        filtered.length,
      );
      show_count(filtered.length, sites.length, Boolean(q));
      if (!filtered.length) {
        show_note(q ? no_match(q) : 'No restriction sites');
        list_key = `enzymes\0${q}`;
        return;
      }
      const next_key = `enzymes\0${sorts.enzymes}\0${q}\0${filtered.length}\0${filtered[0].enzyme}:${filtered[0].start}`;
      rows = filtered;
      if (next_key !== list_key) {
        list_key = next_key;
        if ($list[0]) $list[0].scrollTop = 0;
      }
      if (!search_focused() && state.selection?.site) reveal_selected();
      paint();
      return;
    }
    orfs_on = Boolean(state.show_orfs);
    const set_if_idle = (role, value) => {
      const $f = $orf_settings.find(`[data-orf="${role}"]`);
      if ($f[0] !== active_element($f[0])) $f.val(value);
    };
    set_if_idle('min_length', state.orf_min_length);
    set_if_idle('require_start', state.orf_require_start ? '1' : '0');
    set_if_idle('strands', state.orf_strands);
    $orf_settings.find('[data-orf-strand]').each((_, b) => {
      b.setAttribute('aria-pressed', String(b.dataset.orfStrand === state.orf_strands));
    });
    $orf_settings
      .find('[data-orf="skip_contained"]')
      .prop('checked', Boolean(state.orf_skip_contained));
    if (tab === 'orfs' && !state.orf_features?.length) {
      const key = `${state.record_index}:${state.record.seq.length}:${state.orf_min_length}:${state.orf_require_start}:${state.orf_strands}`;
      if (orf_requested !== key) {
        orf_requested = key;
        actions.set_orf({ compute: true });
      }
    }
    const pool = (
      tab === 'orfs'
        ? orf_pool(state)
        : feature_pool(state).filter((feature) =>
            tab === 'primers'
              ? is_primer(feature)
              : !is_primer(feature) && feature.source !== 'orf',
          )
    ).sort(
      {
        position: (a, b) => a.start - b.start || a.name.localeCompare(b.name),
        name: (a, b) => a.name.localeCompare(b.name) || a.start - b.start,
        length: (a, b) => feature_length(b) - feature_length(a) || a.start - b.start,
        type: (a, b) =>
          kind_label(feature_kind(a)).localeCompare(kind_label(feature_kind(b))) ||
          a.start - b.start,
      }[sorts[tab]],
    );
    if (tab === 'features') sync_kind_options(pool);
    const typed = kind_filter && tab === 'features' ? pool.filter(passes_kind) : pool;
    const filtered = q ? typed.filter((feature) => feature_matches(feature, q)) : typed;
    mark_map(
      q || kind_filter
        ? filtered.flatMap((f) =>
            f.segments?.length > 1
              ? f.segments.map((s) => ({ start: s.start, end: s.end, strand: f.strand }))
              : [{ start: f.start, end: f.end, strand: f.strand }],
          )
        : [],
      q || kind_filter ? filtered.map((f) => f.id) : [],
      q,
      filtered.length,
    );
    show_count(filtered.length, pool.length, Boolean(q || kind_filter));
    const empty =
      tab === 'primers'
        ? text('no_primers', 'No primers in this record')
        : tab === 'orfs'
          ? text('no_orfs') ||
            `No open reading frames of ${format_number(state.orf_min_length)} aa or longer with the current settings`
          : text('no_features', 'No features in this record');
    sync_map_switch(state, typed);
    if (!filtered.length) {
      show_note(
        q ? no_match(q) : kind_filter ? text('no_matches', 'Nothing matches this filter') : empty,
      );
      list_key = `${tab}\0${kind_filter}\0${q}`;
      return;
    }
    const next_key = `${tab}\0${sorts[tab]}\0${kind_filter}\0${q}\0${filtered.length}\0${filtered[0].id}\0${filtered[filtered.length - 1].id}`;
    rows = filtered;
    if (next_key !== list_key) {
      list_key = next_key;
      if ($list[0]) $list[0].scrollTop = 0;
    }
    if (!search_focused() && row_selected !== pinned_selection) {
      pinned_selection = row_selected;
      reveal_selected();
    }
    paint();
  }

  return {
    $el: $panel,
    /** Switch to the matching tab and filter by feature kind. */
    filter_by_kind(kind) {
      if (kind === 'orf') {
        if (tab !== 'orfs') $panel.find('[data-tab="orfs"]').trigger('click');
        return;
      }
      if (kind === 'primer' || kind === 'primer_bind') {
        if (tab !== 'primers') $panel.find('[data-tab="primers"]').trigger('click');
        return;
      }
      if (tab !== 'features') $panel.find('[data-tab="features"]').trigger('click');
      kind_filter = kind || '';
      $kind.val(kind_filter);
      sync_filter_dot();
      if (latest) render(latest);
    },
    update(state, changed = new Set()) {
      latest = state;
      const visible = state.feature_list_open && !!state.record;
      $panel.toggleClass('f3-feature-list-open', visible).attr('aria-hidden', String(!visible));
      const record_key = state.record
        ? `${state.record_index}:${state.record.name}:${state.record.seq.length}`
        : null;
      if (record_key !== last_record) {
        const previous = last_record;
        last_record = record_key;
        // First bind to a record must not wipe text the user already typed during load.
        if (previous !== null && previous !== undefined && !search_focused()) {
          $query.val('');
          for (const key of Object.keys(queries)) queries[key] = '';
          sync_clear();
        }
      }
      // The x on the toolbar chip asks for the filter to be dropped.
      if (state.list_filter_clear !== seen_clear) {
        seen_clear = state.list_filter_clear;
        if (String($query.val() ?? '') || kind_filter || Object.values(queries).some(Boolean)) {
          $query.val('');
          kind_filter = '';
          $kind.val('');
          for (const key of Object.keys(queries)) queries[key] = '';
          sync_clear();
          sync_filter_dot();
          if (visible) {
            render(state);
            return;
          }
        }
      }
      if (!visible) {
        mark_map([]);
        return;
      }
      // The search bar owns the map's marks while open; take them back when it closes.
      if (state.search_open && state.query?.trim()) {
        // A search started: only one kind of highlighting at a time, so the filter is cleared.
        marks_key = '';
        search_was_open = true;
        if (String($query.val() ?? '') || kind_filter || Object.values(queries).some(Boolean)) {
          $query.val('');
          kind_filter = '';
          $kind.val('');
          for (const key of Object.keys(queries)) queries[key] = '';
          sync_clear();
          render(state);
          return;
        }
      } else if (search_was_open) {
        search_was_open = false;
        render(state);
        return;
      }
      sync_filter_dot();
      const typing = search_focused();
      if (changed.size && !touches(changed, 'status', ...LIST_STALE_KEYS)) return; // nothing it lists changed
      // Selection-only change: keep filtered rows and repaint selection state.
      const stale = [...changed].filter((key) => LIST_STALE_KEYS.includes(key));
      if (
        stale.length === 1 &&
        stale[0] === 'selection' &&
        tab !== 'enzymes' &&
        rows.length &&
        state.record
      ) {
        row_selected = state.selection?.feature_id ?? null;
        const before = $list[0]?.scrollTop ?? 0;
        if (!typing && row_selected !== pinned_selection) {
          pinned_selection = row_selected;
          reveal_selected();
        }
        if (($list[0]?.scrollTop ?? 0) !== before) {
          paint();
        } else {
          for (const item of $window[0].querySelectorAll('.f3-feature-list-item[data-fid]')) {
            item.classList.toggle(
              'f3-feature-list-item-selected',
              item.getAttribute('data-fid') === row_selected,
            );
          }
        }
        return;
      }
      render(state);
    },
    refresh() {
      sync_placeholder();
      if (latest) {
        list_key = '';
        render(latest);
      }
    },
    destroy() {
      $(document).off('click.fivethree_orf_settings');
      resize_observer?.disconnect();
      $panel.remove();
    },
  };
}

/**
 * Floating toggle for the feature list (top-left of the map), like the download control.
 * @param {Object} deps
 * @param {import('./mini.js').Dom} deps.$host  the map (`.f3-views`), so the button sits below the find bar
 * @param {(name: string) => string} deps.icon
 * @param {Record<string, string|string[]>} deps.keymap
 * @param {any} deps.actions
 */
export function create_feature_list_fab({ $host, icon, keymap, actions }) {
  const hint = keymap.toggle_feature_list ? ` (${describe_combo(keymap.toggle_feature_list)})` : '';
  const $fab = el('div', 'f3-float-btn f3-feature-list-fab f3-ui-feature-list-button', {
    role: 'group',
    'aria-label': 'Feature list',
  });
  const $btn = el('button', 'f3-btn', {
    type: 'button',
    'aria-label': 'Feature list',
    title: `Feature list${hint}`,
    'data-f3-title': 'Feature list',
    'data-f3-action': 'toggle_feature_list',
  })
    .html(
      `<i class="${icon('feature_list')}" aria-hidden="true"></i><span class="f3-btn-text">Features</span>`,
    )
    .on('click', () => actions.toggle_feature_list());
  $fab.append($btn).appendTo($host);
  return {
    update(state) {
      $fab.toggle(!!state.record);
      $fab.toggleClass('f3-float-show', state.feature_list_open);
      $btn.attr('aria-pressed', String(state.feature_list_open));
    },
    destroy() {
      $fab.remove();
    },
  };
}
