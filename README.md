<p>
  <img alt="fivethree" src="docs/logo-readme.svg" height="52" />
</p>

<p>
  <a href="https://github.com/another-parsec/fivethree/actions/workflows/ci.yml"
    ><img alt="CI" src="https://github.com/another-parsec/fivethree/actions/workflows/ci.yml/badge.svg"
  /></a>
  <a href="https://www.npmjs.com/package/fivethree"
    ><img alt="npm version" src="https://img.shields.io/npm/v/fivethree"
  /></a>
  <a href="https://www.npmjs.com/package/fivethree"
    ><img alt="zero dependencies" src="https://img.shields.io/badge/dependencies-0-brightgreen"
  /></a>
  <a href="LICENSE"
    ><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-blue"
  /></a>
</p>

Open-source, embeddable, zero-dependency DNA and plasmid sequence viewer (`<fivethree-view>`) with
Circular, Linear, and Sequence views, built-in sequence analysis, and a DOM-free headless core
(`fivethree/core`) for Node.js, Web Workers, and SSR.

**[Live Demo & API Playground](https://another-parsec.github.io/fivethree/)** ·
**[npm](https://www.npmjs.com/package/fivethree)** ·
**[llms.txt](https://another-parsec.github.io/fivethree/llms.txt)** ·
**[Agent Skill](skills/fivethree/SKILL.md)**

![Circular view of pEGFP-N1](docs/screenshot-circular.png)

| Linear view (GC% data track &amp; protein panel)                           | Sequence view (dark mode, protease &amp; sticky-end cuts)                                |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| ![Linear view of pEGFP-N1 with GC% data track](docs/screenshot-linear.png) | ![Sequence view of a tagged fusion construct in dark mode](docs/screenshot-sequence.png) |

## Features

- **Three views:** Circular, Linear, and Sequence views with synchronized selection, light/dark
  themes, and export (FASTA, GenBank, SVG, PNG).
- **File formats:** Auto-detects GenBank / ApE, FASTA, SnapGene `.dna`, EMBL, GFF3, raw sequence,
  `.gz`, and multi-record files from content, then extension _(DNA only — standalone protein files
  are not supported)_.
- **Built-in analysis:** Automatic feature annotation, 74 restriction enzymes, six-frame translation
  and ORF detection, primer Tm and protein stats, and IUPAC DNA & peptide search.
- **Extensible:** Custom annotation layers, numeric data tracks, per-residue coloring, and full
  programmatic control via HTML attributes, properties, methods, and events.
- **Self-contained:** Zero runtime dependencies, Shadow DOM encapsulation with bundled CSS and
  inline SVG icons, TypeScript types, and a DOM-free `fivethree/core` entry point for Node and SSR.

### Details & performance

- **Large sequences:** Sequence view is virtualized for megabase inputs; restriction scanning
  automatically scopes to the visible window above 250 kb; numeric data tracks downsample to the
  viewport; auto-annotation runs in a Web Worker (main-thread fallback) and skips sequences above
  `large_sequence` (default 1.5 Mb).
- **Interactive inspection:** Double-stranded cut-preview tooltips on restriction sites, codon
  tooltips and protease cut markers on coding translations, right-click feature context menus, an
  info panel, and keyboard shortcuts.
- **Bundle size:** `dist/fivethree.min.js` is ~617 KB minified (~202 KB gzipped); `fivethree/core`
  is ~166 KB unminified (~50 KB gzipped).

### Why FiveThree?

Most DNA viewers are either desktop applications, heavyweight React/Redux editors, or basic plasmid
renderers without sequence analysis. FiveThree is built to drop cleanly into any web app, notebook,
ELN/LIMS, or server pipeline:

| Capability                    | FiveThree                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------ |
| **Runtime dependencies**      | **0** (single self-contained `<fivethree-view>` custom element + Shadow DOM)   |
| **Framework support**         | Vanilla HTML, React, Next.js, Vue, Svelte, Astro — any framework or none       |
| **Headless / Node / SSR API** | Built-in `fivethree/core` (DOM-free parsers, writers, analysis, detection)     |
| **File formats**              | GenBank / ApE, FASTA, SnapGene `.dna`, EMBL, GFF3, raw DNA, `.gz`, multi-rec   |
| **Scale & privacy**           | 100% client-side (no sequence data leaves the browser); virtualized for Mb DNA |
| **Extensibility**             | Custom annotation layers, numeric data tracks, per-residue/codon coloring      |

## Quick start

Paste into any blank `.html` file — no build step or local plasmid file required:

```html
<script src="https://unpkg.com/fivethree@0.1.2"></script>

<fivethree-view view="linear" style="height: 360px">
  >mini_construct ATGCGTACGTTAGCTAGCTAGCTAGCTAGCTAGCGGAATTCGCTAGCTAGCTA
</fivethree-view>
```

Load a plasmid file and interact programmatically:

```html
<script src="https://unpkg.com/fivethree@0.1.2"></script>

<fivethree-view
  src="pUC19.gb"
  theme="dark"
  feature-colors='{"promoter":"#e91e63"}'
  style="height: 460px"
></fivethree-view>

<script>
  const el = document.querySelector('fivethree-view');
  el.addEventListener('load', () => el.select(120, 240)); // 1-based inclusive
  el.addEventListener('feature.click', (e) => console.log(e.detail.feature.name));
</script>
```

With a bundler (`npm install fivethree`, ESM and CJS):

```js
import 'fivethree'; // registers <fivethree-view> (browser only)
import { parse } from 'fivethree/core'; // headless parsers & analysis (Node / SSR)
```

- CDN alternatives (pin a version for production, or omit `@0.1.2` for latest):
  [unpkg](https://unpkg.com/fivethree), [jsDelivr](https://cdn.jsdelivr.net/npm/fivethree).
- `fivethree` also exports `FivethreeView`, `define(tag?)`, and all `fivethree/core` exports.
- Standalone stylesheet (if not using injected styles): `fivethree/style` (`dist/fivethree.css`).
- `<fivethree-view>` is `display: block`, `400px` tall by default, and reflows on resize.

## Conventions

| Surface               | Style                   | Example                                    |
| --------------------- | ----------------------- | ------------------------------------------ |
| HTML attribute        | kebab-case              | `auto-annotate="false"`                    |
| Property / option     | snake_case              | `el.auto_annotate`, `el.rotation`          |
| Method                | snake_case              | `el.set_view('linear')`, `el.get_record()` |
| Event                 | dot-separated lowercase | `selection.change`, `feature.click`        |
| Event callback option | `on_<event>`            | `on_selection_change`, `on_feature_click`  |

Pass objects via JSON attributes (`feature-colors='{"promoter":"#f00"}'`) or `el.options`.

- **Coordinates:** Public viewer APIs (`select`, `get_sequence`, `find`, `add_feature`,
  `feature.range`, layers, sparse tracks, `get_sites` `start`/`end`/`cut_after`) use **1-based
  inclusive** coordinates (`end < start` wraps a circular origin). Stored records (`get_record()`,
  `feature.start`/`end`/`segments`) and `fivethree/core` use **0-based half-open `[start, end)`**
  coordinates. Use the exported conversion helpers (`to_one_based`, `to_zero_based`,
  `to_one_based_segments`, `to_zero_based_segments`) when bridging between `fivethree/core` and
  `<fivethree-view>`.
- **Live vs. rebuild:** Options marked **Live** apply immediately via attribute, property, or
  `set_<name>()`. Non-live options (and setting `el.options`) rebuild the viewer while keeping the
  loaded record, resetting zoom and selection.

## Loading data

```html
<fivethree-view src="plasmid.gb"></fivethree-view>
<fivethree-view src="data:text/plain;base64,..."></fivethree-view>

<!-- Inline FASTA / raw DNA -->
<fivethree-view preset="minimal" style="height: 240px">
  >mini_construct ATGCGTACGTTAGCTAGCTAGCTA
</fivethree-view>

<!-- Inline GenBank / EMBL / GFF3 -->
<fivethree-view>
  <script type="text/plain">
    LOCUS       pUC19 ...
  </script>
</fivethree-view>
```

```js
el.data = text; // string, ArrayBuffer, Uint8Array, or File
await el.load(input, { file_name: 'x.dna', format: 'auto' });
await el.load_url('other.fasta');
```

Visitors can also drag-and-drop files or use "Choose file" unless `readonly` / `drop_files=false`.

## Options

All options work as attributes, properties, or keys in `el.options`.

### General

| Option                | Default        | Notes                                                                                                |
| --------------------- | -------------- | ---------------------------------------------------------------------------------------------------- |
| `src`                 | `null`         | URL to fetch, or a `data:` URI (plain or `;base64`, text or binary/gzip). **Live.**                  |
| `data`                | `null`         | Initial content (`string \| ArrayBuffer \| Uint8Array \| File`). Property setter is **Live**.        |
| `file_name`, `format` | `''`, `'auto'` | Format hint (`'genbank' \| 'fasta' \| 'snapgene' \| 'embl' \| 'gff3' \| 'raw'`).                     |
| `view`                | `'circular'`   | `'linear' \| 'sequence' \| 'circular'`. **Live.**                                                    |
| `theme`               | `'auto'`       | `'light' \| 'dark' \| 'auto'` or `{ mode, ...tokens }`. **Live.**                                    |
| `background`          | `null`         | Any CSS color or `'transparent'` (`null` uses theme). **Live.**                                      |
| `selection_color`     | `null`         | Any CSS color (`null` uses theme). **Live.**                                                         |
| `preset`              | `'full'`       | `'minimal'` sets `toolbar=false panel=false feature_list=false readonly=true`. Explicit options win. |
| `height`              | `null`         | CSS height or number in px (defaults to `400px`).                                                    |
| `shadow`              | `true`         | Render in Shadow DOM (`false` uses Light DOM).                                                       |
| `on_<event>`          | `undefined`    | Event callback invoked with `this === el`.                                                           |

### Interface

| Option                             | Default | Notes                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `toolbar`, `panel`, `feature_list` | `true`  | Show top toolbar, info panel, and feature list.                                                                                                                                                                                                                                                                                                                                                                              |
| `downloads`                        | `true`  | Show Download control (FASTA, GenBank, SVG, PNG).                                                                                                                                                                                                                                                                                                                                                                            |
| `show_open_button`                 | `true`  | Show "Choose file" in empty state.                                                                                                                                                                                                                                                                                                                                                                                           |
| `readonly`                         | `false` | Disables opening and dropping files. **Live.**                                                                                                                                                                                                                                                                                                                                                                               |
| `drop_files`                       | `true`  | Accept file drops (`readonly` also disables drops). **Live.**                                                                                                                                                                                                                                                                                                                                                                |
| `selection_enabled`                | `true`  | Allow user selection (`select()` still works). **Live.**                                                                                                                                                                                                                                                                                                                                                                     |
| `rotation_enabled`                 | `true`  | Allow user Circular rotation (`set_rotation()` still works). **Live.**                                                                                                                                                                                                                                                                                                                                                       |
| `zoom_enabled`                     | `true`  | Allow user Linear zoom (`set_zoom()` still works). **Live.**                                                                                                                                                                                                                                                                                                                                                                 |
| `toolbar_items`                    | `null`  | Ordered toolbar parts (`record_info`, `view_switcher`, `search`, `download`, `panel_button`, `help`, `settings`, `spacer`). Unlisted parts are hidden. **Live.**                                                                                                                                                                                                                                                             |
| `ui`                               | `{}`    | Hide individual parts (`false`), or restrict `view_switcher` to a subset array. Parts: `toolbar`, all toolbar items, `feature_list_button`, `status_bar`, `zoom`, `rotation`, `strands`, `feature_tips`, `site_tips`, `record_tip`. **Live.**                                                                                                                                                                                |
| `shortcuts`                        | `{}`    | Shortcut overrides map or `false` to disable all. **Live.**                                                                                                                                                                                                                                                                                                                                                                  |
| `icons`                            | `{}`    | Override icon CSS classes by icon name.                                                                                                                                                                                                                                                                                                                                                                                      |
| `messages`                         | `{}`    | Custom placeholder and empty-state copy (`empty_title`, `empty_readonly`, `empty_hint`, `open_button`, `loading`, `error_title`, `retry_button`, `search_dna`, `search_protein`, `search_features`, `search_primers`, `search_orfs`, `search_enzymes`, `no_features`, `no_primers`, `no_orfs`, `no_matches`, `no_selection_protein`, `dna_only_feature`, `short_selection_protein`, `restriction_not_translated`). **Live.** |

### Display

| Option                 | Default      | Notes                                                                               |
| ---------------------- | ------------ | ----------------------------------------------------------------------------------- |
| `translations`         | `true`       | Show amino acids under coding features. **Live.**                                   |
| `complement`           | `true`       | Sequence view: show complementary strand. **Live.**                                 |
| `strand_gap`           | `6`          | Sequence view: px between rows (`0`–`60`). **Live.**                                |
| `bases_per_line`       | `'auto'`     | Sequence view line length (`'auto'` or number).                                     |
| `rotation`             | `0`          | Circular view: clockwise degrees `[0, 360)` in tenths. **Live.**                    |
| `feature_height`       | `18`         | Feature bar thickness in px (`8`–`40`). **Live.**                                   |
| `min_zoom`, `max_zoom` | `null`, `10` | Linear view zoom bounds in px/base (`null` fits sequence). **Live.**                |
| `infinite`             | `false`      | Linear view: loop scrolling across origin. **Live.**                                |
| `color_bases`          | `true`       | Color A/C/G/T nucleotides.                                                          |
| `use_file_colors`      | `true`       | Prefer colors stored in file (SnapGene, ApE) over theme/hash colors.                |
| `feature_colors`       | `{}`         | Color overrides by category (`promoter`) or GenBank type (`CDS`).                   |
| `hide_features`        | `[]`         | Feature kinds hidden (`['primer', 'tag']`, or comma-separated attribute). **Live.** |

### Analysis

| Option             | Default                             | Notes                                                                                                                                                                   |
| ------------------ | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auto_annotate`    | `true`                              | Run built-in auto-annotation on load.                                                                                                                                   |
| `annotate_options` | `{}`                                | `{ mode, min_identity, min_coverage, allow_partial, extra }` (also accepted as `annotate` in `el.options`).                                                             |
| `large_sequence`   | `1500000`                           | Skip auto-annotation above this length (bp); loading and rendering still run.                                                                                           |
| `restriction`      | `{ show: false, filter: 'unique' }` | `{ show, filter: 'unique'\|'double'\|'all'\|'common', enzymes, hidden_enzymes, within_selection, custom }`. Attribute also accepts `'unique'`, `'none'`, etc. **Live.** |
| `orf`              | `{ show: false, min_length: 100 }`  | `{ show, min_length, require_start, strands: 'both'\|'forward'\|'reverse', skip_contained }`. `min_length` is in aa. **Live.**                                          |

## Methods & Properties

Every option is a property on `<fivethree-view>`, plus: `el.record`, `el.features`, `el.sites`,
`el.orfs`, `el.layers`, `el.tracks`, `el.zoom` (read/write), and `el.selection`.

### Load, read & search

| Method                                 | Returns / Effect                                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `load(input, { format?, file_name? })` | Promise. Loads `string \| ArrayBuffer \| Uint8Array \| File`.                                                       |
| `load_url(url)`                        | Promise. Loads `url` (fetches HTTP/relative URLs or decodes `data:` URIs).                                          |
| `get_record()`                         | Parsed `DnaRecord` (`.features` is raw file features only, 0-based).                                                |
| `get_options()`                        | Shallow copy of active options.                                                                                     |
| `get_sequence(start?, end?)`           | `{ start, end, length, wraps_origin, dna, reverse_complement, protein }`. Defaults to selection, else full record.  |
| `find(query, options?)`                | Sequence matches `[{ start, end, length, wraps_origin, strand, identity, coverage, protein? }]`. Does not annotate. |
| `copy(kind)`                           | Copies `'dna' \| 'reverse_complement' \| 'protein' \| 'fasta'`.                                                     |
| `focus()` / `destroy()`                | Focuses viewer / tears down DOM, listeners, and workers.                                                            |

### Selection

| Method               | Returns / Effect                                                                 |
| -------------------- | -------------------------------------------------------------------------------- |
| `select(start, end)` | Selects 1-based inclusive range (`end < start` wraps origin). Throws if invalid. |
| `select_feature(id)` | Selects feature by `id`; returns `boolean`.                                      |
| `clear_selection()`  | Clears selection.                                                                |
| `get_selection()`    | `{ start, end, length, wraps_origin, sequence, feature_id }` or `null`.          |

### Features, enzymes & ORFs

| Method                                                            | Returns / Effect                                                                                               |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `get_features(query?)`                                            | All features on sequence (file + auto) with `.visible`. Also `get_features_by_type/name/category`.             |
| `get_feature(id)`                                                 | Single feature (on sequence or computed ORF) or `null`.                                                        |
| `add_feature(spec)` / `add_features(specs)`                       | Adds feature(s) to sequence; returns created feature(s). Idempotent for exact duplicates when `id` is omitted. |
| `update_feature(id, patch)`                                       | Updates properties/position; returns updated feature or `null`.                                                |
| `remove_feature(id)`                                              | Removes feature; returns `boolean`.                                                                            |
| `set_feature_visibility({ file, auto, hide, hide_ids })`          | Toggles feature visibility. Paired with `get_feature_visibility()`.                                            |
| `annotate(options?)`                                              | Promise. Re-runs auto-annotation (merges `options` into `annotate_options`).                                   |
| `get_sites()` / `get_orfs()`                                      | Currently drawn restriction sites / computed ORFs.                                                             |
| `add_enzyme(spec)` / `add_enzymes(specs)` / `remove_enzyme(name)` | Manage custom restriction enzymes on top of built-ins.                                                         |

### Layers, tracks & live setters

- **Layers:** `add_layer`, `remove_layer`, `set_layer_visibility`, `get_layers`, `add_annotation`,
  `add_annotations` (idempotent for exact duplicates within a layer when `id` is omitted),
  `update_annotation`, `remove_annotation`.
- **Tracks:** `add_track`, `update_track`, `remove_track`, `set_track_visibility`, `get_tracks`.
- **Live setters** (each paired with `get_<name>()`): `set_view`, `set_theme`, `set_background`,
  `set_selection_color`, `set_ui`, `set_toolbar_items`, `set_feature_height`, `set_zoom` (`null`
  fits), `set_min_zoom`, `set_max_zoom`, `set_infinite`, `set_selection_enabled`,
  `set_rotation_enabled`, `set_zoom_enabled`, `set_rotation`, `set_translations`, `set_complement`,
  `set_strand_gap`, `set_shortcuts`, `set_messages`, `set_readonly`, `set_drop_files`, `set_restriction`, `set_orf`.

## Events

All events are `CustomEvent`s with payloads in `e.detail`. They also invoke `on_<event>` callbacks
(dots become underscores) and bubble as `fivethree:<event>` (dots become colons). Cancelable events
abort when calling `e.preventDefault()`, `e.detail.preventDefault()`, or returning `false` from the
callback.

| Event                | `detail`                                                    | Notes                                                                                                                   |
| -------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `ready`              | `{ record }` (`null` if empty)                              | Fires once after first paint (before `annotate.done`).                                                                  |
| `load`               | `{ record }`                                                | File parsed and rendered.                                                                                               |
| `load.before`        | `{ source, input, file, url, file_name, format }`           | **Cancelable.** `source`: `'api' \| 'open' \| 'drop' \| 'url'`. Remount restore uses `'restore'` and is not cancelable. |
| `file.drop`          | `{ file, files, event }`                                    | **Cancelable.**                                                                                                         |
| `load.error`         | `{ error, source, url, file_name, format }`                 | Also emits `error`.                                                                                                     |
| `error`              | `{ error, context }`                                        | `context`: `'load'`, `'residue_colors'`, etc.                                                                           |
| `record.change`      | `{ index, record }`                                         | Active record switched in multi-record file.                                                                            |
| `view.change`        | `{ view }`                                                  | Active view changed.                                                                                                    |
| `selection.change`   | `{ start, end, length, wraps_origin, feature_id }` / `null` | Fires during drag (omits `sequence`).                                                                                   |
| `selection.end`      | `Selection \| null`                                         | Fires when selection settles (includes `sequence`).                                                                     |
| `caret.change`       | `{ position, base }` / `null`                               | `position` is 0-based; `base` is 1-based.                                                                               |
| `feature.select`     | `{ feature, selection }`                                    | Feature selected.                                                                                                       |
| `feature.hover`      | `{ feature, event }`                                        | `feature` is `null` on leave.                                                                                           |
| `feature.click`      | `{ feature, event }`                                        | Map or feature list click.                                                                                              |
| `feature.dblclick`   | `{ feature, event }`                                        | Feature double-click.                                                                                                   |
| `site.hover`         | `{ site, event }`                                           | `site` is `null` on leave; `start`/`end` 1-based.                                                                       |
| `feature.add`        | `{ features }`                                              | Added via API.                                                                                                          |
| `feature.change`     | `{ feature, changes }`                                      | Mutated via property or `update_feature`.                                                                               |
| `feature.remove`     | `{ feature }`                                               | Removed via API.                                                                                                        |
| `feature.color`      | `{ feature, color, codon_color }`                           | Per-residue colors set or cleared. `color` and `codon_color` are booleans (whether that coloring is active).            |
| `feature.visibility` | `{ file, auto, hide, hide_ids }`                            | Visibility settings changed.                                                                                            |
| `annotate.done`      | `{ features }`                                              | Auto-annotation completed (skipped above `large_sequence`).                                                             |
| `layer.change`       | `{ layer, change, annotations? }`                           | Layer or annotations mutated.                                                                                           |
| `annotation.click`   | `{ annotation, event }`                                     | Layer annotation clicked.                                                                                               |
| `track.change`       | `{ track, change }`                                         | Data track added, updated, or removed.                                                                                  |
| `restriction.change` | `get_restriction()`                                         | Restriction settings changed.                                                                                           |
| `orf.change`         | `get_orf()`                                                 | ORF settings changed.                                                                                                   |
| `zoom.change`        | `{ zoom }`                                                  | Coalesced per frame (`null` when fitted).                                                                               |
| `rotation.change`    | `{ rotation }`                                              | Coalesced per frame (degrees).                                                                                          |
| `settings.change`    | `{ changed, settings }`                                     | Coalesced per frame.                                                                                                    |
| `copy.done`          | `{ kind, text, length, feature_id? }`                       | Copy completed.                                                                                                         |
| `download.done`      | `{ kind, file_name }`                                       | Download completed.                                                                                                     |

## Working with features

### Query & edit

Feature objects returned by the viewer are live: mutating `name`, `type`, `color`, `codon_color`,
`strand`, `qualifiers` (assign a new object), or `visible` updates the UI immediately. Invalid
values throw without mutating. `range`, `sequence`, `sequences`, and `meta` are read-only and
computed lazily (non-enumerable).

```js
// Query keys (all must match; string = case-insensitive exact, RegExp, or array = any)
el.get_features({ type: ['CDS', 'gene'], strand: -1, source: 'file', visible: true });
el.get_features({ name: /^lac/i, category: 'resistance', text: 'ampicillin' });
el.get_features({ overlaps: { start: 100, end: 400 }, within: { start: 1, end: 500 } });

// Mutate, add, update
const f = el.get_features_by_name('lacZ')[0];
f.name = 'lacZ-alpha';
f.color = '#e11d48'; // null restores default
f.visible = false; // hides without removing
el.update_feature(f.id, { start: 100, end: 300 });
el.add_feature({ start: 10, end: 90, strand: 1, type: 'promoter', name: 'P1' });
el.add_feature({
  segments: [
    { start: 1, end: 50 },
    { start: 100, end: 150 },
  ],
  name: 'Spliced',
});
```

- `f.range`: `{ start, end, length, wraps_origin, segments }` (1-based inclusive).
- `f.sequence`: DNA on the feature's strand; `f.sequences` exposes `.dna`, `.reverse_complement`,
  and `.protein` (prefers file `/translation` when present).
- `f.meta`: `{ kind: 'primer'|'protein'|'dna', length, gc }` plus primer fields (`tm`, `gc_clamp`,
  `three_prime`) or coding fields (`aa_length`, `weight`, `p_i`, `extinction`, `gravy`).

### Sequence search (`find`)

`el.find(query, options)` searches the sequence only (unlike toolbar Find, which also matches
feature/enzyme names) and does not annotate. Spread a hit into `add_feature` to annotate it:

```js
const exact = el.find('GAATTC'); // IUPAC DNA, both strands
const fuzzy = el.find('GATTACAGATTACA', { min_identity: 0.9 }); // or min_coverage / mode: 'homology'
const peptide = el.find('MTMITPS', { protein: true }); // six-frame peptide search

if (fuzzy[0]) el.add_feature({ ...fuzzy[0], name: 'Probe' });
```

### Per-residue colors

Assign a callback, generator, or iterable to `color` (per base) or `codon_color` (per codon) on a
feature, `add_feature`, or `update_feature`. Runs once in reading direction (`i` = 0-based along
strand; `start`/`end` = 1-based record coords). Base color overrides codon color; `null` keeps
default. Not persisted to downloads or `JSON.stringify`.

```js
f.color = (i, { start, base, strand }) => heat(scores[i]);
f.codon_color = (i, { aa, codon }) => (aa === 'C' ? '#f59e0b' : null);
f.color = scores.map(heat); // or iterable
f.color = null; // clear
```

## Layers & data tracks

Both layers and data tracks render in Linear and Sequence views, are excluded from feature lists and
downloads, and reset when loading a new record.

### Layers (custom marks & labels)

```js
el.add_layer({ id: 'domains', name: 'Domains', order: 1, placement: 'above' }); // or 'below'
el.add_annotation('domains', {
  start: 120,
  end: 380,
  text: 'Kinase',
  detail: 'ATP-binding',
  color: '#6f7fe0',
}); // kind: 'region' (default)
el.add_annotation('domains', { kind: 'bracket', start: 150, end: 200, text: 'P-loop' });
el.add_annotation('domains', { kind: 'label', feature: cds.id, from: 10, to: 40, text: 'Signal' }); // follows feature
el.add_annotation('domains', {
  kind: 'junction',
  after: 412,
  text: 'cut',
  strand: 'top',
  glyph: 'caret',
}); // also between: [a, a+1], { feature, edge: 'start'|'end' }; glyph: line|caret|triangle|diamond|nick|dot
el.set_layer_visibility('domains', false);
```

### Data tracks (numeric plots)

```js
// Dense per-base array / TypedArray (null or NaN = gap)
el.add_track({
  id: 'coverage',
  name: 'Coverage',
  type: 'area', // 'line' | 'area' | 'bar' | 'heatmap'
  placement: 'above', // 'above' | 'below'
  height: 44, // 10..200 (default 44; 16 for heatmap)
  color: '#3b82f6', // CSS color, or (value, norm) => color for 'bar' / 'heatmap'
  background: null, // CSS color, false / 'none' / 'transparent' for no background, or null for theme default
  min: 0, // optional: max, baseline, order
  unit: 'x',
  values: depthArray,
});

// Sparse 1-based inclusive intervals (end < start wraps origin)
el.add_track({
  id: 'gc',
  type: 'heatmap',
  values: [
    { start: 1, end: 50, value: 48 },
    { start: 51, end: 100, value: 62 },
  ],
});
```

Large sequences downsample automatically to the visible window; hovering displays position and value.

## Auto-annotation & custom enzymes

Auto-annotation runs in Web Workers (main-thread fallback) and never overwrites file features.
`mode: 'homology'` (default) uses six-frame BLOSUM62 Smith-Waterman for coding features, affine-gap
DNA alignment for promoters/origins/terminators, mismatch-tolerant primer matching with exact 3'
ends, and exact motif/pattern matching (`8xHis`, `(G4S)5`, etc.). `mode: 'exact'` finds perfect
copies only and is much faster on large sequences.

```js
// Custom annotation entries (dna/primers >= 8 bp IUPAC; proteins >= 20 aa; motifs >= 3 aa)
el.options = {
  annotate_options: {
    extra: {
      dna: [{ name: 'My promoter', type: 'promoter', category: 'promoter', sequence: 'TTGACA...' }],
      proteins: [{ name: 'My tag', type: 'CDS', category: 'tag', sequence: 'MKV...' }],
      primers: [{ name: 'My fwd', type: 'primer_bind', category: 'primer', sequence: 'ACGT...' }],
      motifs: [{ name: 'FLAG', type: 'misc_feature', category: 'tag', peptide: 'DYKDDDDK' }],
    },
  },
};
await el.annotate({ extra: { dna: [{ name: 'Site', sequence: 'GATTACAGATTACA' }] } }); // replaces previous extra
```

```js
// Custom restriction enzymes (IUPAC; ^ marks top-strand cut; cut: [top, bottom] for Type IIS)
el.add_enzyme({ name: 'MyI', site: 'GA^TTCC' });
el.add_enzymes([{ name: 'BsaI-like', site: 'GGTCTC', cut: [7, 11], temp: 55 }]);
el.remove_enzyme('MyI'); // restores built-in if overridden
el.set_restriction({ custom: [{ name: 'OnlyThis', site: 'GG^CC' }] }); // replaces custom list
```

## Keyboard shortcuts

Active only while the viewer has focus (`mod` = Cmd on macOS, Ctrl elsewhere). Press `?` for the
live cheat sheet.

| Action                                                | Keys                                                    |
| ----------------------------------------------------- | ------------------------------------------------------- |
| Copy DNA / reverse complement / protein / FASTA       | `mod+c` / `mod+shift+c` / `alt+c` / `mod+alt+c`         |
| Select all / clear / find                             | `mod+a` / `Esc` / `mod+f`                               |
| Linear / Sequence / Circular                          | `1` / `2` / `3`                                         |
| Zoom in / out / fit / selection                       | `+` or `=` / `-` / `0` / `z`                            |
| Restriction / features / feature list / auto-features | `r` / `f` / `shift+f` / `shift+a`                       |
| Info panel / previous or next feature / help          | `p` / `[` or `]` / `?`                                  |
| Move / extend / jump caret / start / end              | arrows / `shift+arrows` / `mod+arrows` / `Home` / `End` |

Override live with `el.shortcuts = { copy: 'mod+y', toggle_panel: false, zoom_in: ['+', '='] }`
(`false` disables all; `{}` restores defaults).

Action names: `copy`, `copy_reverse`, `copy_protein`, `copy_fasta`, `select_all`, `clear`, `find`,
`view_linear`, `view_sequence`, `view_circular`, `zoom_in`, `zoom_out`, `zoom_fit`,
`zoom_selection`, `toggle_restriction`, `toggle_features`, `toggle_feature_list`,
`toggle_auto_features` (alias `toggle_auto`), `toggle_panel`, `prev_feature`, `next_feature`,
`move_left`, `move_right`, `extend_left`, `extend_right`, `jump_left`, `jump_right`, `go_start`,
`go_end`, `help`.

## Styling, frameworks & CSP

`<fivethree-view>` uses Shadow DOM by default (`shadow="false"` for Light DOM). Override CSS custom
properties directly on `<fivethree-view>`:

```css
fivethree-view {
  --fivethree-font: Inter, system-ui, sans-serif;
  --fivethree-mono: 'JetBrains Mono', ui-monospace, monospace;
  --fivethree-accent: #7c3aed;
  --fivethree-radius: 4px;
  --fivethree-sel: rgba(110, 120, 132, 0.16);
  --fivethree-f-promoter: #16a34a; /* --fivethree-f-<category> */
  --fivethree-nt-a: #15803d; /* --fivethree-nt-<a|c|g|t> */
  --fivethree-p-0: #3f8791; /* --fivethree-p-<0..7> fallback palette */
  --fivethree-feature-border: #13222a; /* optional feature outline */
  --fivethree-aa-polar: #cfe8ff; /* also -acidic, -hydro, -cys, -basic, --fivethree-stop, --fivethree-start */
  --fivethree-tm-l: 50%;
}
```

- **React / Vue / Svelte:** Standard custom element. Import client-side, set object options via
  `el.options`, listen with `addEventListener`.
- **SSR (Next, Nuxt, Astro):** Import `fivethree/core` on the server; import `fivethree` only in the
  browser.
- **CSP:** Injects one `<style>` tag (or load `dist/fivethree.css`) and spawns a Blob Web Worker
  (`worker-src blob:`, falls back to main thread if blocked).
- **Icons:** Replace inline SVG masks via `el.options = { icons: { copy: 'my-icon-class' } }`.

## Headless API (`fivethree/core`)

DOM-free parsers and analysis for Node, workers, and SSR (0-based half-open coordinates):

```js
import { parse, detect_features, find_sites } from 'fivethree/core';

const { records } = await parse(input, { file_name: 'plasmid.gb' });
const sites = find_sites(records[0].seq, {
  circular: records[0].topology === 'circular',
  // optional: enzymes, range: { start, end } (0-based scoped scan)
});
const features = detect_features(records[0]);
```

Exports: `parse`, `detect_features`, `find_sites`, `ENZYMES`, `make_enzyme`, `as_custom_enzyme`,
`extra_enzymes`, `merge_enzymes`, `normalize_extra`, `LIBRARY`, `find`, `find_motif`,
`find_peptide`, `find_sequence`, `translate`, `protein_stats`, `reverse_complement`, `write_fasta`,
`write_genbank`, `compile_residue_colors`, `PROTEASES`, `protease_cut`, `find_protease_cuts`,
`to_one_based`, `to_zero_based`, `to_one_based_segments`, `to_zero_based_segments`.

`PROTEASES` defines built-in site-specific proteases (TEV, HRV 3C, thrombin, etc.);
`protease_cut(record, feature)` and `find_protease_cuts(record, features)` return genomic cut
positions (`ProteaseCut`).

## Development

Requires Node.js 20 or newer (CI uses 22).

```sh
npm install
npm run build       # dist/ (ESM, CJS, IIFE, CSS) and examples/samples.js
npm run pages       # build, then assemble site/ for GitHub Pages
npm test            # vitest
npm run lint        # eslint + prettier --check
npm run format      # prettier --write
npm run dev         # rebuild dist/ on change (no HTTP server)
```

`dist/`, `examples/samples.js`, and `site/` are build output and are not committed. After
`npm run build`, open `examples/index.html` to run the demo page locally (serve the repo root if the
browser blocks local scripts). Pushes to `main` deploy `site/` to the
[live demo](https://another-parsec.github.io/fivethree/) on GitHub Pages.

Architecture & contributor guide: [ARCHITECTURE.md](ARCHITECTURE.md). See also
[CONTRIBUTING.md](CONTRIBUTING.md).

## Known limits

- **DNA only:** standalone protein FASTA / amino-acid files are not supported (protein appears as
  translations, ORFs, and six-frame peptide search on DNA).
- SnapGene `.dna` parsing follows the published packet layout and is tested primarily on synthetic
  files.
- Short library elements (promoters, primers, tags) are verified with synthetic tests; coding
  sequences and larger elements were validated against NCBI records.
- Auto-annotation is heuristic, not curated—verify the reported identity for each hit.
- Sequences above `large_sequence` (default 1.5 Mb) skip auto-annotation only.

## For AI coding agents

FiveThree ships machine-readable documentation and an integration skill so coding agents can wire up
`<fivethree-view>` and `fivethree/core` accurately on the first try:

- **LLM docs:** [`llms.txt`](https://another-parsec.github.io/fivethree/llms.txt) and
  [`llms-full.txt`](https://another-parsec.github.io/fivethree/llms-full.txt) (generated from
  canonical docs on every deploy)
- **Integration skill:** [`skills/fivethree/SKILL.md`](skills/fivethree/SKILL.md) (with React,
  Next.js, Vue, Svelte, Node.js, and bioinformatics recipes in `skills/fivethree/references/`)
- **Type definitions:** [`types/index.d.ts`](types/index.d.ts) and
  [`types/core.d.ts`](types/core.d.ts)

## License & citation

MIT. UI icons use [Font Awesome Free 6.5.2](https://fontawesome.com/license/free) (CC BY 4.0); see
[NOTICE](NOTICE). If you use FiveThree in academic work, citation metadata is available in
[CITATION.cff](CITATION.cff) (or via GitHub's **Cite this repository** button).
