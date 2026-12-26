/**
 * Info panel: facts about the selection (or the whole record), its sequence (see sequenceBox)
 * and protein properties.
 * @module ui/panel
 */
import { $ } from './mini.js';
import { gc_content } from '../core/dna.js';
import {
  feature_kind,
  feature_pool,
  find_feature,
  is_feature_shown,
  is_protein_feature,
  set_feature_visible,
  set_kind_visible,
  state_orfs,
} from '../core/featureFilter.js';
import { el, escape_html } from './dom.js';
import {
  capitalize,
  format_bp,
  format_number,
  format_range,
  format_weight,
  tm_color,
} from './format.js';
import { mark_html } from './matchMark.js';
import { ENZYMES } from '../core/restriction.js';
import { enzyme_detail, heat_label } from '../core/enzymeMeta.js';
import { create_sequence_box } from './sequenceBox.js';
import { feature_color } from './theme.js';
import { feature_by_id } from '../core/featureIndex.js';
import { annotations_for_segments } from '../core/layers.js';
import { cleavage_products, cut_motif } from '../core/protease.js';
const HIDDEN_QUALIFIERS = new Set(['translation', 'codon_start', 'transl_table', 'label']);
/** At or above this fraction the GC percentage is shown bold. */
const HIGH_GC = 0.6;
const row = (label, value) => `<dt>${label}</dt><dd>${value}</dd>`;

/** The GC percentage with a subtle inline micro-bar; bold when the sequence is GC-rich. */
const gc_percent = (fraction) => {
  const pct = Math.max(0, Math.min(100, fraction * 100));
  const text = `${pct.toFixed(1)}%`;
  const val = fraction >= HIGH_GC ? `<b>${text}</b>` : text;
  return `<span class="f3-gc"><span class="f3-gc-bar" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></span>${val}</span>`;
};

/**
 * @param {Object} deps
 * @param {import('./mini.js').Dom} deps.$parent
 * @param {(name: string) => string} deps.icon
 * @param {any} deps.actions
 * @param {Record<string,string>} deps.feature_colors
 */
