/**
 * Brief status messages ("Copied 1,204 bp") shown over the stage.
 * @module ui/toast
 */
import { el } from './dom.js';
const VISIBLE_MS = 1800;
export class Toast {
  /** @param {import('./mini.js').Dom} $parent */
  constructor($parent) {
    this.$el = el('div', 'f3-toast', {
      role: 'status',
      'aria-live': 'polite',
    }).appendTo($parent);
    this.timer = null;
  }

  /**
   * @param {string} message
   * @param {'ok'|'warn'} [kind]
   * @param {string} [value]  a measurement shown after the message in the monospace ("1,204 bp")
   */
  show(message, kind = 'ok', value) {
    clearTimeout(this.timer);
    this.$el.text(message).attr('data-kind', kind).addClass('f3-toast-visible');
    if (value) this.$el.append(' ', el('span', 'f3-num').text(value));
    this.timer = setTimeout(() => this.$el.removeClass('f3-toast-visible'), VISIBLE_MS);
  }
  destroy() {
    clearTimeout(this.timer);
    this.$el.remove();
  }
}
