import { describe, expect, it } from 'vitest';
import { tm_color } from '../src/ui/format.js';
const hue = (tm) => Number(/hsl\((\d+)/.exec(tm_color(tm))[1]);
describe('tm_color', () => {
  it('runs from blue when cold to red when hot', () => {
    expect(hue(20)).toBe(205); // blue
    expect(hue(80)).toBe(360); // red
    expect(hue(120)).toBe(360); // stays red above 80 °C
  });
  it('gets steadily hotter with temperature', () => {
    const hues = [30, 40, 50, 60, 70, 80].map(hue);
    expect(hues).toEqual([...hues].sort((a, b) => a - b));
    expect(new Set(hues).size).toBe(hues.length);
  });
  it('takes its lightness from the theme', () => {
    expect(tm_color(55)).toContain('var(--fivethree-tm-l');
  });
});
