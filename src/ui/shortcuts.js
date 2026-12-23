/**
 * Keyboard shortcuts. A combo is a string like "mod+shift+c", where `mod` is Cmd on macOS and
 * Ctrl elsewhere. Shortcuts only fire while the viewer has focus, so they never hijack the page.
 * @module ui/shortcuts
 */

/** action name -> combo (or array of combos). Hosts override entries via the `shortcuts` option. */
export const DEFAULT_SHORTCUTS = {
  copy: 'mod+c',
  copy_reverse: 'mod+shift+c',
  copy_protein: 'alt+c',
  copy_fasta: 'mod+alt+c',
  select_all: 'mod+a',
  clear: 'escape',
  find: 'mod+f',
  view_linear: '1',
  view_sequence: '2',
  view_circular: '3',
  zoom_in: ['+', '='],
  zoom_out: '-',
  zoom_fit: '0',
  zoom_selection: 'z',
  toggle_restriction: 'r',
  toggle_features: 'f',
  toggle_feature_list: 'shift+f',
  toggle_auto_features: 'shift+a',
  toggle_panel: 'p',
  prev_feature: '[',
  next_feature: ']',
  move_left: 'arrowleft',
  move_right: 'arrowright',
  extend_left: 'shift+arrowleft',
  extend_right: 'shift+arrowright',
  jump_left: 'mod+arrowleft',
  jump_right: 'mod+arrowright',
  go_start: 'home',
  go_end: 'end',
  help: ['?', 'shift+/'],
};
/** Old action names still accepted in `shortcuts` overrides. */
const SHORTCUT_ALIASES = {
  toggle_auto: 'toggle_auto_features',
};

const is_mac = () => /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');

/**
 * @param {string} combo
 * @returns {{ mod: boolean, shift: boolean, alt: boolean, key: string }}
 */
export function parse_combo(combo) {
  const parts = combo.toLowerCase().split(/\+(?=.)/);
  const key = parts.pop();
  return {
    mod: parts.includes('mod'),
    shift: parts.includes('shift'),
    alt: parts.includes('alt'),
    key,
  };
}

/**
 * Does the keyboard event match the combo?
 * @param {KeyboardEvent} event
 * @param {string} combo
 */
export function matches(event, combo) {
  const want = parse_combo(combo);
  const mod_pressed = is_mac() ? event.metaKey : event.ctrlKey;
  if (want.mod !== mod_pressed || want.alt !== event.altKey) return false;
  // On macOS, Option changes the produced character, so compare the physical key for letters.
  const key =
    event.altKey && /^Key[A-Z]$/.test(event.code)
      ? event.code.slice(3).toLowerCase()
      : event.key.toLowerCase();
  if (key !== want.key) return false;
  // Punctuation like "+" or "?" is produced with Shift on many layouts: don't require it.
  const symbol = !/^[a-z0-9]$/.test(want.key) && want.key.length === 1;
  return symbol || want.shift === event.shiftKey;
}

/**
 * Find the action bound to a keyboard event.
 * @param {KeyboardEvent} event
 * @param {Record<string, string|string[]>} keymap
 * @returns {string|null}
 */
export function action_for(event, keymap) {
  let found = null;
  let specificity = -1;
  for (const [action, combos] of Object.entries(keymap)) {
    for (const combo of [combos].flat()) {
      if (!matches(event, combo)) continue;
      const weight = Object.values(parse_combo(combo)).filter((v) => v === true).length;
      if (weight > specificity) {
        found = action;
        specificity = weight;
      }
    }
  }
  return found;
}

/** Human-readable combo for tooltips ("mod+shift+c" -> "⌘⇧C" or "Ctrl+Shift+C"). */
export function describe_combo(combo) {
  const first = [combo].flat()[0];
  const { mod, shift, alt, key } = parse_combo(first);
  const names = {
    arrowleft: '←',
    arrowright: '→',
    escape: 'Esc',
    home: 'Home',
    end: 'End',
    arrowup: '↑',
    arrowdown: '↓',
    enter: 'Enter',
    tab: 'Tab',
    ' ': 'Space',
    space: 'Space',
    delete: 'Del',
    backspace: '⌫',
  };
  const label = names[key] ?? key.toUpperCase();
  if (is_mac()) return `${mod ? '⌘' : ''}${alt ? '⌥' : ''}${shift ? '⇧' : ''}${label}`;
  return [mod && 'Ctrl', alt && 'Alt', shift && 'Shift', label].filter(Boolean).join('+');
}

/**
 * Merge user overrides into the defaults; `false` disables a single shortcut. Unknown action
 * names and unreadable combos are skipped with a console warning.
 * @param {Record<string, string|string[]|false>|false} [overrides]
 * @returns {Record<string, string|string[]>}
 */
export function build_keymap(overrides = {}) {
  if (overrides === false) return {};
  const keymap = { ...DEFAULT_SHORTCUTS };
  const incoming = {};
  for (const [action, combo] of Object.entries(overrides ?? {})) {
    incoming[SHORTCUT_ALIASES[action] ?? action] = combo;
  }
  for (const [action, combo] of Object.entries(incoming)) {
    if (!(action in DEFAULT_SHORTCUTS)) {
      console.warn(
        `fivethree: unknown shortcut "${action}" (known: ${Object.keys(DEFAULT_SHORTCUTS).join(', ')})`,
      );
      continue;
    }
    const list = [combo].flat();
    if (combo && !list.every((c) => typeof c === 'string' && c.trim())) {
      console.warn(`fivethree: shortcut "${action}" needs a string like "mod+shift+y" (or false)`);
      continue;
    }
    keymap[action] = combo;
  }
  for (const [action, combo] of Object.entries(keymap)) if (!combo) delete keymap[action];
  return keymap;
}

/** Rewrite the "(Ctrl+C)" part of every tooltip below `root` after the keymap changed. */
export function refresh_hints(root, keymap) {
  for (const node of root.querySelectorAll('[data-f3-action]')) {
    const combo = keymap[node.getAttribute('data-f3-action')];
    node.title = `${node.getAttribute('data-f3-title')}${combo ? ` (${describe_combo(combo)})` : ''}`;
  }
}
