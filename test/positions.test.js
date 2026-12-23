import { describe, expect, it } from 'vitest';
import { pieces_from } from '../src/core/positions.js';

describe('pieces_from', () => {
  it('reads 1-based inclusive start and end', () => {
    expect(pieces_from({ start: 1, end: 3 }, 10, false, 't')).toEqual([{ start: 0, end: 3 }]);
    expect(pieces_from({ start: 5, end: 5 }, 10, false, 't')).toEqual([{ start: 4, end: 5 }]);
  });

  it('ignores extra fields on a range', () => {
    expect(
      pieces_from({ start: 5, end: 10, length: 6, wraps_origin: false }, 24, false, 't'),
    ).toEqual([{ start: 4, end: 10 }]);
  });

  it('rejects first and last', () => {
    expect(() => pieces_from({ first: 1, last: 3 }, 10, false, 't')).toThrow(/start and end/);
    expect(() => pieces_from({ start: 1, end: 3, first: 1 }, 10, false, 't')).toThrow(
      /start and end/,
    );
  });

  it('wraps a circular record when end comes before start', () => {
    expect(pieces_from({ start: 9, end: 2 }, 10, true, 't')).toEqual([
      { start: 8, end: 10 },
      { start: 0, end: 2 },
    ]);
    expect(() => pieces_from({ start: 9, end: 2 }, 10, false, 't')).toThrow(/circular/);
  });

  it('rejects positions outside the sequence', () => {
    expect(() => pieces_from({ start: 0, end: 3 }, 10, false, 't')).toThrow(RangeError);
    expect(() => pieces_from({ start: 1, end: 11 }, 10, false, 't')).toThrow(RangeError);
    expect(() => pieces_from({ end: 3 }, 10, false, 't')).toThrow(TypeError);
  });
});
