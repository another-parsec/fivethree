/**
 * `<fivethree-view>`: the viewer as a plain HTML element, used like `<img>` or `<video>`.
 *
 *   <fivethree-view src="pUC19.gb" view="linear" theme="dark"></fivethree-view>
 *
 * Every option is an attribute (`auto-annotate="false"`, `hide-features="primer,tag"`; objects as
 * JSON) and a property of the same name in snake_case; methods and events are
 * the ones in the README. Setting an attribute or a property afterward updates the viewer.
 * @module element
 */
import { $ } from './ui/mini.js';
import { DEFAULT_OPTIONS } from './ui/options.js';
import { CANCELABLE, EVENTS, dom_event_name, public_event_name } from './ui/events.js';
import { GETTERS, METHODS } from './ui/plugin.js';
import { Viewer } from './ui/viewer.js';

const TAG = 'fivethree-view';

const snake = (attribute) => attribute.replace(/-/g, '_');
const kebab = (name) => name.replace(/_/g, '-');

/** Option name for an attribute, or null if it is not an option. */
function option_for(attribute) {
  const name = snake(attribute);
  return name in DEFAULT_OPTIONS ? name : null;
}

/** Read an attribute's text as the type its option has. */
export function parse_attribute(name, text) {
  const fallback = DEFAULT_OPTIONS[name];
  if (typeof fallback === 'boolean') return text !== 'false' && text !== '0';
  if (typeof fallback === 'number') return Number(text);
  if (name === 'height') return /^\d+(\.\d+)?$/.test(text) ? Number(text) : text;
  if (name === 'toolbar_items') return JSON.parse(text);
  if (name === 'min_zoom') return Number(text);
  if (name === 'hide_features') {
    return text.trim().startsWith('[') ? JSON.parse(text) : text.split(/[\s,]+/).filter(Boolean);
  }
  if (name === 'restriction' && /^[a-z]+$/.test(text)) {
    return text === 'none' || text === 'false'
      ? { show: false }
      : { show: true, filter: text === 'true' ? 'unique' : text };
  }
  if (name === 'orf' && /^(true|false)$/.test(text)) return { show: text === 'true' };
  if (typeof fallback === 'object' && fallback !== null) return JSON.parse(text);
  if (fallback === null || typeof fallback === 'string') {
    // `null` defaults are strings (url, height) except `data`, which is a property only.
    return text;
  }
  return text;
}

/** Options from an element's attributes (with `data-` stripped when asked). */
export function options_from_attributes(element, prefix = '') {
  const options = {};
  for (const { name, value } of element.attributes) {
    if (prefix && !name.startsWith(prefix)) continue;
    const attribute = name.slice(prefix.length);
    const option = option_for(attribute);
    if (!option) continue;
    try {
      options[option] = parse_attribute(option, value);
    } catch {
      console.warn(`<${TAG}>: could not read ${name}="${value}"`);
    }
  }
  return options;
}

/** Options that the UI can change on its own: setting them applies directly, whatever the attribute says. */
const UI_CHANGES = new Set(['rotation', 'translations', 'complement', 'strand_gap']);

/** Options whose property reads the live value from `get_<option>()`. */
const LIVE_GETTERS = new Set([
  'rotation',
  'translations',
  'complement',
  'strand_gap',
  'restriction',
  'orf',
  'selection_enabled',
  'rotation_enabled',
  'zoom_enabled',
  'min_zoom',
  'max_zoom',
  'infinite',
  'readonly',
  'drop_files',
  'toolbar_items',
  'feature_height',
  'background',
  'selection_color',
  'ui',
  'messages',
]);

const STYLE_ID = 'fivethree-view-style';
/* global __FIVETHREE_CSS__ */
const STYLES = typeof __FIVETHREE_CSS__ === 'undefined' ? '' : __FIVETHREE_CSS__;
const HOST_CSS =
  ':host{display:block;position:relative;height:400px}' +
  ':host>.f3-host{display:block;position:relative;width:100%;height:100%}';
/** @type {CSSStyleSheet|null|false} */
let shared_sheet = null;

