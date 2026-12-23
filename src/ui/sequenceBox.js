/**
 * The selected sequence inside the info panel: DNA (with a reverse-complement toggle) or the
 * translated protein, in one text area with reverse-complement and copy buttons beside the
 * DNA / Protein switcher. The protein is one of the six reading frames of the selected DNA
 * (forward or reverse, +1 +2 +3), chosen from the reading-frame strip.
 * @module ui/sequenceBox
 */
import { $ } from './mini.js';
import { reverse_complement } from '../core/dna.js';
import { base_at } from '../core/packed.js';
import { AA_NAMES } from '../core/translate.js';
import { longest_open, six_frames } from '../core/selectionInfo.js';
import { el, escape_html } from './dom.js';
import { visible_range } from './featureListPanel.js';
import { aa_kind, format_number } from './format.js';
const COPIED_MS = 1500;
const ROW_HEIGHT = 20; // px; compact row when position indices are hidden
const ROW_HEIGHT_IDX = 28; // px; 10px index band + 18px text when position indices are shown
const OVERSCAN = 3; // rows drawn above and below the visible ones
const FALLBACK_PER_ROW = 40; // when nothing can be measured (hidden, or no layout)
const FALLBACK_HEIGHT = 160;

/** Tiny 1-based position index shown above every 10th letter, aligned so it never clips at row edges. */
const index_attr = (i, col, per_row) => {
  if ((i + 1) % 10 !== 0) return '';
  const edge = col < 2 ? ' data-idx-edge="l"' : col >= per_row - 2 ? ' data-idx-edge="r"' : '';
  return ` data-idx="${i + 1}"${edge}`;
};

/**
 * One colored, labeled base. As in the Sequence view, the cut is a line down through the sequence
 * at `cut` and, for a sticky end, a step across to where the other strand is cut (`overhang`
 * bases along: right for a 5' overhang, left for a 3' one). The markers take no width, so the
 * letters keep their spacing.
 */
const base_cell =
  (dna, cut = null, overhang = 0) =>
  (i, col = 0, per_row = FALLBACK_PER_ROW) => {
    const base = base_at(dna, i);
    const other = cut === null ? null : Math.max(0, Math.min(dna.length, cut + overhang));
    const span = cut === null || other === cut ? 0 : Math.abs(other - cut);
    const marks_at = (at) => {
      let html = '';
      if (at === cut)
        html += `<u class="f3-cutmark f3-cutmark-top${span ? ' f3-cutmark-sticky' : ''}${span && cut < other ? ' f3-cutmark-span' : ''}" style="--n:${span}" title="Cut" aria-label="Cut"></u>`;
      if (span && at === other)
        html += `<u class="f3-cutmark f3-cutmark-low${other < cut ? ' f3-cutmark-span' : ''}" style="--n:${span}" title="Cut" aria-label="Cut"></u>`;
      return html;
    };
    const cell = `<i class="f3-n-${base}" data-i="${i}"${index_attr(i, col, per_row)}>${base}</i>`;
    // A cut sits between two bases: drawn before base `at`, or after the last one.
    return marks_at(i) + cell + (i === dna.length - 1 ? marks_at(dna.length) : '');
  };

/** The label over a hovered base: its position, as in the Linear view. */
const base_tip = (i) => format_number(i + 1);

/** One residue in the color of its class (the start Met green, stops red), with its name. */
const residue_cell =
  (protein, cut = null, orf = null) =>
  (i, col = 0, per_row = FALLBACK_PER_ROW) => {
    const aa = protein[i];
    const kind = aa_kind(aa, i + 1);
    const in_orf = orf && orf.length > 0 && i >= orf.start && i < orf.end;
    const mark = `<u class="f3-cutmark f3-cutmark-top" title="Cut" aria-label="Cut"></u>`;
    const cell = `<i${kind ? ` class="f3-aa-${kind}"` : ''}${in_orf ? ' data-orf="1"' : ''} data-i="${i}"${index_attr(i, col, per_row)}>${escape_html(aa)}</i>`;
    return (
      (i === cut ? mark : '') +
      cell +
      (i === protein.length - 1 && cut === protein.length ? mark : '')
    );
  };

