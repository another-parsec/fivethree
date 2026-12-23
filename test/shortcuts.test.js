import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SHORTCUTS,
  action_for,
  build_keymap,
  describe_combo,
  parse_combo,
  matches,
} from '../src/ui/shortcuts.js';
const PLATFORMS = {
  Windows: 'Win32',
  Mac: 'MacIntel',
};
let platform = 'Win32';

/** Fake keyboard event; `mod` is Ctrl on PC and Cmd on a Mac. */
const key = (k, { mod = false, shift = false, alt = false, code = '' } = {}) => ({
  key: k,
  code,
  ctrlKey: mod && platform !== 'MacIntel',
  metaKey: mod && platform === 'MacIntel',
  shiftKey: shift,
  altKey: alt,
});
afterEach(() => vi.unstubAllGlobals());
describe.each(Object.entries(PLATFORMS))('shortcuts on %s', (name, value) => {
  beforeEach(() => {
    platform = value;
    vi.stubGlobal('navigator', {
      platform: value,
    });
  });
  it('parses combos', () => {
    expect(parse_combo('mod+shift+c')).toEqual({
      mod: true,
      shift: true,
      alt: false,
      key: 'c',
    });
    expect(parse_combo('+')).toMatchObject({
      key: '+',
    });
    expect(parse_combo('mod++')).toMatchObject({
      mod: true,
      key: '+',
    });
  });
  it('matches modifiers exactly', () => {
    expect(
      matches(
        key('c', {
          mod: true,
        }),
        'mod+c',
      ),
    ).toBe(true);
    expect(matches(key('c'), 'mod+c')).toBe(false);
    expect(
      matches(
        key('c', {
          mod: true,
          shift: true,
        }),
        'mod+c',
      ),
    ).toBe(false);
  });
  it('prefers the most specific binding', () => {
    const keymap = build_keymap();
    expect(
      action_for(
        key('c', {
          mod: true,
        }),
        keymap,
      ),
    ).toBe('copy');
    expect(
      action_for(
        key('C', {
          mod: true,
          shift: true,
        }),
        keymap,
      ),
    ).toBe('copy_reverse');
    expect(
      action_for(
        key('c', {
          mod: true,
          alt: true,
          code: 'KeyC',
        }),
        keymap,
      ),
    ).toBe('copy_fasta');
    expect(
      action_for(
        key('c', {
          alt: true,
          code: 'KeyC',
        }),
        keymap,
      ),
    ).toBe('copy_protein');
  });
  it('does not require Shift for punctuation such as "?"', () => {
    expect(action_for(key('?'), build_keymap())).toBe('help');
    expect(
      action_for(
        key('?', {
          shift: true,
        }),
        build_keymap(),
      ),
    ).toBe('help');
  });
  it('returns null for unbound keys', () => {
    expect(action_for(key('q'), build_keymap())).toBeNull();
  });
  it('merges overrides and lets false disable a shortcut', () => {
    const keymap = build_keymap({
      copy: 'mod+y',
      find: false,
    });
    expect(keymap.copy).toBe('mod+y');
    expect(keymap.find).toBeUndefined();
    expect(keymap.select_all).toBe(DEFAULT_SHORTCUTS.select_all);
    expect(build_keymap(false)).toEqual({});
  });
  it('binds shift+a to toggle_auto_features and still accepts toggle_auto', () => {
    expect(action_for(key('a', { shift: true }), build_keymap())).toBe('toggle_auto_features');
    expect(build_keymap({ toggle_auto: false }).toggle_auto_features).toBeUndefined();
    expect(build_keymap({ toggle_auto: 'shift+x' }).toggle_auto_features).toBe('shift+x');
  });
  it('describes combos for tooltips', () => {
    expect(describe_combo('mod+shift+c')).toBe(name === 'Mac' ? '⌘⇧C' : 'Ctrl+Shift+C');
    expect(describe_combo(['escape'])).toBe('Esc');
  });
});
