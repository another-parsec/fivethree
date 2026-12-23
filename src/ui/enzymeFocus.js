/**
 * Hovering an enzyme name (or a feature's eye in the side panel) fades everything else (features, the other enzymes) to a fifth of its
 * opacity so that enzyme's sites stand out; an enzyme that cuts several times keeps every one of
 * its sites, and the bases each one recognizes, at full opacity (the Sequence and Linear views draw
 * the recognized bases and the cut for it). Works in every view: the views
 * only mark their site elements with `data-enzyme`.
 *
 * The rule that keeps the hovered enzyme bright is a tiny `<style>` rewritten on hover, rather than
 * classes on elements, so it survives the views redrawing while the pointer is still.
 * @module ui/enzymeFocus
 */

import { active_element, element_from_point } from './dom.js';

/** Escape a name for use inside a double-quoted CSS attribute value. */
const quote = (name) => name.replace(/["\\]/g, '\\$&');

/** Past this many features the fade is skipped: dimming hundreds of elements is slow and noisy. */
const FADE_MAX_FEATURES = 200;

/**
 * @param {import('./mini.js').Dom} $root  the viewer's root element
 * @param {() => number} [feature_count]  how many features the record has; the fade is off past {@link FADE_MAX_FEATURES}
 */
export function bind_enzyme_focus($root, feature_count = () => 0) {
  const style = document.createElement('style');
  $root[0].appendChild(style);
  /** What is focused now: `{ enzyme }` or `{ feature }`, else null. */
  let current = null;
  const apply = (next) => {
    if (next && feature_count() > FADE_MAX_FEATURES) next = null;
    current = next;
    $root.toggleClass('f3-enz-focus', Boolean(next));
    if (!next) {
      style.textContent = '';
      return;
    }
    style.textContent = next.enzyme
      ? `.f3.f3-enz-focus [data-enzyme="${quote(next.enzyme)}"], .f3.f3-enz-focus :is(.f3-hl-recog, .f3-svg-recog)[data-sid^="${quote(next.enzyme)}:"] { opacity: 1 !important; }`
      : `.f3.f3-enz-focus :is(.f3-feat, .f3-bar, .f3-label-hit)[data-fid="${quote(next.feature)}"] { opacity: 1 !important; }`;
  };
  const focus = (enzyme) => apply(enzyme ? { enzyme } : null);
  const focus_feature = (id) => apply(id ? { feature: id } : null);

  // The pointer can be left resting while the view redraws or moves under it (a rotation, a zoom,
  // a scroll, a keypress), so no mouseleave ever arrives. Whenever the view changes, look at what
  // is actually under the pointer and end the focus if it is no longer the focused thing.
  let pointer = null;
  const still_under_pointer = () => {
    // Focus by keyboard (tabbing to an eye) has no pointer: the focused element is what counts.
    const active = active_element($root[0]);
    if (current.feature && row_feature(active) === current.feature) return true;
    if (!pointer) return false;
    const hit = element_from_point($root[0], pointer.x, pointer.y);
    if (hit === undefined) return true; // no way to ask (old test DOMs): leave the focus alone
    if (!hit || !$root[0].contains(hit)) return false;
    if (current.enzyme)
      return hit.closest('[data-enzyme]')?.getAttribute('data-enzyme') === current.enzyme;
    return row_feature(hit) === current.feature;
  };
  const verify = () => {
    if (current && !still_under_pointer()) apply(null);
  };
  let frame = 0;
  const verify_soon = () => {
    if (!current || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      verify();
    });
  };
  document.addEventListener(
    'mousemove',
    (e) => {
      pointer = { x: e.clientX, y: e.clientY };
      if (current) verify_soon();
    },
    true,
  );
  for (const type of ['keydown', 'wheel', 'pointerdown'])
    $root[0].addEventListener(type, verify_soon, true);
  // Scrolling slides the content under a still pointer: end the focus at once.
  $root[0].addEventListener('scroll', () => apply(null), true);
  window.addEventListener('blur', () => apply(null));
  // Any redraw of the views (rotate, zoom, resize) counts as a change.
  if (typeof MutationObserver !== 'undefined')
    new MutationObserver(verify_soon).observe($root[0], { childList: true, subtree: true });

  /** The feature a side-panel row stands for (its eye or its name), if the row is on the map. */
  const ROW = '.f3-feature-list-row';
  function row_feature(node) {
    const row = node?.closest?.(ROW);
    const id = row?.querySelector('[data-fid]')?.getAttribute('data-fid');
    // A hidden feature is not on the map, so fading everything would show nothing.
    const shown = row?.querySelector('[data-action="toggle-show"]')?.getAttribute('aria-pressed');
    return id && shown === 'true' ? id : null;
  }
  /** Hovering a feature or primer in the side panel (its row, eye included) fades the rest. */
  $root.on('mouseenter.fivethree', ROW, (e) => focus_feature(row_feature(e.currentTarget)));
  $root.on('mouseleave.fivethree', ROW, () => focus_feature(null));
  $root.on('focusin.fivethree', ROW, (e) => focus_feature(row_feature(e.currentTarget)));
  $root.on('focusout.fivethree', ROW, () => focus_feature(null));
  // Clicking the eye hides or shows the feature and redraws the row under a still pointer.
  $root.on('click.fivethree', '[data-action="toggle-show"]', () => focus_feature(null));
  $root.on('mouseenter.fivethree', '[data-enzyme]', (e) => {
    pointer = { x: e.clientX, y: e.clientY };
    focus(e.currentTarget.getAttribute('data-enzyme'));
  });
  $root.on('mouseleave.fivethree', '[data-enzyme]', () => focus(null));
  $root.on('mouseleave.fivethree', () => apply(null));
  return focus;
}
