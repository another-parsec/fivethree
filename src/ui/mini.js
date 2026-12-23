/**
 * A very small jQuery-style DOM helper: just the parts of jQuery this library used, so the
 * library has no dependencies. `$(x)` wraps elements, an HTML string or a selector; the wrapper
 * is array-like (`$el[0]`, `$el.length`) and its methods chain.
 *
 * Events work like jQuery's: `on('click.ns', handler)`, delegation with
 * `on('click', '.item', handler)`, namespaces (`off('.ns')`), and handlers receive an event whose
 * `currentTarget` is the matched element and whose `originalEvent` is the native one.
 * @module ui/mini
 */

const UNITLESS = new Set([
  'opacity',
  'z-index',
  'flex',
  'flex-grow',
  'flex-shrink',
  'order',
  'line-height',
  'font-weight',
  'zoom',
  'scale',
]);
const NATIVE_FOCUS = new Set(['focus', 'blur', 'click', 'select']);
const kebab = (name) => name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
/** Strings with markup or entities are HTML, anything else is plain text (as in jQuery). */
const looks_like_html = (text) => /<|&#?\w+;/.test(text);

/** @param {string} html */
function parse_html(html) {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  return [...template.content.childNodes];
}

/** Anything `$()` accepts, as a plain array of nodes. */
function to_nodes(input) {
  if (input === null || input === undefined || input === false) return [];
  if (typeof input === 'string') {
    return input.trim().startsWith('<') ? parse_html(input) : [...document.querySelectorAll(input)];
  }
  if (input.nodeType || input === window) return [input];
  if (typeof input.length === 'number') return [...input].flatMap(to_nodes);
  return [];
}

/** Fragment of everything `append`/`prepend` accept. */
function to_fragment(args) {
  const fragment = document.createDocumentFragment();
  const add = (item) => {
    if (item === null || item === undefined || item === false) return;
    if (typeof item === 'string') {
      if (looks_like_html(item)) for (const node of parse_html(item)) fragment.append(node);
      else fragment.append(document.createTextNode(item));
    } else if (item.nodeType) fragment.append(item);
    else if (typeof item.length === 'number') [...item].forEach(add);
  };
  args.forEach(add);
  return fragment;
}

function is_visible(node) {
  return Boolean(node.offsetWidth || node.offsetHeight || node.getClientRects?.().length);
}

function matches(node, selector, index = 0) {
  if (typeof selector === 'function') return Boolean(selector.call(node, index, node));
  if (typeof selector !== 'string') return to_nodes(selector).includes(node);
  if (node.nodeType !== 1) return false;
  if (selector === ':visible') return is_visible(node);
  if (selector === ':hidden') return !is_visible(node);
  return node.matches(selector);
}

// ---- data ------------------------------------------------------------------------------------

const DATA = new WeakMap();

// ---- events ----------------------------------------------------------------------------------

/** node -> [{ type, ns, selector, handler, listener, native_type }] */
const HANDLERS = new WeakMap();

/** "click.a.b keydown" -> [{ type: 'click', ns: ['a', 'b'] }, { type: 'keydown', ns: [] }] */
function parse_types(types) {
  return String(types)
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => {
      const [type, ...ns] = part.split('.');
      return { type, ns };
    });
}

