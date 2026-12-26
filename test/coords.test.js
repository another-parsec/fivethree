import { describe, expect, it } from 'vitest';
import {
  to_one_based,
  to_one_based_segments,
  to_zero_based,
  to_zero_based_segments,
} from '../src/core.js';
import { site_detail } from '../src/ui/events.js';

describe('coordinate conversion utilities', () => {
  describe('to_one_based & to_zero_based', () => {
    it('converts standard spans and single-base spans cleanly', () => {
      expect(to_one_based({ start: 0, end: 10 })).toEqual({
        start: 1,
        end: 10,
        length: 10,
        wraps_origin: false,
      });
      expect(to_one_based({ start: 4, end: 5 }, 10)).toEqual({
        start: 5,
        end: 5,
        length: 1,
        wraps_origin: false,
      });
      expect(to_zero_based({ start: 1, end: 10 }, 10)).toEqual({
        start: 0,
        end: 10,
        length: 10,
        wraps_origin: false,
      });
      expect(to_zero_based({ start: 5, end: 5 }, 10)).toEqual({
        start: 4,
        end: 5,
        length: 1,
        wraps_origin: false,
      });
    });

    it('handles circular origin-wrapping spans in both directions', () => {
      const zero = to_zero_based({ start: 9, end: 2 }, 10, true);
      expect(zero).toEqual({
        start: 8,
        end: 2,
        length: 4,
        wraps_origin: true,
      });
      expect(to_one_based(zero, { length: 10, circular: true })).toEqual({
        start: 9,
        end: 2,
        length: 4,
        wraps_origin: true,
      });
    });

    it('round-trips arbitrary valid ranges on circular and linear sequences', () => {
      const cases = [
        { start: 1, end: 1 },
        { start: 1, end: 100 },
        { start: 25, end: 75 },
        { start: 100, end: 100 },
        { start: 90, end: 10, circular: true },
        { start: 100, end: 1, circular: true },
      ];
      for (const { start, end, circular = false } of cases) {
        const zero = to_zero_based({ start, end }, 100, circular);
        const back = to_one_based(zero, { length: 100, circular });
        expect(back.start).toBe(start);
        expect(back.end).toBe(end);
        expect(back.length).toBe(zero.length);
        expect(back.wraps_origin).toBe(zero.wraps_origin);
      }
    });

    it('rejects invalid inputs and non-circular wraps', () => {
      expect(() => to_zero_based({ start: 0, end: 5 }, 10)).toThrow(RangeError);
      expect(() => to_zero_based({ start: 1, end: 11 }, 10)).toThrow(RangeError);
      expect(() => to_zero_based({ start: 9, end: 2 }, 10, false)).toThrow(RangeError);
      expect(() => to_zero_based({ start: 1.5, end: 5 }, 10)).toThrow(TypeError);
      expect(() => to_one_based({ start: 8, end: 2 })).toThrow(RangeError);
      expect(() => to_one_based({ start: 8, end: 2 }, { length: 10, circular: false })).toThrow(
        RangeError,
      );
      expect(() => to_one_based({ start: -1, end: 5 }, 10)).toThrow(RangeError);
      expect(() => to_one_based({ start: 0, end: 0 }, 10)).toThrow(RangeError);
    });
  });

  describe('to_one_based_segments & to_zero_based_segments', () => {
    it('converts split/spliced features and circular origin-wrapping segments', () => {
      const zero_spliced = to_zero_based_segments(
        {
          segments: [
            { start: 10, end: 30 },
            { start: 50, end: 80 },
          ],
        },
        100,
        false,
      );
      expect(zero_spliced).toEqual([
        { start: 9, end: 30 },
        { start: 49, end: 80 },
      ]);
      expect(to_one_based_segments(zero_spliced, false)).toEqual({
        start: 10,
        end: 80,
        length: 52,
        wraps_origin: false,
        segments: [
          { start: 10, end: 30 },
          { start: 50, end: 80 },
        ],
      });

      const zero_wrapped = to_zero_based_segments({ start: 95, end: 12 }, 100, true);
      expect(zero_wrapped).toEqual([
        { start: 94, end: 100 },
        { start: 0, end: 12 },
      ]);
      expect(to_one_based_segments(zero_wrapped, true)).toEqual({
        start: 95,
        end: 12,
        length: 18,
        wraps_origin: true,
        segments: [
          { start: 95, end: 100 },
          { start: 1, end: 12 },
        ],
      });
    });

    it('rejects empty segment arrays', () => {
      expect(() => to_one_based_segments([])).toThrow(TypeError);
    });
  });

  describe('site_detail', () => {
    it('reports 1-based start/end/cut_after and wraps circular origin-crossing sites', () => {
      // Standard EcoRI site G^AATTC at 0-based index 0 in a 10 bp sequence
      expect(site_detail({ enzyme: 'EcoRI', start: 0, length: 6, cut: 1 }, 10)).toEqual({
        enzyme: 'EcoRI',
        start: 1,
        end: 6,
        length: 6,
        cut: 1,
        cut_after: 1,
        wraps_origin: false,
      });

      // Origin-crossing site at 0-based start 8, length 6 in a 10 bp circular plasmid (bases 9,10,1,2,3,4)
      expect(site_detail({ enzyme: 'EcoRI', start: 8, length: 6, cut: 0 }, 10)).toEqual({
        enzyme: 'EcoRI',
        start: 9,
        end: 4,
        length: 6,
        cut: 0,
        cut_after: 10,
        wraps_origin: true,
      });
    });
  });
});
