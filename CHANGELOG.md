# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.2] - 2026-12-26

### Added

- `messages` option and live `set_messages()` / `get_messages()` API for customizing placeholder and empty-state copy
- Idempotent exact-duplicate protection on `add_feature()` / `add_features()` and `add_annotation()` / `add_annotations()` when `id` is omitted
- On-map amino-acid translations for displayed ORFs and automatic `tag` / `linker` protein classification for file features
- Annotation labels repeated across sequence rows, annotations displayed in side panels, and vertical narrow-viewport navigator layout

### Changed

- Expanded auto-annotation library and tightened partial match coverage
- Renamed protein molecular weight label in the info panel from `Weight` to `Mass`
- Updated `README.md`, `ARCHITECTURE.md`, `types/index.d.ts`, and `examples/index.html` API Reference

## [0.1.1] - 2026-12-24

### Fixed

- Dark-mode protease cut styling and deduplication of contained in-frame translations

### Changed

- Refactored `README.md` for clearer high-level overview and details separation
- Expanded the live demo page (`examples/index.html`) with a blank drop zone, preloaded samples, interactive playground, and API reference

## [0.1.0]

### Added

- Embeddable `<fivethree-view>` web component with Shadow DOM isolation and zero runtime dependencies
- Linear, Sequence (virtualized), and Circular views with light/dark theming
- Parsers and writers for GenBank / ApE, FASTA, SnapGene `.dna`, EMBL, GFF3, raw DNA, and `.gz`
- Auto-annotation in Web Workers, 74 built-in restriction enzymes with cut-preview tooltips and scoped scanning on large sequences, six-frame translation, ORFs, protease cut markers, and primer Tm
- Custom annotation layers, numeric data tracks (`line`, `area`, `bar`, `heatmap`), per-residue/codon coloring, and IUPAC/peptide search
- Headless `fivethree/core` entry point and TypeScript declarations (`types/index.d.ts`, `types/core.d.ts`)
