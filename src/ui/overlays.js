/**
 * Empty, loading and error states, plus the keyboard-shortcut cheat sheet.
 * @module ui/overlays
 */
import { $ } from './mini.js';
import { el, escape_html } from './dom.js';
import { describe_combo } from './shortcuts.js';
const ACCEPT =
  '.gb,.gbk,.genbank,.gbff,.ape,.fa,.fasta,.fna,.fas,.seq,.txt,.dna,.embl,.gff,.gff3,.gz';
const HELP_GROUPS = [
  [
    'Copy',
    [
      ['copy', 'Copy DNA'],
      ['copy_reverse', 'Copy reverse complement'],
      ['copy_protein', 'Copy protein'],
      ['copy_fasta', 'Copy as FASTA'],
    ],
  ],
  [
    'Selection',
    [
      ['select_all', 'Select all'],
      ['clear', 'Clear selection'],
      ['extend_left', 'Extend left'],
      ['extend_right', 'Extend right'],
      ['prev_feature', 'Previous feature'],
      ['next_feature', 'Next feature'],
      ['go_start', 'Go to start'],
      ['go_end', 'Go to end'],
    ],
  ],
  [
    'Views',
    [
      ['view_linear', 'Linear view'],
      ['view_sequence', 'Sequence view'],
      ['view_circular', 'Circular view'],
      ['zoom_in', 'Zoom in'],
      ['zoom_out', 'Zoom out'],
      ['zoom_fit', 'Fit to window'],
      ['zoom_selection', 'Zoom to selection'],
    ],
  ],
  [
    'Tools',
    [
      ['find', 'Find sequence'],
      ['toggle_restriction', 'Restriction sites'],
      ['toggle_features', 'All features'],
      ['toggle_feature_list', 'Feature list'],
      ['toggle_auto_features', 'Auto-annotated features'],
      ['toggle_panel', 'Info panel'],
      ['help', 'This help'],
    ],
  ],
];

/**
 * @param {Object} deps
 * @param {import('./mini.js').Dom} deps.$root
 * @param {import('./mini.js').Dom} deps.$stage
 * @param {(name: string) => string} deps.icon
 * @param {Record<string, string|string[]>} deps.keymap
 * @param {any} deps.actions
 */
export function create_overlays({ $root, $stage, icon, keymap, actions }) {
  const $state = el('div', 'f3-state').appendTo($stage);
  const $file = el('input', 'f3-file-input', {
    type: 'file',
    accept: ACCEPT,
    hidden: '',
    'aria-hidden': 'true',
    tabindex: -1,
  });
  $file.on('change', () => {
    const file = $file[0].files?.[0];
    if (file) actions.load_file(file);
    $file.val('');
  });
  $root.append($file);
  const pick_button = (label) =>
    el('button', 'f3-cta', {
      type: 'button',
    })
      .html(`<i class="${icon('upload')}" aria-hidden="true"></i> ${label}`)
      .on('click', () => $file.trigger('click'));
  const $help = el('div', 'f3-help', {
    role: 'dialog',
    'aria-label': 'Keyboard shortcuts',
  })
    .hide()
    .appendTo($root);
  $help.on('click', (e) => {
    if (e.target === $help[0] || $(e.target).closest('[data-close]').length)
      actions.toggle_help(false);
  });
  function render_help() {
    const groups = HELP_GROUPS.map(([title, items]) => {
      const rows = items
        .filter(([action]) => keymap[action])
        .map(
          ([action, label]) =>
            `<li><span>${label}</span><kbd>${escape_html(describe_combo(keymap[action]))}</kbd></li>`,
        )
        .join('');
      return rows ? `<section><h4>${title}</h4><ul>${rows}</ul></section>` : '';
    }).join('');
    $help.html(
      `<div class="f3-help-card"><header><h3>Keyboard shortcuts</h3><button type="button" class="f3-btn" data-close aria-label="Close"><i class="${icon('close')}" aria-hidden="true"></i></button></header><div class="f3-help-grid">${groups}</div><p class="f3-muted">Shortcuts work while the viewer has focus.</p></div>`,
    );
  }
  return {
    open_file_picker: () => $file.trigger('click'),
    update(state) {
      $state.empty().removeAttr('data-kind');
      if (state.status === 'empty') {
        $state.attr('data-kind', 'empty').append(
          el('i', `f3-state-icon ${icon('dna')}`, {
            'aria-hidden': 'true',
          }),
          el('p', 'f3-state-lead').text(
            state.readonly ? 'No sequence loaded' : 'Load a DNA file to view its features',
          ),
          ...(!state.drop_files
            ? []
            : [
                el('p', 'f3-state-hint').text(
                  'Drop a GenBank, FASTA, SnapGene (.dna), EMBL or GFF3 file here',
                ),
              ]),
          ...(state.show_open_button ? [pick_button('Choose file')] : []),
        );
      } else if (state.status === 'loading') {
        $state.attr('data-kind', 'loading').append(
          el('i', `f3-state-icon ${icon('loading')}`, {
            'aria-hidden': 'true',
          }),
          el('p', 'f3-state-lead', {
            role: 'status',
          }).text(state.loading_message || 'Reading file…'),
        );
      } else if (state.status === 'error') {
        $state.attr('data-kind', 'error').append(
          el('i', `f3-state-icon ${icon('error')}`, {
            'aria-hidden': 'true',
          }),
          el('h3').text('Could not open this file'),
          el('p').text(state.error ?? 'Unknown error'),
          ...(state.show_open_button ? [pick_button('Try another file')] : []),
        );
      }
      $state.toggle(state.status !== 'ready');
      if (state.help_open && !$help.is(':visible')) {
        render_help();
        $help.show().find('button').first().trigger('focus');
      } else if (!state.help_open) {
        $help.hide();
      }
    },
    destroy() {
      $state.remove();
      $file.remove();
      $help.remove();
    },
  };
}
