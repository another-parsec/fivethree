# AGENTS.md

Fivethree is a zero-dependency `<fivethree-view>` DNA sequence viewer with a DOM-free headless core (`fivethree/core`). Read `ARCHITECTURE.md` for module layout, view lifecycle, and extension recipes.

## Using & customizing Fivethree

Use the library carefully and check its public API before writing custom workarounds, duplicating logic, or reaching into internal/Shadow DOM. Fivethree likely already provides native options or extension points for the customization needed—including presets, `ui` and `toolbar_items` controls, theming and per-feature/per-residue coloring, custom enzymes and extra feature libraries, custom annotation layers, numeric data tracks, and programmatic/cancelable events. Check `README.md`, `types/index.d.ts`, and `src/ui/options.js` first.

## Commands

Requires Node >= 20 (see `.nvmrc`).

```sh
npx vitest run test/<file>.test.js   # fast targeted test loop
npm run lint                         # ESLint + Prettier check
npm test                             # full Vitest suite (~50s)
npm run build                        # esbuild bundles + examples/samples.js
npm run format                       # auto-format with Prettier
npm run dev                          # rebuild on file changes (preview via examples/index.html)
```

Run `npm run lint`, `npm test`, and `npm run build` before considering a change complete.

## Non-negotiable conventions

- **Naming (`snake_case` in JS):** Functions, variables, option keys, store fields, element methods, and npm exports use `snake_case` (e.g. `set_view`, `auto_annotate`). Classes use `PascalCase`; HTML attributes use `kebab-case`; CSS classes use `.f3-*` kebab/BEM; browser APIs stay `camelCase`. ESLint does not enforce `snake_case`, so follow it manually.
- **Coordinates:** Internal structures (`Feature.segments`, store selection, `slice_circular`) are **0-based, half-open `[start, end)`**. Public methods, events, and `feature.range` are **1-based, inclusive `start`/`end`**. Convert only at public/parser/writer boundaries.
- **Core vs. UI separation:** `src/core/` must remain completely DOM-free (used in Node/SSR and Web Workers). Keep parsing, alignment, and sequence math in `src/core/`; keep rendering and interaction in `src/ui/`.
- **Zero runtime dependencies:** Do not add runtime packages to `package.json`. Use `src/ui/mini.js` (`$`) and `src/ui/dom.js` (`el`, `svg`) for UI DOM work.
- **Icons:** Adding an icon requires updating both `scripts/icons.js` and `src/ui/icons.js`.
- **Generated artifacts:** `dist/`, `site/`, and `examples/samples.js` are build outputs (gitignored)—do not hand-edit them.

## Public API checklist

When adding or changing a public option, method, event, or core export, update all of:

1. Implementation: `DEFAULT_OPTIONS` (`src/ui/options.js`), `METHODS` (`src/ui/plugin.js`), `EVENTS` (`src/ui/events.js`), or `src/core.js` / `src/index.js`.
2. Type definitions: `types/index.d.ts` (and `types/core.d.ts` for `fivethree/core`). Note: `.d.ts` files are hand-maintained and not type-checked by CI, so double-check signatures carefully.
3. Documentation: relevant tables/sections in `README.md`.

## Testing

- Core and parser tests run in Node (`test/*.test.js`).
- UI and `<fivethree-view>` tests use `// @vitest-environment jsdom` (e.g. `test/ui.test.js`, `test/element.test.js`, `test/embed.test.js`).
- Real plasmid fixtures live in `test/fixtures/` and are loaded via `test/helpers/fixtures.js`.
- When touching detection, restriction scanning, or large-sequence code, ensure `test/performance.test.js` still passes.
