/**
 * Small DOM helpers on top of the in-house `$` (see mini.js).
 * @module ui/dom
 */
import { $ } from './mini.js';

/**
 * Create an HTML element wrapped by `$`.
 * @param {string} tag
 * @param {string} [className]
 * @param {Record<string, string|number>} [attrs]
 */
export function el(tag, class_name = '', attrs = {}) {
  const $el = $(document.createElement(tag));
  if (class_name) $el.addClass(class_name);
  return $el.attr(attrs);
}

/**
 * Create an SVG node as an XML string, for fast bulk rendering via `innerHTML`.
 * Attribute values are escaped; text content is escaped too.
 * @param {string} tag
 * @param {Record<string, string|number|undefined>} attrs
 * @param {string} [inner]  already-safe markup
 */
export function svg_string(tag, attrs, inner) {
  const attr_text = Object.entries(attrs)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ` ${key}="${escape_html(attr_value(key, value))}"`)
    .join('');
  return inner === undefined ? `<${tag}${attr_text}/>` : `<${tag}${attr_text}>${inner}</${tag}>`;
}

/** Geometry attributes whose string values hold coordinates (paths, transforms, point lists). */
const GEOMETRY_ATTRS = new Set(['d', 'points', 'transform']);
const LONG_DECIMAL = /\d+\.\d{3,}/g;

/**
 * Coordinates are drawn at sub-pixel precision at most: 136571.93636363634 becomes 136571.94.
 * Shorter markup is cheaper to build, parse and diff.
 */
function attr_value(key, value) {
  if (typeof value === 'number') return String(Math.round(value * 100) / 100);
  const text = String(value);
  return GEOMETRY_ATTRS.has(key)
    ? text.replace(LONG_DECIMAL, (n) => String(Math.round(Number(n) * 100) / 100))
    : text;
}

/** @param {string} text */
export function escape_html(text) {
  return text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

/**
 * Run `fn` at most once per animation frame, no matter how often it is called.
 * @param {() => void} fn
 * @returns {() => void}
 */
export function frame_throttle(fn) {
  let pending = false;
  return () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      fn();
    });
  };
}

/**
 * The focused element in `node`'s root (ShadowRoot or document).
 * @param {Node|null|undefined} node
 * @returns {Element|null}
 */
export function active_element(node) {
  const root = node?.getRootNode?.();
  return (root && 'activeElement' in root ? root.activeElement : null) ?? document.activeElement;
}

/**
 * The element under viewport coordinates `(x, y)` in `node`'s root (ShadowRoot or document).
 * @param {Node|null|undefined} node
 * @param {number} x
 * @param {number} y
 * @returns {Element|null|undefined}
 */
export function element_from_point(node, x, y) {
  const root = node?.getRootNode?.();
  if (root && typeof root.elementFromPoint === 'function') return root.elementFromPoint(x, y);
  return document.elementFromPoint?.(x, y);
}

/**
 * True when an event originated inside any of the given `$` targets (works across Shadow DOM).
 * @param {any} event
 * @param {...import('./mini.js').Dom} targets
 */
export function event_in(event, ...targets) {
  const raw = event?.originalEvent ?? event;
  const path = typeof raw?.composedPath === 'function' ? raw.composedPath() : null;
  for (const $t of targets) {
    const node = $t?.[0];
    if (!node) continue;
    if (path?.length && path.includes(node)) return true;
    if ($(event.target).closest($t).length) return true;
  }
  return false;
}
