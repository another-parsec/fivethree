/**
 * Settings popover (the gear in the toolbar): theme, display switches, and a color for each kind
 * of feature that overrides the default. Changes apply live.
 * @module ui/settingsPanel
 */
import { active_element, escape_html } from './dom.js';

/**
 * Feature kinds that can be recolored: label, CSS variable holding the default color, and the
 * `feature_colors` keys to set (a kind is matched by category first, then by type).
 */
const COLOR_KINDS = [
  {
    id: 'promoter',
    label: 'Promoter',
    variable: '--fivethree-f-promoter',
    keys: ['promoter', 'regulatory'],
  },
  {
    id: 'terminator',
    label: 'Terminator',
    variable: '--fivethree-f-terminator',
    keys: ['terminator', 'polyA_signal'],
  },
  {
    id: 'origin',
    label: 'Origin',
    variable: '--fivethree-f-origin',
    keys: ['origin', 'rep_origin'],
  },
  {
    id: 'resistance',
    label: 'Resistance',
    variable: '--fivethree-f-resistance',
    keys: ['resistance'],
  },
  {
    id: 'fluorescent',
    label: 'Fluorescent',
    variable: '--fivethree-f-fluorescent',
    keys: ['fluorescent'],
  },
  { id: 'tag', label: 'Tag', variable: '--fivethree-f-tag', keys: ['tag', 'protein_bind'] },
  {
    id: 'primer',
    label: 'Primer',
    variable: '--fivethree-f-primer',
    keys: ['primer', 'primer_bind'],
  },
  { id: 'gene', label: 'Gene', variable: '--fivethree-f-gene', keys: ['gene'] },
  { id: 'cds', label: 'CDS', variable: '--fivethree-f-cds', keys: ['CDS'] },
  { id: 'mcs', label: 'Multiple cloning site', variable: '--fivethree-f-mcs', keys: ['mcs'] },
];

/** `#rrggbb` for any CSS color, resolved through the viewer so variables and color-mix work. */
function to_hex(color, root) {
  const probe = root.ownerDocument.createElement('span');
  probe.style.display = 'none';
  probe.style.color = color;
  root.appendChild(probe);
  const rgb = getComputedStyle(probe).color.match(/[\d.]+/g) ?? [136, 146, 168];
  root.removeChild(probe);
  return `#${rgb
    .slice(0, 3)
    .map((c) => Math.round(Number(c)).toString(16).padStart(2, '0'))
    .join('')}`;
}

/**
 * @param {Object} deps
 * @param {import('./mini.js').Dom} deps.$root
 * @param {(name: string) => string} deps.icon
 * @param {any} deps.actions
 */
