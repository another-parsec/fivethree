# Contributing to Fivethree

Thanks for your interest in contributing to Fivethree.

## Local setup

Requires Node.js >= 20 (see `.nvmrc` for the CI version).

```sh
npm ci
npm run build
npm test
npm run lint
```

Open `examples/index.html` over a local HTTP server (or directly in a browser) after `npm run build` to try the viewer with preloaded plasmids. Use `npm run dev` to rebuild on changes. The same example is deployed to [GitHub Pages](https://another-parsec.github.io/fivethree/) from `main`.

## Project structure

See [ARCHITECTURE.md](ARCHITECTURE.md) for the module layout, coordinate conventions, view lifecycle, and the public API checklist.

## Pull requests

1. Keep changes focused and small.
2. Add or update tests in `test/` for new behavior or bug fixes.
3. If you add or change a public option, method, or event, update `README.md` and `types/index.d.ts` (or `types/core.d.ts`).
4. Run `npm run lint`, `npm test`, and `npm run build` before opening a PR.
