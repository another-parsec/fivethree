/**
 * Copy and download actions.
 * @module ui/controller/copyActions
 */
import { reverse_complement, slice_circular } from '../../core/dna.js';
import { find_feature } from '../../core/featureFilter.js';
import { feature_sequence } from '../../core/model.js';
import { translate } from '../../core/translate.js';
import { longest_open } from '../../core/selectionInfo.js';
import { write_fasta } from '../../core/writers/fasta.js';
import { write_genbank } from '../../core/writers/genbank.js';
import { copy_text } from '../clipboard.js';
import { download_blob, download_text, svg_to_png } from '../export.js';
import { format_bp, format_number } from '../format.js';
import { resolve_css_variables } from '../theme.js';
import { SVG_CSS } from '../svgStyles.js';

/**
 * @param {import('../viewer.js').Viewer} viewer
 */
export function create_copy_actions(viewer) {
  const { store } = viewer;

  /** The selected range, or the whole sequence when nothing is selected. */
  function range() {
    const { record, selection } = store.state;
    return (
      selection ?? {
        start: 0,
        end: record.seq.length,
      }
    );
  }

  /**
   * Text for each copy kind, or null with a reason when it cannot be produced.
   * @param {'dna'|'reverse_complement'|'protein'|'fasta'} kind
   * @returns {{ text: string, label: string } | { error: string }}
   */
  function text_for(kind) {
    const { record, selection, info } = store.state;
    if (!record)
      return {
        error: 'Nothing loaded yet',
      };
    const { start, end } = range();
    const dna = slice_circular(record.seq, start, end);
    switch (kind) {
      case 'dna':
        return {
          text: dna,
          label: format_bp(dna.length),
        };
      case 'reverse_complement':
        return {
          text: reverse_complement(dna),
          label: `${format_bp(dna.length)} (reverse complement)`,
        };
      case 'protein': {
        const raw = info?.protein ?? '';
        if (!selection || !raw)
          return {
            error: 'Select at least 3 bases to copy a protein',
          };
        const protein = raw.replace(/\*/g, '');
        if (!protein)
          return {
            error: 'No protein to copy',
          };
        return {
          text: protein,
          label: `${format_number(protein.length)} aa`,
        };
      }
      case 'orf': {
        const protein = info?.protein ?? '';
        const span = longest_open(protein);
        if (!selection || !span.length)
          return {
            error: 'No open reading frame to copy',
          };
        return {
          text: protein.slice(span.start, span.end),
          label: `${format_number(span.length)} aa ORF`,
        };
      }
      case 'fasta': {
        const whole = start === 0 && end === record.seq.length;
        const header = whole
          ? record.name
          : `${record.name} ${start + 1}..${end > start ? end : record.seq.length}`;
        const fasta = write_fasta({
          name: header,
          seq: dna,
          topology: 'linear',
        });
        return {
          text: fasta,
          label: `${format_bp(dna.length)} as FASTA`,
        };
      }
      default:
        return {
          error: `Unknown copy type: ${kind}`,
        };
    }
  }
  async function copy(kind = 'dna') {
    const result = text_for(kind);
    if ('error' in result) {
      viewer.toast.show(result.error, 'warn');
      return false;
    }
    const ok = await copy_text(result.text);
    if (ok) {
      viewer.toast.show('Copied', 'ok', result.label);
      viewer.emit('copy.done', { kind, text: result.text, length: result.text.length });
    } else viewer.toast.show('Copy failed: clipboard not available', 'warn');
    return ok;
  }
  /**
   * Copy one feature's own sequence (read on its strand), or its protein, whatever is selected.
   * @param {string} id
   * @param {'dna'|'reverse_complement'|'protein'|'fasta'} kind
   */
  async function copy_feature(id, kind = 'dna') {
    const { record } = store.state;
    const feature = record && find_feature(store.state, id);
    if (!feature) return false;
    const dna = feature_sequence(record, feature);
    let text = dna;
    let label = `${feature.name}: ${format_bp(dna.length)}`;
    if (kind === 'reverse_complement') {
      text = reverse_complement(dna);
      label = `${feature.name}: ${format_bp(dna.length)} (reverse complement)`;
    } else if (kind === 'fasta') {
      text = write_fasta({ name: feature.name, seq: dna, topology: 'linear' });
      label = `${feature.name}: ${format_bp(dna.length)} as FASTA`;
    } else if (kind === 'protein') {
      const phase = Math.max(0, Number(feature.qualifiers?.codon_start ?? 1) - 1);
      text = translate(dna.slice(phase)).replace(/\*/g, '');
      if (!text) {
        viewer.toast.show('No protein to copy', 'warn');
        return false;
      }
      label = `${feature.name}: ${format_number(text.length)} aa`;
    }
    const ok = await copy_text(text);
    if (ok) {
      viewer.toast.show('Copied', 'ok', label);
      viewer.emit('copy.done', { kind, text, length: text.length, feature_id: id });
    } else viewer.toast.show('Copy failed: clipboard not available', 'warn');
    return ok;
  }
  let native_copy_handled = false;

  /** Handle the browser's own copy event (Cmd/Ctrl+C, Edit > Copy) with the DNA selection. */
  function on_copy_event(event) {
    if (String(window.get_selection?.() ?? '')) return; // let the user copy highlighted panel text
    const result = text_for('dna');
    if ('error' in result) return;
    native_copy_handled = true;
    event.originalEvent.clipboardData.setData('text/plain', result.text);
    event.preventDefault();
    viewer.toast.show('Copied', 'ok', result.label);
    viewer.emit('copy.done', { kind: 'dna', text: result.text, length: result.text.length });
  }

  /**
   * Cmd/Ctrl+C: the native copy event is the most reliable path (synchronous, needs no
   * permission), so the key is left alone. Some browsers skip that event when nothing is
   * selected in the page; then fall back to the async Clipboard API.
   */
  function copy_via_native_event() {
    native_copy_handled = false;
    setTimeout(() => {
      if (!native_copy_handled) copy('dna');
    }, 80);
  }
  async function download(kind) {
    const { record } = store.state;
    if (!record) return;
    const base = record.name.replace(/[^\w.-]+/g, '_') || 'sequence';
    const done = (file_name) => viewer.emit('download.done', { kind, file_name });
    if (kind === 'fasta') {
      download_text(`${base}.fasta`, write_fasta(record), 'text/x-fasta');
      return done(`${base}.fasta`);
    }
    if (kind === 'genbank') {
      download_text(`${base}.gb`, write_genbank(record), 'text/plain');
      return done(`${base}.gb`);
    }
    const view = viewer.current_view;
    if (!view?.export_svg)
      return viewer.toast.show('This view cannot be exported as an image', 'warn');
    const { markup, width, height } = view.export_svg();
    const standalone = standalone_svg(markup, viewer.$root[0]);
    const file_name = `${base}-${store.state.view}.${kind === 'svg' ? 'svg' : 'png'}`;
    if (kind === 'svg') {
      download_text(file_name, standalone, 'image/svg+xml');
      return done(file_name);
    }
    try {
      download_blob(file_name, await svg_to_png(standalone, width, height));
      done(file_name);
    } catch (error) {
      viewer.toast.show(error.message, 'warn');
    }
  }
  return {
    copy,
    copy_feature,
    copy_via_native_event,
    download,
    on_copy_event,
  };
}

/** Make SVG markup self-contained: embed styles, resolve CSS variables, add a background. */
function standalone_svg(markup, root) {
  const computed = getComputedStyle(root);
  const background =
    computed.getPropertyValue('--fivethree-canvas').trim() ||
    computed.getPropertyValue('--fivethree-bg').trim() ||
    '#fff';
  // A transparent viewer exports a transparent file.
  const rect =
    background === 'transparent' ? '' : `<rect width="100%" height="100%" fill="${background}"/>`;
  const with_style = markup.replace(/^<svg([^>]*)>/, `<svg$1><style>${SVG_CSS}</style>${rect}`);
  return resolve_css_variables(with_style, root);
}
