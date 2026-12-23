import { describe, expect, it } from 'vitest';
import {
  MAX_TM_LENGTH,
  longest_open,
  selection_info,
  six_frames,
} from '../src/core/selectionInfo.js';
import { load_record } from './helpers/fixtures.js';
describe('selection_info', () => {
  it('translates a CDS feature and reports protein statistics', async () => {
    const record = await load_record('U55762.gb');
    const egfp = record.features.find((f) => f.type === 'CDS' && /egfp/i.test(f.name));
    const info = selection_info(
      record,
      {
        start: egfp.start,
        end: egfp.end,
      },
      {
        feature: egfp,
      },
    );
    expect(info.protein.startsWith('MVSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTT')).toBe(
      true,
    );
    expect(info.stats.length).toBe(239);
    expect(info.stats.weight).toBeGreaterThan(26500);
    expect(info.stats.weight).toBeLessThan(27500);
    expect(info.stats.p_i).toBeGreaterThan(5.5);
    expect(info.stats.p_i).toBeLessThan(6.5);
    expect(info.strand).toBe(1);
  });
  it('translates a free selection on the requested strand', async () => {
    const record = {
      seq: 'ATGGCCTAA',
    };
    expect(
      selection_info(record, {
        start: 0,
        end: 9,
      }).protein,
    ).toBe('MA*');
    // reverse complement of TTAGGCCAT is ATGGCCTAA
    const reverse = {
      seq: 'TTAGGCCAT',
    };
    expect(
      selection_info(
        reverse,
        {
          start: 0,
          end: 9,
        },
        {
          strand: -1,
        },
      ).protein,
    ).toBe('MA*');
    expect(
      selection_info(
        {
          seq: 'ATGGCCTAA',
        },
        {
          start: 0,
          end: 9,
        },
        {
          frame: 1,
        },
      ).protein,
    ).toBe('WP');
    expect(
      selection_info(
        {
          seq: 'ATGGCCTAA',
        },
        {
          start: 0,
          end: 9,
        },
        {
          strand: -1,
          frame: 0,
        },
      ),
    ).toMatchObject({
      protein: 'LGH',
      strand: -1,
      frame: 0,
    });
  });
  it('wraps a selection over the origin of a circular record', () => {
    const info = selection_info(
      {
        seq: 'CCATGGGGGGGGTT',
      },
      {
        start: 12,
        end: 5,
      },
    );
    expect(info.dna).toBe('TTCCATG');
    expect(info.length).toBe(7);
  });
  it('has no protein stats for fewer than one codon', () => {
    expect(
      selection_info(
        {
          seq: 'ATGC',
        },
        {
          start: 0,
          end: 2,
        },
      ).stats,
    ).toBeNull();
  });
  it('skips translation of very large selections', () => {
    const info = selection_info(
      {
        seq: 'ATG'.repeat(100),
      },
      {
        start: 0,
        end: 300,
      },
      {
        max_translate: 50,
      },
    );
    expect(info.protein).toBe('');
    expect(info.stats).toBeNull();
    expect(info.length).toBe(300);
  });
});
describe('translate option', () => {
  it('leaves out the protein when translation is turned off', async () => {
    const record = await load_record('U55762.gb');
    const range = {
      start: 1000,
      end: 1300,
    };
    expect(selection_info(record, range).protein.length).toBeGreaterThan(0);
    const off = selection_info(record, range, {
      translate: false,
    });
    expect(off.protein).toBe('');
    expect(off.stats).toBeNull();
    expect(off.length).toBe(300);
  });
});
describe('melting temperature', () => {
  it('is reported up to 80 bases and left out above that', async () => {
    const record = await load_record('U55762.gb');
    expect(MAX_TM_LENGTH).toBe(80);
    expect(
      selection_info(record, {
        start: 0,
        end: 80,
      }).tm,
    ).toBeTypeOf('number');
    expect(
      selection_info(record, {
        start: 0,
        end: 81,
      }).tm,
    ).toBeNull();
    expect(
      selection_info(record, {
        start: 0,
        end: 2000,
      }).tm,
    ).toBeNull();
  });
});

describe('six_frames', () => {
  it('translates +1 +2 +3 then -1 -2 -3 and marks the longest open frame', () => {
    const rows = six_frames('ATGAAACCCGGGTTTTAA');
    expect(rows.map((r) => `${r.strand}:${r.frame}`)).toEqual([
      '1:0',
      '1:1',
      '1:2',
      '-1:0',
      '-1:1',
      '-1:2',
    ]);
    expect(rows[0].protein).toBe('MKPGF*');
    expect(rows[0].open).toBe(5);
    expect(rows[0].open_start).toBe(0);
    expect(rows[0].open_end).toBe(5);
    expect(rows[0].stops).toBe(1);
    expect(rows[0].stop_positions).toEqual([5]);
    expect(rows[0].met).toBe(0);
    expect(rows.filter((r) => r.longest).map((r) => r.frame)).toContain(0);
  });

  it('finds the longest stop-free stretch and its first Met', () => {
    expect(longest_open('AA*GMAKL*PP')).toEqual({
      start: 3,
      end: 8,
      length: 5,
      stops: 2,
      met: 4,
    });
    expect(longest_open('***')).toEqual({
      start: 0,
      end: 0,
      length: 0,
      stops: 3,
      met: -1,
    });
  });
});
