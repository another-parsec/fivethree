import { describe, expect, it } from 'vitest';
import { split_wrapped_span, wrapped_span_length } from '../src/core/utils.js';

describe('utils (circular ranges)', () => {
  it('split_wrapped_span', () => {
    expect(split_wrapped_span(10, 50, 100)).toEqual([[10, 50]]);
    expect(split_wrapped_span(80, 20, 100)).toEqual([
      [80, 100],
      [0, 20],
    ]);
  });
  it('wrapped_span_length', () => {
    expect(wrapped_span_length(10, 50, 100)).toBe(40);
    expect(wrapped_span_length(80, 20, 100)).toBe(40);
  });
});