export function create_settings_panel({ $root, icon, actions }) {
  let colors_open = false;
  return function build({ $panel }) {
    $panel.addClass('f3-pop-settings').html(`
      <div class="f3-pop-head">
        <span class="f3-pop-title"><i class="${icon('settings')}" aria-hidden="true"></i> Settings</span>
      </div>
      <div class="f3-sources">
        <label class="f3-set-row">
          <span>Theme</span>
          <select class="f3-field-select" data-role="theme" aria-label="Theme">
            <option value="auto">Match system</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <label class="f3-switch">
          <input type="checkbox" data-setting="color_bases" />
          <span class="f3-switch-track"></span>
          <span>Color bases (A / C / G / T)</span>
        </label>
        <label class="f3-switch">
          <input type="checkbox" data-setting="use_file_colors" />
          <span class="f3-switch-track"></span>
          <span>Use colors stored in file</span>
        </label>
        <label class="f3-switch">
          <input type="checkbox" data-ui="site_tips" />
          <span class="f3-switch-track"></span>
          <span>Cut preview on enzyme hover</span>
        </label>
      </div>
      <section class="f3-set-sec${colors_open ? '' : ' f3-sec-folded'}" data-role="colors-sec">
        <div class="f3-pop-head f3-set-sec-head">
          <button type="button" class="f3-sec-toggle f3-pop-title" data-act="toggle-colors" aria-expanded="${colors_open}">
            <i class="${icon('expand')}" aria-hidden="true"></i>
            <span>Feature colors</span>
            <span class="f3-badge f3-set-custom-count" data-role="custom-count" hidden></span>
          </button>
          <button type="button" class="f3-link" data-act="reset-all" hidden>Reset all</button>
        </div>
        <div class="f3-sec-body f3-set-colors">${COLOR_KINDS.map(
          (kind) => `<div class="f3-set-color" data-kind="${kind.id}">
          <input type="color" data-color="${kind.id}" aria-label="${escape_html(kind.label)} color" />
          <span class="f3-set-color-name">${escape_html(kind.label)}</span>
          <button type="button" class="f3-link" data-reset="${kind.id}" aria-label="Reset ${escape_html(kind.label)} color" title="Back to the default">Reset</button>
        </div>`,
        ).join('')}</div>
      </section>`);

    let latest = null;
    const overrides = () => ({ ...latest.settings.feature_colors });
    const set_kind = (kind, color) => {
      const next = overrides();
      for (const key of kind.keys) {
        if (color) next[key] = color;
        else delete next[key];
      }
      actions.change_settings({ feature_colors: next });
    };
    const kind_of = (id) => COLOR_KINDS.find((k) => k.id === id);

    $panel.on('click', '[data-act="toggle-colors"]', (e) => {
      colors_open = !colors_open;
      e.currentTarget.setAttribute('aria-expanded', String(colors_open));
      $panel.find('[data-role="colors-sec"]').toggleClass('f3-sec-folded', !colors_open);
    });
    $panel.on('change', '[data-role="theme"]', (e) =>
      actions.change_settings({ theme: e.target.value }),
    );
    $panel.on('change', '[data-setting]', (e) =>
      actions.change_settings({ [e.target.dataset.setting]: e.target.checked }),
    );
    $panel.on('change', '[data-ui]', (e) =>
      actions.set_ui({ [e.target.dataset.ui]: e.target.checked }),
    );
    // Dragging in the color picker fires many events; redraw at most once per frame.
    let frame = 0;
    $panel.on('input', '[data-color]', (e) => {
      const kind = kind_of(e.target.dataset.color);
      const color = e.target.value;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => set_kind(kind, color));
    });
    $panel.on('change', '[data-color]', (e) => {
      cancelAnimationFrame(frame);
      set_kind(kind_of(e.target.dataset.color), e.target.value);
    });
    $panel.on('click', '[data-reset]', (e) =>
      set_kind(kind_of(e.currentTarget.dataset.reset), null),
    );
    $panel.on('click', '[data-act="reset-all"]', () =>
      actions.change_settings({ feature_colors: {} }),
    );

    return {
      focus: () => $panel.find('[data-role="theme"]').trigger('focus'),
      update(state) {
        latest = state;
        const { theme, color_bases, use_file_colors, feature_colors } = state.settings;
        $panel.find('[data-role="theme"]').val(theme);
        $panel.find('[data-setting="color_bases"]').prop('checked', color_bases);
        $panel.find('[data-setting="use_file_colors"]').prop('checked', use_file_colors);
        $panel.find('[data-ui="site_tips"]').prop('checked', state.ui?.site_tips !== false);
        let custom_count = 0;
        for (const kind of COLOR_KINDS) {
          const override = kind.keys.map((key) => feature_colors[key]).find(Boolean);
          if (override) custom_count++;
          const $row = $panel.find(`[data-kind="${kind.id}"]`);
          const $input = $row.find('input');
          if (active_element($input[0]) !== $input[0]) {
            $input.val(to_hex(override ?? `var(${kind.variable})`, $root[0]));
          }
          $row.toggleClass('f3-set-color-custom', Boolean(override));
        }
        $panel
          .find('[data-role="custom-count"]')
          .text(custom_count ? `${custom_count} custom` : '')
          .prop('hidden', custom_count === 0);
        $panel.find('[data-act="reset-all"]').prop('hidden', custom_count === 0);
      },
    };
  };
}