/** Hover preview card for one reading frame: stats, a mini ORF/stop track bar, and a snippet. */
function frame_preview_html(row) {
  const name = `${row.strand === -1 ? 'Reverse' : 'Forward'} +${row.frame + 1}`;
  const stops_text =
    row.stops === 0 ? 'no stops' : `${format_number(row.stops)} stop${row.stops === 1 ? '' : 's'}`;
  const meta = row.open
    ? `${format_number(row.open)} aa \u00b7 ${stops_text}`
    : `no ORF \u00b7 ${stops_text}`;
  const len = Math.max(1, row.protein.length);
  const orf_bar = row.open
    ? `<span class="f3-frame-bar-orf${row.longest ? ' f3-longest' : ''}" style="left:${((row.open_start / len) * 100).toFixed(2)}%;width:${Math.max(2, (row.open / len) * 100).toFixed(2)}%"></span>`
    : '';
  const met_tick =
    row.met >= 0
      ? `<span class="f3-frame-bar-met" style="left:${((row.met / len) * 100).toFixed(2)}%"></span>`
      : '';
  const stop_ticks = row.stop_positions
    .map(
      (pos) =>
        `<span class="f3-frame-bar-stop" style="left:${((pos / len) * 100).toFixed(2)}%"></span>`,
    )
    .join('');
  const seq = row.protein.slice(row.open_start, row.open_end);
  const snippet = !seq
    ? '<span class="f3-frame-snippet-empty">All stop codons</span>'
    : seq.length <= 28
      ? escape_html(seq)
      : `${escape_html(seq.slice(0, 18))}\u2026${escape_html(seq.slice(-6))}`;
  return `<div class="f3-frame-tip-head"><b>${name}</b><span>${meta}${row.truncated ? ' \u00b7 first 600 bp' : ''}</span></div>
    <div class="f3-frame-bar" aria-hidden="true">${orf_bar}${met_tick}${stop_ticks}</div>
    <div class="f3-frame-snippet">${snippet}</div>`;
}

/** The label over a hovered residue: its name and position, as in the Linear view. */
const residue_tip = (protein) => (i) => {
  const aa = protein[i];
  const code = aa === '*' ? '*' : `${AA_NAMES[aa] ?? aa} (${aa})`;
  return `${escape_html(code)} <span>\u00b7 ${format_number(i + 1)}</span>`;
};

/**
 * @param {Object} deps
 * @param {(name: string) => string} deps.icon
 * @param {any} deps.actions
 */
