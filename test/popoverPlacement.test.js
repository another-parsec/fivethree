import { describe, expect, it } from 'vitest';
import { place_above, place_below } from '../src/ui/popover.js';

/** Stand-ins for element rects with a fixed layout: a 600 x 400 viewer at (100, 50). */
const box = (left, top, width, height) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});
const $root = [
  {
    getBoundingClientRect: () => box(100, 50, 600, 400),
  },
];
const button = (left, width = 30) => [
  {
    getBoundingClientRect: () => box(left, 60, width, 30),
  },
];
const panel = (width = 200, height = 120) => {
  const css = {};
  return {
    css: (values) => Object.assign(css, values),
    outerWidth: () => width,
    outerHeight: () => height,
    result: css,
  };
};
describe('menu and popover placement', () => {
  it('lines the left edges up for a button in the left half, the right edges for the right half', () => {
    const left = panel();
    place_below($root, button(150), left); // 50px from the viewer's left edge
    expect(left.result.left).toBe(50);
    expect(left.result.top).toBe(60 + 30 - 50 + 4);
    const right = panel();
    place_below($root, button(620), right); // its right edge is at 550 within the viewer
    expect(right.result.left).toBe(550 - 200);
  });
  it('stays inside the viewer, and opens upward from the same edge', () => {
    const wide = panel(590);
    place_below($root, button(620), wide);
    expect(wide.result.left).toBe(4); // too wide to align: kept inside
    const above = panel();
    place_above($root, button(620), above);
    expect(above.result.left).toBe(350);
    expect(above.result.top).toBe(60 + 30 - 50 + 4); // no room above the toolbar button: opens below
  });
  it('flips upward when there is no room below, and never leaves the viewer', () => {
    const low = [{ getBoundingClientRect: () => box(150, 380, 30, 30) }]; // near the bottom edge
    const flipped = panel(200, 120);
    place_below($root, low, flipped);
    expect(flipped.result.top).toBe(380 - 50 - 120 - 4);
    const tall = panel(200, 500); // taller than the viewer: pinned to the top and made to scroll
    place_below($root, low, tall);
    expect(tall.result.top).toBe(4);
    expect(tall.result.maxHeight).toBe(392);
  });
});