/** Put the stylesheet (inlined by the build) in the page once (Light DOM fallback). */
function ensure_styles() {
  if (!STYLES || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `${STYLES}\n${TAG}{display:block;position:relative;height:400px}`;
  document.head.prepend(style);
}

/** Attach the viewer stylesheet to a shadow root, sharing one CSSStyleSheet when supported. */
function ensure_shadow_styles(shadow) {
  const css = STYLES ? `${HOST_CSS}\n${STYLES}` : HOST_CSS;
  if (
    shared_sheet !== false &&
    'adoptedStyleSheets' in shadow &&
    typeof CSSStyleSheet !== 'undefined'
  ) {
    try {
      if (!shared_sheet) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        shared_sheet = sheet;
      }
      if (!shadow.adoptedStyleSheets.includes(shared_sheet)) {
        shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, shared_sheet];
      }
      return;
    } catch {
      shared_sheet = false;
    }
  }
  if (shadow.getElementById?.(STYLE_ID) || shadow.querySelector(`#${STYLE_ID}`)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = css;
  shadow.prepend(style);
}

const JS_SCRIPT_TYPE = /(?:javascript|ecmascript|module)/i;

/**
 * Read inline sequence data from inside `<fivethree-view>...</fivethree-view>`:
 * a `<script type="text/plain">` / `<template>` child, or direct text content.
 */
function read_inline_data(element) {
  for (const child of element.children ?? []) {
    const tag = child.tagName?.toLowerCase();
    if (tag === 'script') {
      const type = (child.getAttribute('type') ?? '').trim();
      if (type && !JS_SCRIPT_TYPE.test(type)) {
        const text = (child.textContent ?? '').trim();
        if (text) return text;
      }
    } else if (tag === 'template') {
      const text = (child.content?.textContent ?? child.textContent ?? '').trim();
      if (text) return text;
    }
  }
  let raw = '';
  for (const node of element.childNodes ?? []) {
    if (node.nodeType === 3) raw += node.nodeValue ?? '';
  }
  const text = raw.trim();
  return text || null;
}

/** Outside a browser (Node, for the parsers) there is no HTMLElement; a stub keeps the import working. */
const Base = typeof HTMLElement === 'undefined' ? class {} : HTMLElement;

export class FivethreeView extends Base {
  static get observedAttributes() {
    return Object.keys(DEFAULT_OPTIONS).map(kebab);
  }

  /** @type {Viewer|null} */
  #viewer = null;
  /** @type {Element|null} */
  #host = null;
  /** Cached inline sequence text (preserved across remounts even in Light DOM mode). */
  #inline = null;
  /** Options set through properties (the `options` property and the ones set one by one). */
  #props = {};
  #reflecting = false;

  connectedCallback() {
    this.#mount();
  }
  disconnectedCallback() {
    this.#unmount();
  }
  attributeChangedCallback(attribute, before, after) {
    if (!this.#viewer || this.#reflecting || before === after) return;
    const option = option_for(attribute);
    if (!option) return;
    const value = after === null ? DEFAULT_OPTIONS[option] : parse_attribute(option, after);
    this.#apply(option, value);
  }

  /** Update the live viewer; options without a runtime setter rebuild it. */
  #apply(option, value) {
    const viewer = this.#viewer;
    switch (option) {
      case 'view':
        return viewer.set_view(value);
      case 'theme':
        return viewer.set_theme(value);
      case 'background':
        return viewer.set_background(value);
      case 'selection_color':
        return viewer.set_selection_color(value);
      case 'rotation':
        return viewer.set_rotation(value);
      case 'translations':
        return viewer.set_translations(value);
      case 'ui':
        return viewer.set_ui(value);
      case 'src':
        return value ? viewer.load_url(value) : undefined;
      case 'complement':
        return viewer.set_complement(value);
      case 'shortcuts':
        return viewer.set_shortcuts(value);
      case 'messages':
        return viewer.set_messages(value);
      case 'selection_enabled':
        return viewer.set_selection_enabled(value);
      case 'rotation_enabled':
        return viewer.set_rotation_enabled(value);
      case 'zoom_enabled':
        return viewer.set_zoom_enabled(value);
      case 'min_zoom':
        return viewer.set_min_zoom(value);
      case 'max_zoom':
        return viewer.set_max_zoom(value);
      case 'infinite':
        return viewer.set_infinite(value);
      case 'readonly':
        return viewer.set_readonly(value);
      case 'drop_files':
        return viewer.set_drop_files(value);
      case 'toolbar_items':
        return viewer.set_toolbar_items(value);
      case 'feature_height':
        return viewer.set_feature_height(value);
      case 'strand_gap':
        return viewer.set_strand_gap(value);
      case 'hide_features':
        return viewer.set_feature_visibility({ hide: value ?? [] });
      case 'restriction':
        return viewer.set_restriction(value);
      case 'orf':
        return viewer.set_orf(value);
      default:
        this.#remount();
    }
  }

