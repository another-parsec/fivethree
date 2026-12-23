/**
 * Hover labels for anything with a `title`: buttons, bases, residues, cut sites. The browser's own
 * tooltip is slow and, in some embedders, never shown, so while the pointer rests on an element
 * its title is moved to `data-f3-tip` and drawn as a small dark label (and put back afterward,
 * so the markup and its accessible name are unchanged).
 * @module ui/tooltip
 */
import { el } from './dom.js';
const SHOW_DELAY = 350; // first label; moving between neighbors shows the next at once
const TALL = 40; // px: beside a tall element (a cut line) the label follows the pointer instead
const GAP = 6;
const EDGE = 4;
const CLICK_RECHECK = 200; // a click often changes the label ("Copied to clipboard")
const SELECTOR = '[title]:not([title=""]), [data-f3-tip]';

/**
 * @param {Object} deps
 * @param {import('./mini.js').Dom} deps.$root
 * @returns {() => void} hide the label
 */
export function bind_tooltips({ $root }) {
  const $tip = el('div', 'f3-tooltip', {
    role: 'tooltip',
  })
    .hide()
    .appendTo($root);
  let show_timer = null;
  let recheck_timer = null;
  let anchor = null; // element whose label is up or pending
  let pointer = {
    x: 0,
    y: 0,
  };

  /** Put the title back on the element it was taken from. */
  const restore = () => {
    if (anchor?.dataset.codon_tip === undefined) return;
    anchor.setAttribute('title', anchor.dataset.codon_tip);
    delete anchor.dataset.codon_tip;
  };
  const hide = () => {
    clearTimeout(show_timer);
    clearTimeout(recheck_timer);
    restore();
    anchor = null;
    $tip.hide();
  };
  const place = (target) => {
    const root_box = $root[0].getBoundingClientRect();
    const box = target.getBoundingClientRect();
    const width = $tip.outerWidth();
    const height = $tip.outerHeight();
    const beside = box.height > TALL; // follow the pointer along a tall element
    const center = beside ? pointer.x : box.left + box.width / 2;
    const below = beside ? pointer.y + 14 : box.bottom + GAP;
    const left = Math.max(
      EDGE,
      Math.min(center - root_box.left - width / 2, root_box.width - width - EDGE),
    );
    let top = below - root_box.top;
    // No room underneath: go above the element (or the pointer).
    if (top + height > root_box.height - EDGE) {
      top = (beside ? pointer.y - 14 : box.top - GAP) - root_box.top - height;
    }
    $tip.css({
      left,
      top: Math.max(EDGE, top),
    });
  };
  const show = (target) => {
    const text = target.getAttribute('title') ?? target.dataset.codon_tip;
    if (!text) return;
    if (target.hasAttribute('title')) {
      target.dataset.codon_tip = text;
      target.removeAttribute('title'); // keep the browser's own tooltip from appearing too
    }
    $tip.text(text).show();
    place(target);
  };
  const arm = (target, delay) => {
    clearTimeout(show_timer);
    show_timer = setTimeout(() => show(target), delay);
  };
  $root.on('mouseover.fivethree.tooltip', (event) => {
    pointer = {
      x: event.clientX,
      y: event.clientY,
    };
    const target = event.target.closest?.(SELECTOR);
    if (!target || target === anchor) return;
    // Restriction sites have their own cut-preview card when site_tips is enabled.
    if (
      !$root.hasClass('f3-ui-off-site-tips') &&
      target.matches('[data-enzyme][data-site]:not([data-cluster])')
    )
      return;
    const visible = $tip.is(':visible');
    hide();
    anchor = target;
    arm(target, visible ? 0 : SHOW_DELAY);
  });
  $root.on('mousemove.fivethree.tooltip', (event) => {
    pointer = {
      x: event.clientX,
      y: event.clientY,
    };
  });
  $root.on('mouseout.fivethree.tooltip', (event) => {
    if (anchor && !anchor.contains(event.relatedTarget)) hide();
  });
  $root.on('mousedown.fivethree.tooltip keydown.fivethree.tooltip wheel.fivethree.tooltip', hide);
  $root.on('click.fivethree.tooltip', (event) => {
    const target = event.target.closest?.(SELECTOR);
    hide();
    if (!target) return;
    // The click may have given the button a new label: show it again once it has.
    recheck_timer = setTimeout(() => {
      if (!target.isConnected || !target.matches(':hover')) return;
      const fresh = target.closest?.(SELECTOR);
      if (fresh) {
        anchor = fresh;
        show(fresh);
      }
    }, CLICK_RECHECK);
  });
  $root[0].addEventListener('scroll', hide, true);
  return () => {
    hide();
    $root.off('.tooltip');
    $root[0].removeEventListener('scroll', hide, true);
    $tip.remove();
  };
}