export function create_sequence_box({ icon, actions }) {
  const $box = el('section', 'f3-seqbox', {
    'aria-label': 'Selected sequence',
  });
  let mode = 'dna'; // 'dna' | 'protein'
  let reversed = false; // DNA shown as its reverse complement
  let show_indices = true; // tiny 1-based indices above every 10th letter
  let expanded_overview = false;
  let keep_protein = false;
  let copied_timer = null;
  let orf_copied_timer = null;
  let orf_hi_timer = null;
  let last_state = null;
  let last_key = null;
  $box.html(`
    <div class="f3-seqbox-bar" hidden>
      <button type="button" class="f3-seqbox-bar-toggle" data-role="expand" aria-expanded="false">
        <i class="${icon('expand')}" aria-hidden="true"></i>
        <span data-role="bar-label"></span>
      </button>
      <div class="f3-seqbox-bar-actions">
        <button type="button" class="f3-btn f3-btn-small" data-role="bar-copy" aria-label="Copy sequence" title="Copy sequence">
          <i class="${icon('copy')}" aria-hidden="true"></i>
        </button>
      </div>
    </div>
    <div class="f3-seqbox-head">
      <div class="f3-seqbox-modes" role="group" aria-label="Show">
        <button type="button" class="f3-seqbox-mode" data-mode="dna"><i class="${icon('dna')}" aria-hidden="true"></i><span>DNA</span></button>
        <div class="f3-seqbox-protein-wrap">
          <button type="button" class="f3-seqbox-mode" data-mode="protein"><i class="${icon('protein')}" aria-hidden="true"></i><span>Protein</span></button>
        </div>
      </div>
      <div class="f3-seqbox-tools">
        <button type="button" class="f3-btn f3-btn-small f3-seqbox-toggle" data-role="revcomp" aria-label="Show reverse complement" title="Show the reverse complement: the opposite strand, read 5' to 3'" aria-pressed="false">
          <i class="${icon('reverse_complement')}" aria-hidden="true"></i>
        </button>
        <button type="button" class="f3-btn f3-btn-small f3-seqbox-idx-toggle" data-role="indices" aria-label="Hide position indices" title="Hide position indices" aria-pressed="true">
          <i class="${icon('indices')}" aria-hidden="true"></i>
        </button>
        <button type="button" class="f3-btn f3-btn-small" data-role="copy" aria-label="Copy DNA sequence" title="Copy DNA sequence">
          <i class="${icon('copy')}" aria-hidden="true"></i>
        </button>
      </div>
    </div>
    <div class="f3-seqbox-framepick-wrap">
      <div class="f3-seqbox-framepick" role="radiogroup" aria-label="Reading frame" hidden></div>
      <div class="f3-frame-tip" role="tooltip" hidden></div>
    </div>
    <div class="f3-seqbox-field">
      <div class="f3-seqbox-body f3-seqbox-indices" tabindex="0"><div class="f3-seqbox-space"><div class="f3-seqbox-window"></div></div></div>
    </div>
    <div class="f3-seqbox-note"></div>`);
  const $bar = $box.find('.f3-seqbox-bar');
  const $bar_toggle = $box.find('[data-role="expand"]');
  const $bar_label = $box.find('[data-role="bar-label"]');
  const $bar_copy = $box.find('[data-role="bar-copy"]');
  const $body = $box.find('.f3-seqbox-body');
  const $space = $box.find('.f3-seqbox-space');
  const $window = $box.find('.f3-seqbox-window');
  const $note = $box.find('.f3-seqbox-note');
  const $copy = $box.find('[data-role="copy"]');
  const $copy_icon = $copy.find('i');
  const $revcomp = $box.find('[data-role="revcomp"]');
  const $indices = $box.find('[data-role="indices"]');
  const $modes = $box.find('[data-mode]');
  const $framepick = $box.find('.f3-seqbox-framepick');
  const $frame_tip = $box.find('.f3-frame-tip');
  let shown_strand = 1;
  let shown_frame = 0;
  let frame_rows = [];
  let active_orf = null;

  // Virtual scrolling: the whole text is scrolled through, but only the rows in view (plus a
  // few) are in the DOM. Rows hold a fixed number of characters, so a row's place is arithmetic.
  let source = null; // { id, length, cell, tip }
  let per_row = FALLBACK_PER_ROW;
  let top = 0; // scroll position, kept because detaching the box from the page resets it
  let painted = '';

  /** Characters that fit on one row, from the box's inner width and the width of one character. */
  function fit() {
    const body = $body[0];
    const style = getComputedStyle(body);
    const inner =
      body.clientWidth -
      (parseFloat(style.paddingLeft) || 0) -
      (parseFloat(style.paddingRight) || 0);
    if (inner <= 0) return FALLBACK_PER_ROW;
    const probe = el('span', '', {
      'aria-hidden': 'true',
    })
      .css({
        position: 'absolute',
        visibility: 'hidden',
        'white-space': 'pre',
      })
      .text('M'.repeat(20))
      .appendTo($window);
    const char = probe[0].getBoundingClientRect().width / 20;
    probe.remove();
    if (char > 0) $body[0].style.setProperty('--cw', `${char}px`); // the cut marker's step is sized in bases
    return char > 0 ? Math.max(1, Math.floor(inner / char)) : FALLBACK_PER_ROW;
  }
  const has_indices = () => Boolean(source && source.length >= 10);
  const indices_active = () => show_indices && has_indices();
  const row_height = () => (indices_active() ? ROW_HEIGHT_IDX : ROW_HEIGHT);
  function paint(force = false) {
    if (!source) return;
    const body = $body[0];
    const rh = row_height();
    const total = Math.ceil(source.length / per_row);
    const height = body.clientHeight || FALLBACK_HEIGHT;
    const { start: first, end: last } = visible_range({
      scroll: top,
      height,
      count: total,
      row: rh,
      overscan: OVERSCAN,
    });
    const key = `${source.id}:${per_row}:${rh}:${first}:${last}`;
    if (!force && key === painted) return;
    painted = key;
    let html = '';
    for (let row = first; row < last; row++) {
      const start = row * per_row;
      const end = Math.min(source.length, start + per_row);
      html += '<div class="f3-seqbox-row">';
      for (let i = start; i < end; i++) html += source.cell(i, i - start, per_row);
      html += '</div>';
    }
    $window.css('top', `${first * rh}px`).html(html);
  }

  /** Re-fit the rows to the box's width, keeping the same text at the top. */
  function layout() {
    if (!source) return;
    const rh = row_height();
    const next = fit();
    if (next !== per_row) {
      const index = Math.floor(top / rh) * per_row;
      per_row = next;
      top = Math.floor(index / per_row) * rh;
    }
    $space.css('height', `${Math.ceil(source.length / per_row) * rh}px`);
    $body[0].scrollTop = top;
    paint(true);
  }

  /** Show a sequence; the scroll position is kept only while it is the same one. */
  function show(id, length, cell, tip) {
    if (source?.id !== id) top = 0;
    source = {
      id,
      length,
      cell,
      tip,
    };
    const can_index = has_indices();
    $indices.prop('hidden', !can_index);
    $body.toggleClass('f3-seqbox-indices', show_indices && can_index);
    layout();
  }
  // Hovering a base or residue lights it and shows a small label above it, as in the Linear view.
  const $tip = el('div', 'f3-base-tip').hide().appendTo($box.find('.f3-seqbox-field'));
  const clear_tip = () => $tip.hide();
  $body.on('mouseover', (e) => {
    const cell = e.target.closest?.('i[data-i]');
    if (!cell || !source) return clear_tip();
    const box = cell.getBoundingClientRect();
    const field = $box.find('.f3-seqbox-field')[0].getBoundingClientRect();
    $tip
      .html(source.tip(Number(cell.getAttribute('data-i'))))
      .css({
        left: box.left - field.left + box.width / 2,
        top: box.top - field.top - 22,
      })
      .show();
    // The label is centered on the base, so near either edge it would be cut off by the panel.
    const half = $tip.outerWidth() / 2;
    const center = box.left - field.left + box.width / 2;
    $tip.css({ left: Math.max(half + 2, Math.min(center, field.width - half - 2)) });
  });
  $body.on('mouseleave', clear_tip);
  $body.on('scroll', () => {
    clear_tip();
    top = $body[0].scrollTop;
    paint();
  });
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => layout()) : null;
  observer?.observe($body[0]);

  /** What the copy button copies right now: it follows the DNA / Protein choice and the flip. */
  const copy_label = () =>
    mode === 'protein'
      ? 'Copy protein sequence'
      : reversed
        ? 'Copy reverse complement'
        : 'Copy DNA sequence';
  const reset_copy = () => {
    clearTimeout(copied_timer);
    const label = copy_label();
    $copy.removeClass('f3-copied').attr({
      'aria-label': label,
      title: label,
    });
    $copy_icon.attr('class', icon('copy'));
  };
  $modes.on('click', (e) => {
    mode = e.currentTarget.getAttribute('data-mode');
    reset_copy();
    render(last_state);
  });
  $revcomp.on('click', () => {
    reversed = !reversed;
    reset_copy();
    render(last_state);
  });
  $indices.on('click', () => {
    const prev_h = row_height();
    show_indices = !show_indices;
    const label = show_indices ? 'Hide position indices' : 'Show position indices';
    $indices.attr({
      'aria-pressed': String(show_indices),
      'aria-label': label,
      title: label,
    });
    $body.toggleClass('f3-seqbox-indices', indices_active());
    if (source) {
      const index = Math.floor(top / prev_h) * per_row;
      top = Math.floor(index / per_row) * row_height();
      layout();
    }
  });
  const hide_frame_tip = () => $frame_tip.prop('hidden', true);
  const show_frame_tip = (node) => {
    const strand = Number(node.getAttribute('data-strand'));
    const frame = Number(node.getAttribute('data-frame'));
    const row = frame_rows.find((r) => r.strand === strand && r.frame === frame);
    if (!row) return hide_frame_tip();
    $frame_tip.html(frame_preview_html(row)).prop('hidden', false);
  };
  $framepick.on('mouseover', 'button[data-frame]', (e) => show_frame_tip(e.currentTarget));
  $framepick.on('focusin', 'button[data-frame]', (e) => show_frame_tip(e.currentTarget));
  $framepick.on('mouseleave', hide_frame_tip);
  $framepick.on('focusout', (e) => {
    if (!$framepick[0].contains(e.relatedTarget)) hide_frame_tip();
  });

  const set_orf_highlight = (on) => {
    clearTimeout(orf_hi_timer);
    $body.toggleClass('f3-seqbox-orf-hi', Boolean(on && active_orf?.length));
  };
  $note.on('mouseover', '[data-orf-hi]', () => set_orf_highlight(true));
  $note.on('focusin', '[data-orf-hi]', () => set_orf_highlight(true));
  $note.on('mouseleave', '[data-orf-hi]', () => set_orf_highlight(false));
  $note.on('focusout', '[data-orf-hi]', () => set_orf_highlight(false));
  $note.on('click', '[data-role="scroll-orf"]', () => {
    if (!active_orf?.length || !source) return;
    const row = Math.floor(active_orf.start / per_row);
    top = Math.max(0, row * row_height());
    $body[0].scrollTop = top;
    paint(true);
    set_orf_highlight(true);
    orf_hi_timer = setTimeout(() => $body.removeClass('f3-seqbox-orf-hi'), 1100);
  });
  $note.on('click', '[data-role="copy-orf"]', async (e) => {
    const $btn = $(e.currentTarget);
    if (!(await actions.copy('orf'))) return;
    const $i = $btn.find('i');
    $btn.addClass('f3-copied').attr({
      'aria-label': 'Copied ORF to clipboard',
      title: 'Copied ORF to clipboard',
    });
    $i.attr('class', icon('check'));
    clearTimeout(orf_copied_timer);
    orf_copied_timer = setTimeout(() => {
      const label = `Copy longest open stretch (${format_number(active_orf?.length ?? 0)} aa)`;
      $btn.removeClass('f3-copied').attr({ 'aria-label': label, title: label });
      $i.attr('class', icon('copy'));
    }, COPIED_MS);
  });
  $note.on('click', '[data-role="select-orf"]', () => {
    if (!active_orf?.length) return;
    keep_protein = true;
    if (!actions.select_orf?.()) keep_protein = false;
  });

  $box.on('click', '[data-frame]', (e) => {
    e.preventDefault();
    hide_frame_tip();
    const node = e.currentTarget;
    actions.set_reading(
      Number(node.getAttribute('data-strand')),
      Number(node.getAttribute('data-frame')),
    );
  });
  $copy.on('click', async () => {
    const kind = mode === 'protein' ? 'protein' : reversed ? 'reverse_complement' : 'dna';
    if (!(await actions.copy(kind))) return;
    $copy.addClass('f3-copied').attr({
      'aria-label': 'Copied to clipboard',
      title: 'Copied to clipboard',
    });
    $copy_icon.attr('class', icon('check'));
    clearTimeout(copied_timer);
    copied_timer = setTimeout(reset_copy, COPIED_MS);
  });
  // The six reading frames as one compact segmented strip (+1 +2 +3 | -1 -2 -3). Hovering a pill
  // opens a mini ORF/stop track preview; the caption below highlights, scrolls, copies, or selects
  // the active frame's longest open stretch and offers a 1-click jump to the best frame.
  let framepick_for = null;
  function render_frames(dna, orf) {
    $framepick.prop('hidden', !dna);
    if (!dna) {
      framepick_for = null;
      frame_rows = [];
      hide_frame_tip();
      set_orf_highlight(false);
      $note.empty();
      return;
    }
    const key = `${last_key}|${shown_strand}|${shown_frame}`;
    if (framepick_for === dna && $framepick.attr('data-key') === key) return;
    framepick_for = dna;
    $framepick.attr('data-key', key);
    hide_frame_tip();
    set_orf_highlight(false);
    frame_rows = six_frames(dna);
    const chip = (row) => {
      const on = row.strand === shown_strand && row.frame === shown_frame;
      const sign = row.strand === -1 ? '\u2212' : '+';
      const name = `${row.strand === -1 ? 'Reverse' : 'Forward'} +${row.frame + 1}`;
      const stretch = row.open
        ? `longest open stretch ${format_number(row.open)} aa`
        : 'no open stretch';
      return `<button type="button" role="radio" aria-checked="${on}" data-strand="${row.strand}" data-frame="${row.frame}" class="${on ? 'f3-active' : ''}${row.longest ? ' f3-longest' : ''}" aria-label="${name}, ${stretch}">${sign}${row.frame + 1}</button>`;
    };
    $framepick.html(
      `${frame_rows.slice(0, 3).map(chip).join('')}<span class="f3-seqbox-framepick-sep" aria-hidden="true"></span>${frame_rows.slice(3).map(chip).join('')}`,
    );
    const current = frame_rows.find(
      (row) => row.strand === shown_strand && row.frame === shown_frame,
    );
    const best = frame_rows.find((row) => row.longest);
    if (!current) return $note.empty();
    const open_len = orf?.length ?? current.open;
    const can_select = Boolean(open_len && open_len * 3 < dna.length);
    const copy_orf_label = `Copy longest open stretch (${format_number(open_len)} aa)`;
    const left = open_len
      ? `<span class="f3-seqbox-orf-group"><button type="button" class="f3-seqbox-orf-label" data-role="scroll-orf" data-orf-hi="1" title="Hover to highlight, click to scroll to longest open stretch">${format_number(open_len)} aa open</button><button type="button" class="f3-seqbox-note-btn" data-role="copy-orf" data-orf-hi="1" aria-label="${copy_orf_label}" title="${copy_orf_label}"><i class="${icon('copy')}" aria-hidden="true"></i></button>${can_select ? `<button type="button" class="f3-seqbox-note-btn" data-role="select-orf" data-orf-hi="1" aria-label="Select this ORF on the map" title="Select this ORF on the map"><i class="${icon('zoom_selection')}" aria-hidden="true"></i></button>` : ''}</span>`
      : '<span>No open stretch</span>';
    const right =
      best && !current.longest
        ? `<span class="f3-seqbox-orf-best">Best: <button type="button" class="f3-link" data-strand="${best.strand}" data-frame="${best.frame}">${best.strand === -1 ? '\u2212' : '+'}${best.frame + 1} (${format_number(best.open)} aa)</button></span>`
        : '';
    $note.html(left + right);
  }
  function render({
    dna,
    protein: translation,
    strand: read_strand = 1,
    frame = 0,
    frames = false,
    protein_hint,
    cut = null,
    overhang = 0,
    protein_cut = null,
    protease = false,
    compact = false,
  }) {
    const protein = translation ?? '';
    const has_protein = protein.length > 0;
    shown_strand = read_strand === -1 ? -1 : 1;
    shown_frame = frame === 1 || frame === 2 ? frame : 0;
    if (mode === 'protein' && !has_protein) mode = 'dna';
    $modes.each((_, node) => {
      const active = node.getAttribute('data-mode') === mode;
      $(node).toggleClass('f3-active', active).attr('aria-pressed', String(active));
    });
    $modes
      .filter('[data-mode="protein"]')
      .prop('disabled', !has_protein)
      .attr('title', has_protein ? '' : protein_hint);
    active_orf = mode === 'protein' && frames && has_protein ? longest_open(protein) : null;
    render_frames(mode === 'protein' && frames ? dna : null, active_orf);
    $body.toggleClass('f3-seqbox-protein', mode === 'protein');
    $body.toggleClass('f3-seqbox-protease', protease);
    const id = `${last_key}|${cut}|${overhang}|${protein_cut}|${mode}|${reversed}|${shown_strand}|${shown_frame}`;
    if (mode === 'protein')
      show(
        id,
        protein.length,
        residue_cell(protein, protein_cut, active_orf),
        residue_tip(protein),
      );
    else {
      const shown = !reversed
        ? dna
        : typeof dna?.reverse_complement === 'function'
          ? dna.reverse_complement()
          : reverse_complement(dna);
      const at = cut === null ? null : reversed ? shown.length - cut : cut;
      show(id, shown.length, base_cell(shown, at, reversed ? -overhang : overhang), base_tip);
    }

    // The reverse-complement icon belongs to DNA only.
    const flip_label = reversed
      ? 'Showing the reverse complement: click to show the sequence as it is'
      : "Show the reverse complement: the opposite strand, read 5' to 3'";
    $revcomp.prop('hidden', mode !== 'dna').attr({
      'aria-pressed': String(reversed),
      'aria-label': flip_label,
      title: flip_label,
    });
    if (!$copy.hasClass('f3-copied')) reset_copy(); // the copy label follows what is shown

    const is_compact = Boolean(compact);
    const folded = is_compact && !expanded_overview;
    $bar.prop('hidden', !is_compact);
    if (is_compact) {
      $bar_label.text(`Full sequence · ${format_number(dna?.length ?? 0)} bp`);
      $bar_toggle.attr('aria-expanded', String(!folded));
    }
    $box.toggleClass('f3-seqbox-compact', folded);
  }
  $bar_toggle.on('click', () => {
    expanded_overview = !expanded_overview;
    if (last_state) render(last_state);
    if (expanded_overview) layout();
  });
  $bar_copy.on('click', () => {
    $copy.trigger('click');
    const $i = $bar_copy.find('i');
    $i.attr('class', icon('check'));
    $bar_copy.addClass('f3-copied');
    setTimeout(() => {
      $i.attr('class', icon('copy'));
      $bar_copy.removeClass('f3-copied');
    }, COPIED_MS);
  });
  return {
    $el: $box,
    /**
     * @param {Object} content
     * @param {string} content.key  changes whenever a different sequence is shown
     * @param {string} content.dna
     * @param {string} [content.protein]  translation ('' when there is none)
     * @param {1|-1} [content.strand]  strand the protein is read from
     * @param {0|1|2} [content.frame]  bases skipped at the 5' end
     * @param {boolean} [content.frames]  the gear can switch among the six frames
     * @param {'dna'|'protein'} [content.prefer]  view to open when this is a new selection
     * @param {string} [content.protein_hint]  why Protein is unavailable
     */
    update(content) {
      last_state = content;
      // A new selection picks its own view: a coding feature opens on its protein, anything else
      // on DNA. Zooming and other redraws keep whatever the user switched to.
      if (content.key !== last_key) {
        last_key = content.key;
        if (keep_protein) keep_protein = false;
        else if (content.prefer === 'protein' || content.prefer === 'dna') mode = content.prefer;
        reversed = false;
        reset_copy();
      }
      render(content);
    },
    destroy() {
      observer?.disconnect();
      clearTimeout(copied_timer);
      clearTimeout(orf_copied_timer);
      clearTimeout(orf_hi_timer);
      $box.remove();
    },
  };
}