export function create_panel({ $parent, icon, actions, feature_colors, msg }) {
  const text = (key, fallback) => (msg ? msg(key, fallback) : fallback);
  const $panel = el('aside', 'f3-panel', {
    'aria-label': 'Details',
  }).appendTo($parent);
  let latest_state = null;
  $panel.on('click', '[data-action]', (e) => {
    const name = e.currentTarget.getAttribute('data-action');
    if (name === 'close') actions.toggle_panel(false);
    else if (name === 'back') actions.clear_selection?.();
    else if (name === 'focus-feature') {
      const id = e.currentTarget.getAttribute('data-fid');
      if (id) actions.focus_feature?.(id);
    } else if (name === 'copy-fasta') {
      const id = e.currentTarget.getAttribute('data-fid');
      if (id) actions.copy_feature?.(id, 'fasta');
    } else if (name === 'toggle-feature-vis' && latest_state) {
      const id = e.currentTarget.getAttribute('data-fid');
      const hidden = {
        hidden_kinds: latest_state.hidden_kinds,
        hidden_ids: latest_state.hidden_ids,
      };
      const feature =
        feature_pool(latest_state).find((item) => item.id === id) ?? find_feature(latest_state, id);
      if (!feature) return;
      if (feature.source === 'orf') {
        const members = state_orfs(latest_state);
        if (!latest_state.show_orfs) {
          const next = set_feature_visible(
            set_kind_visible(hidden, 'orf', members, false),
            feature,
            members,
            true,
          );
          actions.set_feature_visibility?.({ hide: next.hidden_kinds, hide_ids: next.hidden_ids });
          actions.set_orf?.({ show: true });
          return;
        }
        const next = set_feature_visible(
          hidden,
          feature,
          members,
          !is_feature_shown(feature, hidden),
        );
        actions.set_feature_visibility?.({ hide: next.hidden_kinds, hide_ids: next.hidden_ids });
        return;
      }
      const pool = feature_pool(latest_state);
      const kind = feature_kind(feature);
      const members = pool.filter((item) => feature_kind(item) === kind);
      const next = set_feature_visible(
        hidden,
        feature,
        members,
        !is_feature_shown(feature, hidden),
      );
      actions.set_feature_visibility?.({
        hide: next.hidden_kinds,
        hide_ids: next.hidden_ids,
      });
    } else if (name === 'toggle-enzyme-vis' && latest_state) {
      const enzyme = e.currentTarget.getAttribute('data-enzyme');
      if (!enzyme) return;
      const hidden = new Set(latest_state.hidden_enzymes ?? []);
      const shown = latest_state.show_sites && !hidden.has(enzyme);
      if (shown) hidden.add(enzyme);
      else hidden.delete(enzyme);
      actions.set_restriction?.({
        ...(shown ? {} : { show: true }),
        hidden_enzymes: hidden,
      });
    } else if (name === 'select-annotation') {
      const id = e.currentTarget.getAttribute('data-aid');
      if (id) actions.select_annotation?.(id, e.shiftKey, e.originalEvent ?? e);
    }
  });
  $panel.on('click', '[data-browse-kind]', (e) => {
    const kind = e.currentTarget.getAttribute('data-browse-kind');
    if (kind) actions.browse_feature_kind?.(kind);
  });
  const sequence_box = create_sequence_box({
    icon,
    actions,
  });

  // Sections the user folded away; kept here so they stay folded when the panel redraws.
  const folded = new Set();

  /** A titled section that folds away behind a chevron. `tools` sits at the right of the heading. */
  const section = (id, title, body, tools = '') => {
    const open = !folded.has(id);
    return `<section class="f3-sec${open ? '' : ' f3-sec-folded'}" data-sec="${id}">
      <h4 class="f3-sec-head"><button type="button" class="f3-sec-toggle" data-fold="${id}" aria-expanded="${open}"><i class="${icon('expand')}" aria-hidden="true"></i><span>${title}</span></button>${tools}</h4>
      <div class="f3-sec-body">${body}</div>
    </section>`;
  };
  /** Which frame the statistics below describe; the frames themselves are picked in the sequence box. */
  const frame_label = (strand, frame) =>
    `<span class="f3-protein-frame-label">${escape_html(`${strand === -1 ? 'Reverse' : 'Forward'} +${frame + 1}`)}</span>`;
  $panel.on('click', '[data-fold]', (e) => {
    const id = e.currentTarget.getAttribute('data-fold');
    const open = folded.delete(id) ? true : (folded.add(id), false);
    $(e.currentTarget).attr('aria-expanded', String(open));
    $(e.currentTarget).closest('.f3-sec').toggleClass('f3-sec-folded', !open);
  });
  // Whole-record numbers, worked out once per record / feature list (not on every redraw).
  const gc_cache = new WeakMap();
  const summary_cache = new WeakMap();
  const record_gc = (record) => {
    if (!gc_cache.has(record)) gc_cache.set(record, gc_content(record.seq));
    return gc_cache.get(record);
  };
  const feature_summary = (features) => {
    if (!summary_cache.has(features)) {
      const counts = new Map();
      let total = 0;
      for (const f of features) {
        if (f.source === 'orf') continue;
        total++;
        const key = f.category ?? f.type;
        const kind = feature_kind(f);
        const entry = counts.get(key) ?? { name: key, kind, n: 0, sample: f };
        entry.n++;
        counts.set(key, entry);
      }
      summary_cache.set(features, {
        total,
        html: [...counts.values()]
          .sort((a, b) => b.n - a.n)
          .map(
            ({ name, kind, n, sample }) =>
              `<li><button type="button" class="f3-count-btn" data-browse-kind="${escape_html(kind)}" title="Filter feature list by ${escape_html(name)}"><span class="f3-count-dot" style="background:${feature_color(sample, feature_colors)}" aria-hidden="true"></span><span class="f3-count-name">${escape_html(name)}</span><b>${n}</b></button></li>`,
          )
          .join(''),
      });
    }
    return summary_cache.get(features);
  };
  function overview(state) {
    const { record, features } = state;
    const { total, html: summary } = feature_summary(features);
    const ann_count = (state.layers ?? [])
      .filter((l) => l.visible)
      .reduce((sum, l) => sum + l.items.length, 0);
    return `
      <header class="f3-panel-head"><div class="f3-panel-head-main"><h3 class="f3-record-title">${escape_html(record.name)}</h3></div>
        <button type="button" class="f3-btn f3-btn-small f3-panel-close" data-action="close" aria-label="Close panel"><i class="${icon('close')}" aria-hidden="true"></i></button>
      </header>
      ${record.definition ? `<p class="f3-panel-note">${escape_html(record.definition)}</p>` : ''}
      <dl class="f3-facts">
        ${row('Length', format_bp(record.seq.length))}
        ${row('Topology', escape_html(capitalize(record.topology)))}
        ${row('GC content', gc_percent(record_gc(record)))}
        ${row('Features', format_number(total))}
        ${ann_count ? row('Annotations', format_number(ann_count)) : ''}
      </dl>
      ${summary ? section('types', 'Feature types', `<ul class="f3-counts">${summary}</ul>`) : ''}
      <div data-slot="sequence"></div>`;
  }

  /** What the sequence box shows for the selection: its DNA and, if it codes, its protein. */
  function selection_content(state) {
    const { selection, info, features, record, protease_cuts, read_frame } = state;
    const feature = selection.feature_id
      ? (feature_by_id(features, selection.feature_id) ?? find_feature(state, selection.feature_id))
      : null;
    const site = selection.site;
    if (site) {
      // A restriction site is not translated; the DNA marks where the enzyme cuts.
      const n = record.seq.length;
      let cut = site.cut - selection.start;
      if (cut < 0) cut += n;
      return {
        key: `site:${site.enzyme}:${selection.start}:${selection.end}`,
        dna: selection.sequence ?? info.dna,
        protein: '',
        strand: 1,
        frame: 0,
        frames: false,
        prefer: 'dna',
        protein_hint: text('restriction_not_translated', 'Not translated: a restriction site'),
        overhang: site.overhang,
        cut: cut >= 0 && cut <= info.length ? cut : null,
      };
    }
    // A protease cuts the protein, so the mark is on its translation, never on the DNA.
    const protease = feature ? protease_cuts?.get(feature.id) : null;
    let protein_cut = null;
    if (protease) {
      const phase = Math.max(0, Math.min(2, Number(feature.qualifiers?.codon_start ?? 1) - 1));
      const own_frame = read_frame !== 0 && read_frame !== 1 && read_frame !== 2;
      if (own_frame && (protease.offset - phase) % 3 === 0)
        protein_cut = (protease.offset - phase) / 3;
    }
    return {
      key: `sel:${selection.start}:${selection.end}:${selection.feature_id ?? ''}`,
      dna: selection.sequence ?? info.dna,
      protein_cut,
      protease: Boolean(protease),
      protein: info.protein,
      strand: info.strand,
      frame: info.frame ?? 0,
      // A coding feature has one reading frame (its strand and codon_start), so the other five are
      // only offered for a free selection.
      frames: !feature && info.length >= 3,
      prefer: feature && is_protein_feature(feature) ? 'protein' : 'dna',
      protein_hint:
        feature && !is_protein_feature(feature)
          ? text('dna_only_feature', 'DNA-only feature: not translated')
          : text('short_selection_protein', 'Select at least 3 bases to translate'),
    };
  }

  /** With nothing selected the box offers the whole sequence (copy it, or its reverse complement). */
  function record_content({ record }) {
    return {
      key: `record:${record.name}:${record.seq.length}`,
      dna: record.seq,
      protein: '',
      strand: 1,
      frame: 0,
      frames: false,
      compact: true,
      prefer: 'dna',
      protein_hint: text(
        'no_selection_protein',
        'Select a coding feature or a region to translate',
      ),
    };
  }
  /** A clicked restriction site: the enzyme, where it cuts on both strands, and how to use it. */
  function site_details(state, site) {
    const { selection } = state;
    const enzyme = (state.enzymes ?? ENZYMES).find((e) => e.name === site.enzyme);
    const cutting = enzyme?.site
      ? (() => {
          const marked = enzyme.site.slice(0, enzyme.top) + '^' + enzyme.site.slice(enzyme.top);
          return enzyme.top >= 0 && enzyme.top <= enzyme.site.length
            ? `<code>${escape_html(marked)}</code>`
            : `<code>${escape_html(enzyme.site)}</code>`;
        })()
      : '';
    const counts = (state.all_sites ?? []).filter((s) => s.enzyme === site.enzyme).length;
    const count_label =
      state.site_scope?.kind === 'selection'
        ? 'Cuts in selection'
        : state.site_scope?.kind === 'window'
          ? 'Cuts in region'
          : 'Cuts in sequence';
    const range = format_range(
      selection.start,
      selection.end > selection.start
        ? selection.end
        : selection.start + (enzyme?.site.length ?? 0),
    );
    const extra = [heat_label(enzyme), enzyme_detail(enzyme)].filter(Boolean).join('. ');
    const enzyme_shown =
      Boolean(state.show_sites) && !(state.hidden_enzymes?.has(site.enzyme) ?? false);
    const vis_label = enzyme_shown ? 'Hide enzyme on map' : 'Show enzyme on map';
    let html = `
      <header class="f3-panel-head f3-panel-head-sel">
        <div class="f3-panel-head-top">
          <button type="button" class="f3-panel-back" data-action="back" title="Back to record overview"><i class="${icon('prev')}" aria-hidden="true"></i><span>${escape_html(state.record.name)}</span></button>
          <div class="f3-panel-head-actions">
            <button type="button" class="f3-btn f3-btn-small" data-action="toggle-enzyme-vis" data-enzyme="${escape_html(site.enzyme)}" aria-pressed="${enzyme_shown}" aria-label="${vis_label}" title="${vis_label}"><i class="${icon(enzyme_shown ? 'show' : 'hide')}" aria-hidden="true"></i></button>
            <button type="button" class="f3-btn f3-btn-small f3-panel-close" data-action="close" aria-label="Close panel"><i class="${icon('close')}" aria-hidden="true"></i></button>
          </div>
        </div>
        <div class="f3-panel-head-main"><h3>${escape_html(site.enzyme)}</h3><span class="f3-badge">Restriction site</span><span class="f3-badge f3-badge-class">${site.strand === -1 ? 'Reverse' : 'Forward'}</span></div>
      </header>
      <dl class="f3-facts">
        ${cutting ? row('Recognition', cutting) : ''}
        ${row('Site range', range)}
        ${counts ? row(count_label, `${format_number(counts)}\u00d7`) : ''}
        ${enzyme?.temp ? row('Incubation', `${enzyme.temp}\u00b0C`) : ''}
      </dl>
      <div data-slot="sequence"></div>`;
    if (extra)
      html += section('details', 'Details', `<p class="f3-panel-note">${escape_html(extra)}</p>`);
    return html;
  }
  /** A selected protease site: which protease, where it cuts, and what the cut leaves. */
  function cleavage_section(state, protease) {
    const { motif, at } = protease;
    const recognition = protease.protease.recognition.replace('^', '\u2193');
    const products = cleavage_products(state.record, state.features, protease);
    const product = (label, p) =>
      row(
        label,
        `${format_number(p.from)}\u2013${format_number(p.to)} \u00b7 ${format_number(p.length)} aa \u00b7 ${format_weight(p.weight)}`,
      );
    return section(
      'cleavage',
      'Protease cleavage',
      `<dl class="f3-facts">
        ${row('Protease', escape_html(protease.protease.name))}
        ${row('Recognition', `<code>${escape_html(recognition)}</code>`)}
        ${row('Cleaves', `<code>${escape_html(cut_motif(protease))}</code>`)}
        ${row('Cut', `between bases ${format_number(protease.cut)} and ${format_number(protease.cut + 1)}`)}
        ${row('Left upstream', `<code>\u2026${escape_html(motif.slice(0, at))}</code>`)}
        ${row('Left downstream', `<code>${escape_html(motif.slice(at) || '\u2014')}\u2026</code>`)}
        ${products ? row('Cuts', escape_html(products.host.name)) : ''}
        ${products ? product('N-terminal', products.n_term) : ''}
        ${products ? product('C-terminal', products.c_term) : ''}
      </dl>`,
    );
  }
  function selection_details(state) {
    const { selection, info, features } = state;
    const feature = selection.feature_id
      ? (feature_by_id(features, selection.feature_id) ?? find_feature(state, selection.feature_id))
      : null;
    const swatch = feature
      ? `<span class="f3-swatch" style="background:${feature_color(feature, feature_colors)}"></span>`
      : '';
    const site = selection.site;
    if (site) return site_details(state, site);
    const title = feature ? mark_html(feature.name, state.search_name) : 'Selection';
    // Auto-annotated features say so in the title, with how well they matched on hover.
    const match = [
      feature?.identity < 1 ? `${Math.round(feature.identity * 100)}% identity` : '',
      feature?.partial ? 'partial' : '',
    ].filter(Boolean);
    const auto_badge =
      feature?.source === 'auto'
        ? `<span class="f3-badge f3-badge-auto" title="${['Auto-annotated', ...match].join(', ')}"><i class="${icon('auto')}" aria-hidden="true"></i> Auto</span>`
        : '';
    const protease_badge = state.protease_cuts?.has(feature?.id)
      ? '<span class="f3-badge f3-badge-protease">Protease site</span>'
      : '';
    const badge = feature
      ? `<span class="f3-badge">${escape_html(feature.type)}</span><span class="f3-badge f3-badge-class">${is_protein_feature(feature) ? 'Protein' : 'DNA'}</span>${protease_badge}${auto_badge}`
      : '';
    const range =
      selection.end > selection.start
        ? format_range(selection.start, selection.end)
        : `${format_range(selection.start, state.record.seq.length)}, 1..${format_number(selection.end)}`;
    const feature_shown = feature
      ? is_feature_shown(feature, {
          hidden_kinds: state.hidden_kinds,
          hidden_ids: state.hidden_ids,
        }) &&
        (feature.source !== 'orf' || state.show_orfs)
      : true;
    const vis_label = feature_shown ? 'Hide feature on map' : 'Show feature on map';
    const quick_actions = feature
      ? `<button type="button" class="f3-btn f3-btn-small" data-action="focus-feature" data-fid="${escape_html(feature.id)}" aria-label="Zoom to feature" title="Zoom to feature"><i class="${icon('zoom_selection')}" aria-hidden="true"></i></button>
         <button type="button" class="f3-btn f3-btn-small" data-action="toggle-feature-vis" data-fid="${escape_html(feature.id)}" aria-pressed="${feature_shown}" aria-label="${vis_label}" title="${vis_label}"><i class="${icon(feature_shown ? 'show' : 'hide')}" aria-hidden="true"></i></button>
         <button type="button" class="f3-btn f3-btn-small" data-action="copy-fasta" data-fid="${escape_html(feature.id)}" aria-label="Copy as FASTA" title="Copy as FASTA"><i class="${icon('file')}" aria-hidden="true"></i></button>`
      : '';
    let html = `
      <header class="f3-panel-head f3-panel-head-sel">
        <div class="f3-panel-head-top">
          <button type="button" class="f3-panel-back" data-action="back" title="Back to record overview"><i class="${icon('prev')}" aria-hidden="true"></i><span>${escape_html(state.record.name)}</span></button>
          <div class="f3-panel-head-actions">
            ${quick_actions}
            <button type="button" class="f3-btn f3-btn-small f3-panel-close" data-action="close" aria-label="Close panel"><i class="${icon('close')}" aria-hidden="true"></i></button>
          </div>
        </div>
        <div class="f3-panel-head-main">${swatch}<h3>${title}</h3>${badge}</div>
      </header>
      <dl class="f3-facts">
        ${row('Range', range)}
        ${row('Length', format_bp(info.length))}
        ${row('GC content', gc_percent(info.gc))}
        ${info.tm === null ? '' : row('Tm', `<b class="f3-tm" style="color:${tm_color(info.tm)}">${info.tm.toFixed(1)} °C</b>`)}
      </dl>
      <div data-slot="sequence"></div>`;
    const protease = feature ? state.protease_cuts?.get(feature.id) : null;
    if (protease) html += cleavage_section(state, protease);
    const ann_segments = feature
      ? feature.segments
      : selection.end > selection.start
        ? [{ start: selection.start, end: selection.end }]
        : [
            { start: selection.start, end: state.record.seq.length },
            { start: 0, end: selection.end },
          ];
    const anns = annotations_for_segments(
      state.layers,
      ann_segments,
      (id) => feature_by_id(features, id) ?? find_feature(state, id),
      feature?.id ?? null,
    );
    if (anns.length) {
      const items = anns
        .map(({ item, layer }) => {
          const color = item.color ?? layer.color ?? '#6f7fe0';
          const label = item.text ?? capitalize(item.kind);
          const where =
            item.kind === 'junction'
              ? `after ${format_number(item.at)}`
              : format_range(item.segments[0].start, item.segments[item.segments.length - 1].end);
          const tip = [item.text, item.detail, `${layer.name} (${item.kind})`, where]
            .filter(Boolean)
            .join(' · ');
          return `<li><button type="button" class="f3-count-btn" data-action="select-annotation" data-aid="${escape_html(item.id)}" title="${escape_html(tip)}"><span class="f3-count-dot" style="background:${color}" aria-hidden="true"></span><span class="f3-count-name">${escape_html(label)}</span><span class="f3-ann-meta">${escape_html(where)}</span></button></li>`;
        })
        .join('');
      html += section('annotations', 'Annotations', `<ul class="f3-counts">${items}</ul>`);
    }
    if (feature) {
      const rows = Object.entries(feature.qualifiers)
        .filter(([key, value]) => value && !HIDDEN_QUALIFIERS.has(key))
        .slice(0, 8)
        .map(([key, value]) =>
          row(
            escape_html(key),
            escape_html(value.length > 160 ? `${value.slice(0, 157)}...` : value),
          ),
        )
        .join('');
      if (rows)
        html += section('details', 'Details', `<dl class="f3-facts f3-facts-wide">${rows}</dl>`);
    }
    if (info.stats && info.length <= 600000) {
      const frame = info.frame === 1 || info.frame === 2 ? info.frame : 0;
      html += section(
        'protein',
        'Protein',
        `<dl class="f3-facts">
          ${row('Length', `${format_number(info.stats.length)} aa`)}
          ${row('Mass', format_weight(info.stats.weight))}
          ${row('Isoelectric point', info.stats.p_i.toFixed(2))}
          ${row('ε280', `${format_number(info.stats.extinction.reduced)} M⁻¹cm⁻¹`)}
        </dl>`,
        frame_label(info.strand === -1 ? -1 : 1, frame),
      );
    }
    return html;
  }
  // What the panel draws from. A store change that touches none of these (hover, scroll, zoom,
  // caret moves with nothing selected) leaves the panel as it is.
  const inputs = [
    'panel_open',
    'record',
    'selection',
    'info',
    'features',
    'search_name',
    'enzymes',
    'protease_cuts',
    'hidden_kinds',
    'hidden_ids',
    'hidden_enzymes',
    'show_sites',
    'site_scope',
    'layers',
  ];
  let last_inputs = null;
  function update(state) {
    latest_state = state;
    const next = inputs.map((key) => state[key]);
    if (last_inputs && next.every((value, i) => Object.is(value, last_inputs[i]))) return;
    last_inputs = next;
    const visible = state.panel_open && !!state.record;
    $panel.toggleClass('f3-panel-open', visible).attr('aria-hidden', String(!visible));
    if (!visible) return;
    // Keep the sequence box (and its "copied" state) and resize handle alive across re-renders.
    sequence_box.$el.detach();
    const $resize = $panel.find('.f3-resize-handle').detach();
    const selected = Boolean(state.selection && state.info);
    $panel.html(selected ? selection_details(state) : overview(state));
    // Everything but the header and the sequence goes in one column, so compact mode can put
    // it beside the sequence and scroll it on its own.
    const $slot = $panel.find('[data-slot="sequence"]');
    const data = document.createElement('div');
    data.className = 'f3-panel-data';
    const rest = [...$panel[0].children].filter(
      (node) => !node.classList.contains('f3-panel-head') && node !== $slot[0],
    );
    if (rest.length) {
      rest[0].before(data);
      data.append(...rest);
    }
    $slot.replaceWith(sequence_box.$el);
    if ($resize.length) $panel.append($resize);
    sequence_box.update(selected ? selection_content(state) : record_content(state));
  }
  return {
    $el: $panel,
    update,
    refresh() {
      last_inputs = null;
      if (latest_state) update(latest_state);
    },
    destroy() {
      sequence_box.destroy();
      $panel.remove();
    },
  };
}
