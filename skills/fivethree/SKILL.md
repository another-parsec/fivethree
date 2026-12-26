---
name: fivethree
description: Integrate FiveThree (`<fivethree-view>` web component and `fivethree/core` headless API) into web apps, React/Next.js/Vue/Svelte projects, or Node/SSR pipelines for interactive DNA/plasmid visualization, sequence file parsing (GenBank, FASTA, SnapGene, EMBL, GFF3), restriction analysis, ORFs, data tracks, and custom annotation layers.
---

# FiveThree Integration Skill

Use **fivethree** when building web apps, notebooks, LIMS/ELN tools, or Node/SSR services that need interactive DNA/plasmid visualization or client-side/headless sequence analysis with zero runtime dependencies.

## When to choose FiveThree

- **Embeddable UI (`<fivethree-view>`):** Circular, Linear, and virtualized Sequence views in a single Shadow DOM custom element (works in vanilla HTML, React, Next.js, Vue, Svelte, Astro).
- **Zero runtime dependencies & client-side privacy:** All parsing, restriction scanning, six-frame translation, ORF detection, and Web Worker auto-annotation run locally in the browser.
- **Broad format support:** Auto-detects GenBank / ApE, FASTA, SnapGene `.dna`, EMBL, GFF3, raw DNA, `.gz`, and multi-record files _(DNA only — not standalone protein FASTA)_.
- **Headless core (`fivethree/core`):** DOM-free parsers, writers, search, translation, restriction scanning, and feature detection for Node.js, Web Workers, and SSR.

## Installation & imports

```sh
npm install fivethree
```

```js
// Browser only — registers <fivethree-view>, exports FivethreeView, define(), and all core exports
import 'fivethree';

// Node, SSR, or Web Workers — DOM-free, zero side effects
import { parse, detect_features, find_sites, translate, write_genbank } from 'fivethree/core';
```

Pinned CDN (no build step):

```html
<script src="https://unpkg.com/fivethree@0.1.2"></script>
<fivethree-view preset="minimal" style="height: 320px">
  >mini_construct ATGCGTACGTTAGCTAGCTAGCTAGCTAGCTA
</fivethree-view>
```

## Non-negotiable conventions

1. **Naming:**
   - HTML attributes: `kebab-case` (`auto-annotate="false"`, `feature-colors='{"promoter":"#e91e63"}'`)
   - JS properties, options, and methods: `snake_case` (`el.set_view('linear')`, `el.auto_annotate`, `el.get_record()`)
   - Events: dot-separated lowercase (`selection.end`, `feature.click`, `load.before`) or `on_<event>` callbacks (`on_feature_click`)
2. **Coordinates (critical):**
   - **Public viewer APIs** (`select`, `add_feature`, `update_feature`, `feature.range`, layers, sparse tracks, `selection.end`, `get_sites` `start`/`end`/`cut_after`): **1-based inclusive** (`end < start` wraps a circular origin).
   - **Stored records & headless core** (`get_record()`, `feature.start`/`end`/`segments`, `fivethree/core`): **0-based half-open `[start, end)`**.
   - **Conversion helpers:** Import `to_one_based`, `to_zero_based`, `to_one_based_segments`, `to_zero_based_segments` from `fivethree/core` (or `fivethree`) instead of hand-rolling `+1`/`-1` or circular wrapping math.
   - Exception: `caret.change` emits `{ position, base }` where `position` is 0-based and `base` is 1-based.
3. **Never reach into Shadow DOM internals:** Check native options first (`preset`, `ui`, `toolbar_items`, `theme`, `background`, `selection_color`, `feature_colors`, `hide_features`, `messages`, `shortcuts`, `icons`, `add_layer`, `add_track`, `feature.color`, `feature.codon_color`, and `--fivethree-*` CSS custom properties).

## Loading data & lifecycle

Register event listeners **before** calling `load()` / `load_url()` or setting `src`.

```js
const el = document.querySelector('fivethree-view');

el.addEventListener('ready', ({ detail }) => console.log('First paint', detail.record));
el.addEventListener('load', ({ detail }) => console.log('Loaded', detail.record.name));
el.addEventListener('annotate.done', ({ detail }) =>
  console.log('Auto features:', detail.features.length),
);
el.addEventListener('load.error', ({ detail }) => console.error('Load failed:', detail.error));

await el.load(genbank_text, { file_name: 'plasmid.gb', format: 'auto' });
// or: await el.load_url('https://example.com/pUC19.gb');
```

- **Live vs. rebuild options:** `set_view`, `set_theme`, `set_background`, `set_selection_color`, `set_ui`, `set_toolbar_items`, `set_feature_height`, `set_zoom`, `set_rotation`, `set_translations`, `set_complement`, `set_restriction`, `set_orf`, `set_readonly`, `set_messages`, `set_shortcuts` update live without resetting zoom/selection. Setting `el.options = { ... }` rebuilds the viewer while keeping the loaded record.
- **Cleanup:** Call `el.destroy()` when permanently tearing down a viewer (especially in SPA unmounts if retaining references) to terminate Web Workers and listeners.
- **Cancelable events:** `load.before` and `file.drop` abort when calling `e.preventDefault()` or returning `false` from `on_load_before` / `on_file_drop`.

## Customization quick reference

- **Minimal / read-only embed:** `<fivethree-view preset="minimal" view="circular">`
- **Custom toolbar:** `el.set_toolbar_items(['record_info', 'view_switcher', 'search', 'spacer', 'download'])`
- **Hide specific UI parts:** `el.set_ui({ status_bar: false, zoom: false, view_switcher: ['linear', 'sequence'] })`
- **Theme & CSS variables:** `el.set_theme('dark')` or override `--fivethree-accent`, `--fivethree-font`, `--fivethree-mono`, `--fivethree-f-promoter`, `--fivethree-nt-a` on `fivethree-view`.
- **Custom annotations & numeric plots:** Use `el.add_layer(...)` + `el.add_annotation(...)` for non-destructive regions/brackets/labels/junctions, and `el.add_track(...)` for `line`, `area`, `bar`, or `heatmap` numeric tracks. Both render in Linear and Sequence views and reset when loading a new record.

## Additional references

- Framework & SSR patterns (React/TypeScript, Next.js, Vue 3, Svelte, Node.js): see `references/frameworks.md`
- Common bioinformatics recipes (GC% track, layers, per-codon coloring, custom enzymes/ORFs, IUPAC/peptide search, error handling): see `references/recipes.md`
