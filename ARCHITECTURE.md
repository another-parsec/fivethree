# Architecture

Fivethree is a `<fivethree-view>` web component with a **headless core** (parsers and analysis) and a **DOM UI** (views, toolbar, panel). The core never touches the document; the UI never implements parsing or alignment logic—it calls core modules and renders state.

## Naming

JavaScript **functions and variables** use `snake_case` (including option keys, store fields, element methods, and npm exports). **Classes** stay `PascalCase` (`Viewer`, `Store`). **CSS** stays kebab/BEM under `.f3`. Browser APIs stay camelCase (`scrollLeft`, `clipboardData.setData`, `classList`). File names are unchanged (`genbank.js`, `linearView.js`).

## Layers

```
src/core.js           Headless public API (`fivethree/core`): no DOM, no side effects
src/index.js          Public exports (re-exports core.js); registers <fivethree-view>
src/element.js        The <fivethree-view> custom element (attributes, properties, events)
src/core/             Parsers, model, DNA math, detection, restriction, search, layers, tracks, writers
src/data/             Built-in feature library for auto-annotation
src/ui/               Viewer orchestrator, views, panels, layer/track markup, mini.js (the in-house `$`)
src/styles/           CSS sources (base, toolbar, views, panels, overlays, dark theme)
scripts/              esbuild bundle (script with CSS and worker inlined, icon CSS, example samples)
test/                 Vitest; core tests in node, UI smoke tests in jsdom
```

**Adding a file format:** implement `parse_x(text)` returning `{ records, warnings }` in `src/core/parsers/`, register it in `src/core/parsers/index.js` (`sniff_text`, `EXTENSION_FORMATS`, `TEXT_PARSERS`). Optional writer in `src/core/writers/`.

**Adding analysis:** new module under `src/core/`, export from `src/core.js` (re-exported by `src/index.js`) if it is part of the programmatic API.

**Adding UI behavior:** extend store state if needed (`Store` lives in `src/ui/store.js`; `viewer.js` composes it), add or extend `src/ui/controller/*Actions.js`, update state with `store.set(patch)` and subscribe with `store.subscribe((state, changed) => …)` (`changed` is a `Set` of keys). Keep derivation in `controller/derive.js` when multiple views need the same computed values. Layers and numeric tracks live in `src/core/layers.js` / `src/core/tracks.js`; drawing helpers are `src/ui/layerMarkup.js` and `src/ui/trackMarkup.js`.

**Adding a view:** implement the [view contract](src/ui/viewContract.js), register the class in `VIEW_CLASSES` in `viewer.js`, add a name to `VIEWS` in `options.js`, toolbar/shortcuts as needed.

## Coordinates

Inside the library (`Feature.segments`, selection in store, `slice_circular`) positions are **0-based, half-open** `[start, end)`; public methods, events and `feature.range` are **1-based, inclusive** `start` / `end`, and parsers/writers convert at the boundary. The public rules (wrapping, `add_feature(f.range)`, no `first` / `last`) are documented once, under [Conventions in the README](README.md#conventions); follow them for any new API.

**On the sequence vs drawn:** `get_features()` / `el.features` are file and auto-annotation features, each with `visible`. Hiding (`set_feature_visibility`, `f.visible`) only changes drawing. `get_orfs()` and `get_sites()` are computed hits and are not on the sequence until added. `get_record().features` is the file's raw list (no auto, no `visible`).

## State and rendering

`Store` holds one flat state object. Patches call `set(patch)`; listeners receive `(state, changed)` where `changed` is a `Set` of keys. Views implement `render(state, changed)` and should use `touches(changed, 'record', …)` (from `store.js`) to skip work when possible.

`Viewer` composes toolbar, search bar, panel, overlays, and exactly **one active view**. Switching views destroys the previous instance and mounts a new one.

Derived panel/codon data is computed in `derive_selection` / `derive_codons` when selection or features change—not inside individual views.

## View lifecycle

Each view class follows the contract in `src/ui/viewContract.js`:

1. **Constructor** — receives `ViewDeps` (`store`, `actions`, `options`, `icon`; linear also gets `keymap`).
2. **`mount($container)`** — create DOM/SVG, bind listeners namespaced with `.f3`.
3. **`render(state, changed?)`** — update display from store (circular view ignores `changed` and reads `store.state`).
4. **`destroy()`** — remove listeners, child widgets, and DOM.

Optional methods used by the orchestrator: `zoom_at`, `zoom_to_range`, `zoom()` (linear), `$scroll` for scroll reset.

## Annotation worker

Auto-annotation runs in a Web Worker when available. `scripts/build.js` bundles `src/core/detect.worker.js` to a string and defines `__DETECT_WORKER_SOURCE__` for `DetectClient`. Fallback runs the same logic on the main thread. The public API is `el.annotate()`; the `auto_annotate` option controls whether it runs on load.

## Public API checklist

When you add an option, method or event: add it to `DEFAULT_OPTIONS` / `METHODS` / `EVENTS`, the README tables, `examples/index.html` (API Reference), and `types/index.d.ts` (and `types/core.d.ts` for core exports). `<fivethree-view>` delegates every entry of `METHODS` automatically (`rotation` and `translations` stay properties; their call forms are `set_rotation` / `set_translations`).

## Build outputs

- `dist/fivethree.core.esm.js` / `.core.cjs` — headless core only (`fivethree/core`)
- `dist/fivethree.js` / `.min.js` — IIFE for script tags (unpkg, jsDelivr)
- `dist/fivethree.esm.js` / `.cjs` — bundlers and Node (`import` / `require`)
- `dist/fivethree.css` / `.min.css` — concatenated `src/styles/*` plus dark theme and inline SVG rules
- `examples/samples.js` — preloaded plasmid fixtures for `examples/index.html` (gitignored, generated by `scripts/build.js`)
- `examples/index.html` — single example page; run `npm run build` before opening it
- `site/` — static GitHub Pages copy of the example (gitignored, generated by `scripts/pages.js`)

Run `npm run build` before publishing; `files` in `package.json` ships `dist/`, `types/`, `LICENSE`, `NOTICE` and `README.md`. Run `npm run pages` to assemble `site/` (CI deploys it to GitHub Pages from `main`).

## Tests

- Place parser/analysis tests next to the feature: `test/*.test.js`.
- UI behavior: extend `test/ui.test.js` (file header sets `@vitest-environment jsdom`).
- Real plasmids live in `test/fixtures/`; `test/helpers/fixtures.js` loads them.

Performance-sensitive paths have guards in `test/performance.test.js`; keep those passing when changing detection or restriction scanning.

## DOM helper and icons

`src/ui/mini.js` is a small jQuery-shaped helper (`$(el)`, `find`, `on` with delegation and
namespaces, `css`, `trigger`, ...) holding only what the UI uses; the library has no runtime
dependencies. Add a method there if the UI needs one. `el()` and `svg()` in `dom.js` create nodes.

Icons are CSS masks: `scripts/icons.js` lists each icon's Font Awesome source and emits one rule
per icon (`.f3-i-copy`) into the stylesheet; `src/ui/icons.js` maps logical names to classes.
To add an icon, add it to both files.