  #options() {
    const opts = { ...options_from_attributes(this), ...this.#props };
    if (!opts.src && !opts.data) {
      if (this.#inline === null) this.#inline = read_inline_data(this) ?? '';
      if (this.#inline) opts.data = this.#inline;
    }
    return opts;
  }
  #mount() {
    if (this.#viewer) return;
    const opts = this.#options();
    const use_shadow = opts.shadow !== false && typeof this.attachShadow === 'function';
    if (use_shadow) {
      const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
      ensure_shadow_styles(shadow);
      let host = shadow.querySelector(':scope > .f3-host');
      if (!host) {
        host = document.createElement('div');
        host.className = 'f3-host';
        shadow.appendChild(host);
      }
      this.#host = host;
    } else {
      ensure_styles();
      this.#host = this;
    }
    if (opts.height !== null && opts.height !== undefined) {
      this.style.height =
        typeof opts.height === 'number' ? `${opts.height}px` : String(opts.height);
    }
    const $host = $(this.#host);
    this.#viewer = new Viewer($host, opts);
    // Every public event is re-fired on the element under its plain name (`fivethree:selection:change` -> `selection.change`).
    $host.on(EVENTS.map((name) => `${dom_event_name(name)}.f3`).join(' '), (e) => {
      const name = public_event_name(e.type);
      if (name === 'view.change') this.#reflect('view', e.originalEvent.detail.view);
      const detail = e.originalEvent.detail;
      const cancelable = CANCELABLE.includes(name);
      const event = new CustomEvent(name, { detail, cancelable });
      this.dispatchEvent(event);
      // `event.preventDefault()` on the element cancels the same way `detail.preventDefault()` does.
      if (cancelable && event.defaultPrevented) detail.preventDefault();
    });
  }
  #unmount() {
    if (!this.#viewer) return;
    $(this.#host).off('.fivethree');
    this.#viewer.destroy();
    this.#viewer = null;
    this.#host = null;
  }
  #remount() {
    const record = this.#viewer?.store.state.record;
    const source = this.#viewer?.last_source;
    this.#unmount();
    this.#mount();
    if (record && source) this.#viewer.load(source.input, { ...source.options, source: 'restore' });
  }
  /** Keep an attribute in step with a value the viewer changed itself (the view switcher). */
  #reflect(option, value) {
    const attribute = kebab(option);
    if (this.getAttribute(attribute) === value) return;
    this.#reflecting = true;
    this.setAttribute(attribute, value);
    this.#reflecting = false;
  }

  /** Throws if the element is not in the document yet. */
  #ready() {
    if (!this.#viewer) throw new Error(`<${TAG}> is not connected to the document`);
    return this.#viewer;
  }

  // ---- properties ---------------------------------------------------------------------------

  /** Complex options in one go: `el.options = { feature_colors: { promoter: '#f00' } }`. */
  get options() {
    return this.#viewer?.options ?? this.#options();
  }
  set options(values) {
    Object.assign(this.#props, values);
    if (this.#viewer) this.#remount();
  }
  /** File contents to show (text, `ArrayBuffer`, `Uint8Array` or `File`); reads back what was last loaded. */
  get data() {
    return this.#viewer?.last_source?.input ?? this.#props.data ?? null;
  }
  set data(input) {
    if (this.#viewer) this.#viewer.load(input, { file_name: this.getAttribute('file-name') ?? '' });
    else this.#props.data = input;
  }
  get view() {
    return this.#viewer?.store.state.view ?? this.getAttribute('view') ?? DEFAULT_OPTIONS.view;
  }
  set view(value) {
    this.setAttribute('view', value);
  }
  /** The parsed record (`null` until a file has loaded). `.features` is the file's raw list. */
  get record() {
    return this.#viewer?.store.state.record ?? null;
  }
  /** Features on the sequence (file and auto), whether drawn or not. Same as `get_features()`. */
  get features() {
    return this.#viewer ? METHODS.get_features(this.#viewer) : [];
  }
  /** Restriction sites currently drawn. Same as `get_sites()`. */
  get sites() {
    return this.#viewer ? METHODS.get_sites(this.#viewer) : [];
  }
  /** Computed open reading frames. Same as `get_orfs()`. */
  get orfs() {
    return this.#viewer ? METHODS.get_orfs(this.#viewer) : [];
  }
  /** Annotation layers currently on the viewer. Same as `get_layers()`. */
  get layers() {
    return this.#viewer ? METHODS.get_layers(this.#viewer) : [];
  }
  /** Numeric data tracks currently on the viewer. Same as `get_tracks()`. */
  get tracks() {
    return this.#viewer ? METHODS.get_tracks(this.#viewer) : [];
  }
  /** Current Linear view zoom in px/base (`null` when fitted). Same as `get_zoom()` / `set_zoom()`. */
  get zoom() {
    return this.#viewer ? METHODS.get_zoom(this.#viewer) : null;
  }
  set zoom(value) {
    if (this.#viewer) this.#viewer.set_zoom(value);
  }
  /** `{ start, end, length, wraps_origin, sequence, feature_id }` or `null` (`start`/`end` are 1-based inclusive); same as `get_selection()`. */
  get selection() {
    return this.#viewer ? METHODS.get_selection(this.#viewer) : null;
  }

  // ---- methods ------------------------------------------------------------------------------

  /** Resolves when the file has loaded (errors also fire the `error` event). */
  load(input, options) {
    return this.#ready().load(input, options);
  }
  load_url(url) {
    return this.#ready().load_url(url);
  }
  select(start, end) {
    METHODS.select(this.#ready(), start, end);
  }
  clear_selection() {
    METHODS.clear_selection(this.#ready());
  }
  /** Run auto-annotation. Default settings live in `el.annotate_options` (or the `annotate-options` attribute). */
  annotate(options) {
    return this.#ready().annotate(options);
  }
  copy(kind) {
    METHODS.copy(this.#ready(), kind);
  }
  focus() {
    this.#ready().focus();
  }
  /** Remove the viewer and release its listeners and worker; it is rebuilt if the element is re-attached. */
  destroy() {
    this.#unmount();
  }

  // The remaining methods of the shared table (`set_view`, `get_selection`, `set_orf`,
  // `set_feature_visibility`, ...) are delegated, so the element and the
  // README agree. `rotation` and `translations` are properties here
  // (`el.rotation = 90`); use `set_rotation()` / `set_translations()` for the call form.
  static {
    // A property for every option, named like the option: `el.auto_annotate`.
    for (const name of Object.keys(DEFAULT_OPTIONS)) {
      if (name in FivethreeView.prototype || name === 'data') continue;
      const descriptor = {
        configurable: true,
        get() {
          // What the viewer holds now (the rotation slider, the features menu, `set_restriction()`
          // ...), through the same `get_<option>()` the method form offers.
          const getter = LIVE_GETTERS.has(name) ? METHODS[`get_${name}`] : null;
          return getter && this.#viewer ? getter(this.#viewer) : this.options[name];
        },
        set(value) {
          const attribute = kebab(name);
          if (name === 'toolbar_items' && this.#viewer) {
            // No attribute to change: apply (or reset, with null) on the live viewer.
            this.#props.toolbar_items = value ?? null;
            this.#apply(name, value ?? null);
          } else if (name === 'shortcuts' && this.#viewer) {
            // Objects (and `false`) have no useful attribute form: apply live, `null` restores defaults.
            this.#props.shortcuts = value ?? {};
            this.#apply(name, value ?? {});
          } else if (name === 'messages' && this.#viewer) {
            this.#props.messages = value ?? {};
            this.#apply(name, value ?? {});
          } else if (value === null || value === undefined) this.removeAttribute(attribute);
          else if (name === 'ui' && this.#viewer) {
            this.#props.ui = { ...this.#props.ui, ...value };
            this.#apply('ui', value);
          } else if ((name === 'restriction' || name === 'orf') && this.#viewer) {
            this.#props[name] = { ...this.#props[name], ...value };
            this.#apply(name, value);
          } else if (typeof value === 'object') this.options = { [name]: value };
          else if (UI_CHANGES.has(name) && this.#viewer) {
            // Apply directly: the attribute may already hold this value while the UI has moved on.
            this.#apply(name, value);
            this.#reflecting = true;
            this.setAttribute(attribute, String(value));
            this.#reflecting = false;
          } else this.setAttribute(attribute, String(value));
        },
      };
      Object.defineProperty(FivethreeView.prototype, name, descriptor);
    }

    for (const name of Object.keys(METHODS)) {
      // Options were defined above as properties, so `rotation` / `translations` stay properties.
      if (name === 'destroy' || name in FivethreeView.prototype) continue;
      Object.defineProperty(FivethreeView.prototype, name, {
        configurable: true,
        writable: true,
        value(...args) {
          const result = METHODS[name](this.#ready(), ...args);
          return GETTERS.has(name) || result instanceof Promise ? result : undefined;
        },
      });
    }
  }
}

/** Make `<fivethree-view>` available (idempotent). */
export function define(tag = TAG) {
  if (typeof customElements !== 'undefined' && !customElements.get(tag)) {
    customElements.define(tag, FivethreeView);
  }
}
