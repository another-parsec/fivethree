/**
 * Highlight the part of a name that a by-name search matched, in labels, tips and lists.
 * @module ui/matchMark
 */
import { match_range } from '../core/search.js';
import { escape_html } from './dom.js';

/**
 * @param {string} text
 * @param {{ needle: string, exact: boolean }|null|undefined} search  `state.search_name`
 * @param {{ prefix?: boolean }} [options]  `prefix`: an enzyme name, matched from its start
 * @param {(match: string) => string} wrap  how to mark the matching part (given escaped text)
 */
function mark(text, search, options, wrap) {
  const range =
    search &&
    match_range(text, search.needle, {
      exact: search.exact,
      ...options,
    });
  if (!range) return escape_html(text);
  const [from, to] = range;
  return (
    escape_html(text.slice(0, from)) +
    wrap(escape_html(text.slice(from, to))) +
    escape_html(text.slice(to))
  );
}

/** HTML text with the match in a `<mark>`. */
export const mark_html = (text, search, options) =>
  mark(text, search, options, (m) => `<mark class="f3-mark">${m}</mark>`);

/** Every case-insensitive occurrence of `needle` in `text`, for list filters. */
export function highlight_html(text, needle) {
  if (!needle) return escape_html(text);
  const lower = text.toLowerCase();
  const q = needle.toLowerCase();
  let out = '';
  let at = 0;
  while (at < text.length) {
    const hit = lower.indexOf(q, at);
    if (hit === -1) {
      out += escape_html(text.slice(at));
      break;
    }
    out += escape_html(text.slice(at, hit));
    out += `<mark class="f3-mark">${escape_html(text.slice(hit, hit + q.length))}</mark>`;
    at = hit + q.length;
  }
  return out;
}

/** SVG text content with the match in a `<tspan>` (bold and underlined: SVG text has no background). */
export const mark_svg = (text, search, options) =>
  mark(text, search, options, (m) => `<tspan class="f3-svg-mark">${m}</tspan>`);
