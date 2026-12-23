/**
 * Shared types for the three sequence views. No runtime code—import this module only for JSDoc.
 * @module ui/viewContract
 */

/**
 * @typedef {import('./store.js').Store} Store
 * @typedef {import('./options.js').ViewerOptions} ViewerOptions
 */

/**
 * Action bag built in `Viewer.create_actions()`. Views call these; they must not mutate each other.
 * @typedef {Object} ViewerActions
 * @property {(view: 'linear'|'sequence'|'circular') => void} set_view
 * @property {(zoom: number|null) => void} set_zoom
 * @property {(factor: number) => void} [zoom_by]
 * @property {(zoom: number) => void} zoom_to
 * @property {() => void} zoom_selection
 * @property {() => void} zoom_fit
 * @property {(options: object, flags?: object) => void} set_restriction
 * @property {() => void} toggle_sites
 * @property {(options: object) => void} set_feature_visibility
 * @property {(enabled: boolean) => void} set_infinite
 * @property {(options: object) => void} set_orf
 * @property {(show: boolean) => void} set_translations
 * @property {(show: boolean) => void} set_complement
 * @property {(gap: number) => void} set_strand_gap
 * @property {(degrees: number) => void} set_rotation
 * @property {(degrees: number) => void} rotate_by
 * @property {(id: string, extend?: boolean) => void} select_feature
 * @property {() => void} toggle_auto_features
 * @property {() => void} [toggle_auto]  alias of `toggle_auto_features`
 * @property {() => void} toggle_features
 * @property {(open?: boolean) => void} toggle_panel
 * @property {(open?: boolean) => void} toggle_help
 * @property {(index: number) => void} set_record
 * @property {(file: File) => void} load_file
 * @property {(kind: string) => void} copy
 * @property {(kind: string) => void} download
 * @property {() => void} end_select  the pointer was released: the selection has settled
 * @property {*} [select_range]
 * @property {*} [select_site]
 * @property {*} [clear_selection]
 */

/**
 * Dependencies passed from `Viewer.set_view()` into every view constructor.
 * @typedef {Object} ViewDeps
 * @property {import('./mini.js').Dom} $root
 * @property {Store} store
 * @property {ViewerActions} actions
 * @property {ViewerOptions} options
 * @property {(name: string) => string} icon  CSS class string for a logical icon name (masked SVG by default)
 * @property {Record<string, string|string[]|false>} [keymap]  linear view only
 */

/**
 * Contract for Linear, Sequence and Circular views.
 * @typedef {Object} DnaView
 * @property {import('./mini.js').Dom} [$scroll]  scroll container; used when resetting scroll on load
 * @property {( $container: import('./mini.js').Dom ) => void} mount
 * @property {(state: Record<string, unknown>, changed?: Set<string>) => void} render
 * @property {() => void} destroy
 * @property {() => number} [zoom]  current pixels per base (linear)
 * @property {() => number} [caret_step]  bases per arrow-key step (linear; defaults to 1)
 * @property {(factor: number, screenX?: number) => void} [zoom_at]  linear view
 * @property {(start: number, end: number, fill?: number|null) => void} [zoom_to_range]  linear view; 0-based half-open bases
 * @property {(id: string) => void} [frame_feature]  all views: center/zoom (linear), scroll to (sequence), highlight (circular)
 * @property {(start: number, end: number) => void} [show_range]  linear and sequence views; 0-based half-open bases
 */

export {};
