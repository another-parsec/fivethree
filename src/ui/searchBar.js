/**
 * Find bar, shown above the view it searches. A Mode dropdown (DNA or Protein) says how a sequence is read:
 * nucleotides (IUPAC codes allowed, both strands) or a peptide in all six reading frames. Feature
 * and restriction enzyme names are found in either mode.
 * @module ui/searchBar
 */
import { el } from './dom.js';
const DEBOUNCE_MS = 120;
const MODES = [
  ['dna', 'DNA', 'dna', 'Search DNA (IUPAC codes, both strands)'],
  ['protein', 'Protein', 'protein', 'Search protein (all six reading frames)'],
];
const PLACEHOLDERS = {
  dna: 'Find DNA, feature or enzyme',
  protein: 'Find peptide, feature or enzyme',
};

/**
 * @param {Object} deps
 * @param {import('./mini.js').Dom} deps.$host  where the bar goes (at the top): the view area, so it never moves the info panel
 * @param {(name: string) => string} deps.icon
 * @param {any} deps.actions
 */
export function create_search_bar({ $host, icon, actions, msg }) {
  const placeholder_for = (mode) =>
    msg ? msg(mode === 'protein' ? 'search_protein' : 'search_dna') : PLACEHOLDERS[mode];
  const $bar = el('div', 'f3-searchbar', {
    role: 'search',
  }).hide();
  const $input = el('input', 'f3-search-input', {
    type: 'text',
    placeholder: placeholder_for('dna'),
    'aria-label': 'Find sequence',
    spellcheck: 'false',
    autocomplete: 'off',
  });
  const $clear = el('button', 'f3-search-clear', {
    type: 'button',
    'aria-label': 'Clear search',
    title: 'Clear',
  })
    .html(`<i class="${icon('clear')}" aria-hidden="true"></i>`)
    .hide();
  const $count = el('span', 'f3-search-count', {
    'aria-live': 'polite',
  });
  const icon_button = (name, label, handler) =>
    el('button', 'f3-btn', {
      type: 'button',
      'aria-label': label,
      title: label,
    })
      .html(`<i class="${icon(name)}" aria-hidden="true"></i>`)
      .on('click', handler);
  // Mode: how a sequence typed in the box is read.
  const $mode = el('label', 'f3-field f3-search-mode').append(el('span', '', {}).text('Mode'));
  const $mode_select = el('select', 'f3-field-select', {
    'aria-label': 'Search mode',
  })
    .append(
      MODES.map(([mode, text, , title]) =>
        el('option', '', {
          value: mode,
          title,
        }).text(text),
      ),
    )
    .on('change', () => actions.set_search_mode($mode_select.val()))
    .appendTo($mode);
  const $field = el('div', 'f3-search-field').append(
    el('i', `f3-search-icon ${icon('search')}`, {
      'aria-hidden': 'true',
    }),
    $input,
    $count,
    $clear,
  );
  $bar.append(
    $mode,
    $field,
    icon_button('prev', 'Previous match (Shift+Enter)', () => actions.step_hit(-1)),
    icon_button('next', 'Next match (Enter)', () => actions.step_hit(1)),
    icon_button('close', 'Close search (Esc)', () => actions.toggle_search(false)),
  );
  let timer = null;
  const sync_clear = () => {
    const filled = $input.val() !== '';
    $clear.toggle(filled);
    $field.toggleClass('f3-search-has-text', filled);
  };
  $input.on('input', () => {
    sync_clear();
    clearTimeout(timer);
    timer = setTimeout(() => actions.search($input.val()), DEBOUNCE_MS);
  });
  $clear.on('click', () => {
    clearTimeout(timer);
    $input.val('').trigger('focus');
    sync_clear();
    actions.search('');
  });
  $input.on('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(timer);
      actions.search($input.val(), {
        keep_index: true,
      });
      actions.step_hit(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      // Escape clears the text first, and closes the bar when it is already empty.
      if ($input.val()) $clear.trigger('click');
      else actions.toggle_search(false);
    }
    e.stopPropagation(); // typing must never trigger viewer shortcuts
  });
  $host.prepend($bar);
  return {
    $el: $bar,
    update(state) {
      const was_open = $bar.is(':visible');
      $bar.toggle(state.search_open);
      if (state.search_open && !was_open) $input.trigger('focus').trigger('select');
      if (!state.search_open) {
        $input.val('');
        sync_clear();
      }
      const mode = state.search_mode;
      $mode_select.val(mode);
      $input.attr('placeholder', placeholder_for(mode));
      const query = state.query.trim();
      const count = query ? state.hits.length : null;
      $count
        .text(count === null ? '' : count.toLocaleString('en-US'))
        .attr(
          'title',
          count === null
            ? null
            : count === 1
              ? '1 match'
              : `${count.toLocaleString('en-US')} matches`,
        )
        .toggleClass('f3-search-bad', count === 0);
    },
    focus: () => $input.trigger('focus').trigger('select'),
    destroy() {
      clearTimeout(timer);
      $bar.remove();
    },
  };
}