/** The native event seen through the handler's eyes: right `currentTarget`, `originalEvent`. */
function wrap_event(native, current, state) {
  return new Proxy(native, {
    get(target, prop) {
      if (prop === 'currentTarget') return current;
      if (prop === 'originalEvent') return target;
      if (prop === 'stopPropagation') {
        return () => {
          state.stopped = true;
          target.stopPropagation();
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/** mouseenter/mouseleave do not bubble, so they are built on mouseover/mouseout. */
const DELEGATED_TYPE = { mouseenter: 'mouseover', mouseleave: 'mouseout' };

function add_handler(node, { type, ns }, selector, handler) {
  // Like jQuery, mouseenter/leave are built on mouseover/out, so they ignore moves between children.
  const native_type = DELEGATED_TYPE[type] ?? type;
  const entering = type in DELEGATED_TYPE;
  const call = (native, current, state) => {
    const extra = native instanceof CustomEvent && native.detail !== null ? [native.detail] : [];
    handler.call(current, wrap_event(native, current, state), ...extra);
  };
  const listener = (native) => {
    if (!selector) {
      if (entering && native.relatedTarget && node.contains(native.relatedTarget)) return;
      call(native, node, {});
      return;
    }
    const state = { stopped: false };
    for (let cur = native.target; cur && cur !== node; cur = cur.parentNode) {
      if (cur.nodeType !== 1 || !cur.matches(selector)) continue;
      // mouseover/out fire for every child; only react when the pointer crosses the element's edge.
      if (entering && native.relatedTarget && cur.contains(native.relatedTarget)) continue;
      call(native, cur, state);
      if (state.stopped) break;
    }
  };
  node.addEventListener(native_type, listener);
  if (!HANDLERS.has(node)) HANDLERS.set(node, []);
  HANDLERS.get(node).push({ type, ns, selector, handler, listener, native_type });
}

function remove_handlers(node, { type, ns }, handler) {
  const list = HANDLERS.get(node);
  if (!list) return;
  for (const entry of [...list]) {
    if (type && entry.type !== type) continue;
    if (!ns.every((name) => entry.ns.includes(name))) continue;
    if (handler && entry.handler !== handler) continue;
    node.removeEventListener(entry.native_type, entry.listener);
    list.splice(list.indexOf(entry), 1);
  }
}

// ---- sizes -----------------------------------------------------------------------------------

/** Width or height of the content box (what jQuery's `.width()` / `.height()` return). */
function content_size(node, axis) {
  const style = getComputedStyle(node);
  const raw = parseFloat(style[axis]);
  const [a, b] = axis === 'width' ? ['Left', 'Right'] : ['Top', 'Bottom'];
  const extra = (side) =>
    parseFloat(style[`padding${side}`]) + parseFloat(style[`border${side}Width`]);
  if (Number.isNaN(raw)) return node.getBoundingClientRect()[axis];
  return style.boxSizing === 'border-box' ? raw - (extra(a) + extra(b) || 0) : raw;
}

// ---- the wrapper -----------------------------------------------------------------------------

export class Dom {
  /** @param {Node[]} nodes */
  constructor(nodes = []) {
    this.length = nodes.length;
    nodes.forEach((node, i) => {
      this[i] = node;
    });
  }
  *[Symbol.iterator]() {
    for (let i = 0; i < this.length; i++) yield this[i];
  }

  // -- traversal --
  /** The nodes as a plain array, or one node when given an index. */
  get(index) {
    const nodes = [...this];
    return index === undefined ? nodes : nodes.at(index);
  }
  eq(index) {
    return new Dom(this.length ? [this.get(index)].filter(Boolean) : []);
  }
  first() {
    return this.eq(0);
  }
  last() {
    return this.eq(-1);
  }
  each(fn) {
    this.get().forEach((node, i) => fn.call(node, i, node));
    return this;
  }
  /** Run `fn(index, node)` on each node; collect the results (arrays are flattened, null dropped). */
  map(fn) {
    return new Dom(
      this.get()
        .flatMap((node, i) => fn.call(node, i, node))
        .filter((value) => value !== null && value !== undefined),
    );
  }
  find(selector) {
    const found = new Set();
    for (const node of this) {
      if (node.querySelectorAll) node.querySelectorAll(selector).forEach((n) => found.add(n));
    }
    return new Dom([...found]);
  }
  filter(selector) {
    return new Dom(this.get().filter((node, i) => matches(node, selector, i)));
  }
  not(selector) {
    return new Dom(this.get().filter((node, i) => !matches(node, selector, i)));
  }
  children(selector) {
    const kids = this.get().flatMap((node) => [...(node.children ?? [])]);
    return new Dom(selector ? kids.filter((node) => node.matches(selector)) : kids);
  }
  next(selector) {
    const nodes = this.get()
      .map((node) => node.nextElementSibling)
      .filter(Boolean);
    return new Dom(selector ? nodes.filter((node) => node.matches(selector)) : nodes);
  }
  toArray() {
    return this.get();
  }
  is(selector) {
    return this.get().some((node) => matches(node, selector));
  }
  closest(target) {
    const found = new Set();
    for (const node of this) {
      const start = node.nodeType === 1 ? node : node.parentElement;
      if (typeof target === 'string') {
        const hit = start?.closest(target);
        if (hit) found.add(hit);
        continue;
      }
      const wanted = to_nodes(target);
      for (let cur = start; cur; cur = cur.parentElement) {
        if (wanted.includes(cur)) {
          found.add(cur);
          break;
        }
      }
    }
    return new Dom([...found]);
  }
  /** Position of `target` (a node) in this set, or -1. */
  index(target) {
    return this.get().indexOf(to_nodes(target)[0]);
  }

  // -- content --
  html(value) {
    if (value === undefined) return this[0]?.innerHTML;
    for (const node of this) node.innerHTML = String(value);
    return this;
  }
  text(value) {
    if (value === undefined)
      return this.get()
        .map((node) => node.textContent)
        .join('');
    for (const node of this) node.textContent = String(value);
    return this;
  }
  val(value) {
    if (value === undefined) return this[0]?.value;
    for (const node of this) node.value = String(value);
    return this;
  }
  empty() {
    for (const node of this) node.replaceChildren();
    return this;
  }
  append(...items) {
    this.#insert(items, (node, fragment) => node.append(fragment));
    return this;
  }
  prepend(...items) {
    this.#insert(items, (node, fragment) => node.prepend(fragment));
    return this;
  }
  appendTo(target) {
    new Dom(to_nodes(target)).append(this);
    return this;
  }
  prependTo(target) {
    new Dom(to_nodes(target)).prepend(this);
    return this;
  }
  replaceWith(...items) {
    this.#insert(items, (node, fragment) => node.replaceWith(fragment));
    return this;
  }
  /** Take the nodes out of the document (the wrapper keeps them, so they can be re-inserted). */
  detach() {
    for (const node of this) node.remove();
    return this;
  }
  remove() {
    for (const node of this) {
      for (const el of [node, ...(node.querySelectorAll?.('*') ?? [])]) {
        for (const entry of HANDLERS.get(el) ?? [])
          el.removeEventListener(entry.native_type, entry.listener);
        HANDLERS.delete(el);
        DATA.delete(el);
      }
      node.remove();
    }
    return this;
  }
  #insert(items, place) {
    const nodes = this.get();
    nodes.forEach((node, i) => {
      // Only the last target receives the originals; the others get copies.
      const last = i === nodes.length - 1;
      const fragment = to_fragment(items.map((item) => (last ? item : clone_item(item))));
      place(node, fragment);
    });
  }

  // -- attributes and state --
  attr(name, value) {
    if (typeof name === 'object') {
      for (const [key, val] of Object.entries(name)) this.attr(key, val);
      return this;
    }
    if (value === undefined) return this[0]?.getAttribute(name) ?? undefined;
    for (const node of this) {
      if (value === null) node.removeAttribute(name);
      else node.setAttribute(name, String(value));
    }
    return this;
  }
  removeAttr(name) {
    return this.attr(name, null);
  }
  prop(name, value) {
    if (typeof name === 'object') {
      for (const [key, val] of Object.entries(name)) this.prop(key, val);
      return this;
    }
    if (value === undefined) return this[0]?.[name];
    for (const node of this) node[name] = value;
    return this;
  }
  data(key, value) {
    if (value === undefined) return this[0] ? DATA.get(this[0])?.[key] : undefined;
    for (const node of this) DATA.set(node, { ...DATA.get(node), [key]: value });
    return this;
  }
  removeData(key) {
    for (const node of this) {
      const data = { ...DATA.get(node) };
      delete data[key];
      DATA.set(node, data);
    }
    return this;
  }
  addClass(names) {
    for (const node of this) node.classList.add(...String(names).split(/\s+/).filter(Boolean));
    return this;
  }
  removeClass(names) {
    for (const node of this) node.classList.remove(...String(names).split(/\s+/).filter(Boolean));
    return this;
  }
  toggleClass(names, force) {
    for (const node of this) {
      for (const name of String(names).split(/\s+/).filter(Boolean)) {
        node.classList.toggle(name, force);
      }
    }
    return this;
  }
  hasClass(name) {
    return this.get().some((node) => node.classList.contains(name));
  }

  // -- styles --
  css(name, value) {
    if (typeof name === 'object') {
      for (const [key, val] of Object.entries(name)) this.css(key, val);
      return this;
    }
    const prop = name.startsWith('--') ? name : kebab(name);
    if (value === undefined) {
      return this[0] ? getComputedStyle(this[0]).getPropertyValue(prop) : undefined;
    }
    const text = typeof value === 'number' && !UNITLESS.has(prop) ? `${value}px` : String(value);
    for (const node of this) node.style.setProperty(prop, text);
    return this;
  }
  show() {
    for (const node of this) {
      node.style.display = DATA.get(node)?.display ?? '';
      if (getComputedStyle(node).display === 'none') node.style.display = 'block';
    }
    return this;
  }
  hide() {
    for (const node of this) {
      if (node.style.display !== 'none') {
        DATA.set(node, { ...DATA.get(node), display: node.style.display });
      }
      node.style.display = 'none';
    }
    return this;
  }
  toggle(show) {
    for (const node of this) {
      const want = show === undefined ? node.style.display === 'none' : Boolean(show);
      new Dom([node])[want ? 'show' : 'hide']();
    }
    return this;
  }
  width() {
    return this[0] ? content_size(this[0], 'width') : undefined;
  }
  height() {
    return this[0] ? content_size(this[0], 'height') : undefined;
  }
  outerWidth() {
    return this[0]?.offsetWidth;
  }
  outerHeight() {
    return this[0]?.offsetHeight;
  }
  scrollLeft(value) {
    if (value === undefined) return this[0]?.scrollLeft;
    for (const node of this) node.scrollLeft = value;
    return this;
  }
  scrollTop(value) {
    if (value === undefined) return this[0]?.scrollTop;
    for (const node of this) node.scrollTop = value;
    return this;
  }

  // -- events --
  /**
   * on('click.ns keydown', handler) or on('click', '.selector', handler).
   * Handlers of custom events (see `trigger`) get the payload as a second argument.
   */
  on(types, selector, handler) {
    if (typeof selector === 'function') {
      handler = selector;
      selector = null;
    }
    for (const node of this) {
      for (const parsed of parse_types(types)) add_handler(node, parsed, selector, handler);
    }
    return this;
  }
  /** off(), off('click'), off('.ns'), off('click.ns', handler) */
  off(types, handler) {
    const parsed = types ? parse_types(types) : [{ type: '', ns: [] }];
    for (const node of this) for (const p of parsed) remove_handlers(node, p, handler);
    return this;
  }
  /**
   * Fire an event. 'focus', 'blur', 'click' and 'select' do what the browser does; any other name
   * dispatches a bubbling `CustomEvent` whose `detail` is `extra[0]`; an `Event` is dispatched as is.
   */
  trigger(event, extra) {
    for (const node of this) {
      if (event instanceof Event) node.dispatchEvent(event);
      else if (
        NATIVE_FOCUS.has(event) &&
        typeof node[event === 'select' ? 'select' : event] === 'function'
      ) {
        node[event === 'select' ? 'select' : event]();
      } else if (['change', 'input'].includes(event)) {
        node.dispatchEvent(new Event(event, { bubbles: true }));
      } else {
        node.dispatchEvent(
          new CustomEvent(event, {
            bubbles: true,
            composed: true,
            cancelable: true,
            detail: extra?.[0] ?? null,
          }),
        );
      }
    }
    return this;
  }
}

function clone_item(item) {
  if (item?.nodeType) return item.cloneNode(true);
  if (item && typeof item === 'object' && typeof item.length === 'number') {
    return [...item].map(clone_item);
  }
  return item;
}

/**
 * Wrap nodes, an HTML string (`'<div>'`) or a selector.
 * @param {string|Node|Window|ArrayLike<Node>|null} [input]
 * @returns {Dom}
 */
export function $(input) {
  return input instanceof Dom ? input : new Dom(to_nodes(input));
}
/** @typedef {ReturnType<typeof $>} Dom */
$.fn = Dom.prototype;
/** A synthetic event for `trigger`: `$.Event('keydown', { key: 'Enter' })`. */
$.Event = (type, props = {}) =>
  Object.assign(new Event(type, { bubbles: true, cancelable: true }), props);
